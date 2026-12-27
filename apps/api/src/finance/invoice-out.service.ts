import { Prisma } from "../generated/prisma/client.js";
import { quotationMetaFromRow } from "../crm/quotation-meta.js";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, Optional, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { EntitlementsService } from "../entitlements/entitlements.service.js";
import { AuditService } from "../audit/audit.service.js";
import { DocumentNumberService } from "../document-number/document-number.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { ApprovalsService } from "../approvals/approvals.service.js";
import { ReservationsService } from "../stock/reservations.service.js";
import { paginate, type PageQuery } from "../common/dto/page-query.js";
import { orderBy, pageSkip } from "../common/utils/query.js";
import { toWibDateIso } from "../common/utils/wib.js";
import type { InvoiceOut } from "../generated/prisma/client.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import { ConvertProformaDto, InvoiceOutDto, PaymentDto } from "./dto.js";

import { UploadService } from "../upload/upload.service.js";
import { LetterheadService } from "../common/letterhead/letterhead.service.js";
import { DocumentTemplatesService } from "../settings/document-templates.service.js";
import { PostingService } from "../accounting/posting.service.js";
import { MappingService } from "../accounting/mapping.service.js";
import { PostingRules, withheldTax } from "../accounting/posting.rules.js";
import { syncProjectPaymentStatus } from "../projects/project-payment.js";
import { deriveQuotationTaxBreakdown } from "./settlement.js";
import {
  advancePpnPortion,
  assertManualInvoiceStatus,
  computeInvoiceOutStatus,
  exportInvoicePphFields,
  exportInvoiceSubject,
  invoiceRevenueItems,
  normalizeInvoiceItems,
  resolveInvoicePpnMode,
  statusAfterInvoicePayment,
  type InvoiceOutStatus,
} from "./invoice-out.rules.js";

type StatusFilter = InvoiceOutStatus;

@Injectable()
export class InvoiceOutService implements OnModuleInit, OnModuleDestroy {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly docnum: DocumentNumberService,
    private readonly upload: UploadService,
    private readonly reservations: ReservationsService,
    private readonly notifications: NotificationsService,
    private readonly approvals: ApprovalsService,
    private readonly postingService: PostingService,
    private readonly mappingService: MappingService,
    private readonly letterhead: LetterheadService,
    @Optional() private readonly entitlements?: EntitlementsService,
    @Optional() private readonly docTemplates?: DocumentTemplatesService,
  ) {}

  /**
   * Status dihitung HANYA dari uang yang benar-benar tercatat (paidAmount = jumlah baris Payment) + jatuh tempo.
   * Tiap invoice (DP / Termin / Pelunasan) adalah piutang tersendiri untuk porsinya masing-masing,
   * jadi invoice DP tidak otomatis "lunas" hanya karena invoice pelunasan sudah dibayar.
   */
  private compute(row: InvoiceOut): StatusFilter {
    // Proforma yang menerima uang muka tidak pernah "Lunas": statusnya tetap status dokumennya.
    if (row.isProforma && Number(row.paidAmount) > 0 && row.status !== "BATAL") return row.status;
    return computeInvoiceOutStatus(row);
  }

  private async sync(row: InvoiceOut): Promise<InvoiceOut & { status: StatusFilter; warning?: string }> {
    const status = this.compute(row);
    if (status !== row.status) {
      await this.prisma.main.invoiceOut.update({ where: { id: row.id }, data: { status } });
      if (status === "OVERDUE") await this.notifyOverdue(row);
    }
    return { ...row, status, ...(await this.warningFor(row)) };
  }

  private async warningFor(row: InvoiceOut): Promise<{ warning?: string }> {
    const w = (await this.warningsFor([row])).get(row.id);
    return w ? { warning: w } : {};
  }

  /** Peringatan "total invoice melebihi nilai PO client" untuk banyak invoice dengan 2 query total (bukan 2 per baris). */
  private async warningsFor(rows: InvoiceOut[]): Promise<Map<number, string>> {
    const out = new Map<number, string>();
    const poIds = [...new Set(rows.map((r) => r.clientPoId).filter((v): v is number => v != null))];
    if (!poIds.length) return out;
    const [pos, invs] = await Promise.all([
      this.prisma.main.clientPO.findMany({ where: { id: { in: poIds } }, select: { id: true, amount: true } }),
      this.prisma.main.invoiceOut.findMany({
        where: { clientPoId: { in: poIds }, status: { not: "BATAL" } },
        select: { clientPoId: true, total: true },
      }),
    ]);
    const amount = new Map(pos.map((po) => [po.id, Number(po.amount)]));
    const sum = new Map<number, number>();
    for (const i of invs) sum.set(i.clientPoId!, (sum.get(i.clientPoId!) ?? 0) + Number(i.total));
    for (const r of rows) {
      if (r.clientPoId == null || !amount.has(r.clientPoId)) continue;
      const total = sum.get(r.clientPoId) ?? 0;
      const limit = amount.get(r.clientPoId)!;
      if (total > limit) out.set(r.id, `Total invoice Rp${total} melebihi nilai PO client Rp${limit}`);
    }
    return out;
  }

  /**
   * Tampilan baca-saja untuk daftar/detail: status turunan + peringatan, tanpa menulis ke database dan tanpa notifikasi.
   * Status murni dari pembayaran tercatat (lihat compute()).
   */
  private async viewMany(rows: InvoiceOut[]): Promise<Array<InvoiceOut & { status: StatusFilter; warning?: string }>> {
    const warnings = await this.warningsFor(rows);
    return rows.map((row) => ({
      ...row,
      status: this.compute(row),
      ...(warnings.has(row.id) ? { warning: warnings.get(row.id) } : {}),
    }));
  }

  private async notifyOverdue(row: InvoiceOut) {
    const cust = row.customerId
      ? await this.prisma.main.customer
          .findUnique({ where: { id: row.customerId }, select: { name: true } })
          .catch(() => null)
      : null;
    const sisa = Math.max(0, Number(row.total) - Number(row.paidAmount));
    await this.notifications
      .notify({
        roles: ["FINANCE", "BOS"],
        kind: "APPROVAL",
        text: `Invoice ${row.number}${cust?.name ? ` (${cust.name})` : ""} sudah jatuh tempo! Sisa tagihan Rp${sisa.toLocaleString("id-ID")} perlu segera ditagih oleh Finance.`,
        href: `/invoices/${row.id}`,
      })
      .catch(() => {});
  }

  private overdueTimer?: ReturnType<typeof setInterval>;
  private repairPromise?: Promise<void>;

  onModuleInit() {
    void this.ensureTaxDataRepaired();
    // Jatuh tempo ditandai oleh penjadwal (bukan saat daftar dibuka). Jalan sekali setelah start, lalu tiap 6 jam.
    const run = () => void this.markOverdueInvoices().catch((e) => console.warn("Gagal menandai invoice jatuh tempo:", (e as Error).message));
    setTimeout(run, 30_000).unref?.();
    this.overdueTimer = setInterval(run, 6 * 60 * 60 * 1000);
    this.overdueTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.overdueTimer) clearInterval(this.overdueTimer);
  }

  /**
   * Sinkronisasi & perbaikan otomatis data SO, Invoice, Pembayaran, dan Jurnal COA
   * untuk dokumen yang dibuat dari Penawaran namun kehilangan rincian PPN / PPh / Diskon.
   */
  async ensureTaxDataRepaired(): Promise<void> {
    if (!this.repairPromise) {
      this.repairPromise = this.runTaxDataRepair().catch((err) => {
        console.warn("Gagal menjalankan sinkronisasi pajak SO/Invoice/COA:", (err as Error)?.message || err);
        this.repairPromise = undefined;
      });
    }
    return this.repairPromise;
  }

  private async runTaxDataRepair(): Promise<void> {
    const mappings = await this.mappingService.getAll();

    // 1. Perbaiki ClientPO (SO) yang terhubung ke Quotation namun kehilangan PPN / PPh / DPP / diskon item
    const pos = await this.prisma.main.clientPO.findMany({
      where: { quotationId: { not: null } },
      include: { quotation: true },
    });

    for (const po of pos) {
      if (!po.quotation) continue;
      const qTax = deriveQuotationTaxBreakdown(po.quotation, Array.isArray(po.items) ? (po.items as any[]) : []);
      if (qTax.total <= 0) continue;

      const curAmount = Number(po.amount || 0);
      const curPpn = Number(po.ppn || 0);
      const curPph = Number(po.pph || 0);
      const curTotal = curAmount + curPpn;

      const matchesQuotationTotal = Math.abs(curTotal - qTax.total) <= 2 || Math.abs(curAmount - qTax.total) <= 2;
      const missingPpn = qTax.ppn > 0 && (curPpn === 0 || po.ppnMode !== qTax.ppnMode);
      const wrongPph = qTax.pph > 0 && curPph !== qTax.pph;

      if (matchesQuotationTotal && (missingPpn || wrongPph)) {
        await this.prisma.main.clientPO
          .update({
            where: { id: po.id },
            data: {
              amount: qTax.dpp,
              ppn: qTax.ppn,
              ppnMode: qTax.ppnMode,
              tipePpn: qTax.tipePpn,
              pph: qTax.pph,
              pphMode: qTax.pphMode,
              tipePph: qTax.tipePph,
              items: qTax.items as Prisma.InputJsonValue,
            },
          })
          .catch(() => {});
      }
    }

    // 2. Perbaiki InvoiceOut + Payment + JournalEntry (COA) yang dibuat dari SO/Penawaran namun kehilangan PPN / PPh / Diskon
    const invoices = await this.prisma.main.invoiceOut.findMany({
      where: { status: { not: "BATAL" }, isProforma: false },
      include: {
        quotation: true,
        clientPo: { include: { quotation: true } },
        payments: { orderBy: { id: "asc" } },
      },
    });

    for (const inv of invoices) {
      if (inv.type === "DP" || inv.isContinuation) continue;
      const quote = inv.quotation ?? inv.clientPo?.quotation ?? null;
      if (!quote) continue;

      const qTax = deriveQuotationTaxBreakdown(quote, Array.isArray(inv.items) ? (inv.items as any[]) : []);
      if (qTax.total <= 0) continue;

      const invTotal = Number(inv.total || 0);
      if (Math.abs(invTotal - qTax.total) > 2) continue;

      const curPpn = Number(inv.ppn || 0);
      const curPph = Number(inv.pph || 0);
      const curDisc = Number(inv.discount || 0);
      const needsInvUpdate =
        (qTax.ppn > 0 && (curPpn === 0 || inv.ppnMode !== qTax.ppnMode || Number(inv.amount) !== qTax.dpp)) ||
        (qTax.pph > 0 && curPph !== qTax.pph) ||
        (qTax.discount > 0 && curDisc !== qTax.discount);

      if (needsInvUpdate) {
        await this.prisma.main.invoiceOut
          .update({
            where: { id: inv.id },
            data: {
              amount: qTax.dpp,
              discount: qTax.discount,
              ppn: qTax.ppn,
              ppnMode: qTax.ppnMode,
              tipePpn: qTax.tipePpn,
              pph: qTax.pph,
              pphMode: qTax.pphMode,
              tipePph: qTax.tipePph,
              total: qTax.total,
              quotationId: inv.quotationId ?? quote.id,
              items: this.normalizeInvoiceItems(qTax.items) as Prisma.InputJsonValue,
            },
          })
          .catch(() => {});
      }

      // Perbaiki baris Jurnal Penerbitan Invoice (E1) langsung di tabel JournalLine agar COA akurat tanpa jurnal pembalik ganda
      const expectedInvLines = PostingRules.buildInvoiceOutLines(
        {
          id: inv.id,
          number: inv.number,
          type: inv.type,
          customerId: inv.customerId || 0,
          projectId: inv.projectId,
          dpp: qTax.dpp,
          ppn: qTax.ppn,
          total: qTax.total,
          dpApplied: Number((inv as any).dpApplied || 0),
          dpPpnApplied: await this.appliedAdvancePpn(inv),
          retentionPercent: Number((inv as any).retentionPercent || 0),
          retentionAmount: Number((inv as any).retentionAmount || 0),
          pph: qTax.pph,
          items: this.revenueItems(qTax.items),
        },
        mappings,
      );

      const invEntry = await (this.prisma.main as any).journalEntry.findFirst({
        where: { sourceType: "InvoiceOut", sourceId: inv.id, event: "issued", status: "POSTED" },
        include: { lines: true },
        orderBy: { version: "desc" },
      });

      if (invEntry && !PostingService.sameLines(invEntry.lines, expectedInvLines)) {
        await this.postingService.repost({
          date: invEntry.date,
          source: invEntry.source || "INVOICE_OUT",
          sourceType: "InvoiceOut",
          sourceId: inv.id,
          event: "issued",
          memo: invEntry.memo || `Faktur penjualan ${inv.number}`,
          refNo: invEntry.refNo ?? inv.number,
          projectId: inv.projectId ?? undefined,
          lines: expectedInvLines,
        });
      } else if (!invEntry && inv.status !== "DRAFT") {
        await this.postInvoiceJournalIfEligible(inv.id);
      }

      // 3. Perbaiki Payment & Jurnal Pelunasan (E3) bila pembayaran dicatat penuh (mis. 5.000.000) tanpa potongan PPh
      if (qTax.pph > 0 && inv.payments.length === 1) {
        const pm = inv.payments[0]!;
        const pmAmount = Number(pm.amount || 0);
        const refStr = String(pm.reference || "");
        const hasPphTag = /\[PPh23:[\d.]+\]/.test(refStr);

        if (Math.abs(pmAmount - qTax.total) <= 2) {
          const updatedRef = hasPphTag
            ? refStr.replace(/\[PPh23:[\d.]+\]/, `[PPh23:${qTax.pph}]`)
            : `${refStr.trim()} [PPh23:${qTax.pph}]`.trim();

          if (updatedRef !== refStr) {
            await this.prisma.main.payment
              .update({
                where: { id: pm.id },
                data: { reference: updatedRef },
              })
              .catch(() => {});
          }

          const cashReceived = Math.max(0, qTax.total - qTax.pph);
          const chosenAccount = pm.accountCode || mappings.CASH_DEFAULT || "1000.02";
          const expectedPayLines = PostingRules.buildCustomerPaymentLines(
            {
              id: pm.id,
              sourceType: "INVOICE_OUT",
              sourceId: inv.id,
              amount: cashReceived,
              accountCode: chosenAccount,
              pph23Amount: qTax.pph,
              partyType: "CUSTOMER",
              partyId: inv.customerId ?? undefined,
              projectId: inv.projectId,
            },
            mappings,
          );

          const payEntry = await (this.prisma.main as any).journalEntry.findFirst({
            where: { sourceType: "Payment", sourceId: pm.id, event: "received", status: "POSTED" },
            include: { lines: true },
            orderBy: { version: "desc" },
          });

          if (payEntry && !PostingService.sameLines(payEntry.lines, expectedPayLines)) {
            await this.postingService.repost({
              date: payEntry.date,
              source: payEntry.source || "PAYMENT",
              sourceType: "Payment",
              sourceId: pm.id,
              event: "received",
              memo: payEntry.memo || `Pembayaran invoice ${inv.number}`,
              refNo: payEntry.refNo ?? inv.number,
              projectId: inv.projectId ?? undefined,
              lines: expectedPayLines,
            });
          }
        }
      }
    }
  }

  /** Invoice belum dibayar sama sekali yang lewat jatuh tempo -> OVERDUE, dan Finance/Bos diberi tahu sekali. */
  async markOverdueInvoices(): Promise<number> {
    const rows = await this.prisma.main.invoiceOut.findMany({
      where: { status: "SENT", isProforma: false, dueDate: { lt: new Date() } },
    });
    for (const r of rows) {
      const res = await this.prisma.main.invoiceOut.updateMany({ where: { id: r.id, status: "SENT" }, data: { status: "OVERDUE" } });
      if (res.count > 0) await this.notifyOverdue(r);
    }
    if (rows.length) this.notifications.dataChange("invoices", "status");
    return rows.length;
  }

  private async syncProjectPayment(projectId: number | null | undefined) {
    if (!projectId) return;
    // Lunas / Lunas sebagian / Belum lunas dibandingkan dengan nilai kontrak project (SO / penawaran).
    await syncProjectPaymentStatus(this.prisma.main, projectId).catch(() => {});
  }

  private where(
    q: PageQuery & { status?: string; customerId?: number; projectId?: number; clientPoId?: number; from?: string; to?: string },
  ) {
    const today = new Date();
    return {
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.projectId ? { projectId: q.projectId } : {}),
      ...(q.clientPoId ? { clientPoId: q.clientPoId } : {}),
      ...(q.status === "OVERDUE"
        ? {
            status: { in: ["SENT", "PARTIAL"] as never },
            dueDate: { lt: today },
          }
        : q.status
          ? { status: q.status as never }
          : {}),
      ...(q.from || q.to
        ? { date: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } }
        : {}),
      ...(q.q
        ? {
            OR: [
              { number: { contains: q.q } },
              { description: { contains: q.q } },
              { customer: { name: { contains: q.q } } },
              { clientPo: { number: { contains: q.q } } },
              { clientPo: { quotation: { number: { contains: q.q } } } },
              { clientPo: { quotation: { lead: { name: { contains: q.q } } } } },
              { project: { name: { contains: q.q } } },
              { project: { quotation: { number: { contains: q.q } } } },
              { project: { quotation: { lead: { name: { contains: q.q } } } } },
            ],
          }
        : {}),
    };
  }

  async list(
    q: PageQuery & { status?: string; customerId?: number; projectId?: number; clientPoId?: number; from?: string; to?: string },
    user?: RequestUser,
  ) {
    let salesScope: any = {};
    if (user && user.role === "SALES") {
      const [auditLogs, salesLeads] = await Promise.all([
        this.prisma.main.auditLog.findMany({
          where: { actorId: user.id, entityType: "invoice-out", action: "BUAT_INVOICE_KELUAR" },
          select: { entityId: true },
        }),
        this.prisma.main.lead.findMany({
          where: { owner_id: user.id },
          select: { id: true, customerId: true },
        }),
      ]);

      const createdIds = auditLogs.map((a) => Number(a.entityId)).filter((n) => !isNaN(n));
      const customerIds = salesLeads.map((l) => l.customerId).filter(Boolean) as number[];

      salesScope = {
        OR: [
          ...(createdIds.length > 0 ? [{ id: { in: createdIds } }] : []),
          { description: { contains: `[by:${user.id}]` } },
          ...(customerIds.length > 0 ? [{ customerId: { in: customerIds } }] : []),
          ...(salesLeads.length > 0 ? salesLeads.map((l) => ({ description: { contains: `[lead:${l.id}]` } })) : []),
          {
            project: {
              OR: [
                { picId: user.id },
                { members: { some: { userId: user.id } } },
                { quotation: { lead: { owner_id: user.id } } },
                ...(customerIds.length > 0 ? [{ customerId: { in: customerIds } }] : []),
              ],
            },
          },
        ],
      };
    }

    const where = {
      ...this.where(q),
      ...salesScope,
    };
    const [rows, total] = await Promise.all([
      this.prisma.main.invoiceOut.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true } },
          clientPo: {
            select: {
              id: true,
              number: true,
              amount: true,
              ppnMode: true,
              quotationId: true,
              quotation: {
                select: {
                  id: true,
                  number: true,
                  total: true,
                  discount: true,
                  ppn: true,
                  grandTotal: true,
                  lead: { select: { id: true, name: true } },
                },
              },
            },
          },
          parentInvoice: { select: { ppnMode: true } },
          quotation: { select: { total: true, discount: true, ppn: true, grandTotal: true } },
          project: {
            select: {
              id: true,
              name: true,
              quotationId: true,
              quotation: {
                select: {
                  id: true,
                  number: true,
                  lead: { select: { id: true, name: true } },
                },
              },
            },
          },
          payments: { orderBy: { date: "desc" } },
          convertedTo: { select: { id: true, number: true, status: true } },
          proforma: { select: { id: true, number: true } },
        },
        orderBy: orderBy(q.sort, q.dir, ["date", "dueDate", "createdAt"], "dueDate"),
        ...pageSkip(q),
      }),
      this.prisma.main.invoiceOut.count({ where }),
    ]);

    const metaMap = new Map<number, any>(rows.map((r) => [r.id, this.rowToMeta(r)]));

    const fileIdSet = new Set<number>();
    for (const r of rows) {
      if (typeof r.fileId === "number" && r.fileId > 0) fileIdSet.add(r.fileId);
      const m = metaMap.get(r.id) || {};
      const pf = m.paidFileId ?? m.paymentFileId;
      if (typeof pf === "number" && pf > 0) fileIdSet.add(pf);
      for (const p of r.payments ?? []) {
        if (typeof p.fileId === "number" && p.fileId > 0) fileIdSet.add(p.fileId);
      }
    }
    const fileIds = Array.from(fileIdSet);
    const files = fileIds.length
      ? await this.prisma.main.file.findMany({
          where: { id: { in: fileIds } },
          select: { id: true, originalName: true, size: true, mimeType: true },
        })
      : [];
    const fileMap = new Map(files.map((f) => [f.id, f]));

    const viewById = new Map((await this.viewMany(rows)).map((v) => [v.id, v]));
    const items = await Promise.all(
      rows.map(async (r) => {
        const synced = viewById.get(r.id)!;
        const meta = metaMap.get(r.id) || {};
        const effectivePpn = Number(synced.ppn);
        const { ppnMode: effectivePpnMode, tipePpn: effectiveTipePpn } = this.resolvePpnMode(meta.ppnMode, effectivePpn, {
          soPpnMode: r.clientPo?.ppnMode,
          parentPpnMode: (r as any).parentInvoice?.ppnMode,
          quote: (r as any).quotation ?? r.clientPo?.quotation ?? null,
        });
        const qId = meta.quotationId ?? r.clientPo?.quotationId ?? r.project?.quotationId ?? undefined;
        let qNum = meta.quotation ?? r.clientPo?.quotation?.number ?? r.project?.quotation?.number ?? undefined;
        if (!qNum && r.description) {
          const m = r.description.match(/(?:QUO|PNW)[-\w\/]+/i);
          if (m) qNum = m[0];
        }
        const f = r.fileId ? fileMap.get(r.fileId) ?? null : null;
        const paymentWithFile = (r.payments ?? []).find((p) => p.fileId);
        const effectivePaidFileId = paymentWithFile?.fileId ?? meta.paidFileId ?? meta.paymentFileId ?? null;
        const paidFile = effectivePaidFileId ? fileMap.get(Number(effectivePaidFileId)) ?? null : null;
        const enrichedPayments = (r.payments ?? []).map((p) => ({
          ...p,
          file: p.fileId ? fileMap.get(p.fileId) ?? null : null,
        }));
        return {
          ...synced,
          ppn: effectivePpn,
          tipePpn: effectiveTipePpn,
          ppnMode: effectivePpnMode,
          total: Number(synced.total),
          payments: enrichedPayments,
          file: f,
          fileName: f?.originalName ?? null,
          paidFileId: effectivePaidFileId,
          paidFile,
          quotationId: qId,
          quotation: qNum,
          discount: meta.discount,
          pph: Number(meta.pph ?? 0),
          pphMode: meta.pphMode ?? "none",
          tipePph: meta.tipePph ?? "Tanpa PPh",
          items: Array.isArray(meta.items) ? meta.items : undefined,
          stockConflictFlag: Boolean(meta.stockConflictFlag),
          stockConflictMessage: meta.stockConflictMessage ?? null,
          autoSwapLogs: Array.isArray(meta.autoSwapLogs) ? meta.autoSwapLogs : [],
          emergencyPrId: meta.emergencyPrId ?? null,
          emergencyPrNumber: meta.emergencyPrNumber ?? null,
          isProforma: Boolean(r.isProforma),
          convertedTo: (r as any).convertedTo ?? null,
          proforma: (r as any).proforma ?? null,
        };
      }),
    );
    return paginate(items, total, q);
  }

/**
   * Mode PPN invoice. Dulu mode PPN TIDAK tersimpan saat invoice dibuat (field terbuang validasi), sehingga invoice
   * "include PPN" tampil sebagai exclude dan invoice pelunasan yang mewarisinya salah hitung. Urutan sumber:
   * tersimpan di invoice → mode SO → mode invoice induk (DP) → penawaran (grand total = total − diskon berarti harga
   * sudah termasuk PPN) → ada PPN = exclude.
   */
  private resolvePpnMode(
    stored: string | null | undefined,
    ppn: number,
    ctx: {
      soPpnMode?: string | null;
      parentPpnMode?: string | null;
      quote?: { total?: unknown; discount?: unknown; ppn?: unknown; grandTotal?: unknown } | null;
    },
  ): { ppnMode: "exclude" | "include" | "none"; tipePpn: string } {
    return resolveInvoicePpnMode(stored, ppn, ctx);
  }

  /** Bentuk metadata lama (dipakai banyak pemanggil) yang dibaca dari kolom InvoiceOut. */
  private rowToMeta(r: any): any {
    const num = (v: unknown) => (v == null ? undefined : Number(v));
    const str = (v: unknown) => (v == null || v === "" ? undefined : v);
    const meta: Record<string, unknown> = {
      quotationId: str(r.quotationId),
      parentInvoiceId: str(r.parentInvoiceId),
      isContinuation: Boolean(r.isContinuation),
      discount: num(r.discount),
      dpLabel: str(r.dpLabel),
      dpAmount: num(r.dpAmount),
      pph: num(r.pph),
      pphMode: str(r.pphMode),
      tipePph: str(r.tipePph),
      tipePpn: str(r.tipePpn),
      ppnMode: str(r.ppnMode),
      coaAccount: str(r.coaAccount),
      paidFileId: str(r.paidFileId),
      subject: str(r.subject),
      intro: str(r.intro),
      city: str(r.city),
      kopText: str(r.kopText),
      kopLogoUrl: str(r.kopLogoUrl),
      customerAddress: str(r.customerAddress),
      signerName: str(r.signerName),
      signerTitle: str(r.signerTitle),
      notesList: Array.isArray(r.notesList) ? r.notesList : undefined,
      items: Array.isArray(r.items) ? r.items : undefined,
      stockConflictFlag: Boolean(r.stockConflictFlag),
      stockConflictMessage: str(r.stockConflictMessage),
      autoSwapLogs: Array.isArray(r.autoSwapLogs) ? r.autoSwapLogs : undefined,
      emergencyPrId: str(r.emergencyPrId),
      emergencyPrNumber: str(r.emergencyPrNumber),
      latestFileId: str(r.latestFileId),
      latestFileName: str(r.latestFileName),
    };
    for (const k of Object.keys(meta)) if (meta[k] === undefined) delete meta[k];
    return meta;
  }

  /** Kunci metadata -> kolom. Kunci lain (mis. customerName, quotation) sengaja diabaikan: itu turunan relasi. */
  private metaPatchToData(patch: any): Record<string, unknown> {
    const data: Record<string, unknown> = {};
    const intOrNull = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));
    const numOrNull = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
    const strOrNull = (v: unknown) => (v == null || v === "" ? null : String(v));
    const jsonOrNull = (v: unknown) => (v == null ? Prisma.DbNull : (v as Prisma.InputJsonValue));
    const has = (k: string) => patch[k] !== undefined;

    if (has("quotationId")) data.quotationId = intOrNull(patch.quotationId);
    if (has("parentInvoiceId")) data.parentInvoiceId = intOrNull(patch.parentInvoiceId);
    if (has("isContinuation")) data.isContinuation = Boolean(patch.isContinuation);
    if (has("discount")) data.discount = numOrNull(patch.discount);
    if (has("dpAmount")) data.dpAmount = numOrNull(patch.dpAmount);
    if (has("pph")) data.pph = numOrNull(patch.pph);
    for (const k of [
      "dpLabel", "pphMode", "tipePph", "tipePpn", "ppnMode", "coaAccount", "subject", "intro", "city",
      "kopText", "kopLogoUrl", "customerAddress", "signerName", "signerTitle", "stockConflictMessage",
      "emergencyPrNumber", "latestFileName",
    ]) {
      if (has(k)) data[k] = strOrNull(patch[k]);
    }
    if (has("paidFileId")) data.paidFileId = intOrNull(patch.paidFileId);
    else if (has("paymentFileId")) data.paidFileId = intOrNull(patch.paymentFileId);
    if (has("emergencyPrId")) data.emergencyPrId = intOrNull(patch.emergencyPrId);
    if (has("latestFileId")) data.latestFileId = intOrNull(patch.latestFileId);
    if (has("stockConflictFlag")) data.stockConflictFlag = Boolean(patch.stockConflictFlag);
    if (has("items")) data.items = jsonOrNull(patch.items);
    if (has("notesList")) data.notesList = jsonOrNull(patch.notesList);
    if (has("autoSwapLogs")) data.autoSwapLogs = jsonOrNull(patch.autoSwapLogs);
    return data;
  }

  async getMeta(id: number): Promise<any> {
    const row = await this.prisma.main.invoiceOut.findUnique({ where: { id } });
    return row ? this.rowToMeta(row) : null;
  }

  async saveMeta(id: number, patch: any): Promise<any> {
    const data = this.metaPatchToData(patch ?? {});
    // Penawaran harus masih ada (foreign key); bila tidak, jangan gagalkan simpan metadata lain.
    if (typeof data.quotationId === "number") {
      const q = await this.prisma.main.quotation.findUnique({ where: { id: data.quotationId }, select: { id: true } });
      if (!q) delete data.quotationId;
    }
    try {
      const row = Object.keys(data).length
        ? await this.prisma.main.invoiceOut.update({ where: { id }, data: data as never })
        : await this.prisma.main.invoiceOut.findUnique({ where: { id } });
      return row ? this.rowToMeta(row) : {};
    } catch (e) {
      console.warn("Gagal menyimpan metadata invoice #" + id + ":", (e as Error).message);
      return (await this.getMeta(id)) ?? {};
    }
  }

  async get(id: number) {
    await this.ensureTaxDataRepaired();
    const row = await this.prisma.main.invoiceOut.findUnique({
      where: { id },
      include: {
        customer: true,
        clientPo: {
          include: {
            quotation: true,
          },
        },
        project: {
          include: {
            quotation: true,
          },
        },
        payments: { orderBy: { date: "desc" } },
        convertedTo: { select: { id: true, number: true, status: true } },
        proforma: { select: { id: true, number: true } },
        parentInvoice: { select: { ppnMode: true } },
      },
    });
    if (!row) throw new NotFoundException("Invoice tidak ditemukan");

    const meta = (await this.getMeta(id)) || {};
    let relatedQuote = row.clientPo?.quotation || row.project?.quotation;
    if (!relatedQuote && (meta.quotationId || row.description)) {
      try {
        const qId = meta.quotationId ? Number(meta.quotationId) : null;
        if (qId) {
          relatedQuote = await this.prisma.main.quotation.findUnique({ where: { id: qId } });
        } else {
          const match = (row.description || "").match(/(?:QUO|PNW)[-\w\/]+/i);
          if (match) {
            relatedQuote = await this.prisma.main.quotation.findFirst({
              where: { number: { contains: match[0] } },
            });
          }
        }
      } catch {}
    }

    const quoteMeta: any = relatedQuote ? quotationMetaFromRow(relatedQuote) : null;

    const file = row.fileId
      ? await this.prisma.main.file.findUnique({
          where: { id: row.fileId },
          select: { id: true, originalName: true, size: true, mimeType: true },
        })
      : null;

    let quoteFile: any = null;
    if (!file && quoteMeta?.latestFileId) {
      quoteFile = await this.prisma.main.file.findUnique({
        where: { id: Number(quoteMeta.latestFileId) },
        select: { id: true, originalName: true, size: true, mimeType: true },
      }).catch(() => null);
    }

    const effectiveFile = file || quoteFile || null;
    const isPdf =
      effectiveFile?.originalName?.toLowerCase().endsWith(".pdf") ||
      effectiveFile?.mimeType === "application/pdf";
    const effectiveExt = isPdf ? "pdf" : "xlsx";
    const effectiveFileName =
      file?.originalName ??
      quoteMeta?.latestFileName ??
      quoteFile?.originalName ??
      (effectiveFile ? `Invoice-${row.number.replace(/\//g, "-")}.${effectiveExt}` : null);

    const paymentFileIds = Array.from(
      new Set(
        [
          ...(row.payments ?? []).map((p) => p.fileId),
          meta.paidFileId,
          meta.paymentFileId,
        ].filter((fid): fid is number => typeof fid === "number" && fid > 0),
      ),
    );
    const paymentFiles = paymentFileIds.length
      ? await this.prisma.main.file.findMany({
          where: { id: { in: paymentFileIds } },
          select: { id: true, originalName: true, size: true, mimeType: true },
        })
      : [];
    const paymentFileMap = new Map(paymentFiles.map((pf) => [pf.id, pf]));
    const firstPayWithFile = (row.payments ?? []).find((p) => p.fileId);
    const effectivePaidFileId = firstPayWithFile?.fileId ?? meta.paidFileId ?? meta.paymentFileId ?? null;
    const paidFile = effectivePaidFileId ? paymentFileMap.get(Number(effectivePaidFileId)) ?? null : null;
    const enrichedPayments = (row.payments ?? []).map((p) => ({
      ...p,
      file: p.fileId ? paymentFileMap.get(p.fileId) ?? null : null,
    }));

    const synced = (await this.viewMany([row]))[0]!;
    const effectivePpn = Number(synced.ppn);
    const { ppnMode: effectivePpnMode, tipePpn: effectiveTipePpn } = this.resolvePpnMode(meta.ppnMode, effectivePpn, {
      soPpnMode: row.clientPo?.ppnMode,
      parentPpnMode: (row as any).parentInvoice?.ppnMode,
      quote: relatedQuote ?? null,
    });

    return {
      ...synced,
      ppn: effectivePpn,
      tipePpn: effectiveTipePpn,
      ppnMode: effectivePpnMode,
      total: Number(synced.total),
      payments: enrichedPayments,
      file,
      paidFileId: effectivePaidFileId,
      paidFile,
      pph: Number(meta.pph ?? 0),
      pphMode: meta.pphMode ?? "none",
      tipePph: meta.tipePph ?? "Tanpa PPh",
      items: meta.items ?? (meta.isContinuation ? [] : (quoteMeta?.items ?? [])),
      isProforma: Boolean(row.isProforma),
      convertedTo: (row as any).convertedTo ?? null,
      proforma: (row as any).proforma ?? null,
      isContinuation: Boolean(meta.isContinuation),
      parentInvoiceId: meta.parentInvoiceId ?? null,
      // Diskon penawaran hanya berlaku bila invoice memakai item penawaran (harga kotor). Item SO sudah harga net.
      discount: Number(meta.discount ?? (meta.items == null && !meta.isContinuation ? relatedQuote?.discount ?? 0 : 0)),
      quotationId: meta.quotationId ?? relatedQuote?.id ?? undefined,
      quotation: meta.quotation ?? relatedQuote?.number ?? (row.description ? row.description.match(/(?:QUO|PNW)[-\w\/]+/i)?.[0] : undefined),
      subject: meta.subject ?? quoteMeta?.subject ?? "INVOICE PENAGIHAN",
      intro: meta.intro ?? quoteMeta?.intro ?? "Bersama surat ini kami sampaikan invoice penagihan untuk pekerjaan berikut :",
      notesList: meta.notesList ?? meta.notes ?? [
        "Pembayaran dapat di Transfer ke:",
        "Bank : Bank Mandiri",
        "No. Rek : 1670011359410",
        "Nama : Ghina Multi Prima",
        "Alamat : Jl. Bintara Jaya VIII RT.008/RW.009",
        "Bekasi Barat Bintara Jaya Bekasi",
      ],
      dpLabel: meta.dpLabel ?? undefined,
      dpAmount: meta.dpAmount ?? undefined,
      city: meta.city ?? quoteMeta?.city ?? "Bekasi",
      kopText: meta.kopText ?? quoteMeta?.kopText ?? "",
      kopLogoUrl: meta.kopLogoUrl ?? quoteMeta?.kopLogoUrl ?? "",
      customerAddress: meta.customerAddress ?? quoteMeta?.customerAddress ?? row.customer?.address ?? "Di Tempat",
      signerName: meta.signerName ?? "Finance",
      signerTitle: meta.signerTitle ?? "Finance & Accounting",
      fileName: effectiveFileName,
      fileUploaded: !!(row.fileId || quoteMeta?.latestFileId),
      stockConflictFlag: Boolean(meta.stockConflictFlag),
      stockConflictMessage: meta.stockConflictMessage ?? null,
      autoSwapLogs: Array.isArray(meta.autoSwapLogs) ? meta.autoSwapLogs : [],
      emergencyPrId: meta.emergencyPrId ?? null,
      emergencyPrNumber: meta.emergencyPrNumber ?? null,
    };
  }

  private normalizeInvoiceItems(rawItems: any[]): any[] {
    return normalizeInvoiceItems(rawItems);
  }

  private async resolveRelatedQuotationAndMeta(params: {
    quotationId?: number | null;
    quotationNumber?: string | null;
    clientPoId?: number | null;
    projectId?: number | null;
    description?: string | null;
  }): Promise<{ quotationId?: number; quotationNumber?: string; quoteMeta?: any }> {
    let qId = params.quotationId ? Number(params.quotationId) : undefined;
    let qNum = params.quotationNumber || undefined;

    if (!qId && params.clientPoId) {
      const po = await this.prisma.main.clientPO.findUnique({
        where: { id: params.clientPoId },
        include: { quotation: true },
      });
      if (po?.quotationId) qId = po.quotationId;
      if (po?.quotation?.number) qNum = po.quotation.number;
    }
    if (!qId && params.projectId) {
      const proj = await this.prisma.main.project.findUnique({
        where: { id: params.projectId },
        include: { quotation: true },
      });
      if (proj?.quotationId) qId = proj.quotationId;
      if (proj?.quotation?.number) qNum = proj.quotation.number;
    }
    if (!qId && (qNum || params.description)) {
      const candidateNum = qNum || params.description?.match(/(?:QUO|PNW)[-\w\/]+/i)?.[0];
      if (candidateNum) {
        const qRow = await this.prisma.main.quotation.findFirst({
          where: { number: { contains: candidateNum } },
        });
        if (qRow) {
          qId = qRow.id;
          qNum = qRow.number;
        }
      }
    } else if (qId && !qNum) {
      const qRow = await this.prisma.main.quotation.findUnique({ where: { id: qId } });
      if (qRow) qNum = qRow.number;
    }

    let quoteMeta: any = null;
    if (qId) {
      const qRow = await this.prisma.main.quotation.findUnique({ where: { id: qId } });
      if (qRow) quoteMeta = quotationMetaFromRow(qRow);
    }

    return { quotationId: qId, quotationNumber: qNum, quoteMeta };
  }

  private assertFinanceOrAdmin(user: RequestUser, message = "Hanya tim Finance yang dapat melakukan tindakan ini") {
    if ((user.role || "").toLowerCase() === "sales") {
      throw new ForbiddenException(message);
    }
  }

  /** `opts.proformaId`: invoice resmi hasil konversi proforma; uang muka proforma langsung dipotongkan (dpApplied + paidAmount). */
  async create(dto: InvoiceOutDto, user: RequestUser, opts: { proformaId?: number } = {}) {
    let number = dto.number?.trim();
    if (number) {
      const dup = await this.prisma.main.invoiceOut.findFirst({ where: { number } });
      if (dup) {
        const isAutoPattern = /^(?:INV|PI)\/\d{4}\/\d{2}\/\d+(\/\d+)?$/i.test(number);
        if (isAutoPattern) {
          number = await this.docnum.next(dto.isProforma ? "proforma" : "invoiceOut", dto.date ? new Date(dto.date) : new Date());
        } else {
          throw new BadRequestException(`Nomor ${number} sudah dipakai`);
        }
      }
    } else {
      number = await this.docnum.next(dto.isProforma ? "proforma" : "invoiceOut", dto.date ? new Date(dto.date) : new Date());
    }
    const isProforma = Boolean(dto.isProforma);

    const customer = dto.customerId
      ? await this.prisma.main.customer.findUnique({ where: { id: dto.customerId } })
      : null;
    if (dto.customerId && !customer) throw new NotFoundException("Customer tidak ditemukan");

    const amount = dto.amount ?? 0;
    const ppn = dto.ppn ?? 0;
    const total = dto.total ?? amount + ppn;
    const date = dto.date ? new Date(dto.date) : new Date();
    const dueDate = dto.dueDate ? new Date(dto.dueDate) : new Date(Date.now() + 30 * 86400000);

    const desc = dto.description?.trim();
    const creatorTag = `[by:${user.id}]`;
    const leadTag = dto.leadId ? `[lead:${dto.leadId}]` : "";
    let description = desc ? (desc.includes(creatorTag) ? desc : `${desc} ${creatorTag}`) : creatorTag;
    if (leadTag && !description.includes(leadTag)) {
      description = `${description} ${leadTag}`;
    }

    let projectId = dto.projectId;
    if (!projectId && dto.parentInvoiceId) {
      const parentInv = await this.prisma.main.invoiceOut.findUnique({
        where: { id: dto.parentInvoiceId },
        select: { projectId: true },
      });
      if (parentInv?.projectId) projectId = parentInv.projectId;
    }
    if (!projectId && dto.quotationId) {
      const proj = await this.prisma.main.project.findFirst({
        where: { quotationId: dto.quotationId },
        select: { id: true },
      });
      if (proj?.id) projectId = proj.id;
    }

    const isContinuation =
      Boolean(dto.isContinuation) ||
      Boolean(dto.parentInvoiceId) ||
      dto.items?.some((it: any) => it.isContinuation);

    // Uang masuk HANYA dicatat lewat addPayment (baris Payment + jurnal kas). Invoice yang dibuat dengan
    // status Lunas/Sebagian diterbitkan sebagai SENT; pembayarannya dicatat terpisah oleh pemanggil.
    let initialStatus = dto.status ?? "DRAFT";
    if (["PAID", "PARTIAL", "OVERDUE"].includes(initialStatus)) initialStatus = "SENT";
    // Proforma tidak pernah "lunas": pembayaran dicatat di invoice resmi hasil konversinya.
    if (isProforma && initialStatus !== "DRAFT") initialStatus = "SENT";

    const advanceApplied = opts.proformaId
      ? Math.min((await this.proformaAdvanceOf(opts.proformaId)).gross, total)
      : 0;

    const templateSnapshot =
      initialStatus !== "DRAFT" && this.docTemplates
        ? ((await this.docTemplates.buildSnapshot("INVOICE").catch(() => null)) as never)
        : undefined;

    const row = await this.prisma.main.invoiceOut.create({
      data: {
        number,
        clientPoId: dto.clientPoId,
        projectId,
        customerId: customer?.id ?? null,
        description,
        type: dto.type ?? "TERMIN",
        amount,
        ppn,
        total,
        paidAmount: advanceApplied,
        dpApplied: advanceApplied,
        ...(opts.proformaId ? { proformaId: opts.proformaId } : {}),
        date,
        dueDate,
        status: initialStatus as never,
        fileId: dto.fileId,
        isProforma,
        ...(templateSnapshot ? { templateSnapshot } : {}),
      },
      include: { customer: true, clientPo: { select: { id: true, number: true, amount: true } } },
    });
    if (dto.fileId) {
      await this.prisma.main.file.update({
        where: { id: dto.fileId },
        data: { refType: "invoiceOut", refId: String(row.id) },
      }).catch(() => {});
    }

    const relatedInfo = await this.resolveRelatedQuotationAndMeta({
      quotationId: dto.quotationId,
      quotationNumber: dto.quotation,
      clientPoId: dto.clientPoId,
      projectId: dto.projectId,
      description,
    });

    // Jika dto.items tidak dikirim atau hanya berisi teks referensi penawaran, tarik daftar barang & SN asli dari Penawaran
    // PENTING: Invoice lanjutan/termin/pelunasan TIDAK boleh menarik ulang barang & SN fisik dari Penawaran
    let resolvedItems = this.normalizeInvoiceItems(dto.items ?? []);
    const quoteItems = this.normalizeInvoiceItems(relatedInfo.quoteMeta?.items ?? []);
    const isJustQuotationReference =
      resolvedItems.length === 1 &&
      quoteItems.length > 0 &&
      !resolvedItems[0].productId &&
      (!resolvedItems[0].serialNumbers || resolvedItems[0].serialNumbers.length === 0) &&
      /(?:penawaran|quo|pnw)/i.test(resolvedItems[0].item);

    if (!isContinuation && (resolvedItems.length === 0 || isJustQuotationReference) && quoteItems.length > 0) {
      resolvedItems = quoteItems;
    }

    const effectiveQuotationId = dto.quotationId ?? relatedInfo.quotationId;
    const effectiveQuotationNum = dto.quotation ?? relatedInfo.quotationNumber;

    if (
      resolvedItems.length > 0 ||
      dto.items !== undefined ||
      isContinuation ||
      dto.parentInvoiceId !== undefined ||
      dto.discount !== undefined ||
      effectiveQuotationId !== undefined ||
      effectiveQuotationNum !== undefined ||
      dto.subject !== undefined ||
      dto.intro !== undefined ||
      dto.notesList !== undefined ||
      dto.city !== undefined ||
      dto.kopText !== undefined ||
      dto.kopLogoUrl !== undefined ||
      dto.customerAddress !== undefined ||
      dto.signerName !== undefined ||
      dto.signerTitle !== undefined ||
      dto.dpLabel !== undefined ||
      dto.dpAmount !== undefined ||
      dto.pph !== undefined ||
      dto.pphMode !== undefined ||
      dto.tipePph !== undefined ||
      dto.ppnMode !== undefined ||
      dto.tipePpn !== undefined ||
      dto.paidFileId !== undefined ||
      dto.paymentFileId !== undefined
    ) {
      const pfId = dto.paidFileId ?? dto.paymentFileId;
      await this.saveMeta(row.id, {
        ...(dto.customer ? { customerName: dto.customer } : {}),
        ...(resolvedItems.length > 0 || dto.items !== undefined ? { items: resolvedItems } : {}),
        ...(isContinuation ? { isContinuation: true } : {}),
        ...(dto.parentInvoiceId ? { parentInvoiceId: dto.parentInvoiceId } : {}),
        // Diskon tidak diwarisi otomatis dari penawaran: item SO sudah harga net (diskon dobel).
        ...(dto.discount !== undefined ? { discount: dto.discount } : {}),
        ...(effectiveQuotationId !== undefined ? { quotationId: effectiveQuotationId } : {}),
        ...(effectiveQuotationNum !== undefined ? { quotation: effectiveQuotationNum } : {}),
        ...(dto.subject !== undefined ? { subject: dto.subject } : {}),
        ...(dto.intro !== undefined ? { intro: dto.intro } : {}),
        ...(dto.notesList !== undefined ? { notesList: dto.notesList } : {}),
        ...(dto.city !== undefined ? { city: dto.city } : {}),
        ...(dto.kopText !== undefined ? { kopText: dto.kopText } : {}),
        ...(dto.kopLogoUrl !== undefined ? { kopLogoUrl: dto.kopLogoUrl } : {}),
        ...(dto.customerAddress !== undefined ? { customerAddress: dto.customerAddress } : {}),
        ...(dto.signerName !== undefined ? { signerName: dto.signerName } : {}),
        ...(dto.signerTitle !== undefined ? { signerTitle: dto.signerTitle } : {}),
        ...(dto.dpLabel !== undefined ? { dpLabel: dto.dpLabel } : {}),
        ...(dto.dpAmount !== undefined ? { dpAmount: dto.dpAmount } : {}),
        ...(dto.pph !== undefined ? { pph: dto.pph } : {}),
        ...(dto.pphMode !== undefined ? { pphMode: dto.pphMode } : {}),
        ...(dto.tipePph !== undefined ? { tipePph: dto.tipePph } : {}),
        ...(dto.ppnMode !== undefined ? { ppnMode: dto.ppnMode } : {}),
        ...(dto.tipePpn !== undefined ? { tipePpn: dto.tipePpn } : {}),
        ...(pfId !== undefined ? { paidFileId: pfId } : {}),
      });
    }

    // Reserve SN untuk invoice ini & cek apakah ada SN yang sudah terkunci oleh Invoice Lunas lain
    // PENTING: Invoice lanjutan/termin/pelunasan TIDAK boleh mereserve atau mengambil SN baru!
    if (!isContinuation && !isProforma && resolvedItems.length > 0) {
      await this.checkAndSwapAgainstAlreadyPaidInvoices(row, resolvedItems, user).catch(() => {});
      const latestMeta = (await this.getMeta(row.id)) || {};
      const finalItems = Array.isArray(latestMeta.items) ? latestMeta.items : resolvedItems;
      await this.reservations
        .syncDocumentReservations({
          invoiceId: row.id,
          quotationId: effectiveQuotationId ?? null,
          projectId: row.projectId ?? null,
          noteLabel: `Invoice ${row.number}`,
          userId: user.id,
          markSerialReserved: true,
          items: finalItems,
        })
        .catch(() => {});
    }

    await this.audit.log({
      actor: user,
      action: "BUAT_INVOICE_KELUAR",
      entityType: "invoice-out",
      entityId: row.id,
      detail: `${number} total Rp${total}${customer ? ` — ${customer.name}` : dto.customer ? ` — ${dto.customer}` : " — Pelanggan Langsung (Walk-in)"}`,
    });
    await this.syncProjectPayment(row.projectId);
    const synced = await this.sync(row);

    // Posting Akuntansi E1 / E2 jika invoice terbit
    await this.postInvoiceJournalIfEligible(row.id, user.id);
    if (synced.status === "PAID") {
      await this.syncRelatedInvoicesOnPaid(synced, user);
    }
    await this.notifications
      .notify({
        roles: ["FINANCE", "BOS", "SALES"],
        kind: "APPROVAL",
        title: isProforma ? "Proforma Invoice Baru" : "Invoice Penjualan Baru",
        text: `${isProforma ? "Proforma invoice" : "Invoice"} ${number} dibuat${customer ? ` untuk ${customer.name}` : dto.customer ? ` untuk ${dto.customer}` : ""} senilai Rp${Number(total).toLocaleString("id-ID")}`,
        href: `/invoices/${row.id}`,
      })
      .catch(() => {});
    this.notifications.dataChange("invoices", "create", row.id);
    const finalMeta = (await this.getMeta(row.id)) || {};
    return {
      ...synced,
      quotationId: effectiveQuotationId,
      quotation: effectiveQuotationNum,
      discount: finalMeta.discount ?? dto.discount,
      items: finalMeta.items ?? resolvedItems,
      stockConflictFlag: Boolean(finalMeta.stockConflictFlag),
      stockConflictMessage: finalMeta.stockConflictMessage ?? null,
      autoSwapLogs: finalMeta.autoSwapLogs ?? [],
      emergencyPrId: finalMeta.emergencyPrId ?? null,
      emergencyPrNumber: finalMeta.emergencyPrNumber ?? null,
    };
  }

  async update(id: number, dto: InvoiceOutDto, user: RequestUser) {
    const row = await this.prisma.main.invoiceOut.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Invoice tidak ditemukan");

    const amount = dto.amount ?? Number(row.amount);
    const ppn = dto.ppn ?? Number(row.ppn);
    const total = dto.total ?? (dto.amount !== undefined || dto.ppn !== undefined ? amount + ppn : Number(row.total));
    const paid = Number(row.paidAmount);

    // paidAmount TIDAK bisa diubah lewat edit: hanya lewat pencatatan / void pembayaran.
    if (row.status === "BATAL" && dto.status !== undefined && dto.status !== "BATAL") {
      throw new BadRequestException("Invoice batal tidak bisa diubah. Buat invoice baru.");
    }
    if (paid > 0 && total < paid) {
      throw new BadRequestException(
        `Total invoice (Rp${total.toLocaleString("id-ID")}) tidak boleh lebih kecil dari yang sudah dibayar (Rp${paid.toLocaleString("id-ID")}). Void pembayaran terlebih dahulu.`,
      );
    }
    const requestedStatus = dto.status && dto.status !== row.status ? dto.status : undefined;
    const advance = row.proformaId ? Number(row.dpApplied || 0) : 0;
    if (requestedStatus) {
      this.assertManualStatus(requestedStatus, { paid: requestedStatus === "BATAL" ? paid - advance : paid, total });
    }

    const financialChange =
      Number(row.total) !== Number(total) ||
      Number(row.amount) !== Number(amount) ||
      Number(row.ppn) !== Number(ppn) ||
      (dto.type !== undefined && dto.type !== row.type) ||
      (dto.date !== undefined && new Date(dto.date).getTime() !== new Date(row.date).getTime());
    if (financialChange) await this.assertJournalEditable(id);
    const reversesJournal = requestedStatus === "BATAL" || (requestedStatus === "DRAFT" && row.status !== "DRAFT");
    if (reversesJournal) {
      // Balik jurnal penerbitan DULU; bila gagal (periode tutup) perubahan status tidak tersimpan.
      await this.postingService.reverseAllForSource(
        "InvoiceOut",
        id,
        requestedStatus === "BATAL" ? "Invoice dibatalkan" : "Invoice dikembalikan ke draft",
        user.id,
      );
    }

    const updated = await this.prisma.main.invoiceOut.update({
      where: { id },
      data: {
        ...(dto.number ? { number: dto.number } : {}),
        clientPoId: dto.clientPoId !== undefined ? dto.clientPoId : row.clientPoId,
        projectId: dto.projectId !== undefined ? dto.projectId : row.projectId,
        customerId: dto.customerId !== undefined ? dto.customerId : row.customerId,
        description: dto.description !== undefined ? dto.description : row.description,
        type: dto.type ?? row.type,
        amount,
        ppn,
        total,
        date: dto.date ? new Date(dto.date) : row.date,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : row.dueDate,
        ...(requestedStatus && ["DRAFT", "SENT", "BATAL"].includes(requestedStatus) ? { status: requestedStatus as never } : {}),
        ...(requestedStatus === "BATAL" && advance > 0
          ? { proformaId: null, dpApplied: 0, paidAmount: { decrement: advance } }
          : {}),
        fileId: dto.fileId !== undefined ? dto.fileId : row.fileId,
      },
      include: { customer: true, clientPo: { select: { id: true, number: true, amount: true } } },
    });
    if (dto.fileId) {
      await this.prisma.main.file.update({
        where: { id: dto.fileId },
        data: { refType: "invoiceOut", refId: String(id) },
      }).catch(() => {});
    }

    const normalizedItems = dto.items !== undefined ? this.normalizeInvoiceItems(dto.items) : undefined;
    const allConflictsResolved =
      normalizedItems !== undefined &&
      normalizedItems.every((it) => !it.outOfStockAutoSwap && (!it.hasSerial || (it.serialNumbers?.length ?? 0) >= (it.qty || 1)));

    const pfId = dto.paidFileId !== undefined ? dto.paidFileId : dto.paymentFileId;
    if (pfId) {
      await this.prisma.main.file.update({
        where: { id: pfId },
        data: { refType: "payment", refId: String(id) },
      }).catch(() => {});
      await this.prisma.main.payment.updateMany({
        where: { invoiceOutId: id },
        data: { fileId: pfId },
      }).catch(() => {});
    }

    if (
      normalizedItems !== undefined ||
      dto.discount !== undefined ||
      dto.quotationId !== undefined ||
      dto.subject !== undefined ||
      dto.intro !== undefined ||
      dto.notesList !== undefined ||
      dto.city !== undefined ||
      dto.kopText !== undefined ||
      dto.kopLogoUrl !== undefined ||
      dto.customerAddress !== undefined ||
      dto.signerName !== undefined ||
      dto.signerTitle !== undefined ||
      dto.dpLabel !== undefined ||
      dto.dpAmount !== undefined ||
      dto.pph !== undefined ||
      dto.pphMode !== undefined ||
      dto.tipePph !== undefined ||
      dto.ppnMode !== undefined ||
      dto.tipePpn !== undefined ||
      pfId !== undefined
    ) {
      await this.saveMeta(id, {
        ...(normalizedItems !== undefined ? { items: normalizedItems } : {}),
        ...(allConflictsResolved ? { stockConflictFlag: false, stockConflictMessage: null } : {}),
        ...(dto.discount !== undefined ? { discount: dto.discount } : {}),
        ...(dto.quotationId !== undefined ? { quotationId: dto.quotationId } : {}),
        ...(dto.subject !== undefined ? { subject: dto.subject } : {}),
        ...(dto.intro !== undefined ? { intro: dto.intro } : {}),
        ...(dto.notesList !== undefined ? { notesList: dto.notesList } : {}),
        ...(dto.city !== undefined ? { city: dto.city } : {}),
        ...(dto.kopText !== undefined ? { kopText: dto.kopText } : {}),
        ...(dto.kopLogoUrl !== undefined ? { kopLogoUrl: dto.kopLogoUrl } : {}),
        ...(dto.customerAddress !== undefined ? { customerAddress: dto.customerAddress } : {}),
        ...(dto.signerName !== undefined ? { signerName: dto.signerName } : {}),
        ...(dto.signerTitle !== undefined ? { signerTitle: dto.signerTitle } : {}),
        ...(dto.dpLabel !== undefined ? { dpLabel: dto.dpLabel } : {}),
        ...(dto.dpAmount !== undefined ? { dpAmount: dto.dpAmount } : {}),
        ...(dto.pph !== undefined ? { pph: dto.pph } : {}),
        ...(dto.pphMode !== undefined ? { pphMode: dto.pphMode } : {}),
        ...(dto.tipePph !== undefined ? { tipePph: dto.tipePph } : {}),
        ...(dto.ppnMode !== undefined ? { ppnMode: dto.ppnMode } : {}),
        ...(dto.tipePpn !== undefined ? { tipePpn: dto.tipePpn } : {}),
        ...(pfId !== undefined ? { paidFileId: pfId } : {}),
      });
    }

    const meta = (await this.getMeta(id)) || {};
    const isContinuation = Boolean(dto.isContinuation ?? meta.isContinuation ?? meta.parentInvoiceId);
    if (dto.status === "BATAL") {
      await this.reservations.releaseForDocument({ invoiceId: id }).catch(() => {});
    } else if (!isContinuation && normalizedItems !== undefined) {
      await this.reservations
        .syncDocumentReservations({
          invoiceId: id,
          quotationId: dto.quotationId ?? null,
          projectId: updated.projectId ?? null,
          noteLabel: `Invoice ${updated.number}`,
          userId: user.id,
          markSerialReserved: true,
          items: normalizedItems,
        })
        .catch(() => {});
    }

    await this.audit.log({
      actor: user,
      action: "UBAH_INVOICE_KELUAR",
      entityType: "invoice-out",
      entityId: id,
      detail: `${updated.number} → ${dto.status ?? updated.status}`,
    });
    await this.syncProjectPayment(updated.projectId);
    if (row.projectId && row.projectId !== updated.projectId) {
      await this.syncProjectPayment(row.projectId);
    }
    if (!reversesJournal && requestedStatus !== "DRAFT") {
      await this.postInvoiceJournalIfEligible(id, user.id);
    }
    await this.sync(await this.prisma.main.invoiceOut.findUniqueOrThrow({ where: { id } }));
    return this.get(id);
  }

  /**
   * Aturan ubah status manual. PAID/PARTIAL/OVERDUE adalah status turunan dari pembayaran,
   * jadi tidak bisa "dipaksa" tanpa uang yang tercatat.
   */
  /**
   * Baris "POTONGAN PPh" di PDF/Excel hanya untuk invoice yang PPh-nya dipotong saat invoice terbit
   * (total = DPP + PPN − PPh). Bila PPh dipotong customer saat bayar, dokumen menagih penuh DPP + PPN.
   */
  /** Judul dokumen: proforma selalu berjudul PROFORMA INVOICE agar tidak tertukar dengan tagihan resmi. */
  private exportSubject(row: { isProforma?: boolean }, subject?: string | null): string {
    return exportInvoiceSubject(row, subject);
  }

  private exportPphFields(row: { amount: unknown; ppn: unknown; total: unknown; pph?: unknown; tipePph?: string | null }) {
    return exportInvoicePphFields(row);
  }

  private assertManualStatus(status: string, s: { paid: number; total: number }) {
    assertManualInvoiceStatus(status, s);
  }

  /** Tolak perubahan nilai bila jurnal penerbitannya berada di periode yang sudah ditutup. */
  private async assertJournalEditable(invoiceId: number) {
    const closed = await (this.prisma.main as any).journalEntry.findFirst({
      where: { sourceType: "InvoiceOut", sourceId: invoiceId, status: "POSTED", period: { status: "CLOSED" } },
      select: { number: true },
    });
    if (closed) {
      throw new BadRequestException(
        `Nilai invoice tidak bisa diubah: jurnal ${closed.number} sudah masuk periode pembukuan yang ditutup.`,
      );
    }
  }

  private async findSiblingInvoices(row: InvoiceOut): Promise<InvoiceOut[]> {
    const meta = (await this.getMeta(row.id)) || {};
    let qId = meta.quotationId ? Number(meta.quotationId) : null;
    if (!qId && row.clientPoId) {
      const po = await this.prisma.main.clientPO.findUnique({
        where: { id: row.clientPoId },
        select: { quotationId: true },
      });
      if (po?.quotationId) qId = po.quotationId;
    }
    if (!qId && row.projectId) {
      const proj = await this.prisma.main.project.findUnique({
        where: { id: row.projectId },
        select: { quotationId: true },
      });
      if (proj?.quotationId) qId = proj.quotationId;
    }

    const match = row.number.match(/^(INV\/\d{4}\/\d{2}\/\d+)(?:\/\d+)?$/i);
    const basePrefix = match ? match[1] : null;

    const whereOr: any[] = [];
    if (row.projectId) whereOr.push({ projectId: row.projectId });
    if (row.clientPoId) whereOr.push({ clientPoId: row.clientPoId });
    if (basePrefix) whereOr.push({ number: { startsWith: basePrefix } });

    if (whereOr.length === 0 && !qId) return [];

    const candidates = await this.prisma.main.invoiceOut.findMany({
      where: {
        id: { not: row.id },
        status: { not: "BATAL" },
        ...(whereOr.length > 0 ? { OR: whereOr } : {}),
      },
    });

    if (qId) {
      const candidateIds = candidates.map((c) => c.id);
      const sameQuotation = await this.prisma.main.invoiceOut.findMany({
        where: {
          quotationId: Number(qId),
          id: { notIn: [row.id, ...candidateIds] },
          status: { not: "BATAL" },
        },
      });
      candidates.push(...sameQuotation);
    }

    return candidates;
  }

  private async assertStockAvailabilityForInvoice(invoice: InvoiceOut) {
    if (this.entitlements && !this.entitlements.isEnabled("supply_chain")) return;
    const meta = (await this.getMeta(invoice.id)) || {};
    if (meta.isContinuation) return;
    let items: any[] = Array.isArray(meta.items) ? meta.items : [];
    if (!items.length) {
      const related = await this.resolveRelatedQuotationAndMeta({
        quotationId: meta.quotationId,
        quotationNumber: meta.quotation,
        clientPoId: invoice.clientPoId,
        projectId: invoice.projectId,
        description: invoice.description,
      });
      if (Array.isArray(related.quoteMeta?.items) && related.quoteMeta.items.length > 0) {
        items = related.quoteMeta.items;
      }
    }
    if (!items.length) return;

    for (const it of items) {
      const prodId = Number(it.productId);
      if (!prodId || Number.isNaN(prodId)) continue;
      const needed = Number(it.qty || 1);

      // Jika barang untuk SO/Invoice/Proyek ini sudah dikirim lewat Surat Jalan (DIKIRIM/DITERIMA),
      // stok fisik gudang memang sudah berkurang karena pengiriman — kurangi kebutuhan dari porsi yang sudah dikirim.
      let shippedForOrder = 0;
      const dnOr: any[] = [{ invoiceId: invoice.id }];
      if (invoice.clientPoId) dnOr.push({ clientPoId: invoice.clientPoId });
      if (invoice.projectId) dnOr.push({ locations: { some: { projectId: invoice.projectId } } });
      if (this.prisma.main.deliveryNoteItem?.aggregate) {
        const shippedAgg = await this.prisma.main.deliveryNoteItem
          .aggregate({
            where: {
              productId: prodId,
              deliveryNote: {
                status: { in: ["DIKIRIM", "DITERIMA"] },
                OR: dnOr,
              },
            },
            _sum: { qty: true },
          })
          .catch(() => ({ _sum: { qty: 0 } }));
        shippedForOrder = shippedAgg._sum.qty ?? 0;
      }
      const remainingNeeded = Math.max(0, needed - shippedForOrder);
      if (remainingNeeded <= 0) continue;

      const balanceAgg = await this.prisma.main.stockBalance.aggregate({
        where: { productId: prodId },
        _sum: { qty: true },
      });
      const physicalStock = balanceAgg._sum.qty ?? 0;

      // Lepaskan reservasi usang yang unitnya sudah tidak di gudang (misal sudah DIKIRIM atau TERPASANG)
      await this.prisma.main.stockReservation.updateMany({
        where: {
          productId: prodId,
          releasedAt: null,
          serialUnit: {
            OR: [
              { status: { in: ["DIKIRIM", "TERPASANG", "RUSAK", "RETUR"] } },
              { warehouseId: null },
            ],
          },
        },
        data: { releasedAt: new Date() },
      }).catch(() => {});

      const reservedAgg = await this.prisma.main.stockReservation.aggregate({
        where: {
          productId: prodId,
          releasedAt: null,
          invoice: { status: "PAID", id: { not: invoice.id } },
          ...(invoice.projectId ? { NOT: { projectId: invoice.projectId } } : {}),
          OR: [
            { serialUnitId: null },
            {
              serialUnit: {
                status: { in: ["DI_GUDANG", "RESERVED"] },
                warehouseId: { not: null },
              },
            },
          ],
        },
        _sum: { qty: true },
      });
      const reservedStock = reservedAgg._sum.qty ?? 0;
      const available = physicalStock - reservedStock;

      if (available < remainingNeeded) {
        const prod = await this.prisma.main.product.findUnique({
          where: { id: prodId },
          select: { name: true, unit: true },
        });
        const prodName = prod?.name || it.item || it.name || "Barang";
        const unit = prod?.unit || "unit";
        throw new BadRequestException(
          `Stok gudang tidak mencukupi untuk "${prodName}" (Sisa stok tersedia: ${Math.max(0, available)} ${unit}, Dibutuhkan: ${remainingNeeded} ${unit}). Stok fisik telah dialokasikan ke dokumen/invoice lain yang lunas lebih dulu. Harap buat PR/pengadaan stok terlebih dahulu sebelum menyelesaikan pembayaran invoice ini.`
        );
      }
    }
  }

  /**
   * Dipanggil setelah sebuah invoice LUNAS: kunci SN & auto-swap FIFO pada dokumen lain yang belum dibayar.
   *
   * Catatan: versi lama juga "melunasi otomatis" invoice DP/Termin sebelumnya dengan membuat baris Payment
   * palsu ("Auto-settle via pelunasan"). Itu salah: tagihan bertahap masing-masing hanya menagih porsinya sendiri,
   * dan baris palsu itu kemudian dijurnal sebagai kas masuk -> kas & pendapatan tercatat ganda. Sudah dihapus.
   */
  private async syncRelatedInvoicesOnPaid(invoice: InvoiceOut, user: RequestUser) {
    await this.lockAndAutoSwapOnPaid(invoice, user).catch(() => {});
  }

  /** Status turunan setelah paidAmount berubah. */
  private statusAfterPayment(row: { status: string; total: unknown; paidAmount: unknown; dueDate: Date }): StatusFilter {
    return statusAfterInvoicePayment(row);
  }

  /**
   * Catat pembayaran invoice keluar.
   * - Satu-satunya jalur uang masuk: baris Payment + jurnal kas (E3) dibuat dalam SATU transaksi.
   * - Pengaman bayar ganda: paidAmount dinaikkan secara atomik dengan syarat sisa tagihan masih cukup,
   *   sehingga dua klik / dua perangkat bersamaan tidak bisa melebihi total invoice.
   * - `pph23Amount` (opsional): PPh yang dipotong customer saat bayar; ikut mengurangi sisa piutang.
   */
  async addPayment(id: number, dto: PaymentDto, user: RequestUser, opts: { skipStockCheck?: boolean } = {}) {
    this.assertFinanceOrAdmin(user, "Hanya tim Finance yang dapat mencatat pembayaran invoice");
    const row = await this.prisma.main.invoiceOut.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Invoice tidak ditemukan");
    if (row.status === "BATAL") throw new BadRequestException("Invoice dibatalkan");
    if (row.isProforma) return this.addProformaAdvance(row, dto, user);

    const total = Number(row.total);
    if (!(total > 0)) throw new BadRequestException("Invoice bernilai Rp0 tidak memerlukan pembayaran");

    let cash = Math.round(Number(dto.amount) * 100) / 100;
    const pph23 = Math.max(0, Math.round(Number(dto.pph23Amount || 0) * 100) / 100);
    if (!(cash > 0)) throw new BadRequestException("Nominal pembayaran harus lebih dari 0");
    if (pph23 > 0) {
      // Invoice lama yang totalnya sudah dikurangi PPh: PPh sudah diakui saat invoice terbit -> jangan dicatat dua kali.
      const alreadyNet = withheldTax({
        dpp: Number(row.amount),
        ppn: Number(row.ppn || 0),
        total: Number(row.total),
        pph: Number((row as any).pph || 0),
      });
      if (alreadyNet > 0) {
        throw new BadRequestException(
          `Total invoice ${row.number} sudah dikurangi PPh (Rp${alreadyNet.toLocaleString("id-ID")}). Isi PPh dipotong = 0; cukup catat uang yang diterima.`,
        );
      }
    }
    let settle = cash + pph23;

    const paidBefore = Number(row.paidAmount);
    const remaining = Math.max(0, Math.round((total - paidBefore) * 100) / 100);
    if (remaining <= 0) {
      throw new BadRequestException(
        `Invoice ${row.number} sudah lunas (dibayar Rp${paidBefore.toLocaleString("id-ID")}). Pembayaran tidak dicatat agar tidak dobel.`,
      );
    }
    if (settle > remaining) {
      // Toleransi pembulatan rupiah (mis. sisa Rp1.234,50 dibayar Rp1.235)
      if (settle - remaining <= 1) {
        cash = Math.max(0, cash - (settle - remaining));
        settle = remaining;
      } else {
        throw new BadRequestException(
          `Pembayaran Rp${settle.toLocaleString("id-ID")} melebihi sisa tagihan Rp${remaining.toLocaleString("id-ID")} ` +
            `(sudah dibayar Rp${paidBefore.toLocaleString("id-ID")} dari Rp${total.toLocaleString("id-ID")}).`,
        );
      }
    }

    const isWillBePaid = settle >= remaining;
    if (isWillBePaid && !opts.skipStockCheck) {
      await this.assertStockAvailabilityForInvoice(row);
    }

    // Pastikan jurnal penerbitan invoice (E1 / E2) sudah ada sebelum pelunasan
    if (row.status !== "DRAFT") await this.postInvoiceJournalIfEligible(row.id, user.id);

    const mappings = await this.mappingService.getAll();
    const chosenAccount = dto.paidAccountCode || dto.accountCode || dto.coaAccount || mappings.CASH_DEFAULT || "1000.02";
    const baseRef = dto.coaAccount
      ? dto.reference?.includes(`[AKUN:`)
        ? dto.reference
        : `[AKUN:${dto.coaAccount}] ${dto.reference || ""}`.trim()
      : dto.reference;
    const finalReference = pph23 > 0 ? `${baseRef ?? ""} [PPh23:${pph23}]`.trim() : baseRef;
    const payDate = dto.date ? new Date(dto.date) : new Date();
    const maxPaidBefore = new Prisma.Decimal(total).minus(settle);

    const { updated } = await this.prisma.main.$transaction(
      async (tx) => {
        // Atomik: hanya berhasil bila paidAmount saat ini + pembayaran ini <= total.
        const guard = await tx.invoiceOut.updateMany({
          where: { id, status: { not: "BATAL" }, paidAmount: { lte: maxPaidBefore } },
          data: { paidAmount: { increment: settle } },
        });
        if (guard.count === 0) {
          throw new ConflictException(
            "Pembayaran untuk invoice ini baru saja dicatat oleh proses lain atau sisa tagihannya sudah berubah. Muat ulang lalu cek sisa tagihan.",
          );
        }

        const payment = await tx.payment.create({
          data: {
            invoiceOutId: id,
            amount: settle,
            date: payDate,
            method: dto.method ?? "TRANSFER",
            reference: finalReference,
            accountCode: chosenAccount,
            fileId: dto.fileId,
            createdById: user.id,
          },
        });

        // Jurnal E3 wajib berhasil; kalau gagal (akun tidak ada / periode tutup) pembayaran ikut dibatalkan.
        await this.postingService.post(
          {
            sourceType: "Payment",
            sourceId: payment.id,
            event: "received",
            source: "INVOICE_OUT_PAYMENT",
            date: payDate,
            memo: `Penerimaan Pembayaran Inv ${row.number}`,
            refNo: `${row.number}/PAY`,
            projectId: row.projectId,
            createdById: user.id,
            lines: PostingRules.buildCustomerPaymentLines(
              {
                id: payment.id,
                sourceType: "INVOICE_OUT",
                sourceId: row.id,
                amount: cash,
                accountCode: chosenAccount,
                pph23Amount: pph23,
                partyType: "CUSTOMER",
                partyId: row.customerId ?? undefined,
                projectId: row.projectId,
              },
              mappings,
            ),
          },
          tx,
        );

        const fresh = await tx.invoiceOut.findUniqueOrThrow({ where: { id } });
        const nextStatus = this.statusAfterPayment(fresh);
        const updated = await tx.invoiceOut.update({
          where: { id },
          data: { status: nextStatus },
          include: { customer: true, payments: { orderBy: { date: "desc" } } },
        });
        // Bridge Layer Poultry: sinkronkan status AR pada Surat Jalan Parsial yang terhubung ke InvoiceOut ini
        const syncedArStatus =
          nextStatus === "PAID" ? "PAID" : Number(fresh.paidAmount) > 0 ? "PARTIAL" : "UNPAID";
        if (tx.lpDeliveryNote?.updateMany) {
          await tx.lpDeliveryNote.updateMany({
            where: { invoiceOutId: id },
            data: { arStatus: syncedArStatus },
          });
        }
        return { payment, updated };
      },
      { timeout: 20_000 },
    );

    // Invoice draft yang dibayar dianggap terbit: pastikan jurnal penerbitannya ada
    if (row.status === "DRAFT") await this.postInvoiceJournalIfEligible(row.id, user.id);

    if (dto.coaAccount) {
      await this.saveMeta(id, { coaAccount: dto.coaAccount }).catch(() => {});
    }
    if (dto.fileId) {
      await this.prisma.main.file.update({
        where: { id: dto.fileId },
        data: { refType: "payment", refId: String(id) },
      }).catch(() => {});
    }

    const paid = Number(updated.paidAmount);
    const isNowPaid = updated.status === "PAID";

    await this.audit.log({
      actor: user,
      action: "BAYAR_INVOICE_KELUAR",
      entityType: "invoice-out",
      entityId: id,
      detail: `Rp${settle}${pph23 > 0 ? ` (kas Rp${cash} + PPh23 Rp${pph23})` : ""} (${row.number}) total bayar Rp${paid}`,
    });
    await this.syncProjectPayment(row.projectId);
    if (isNowPaid) {
      await this.syncRelatedInvoicesOnPaid(updated, user);
    }
    await this.notifications
      .notify({
        roles: ["FINANCE", "BOS", "SALES", "PM"],
        kind: "APPROVAL",
        title: isNowPaid ? "Invoice Lunas" : "Pembayaran Invoice Diterima",
        text: isNowPaid
          ? `Invoice ${row.number} telah LUNAS (total Rp${Number(paid).toLocaleString("id-ID")})`
          : `Pembayaran Rp${Number(settle).toLocaleString("id-ID")} diterima untuk Invoice ${row.number}`,
        href: `/invoices/${id}`,
      })
      .catch(() => {});
    this.notifications.dataChange("invoices", "update", id);
    return this.sync(updated);
  }

  /**
   * Uang muka yang diterima di proforma (komitmen sebelum invoice resmi terbit).
   * Bukan piutang dan bukan pendapatan: Dr Kas / Cr Uang Muka Penjualan (+ PPN Keluaran bila proforma ber-PPN).
   * Dipotongkan ke invoice resmi saat proforma diterbitkan (lihat convertProforma). Boleh dicicil sampai total proforma.
   */
  private async addProformaAdvance(row: InvoiceOut, dto: PaymentDto, user: RequestUser) {
    const linked = await this.prisma.main.invoiceOut.findFirst({
      where: { proformaId: row.id },
      select: { number: true },
    });
    if (linked) {
      throw new BadRequestException(
        `Proforma ${row.number} sudah diterbitkan menjadi invoice ${linked.number}. Catat pembayaran selanjutnya di invoice tersebut.`,
      );
    }
    const total = Number(row.total);
    if (!(total > 0)) throw new BadRequestException("Proforma bernilai Rp0 tidak memerlukan pembayaran");

    let cash = Math.round(Number(dto.amount) * 100) / 100;
    const pph23 = Math.max(0, Math.round(Number(dto.pph23Amount || 0) * 100) / 100);
    if (!(cash > 0)) throw new BadRequestException("Nominal pembayaran harus lebih dari 0");
    let settle = cash + pph23;

    const paidBefore = Number(row.paidAmount);
    const remaining = Math.max(0, Math.round((total - paidBefore) * 100) / 100);
    if (remaining <= 0) {
      throw new BadRequestException(
        `Uang muka proforma ${row.number} sudah penuh (Rp${paidBefore.toLocaleString("id-ID")}). Terbitkan invoice resminya.`,
      );
    }
    if (settle > remaining) {
      if (settle - remaining <= 1) {
        cash = Math.max(0, cash - (settle - remaining));
        settle = remaining;
      } else {
        throw new BadRequestException(
          `Uang muka Rp${settle.toLocaleString("id-ID")} melebihi sisa nilai proforma Rp${remaining.toLocaleString("id-ID")} ` +
            `(sudah diterima Rp${paidBefore.toLocaleString("id-ID")} dari Rp${total.toLocaleString("id-ID")}).`,
        );
      }
    }

    const mappings = await this.mappingService.getAll();
    const chosenAccount = dto.paidAccountCode || dto.accountCode || dto.coaAccount || mappings.CASH_DEFAULT || "1000.02";
    const baseRef = dto.coaAccount
      ? dto.reference?.includes(`[AKUN:`)
        ? dto.reference
        : `[AKUN:${dto.coaAccount}] ${dto.reference || ""}`.trim()
      : dto.reference;
    const finalReference = `${baseRef ?? ""} [UANG MUKA]${pph23 > 0 ? ` [PPh23:${pph23}]` : ""}`.trim();
    const payDate = dto.date ? new Date(dto.date) : new Date();
    const ppnPortion = advancePpnPortion(settle, row);
    const maxPaidBefore = new Prisma.Decimal(total).minus(settle);

    const { updated } = await this.prisma.main.$transaction(
      async (tx) => {
        const guard = await tx.invoiceOut.updateMany({
          where: { id: row.id, status: { not: "BATAL" }, paidAmount: { lte: maxPaidBefore } },
          data: { paidAmount: { increment: settle } },
        });
        if (guard.count === 0) {
          throw new ConflictException(
            "Uang muka proforma ini baru saja dicatat oleh proses lain atau sisa nilainya sudah berubah. Muat ulang lalu cek lagi.",
          );
        }
        const payment = await tx.payment.create({
          data: {
            invoiceOutId: row.id,
            amount: settle,
            date: payDate,
            method: dto.method ?? "TRANSFER",
            reference: finalReference,
            accountCode: chosenAccount,
            fileId: dto.fileId,
            createdById: user.id,
          },
        });
        await this.postingService.post(
          {
            sourceType: "Payment",
            sourceId: payment.id,
            event: "advance-received",
            source: "INVOICE_OUT_PAYMENT",
            date: payDate,
            memo: `Uang Muka Penjualan via Proforma ${row.number}`,
            refNo: `${row.number}/ADV`,
            projectId: row.projectId,
            createdById: user.id,
            lines: PostingRules.buildProformaAdvanceLines(
              {
                number: row.number,
                customerId: row.customerId,
                projectId: row.projectId,
                cash,
                pph23,
                ppn: ppnPortion,
                accountCode: chosenAccount,
              },
              mappings,
            ),
          },
          tx,
        );
        const updated = await tx.invoiceOut.findUniqueOrThrow({
          where: { id: row.id },
          include: { customer: true, payments: { orderBy: { date: "desc" } } },
        });
        return { payment, updated };
      },
      { timeout: 20_000 },
    );

    if (dto.fileId) {
      await this.prisma.main.file
        .update({ where: { id: dto.fileId }, data: { refType: "payment", refId: String(row.id) } })
        .catch(() => {});
    }
    await this.audit.log({
      actor: user,
      action: "UANG_MUKA_PROFORMA",
      entityType: "invoice-out",
      entityId: row.id,
      detail: `Rp${settle}${pph23 > 0 ? ` (kas Rp${cash} + PPh23 Rp${pph23})` : ""} (${row.number}) total uang muka Rp${Number(updated.paidAmount)}`,
    });
    await this.notifications
      .notify({
        roles: ["FINANCE", "BOS", "SALES", "PM"],
        kind: "APPROVAL",
        title: "Uang Muka Proforma Diterima",
        text: `Uang muka Rp${Number(settle).toLocaleString("id-ID")} diterima untuk Proforma ${row.number}`,
        href: `/invoices/${row.id}`,
      })
      .catch(() => {});
    this.notifications.dataChange("invoices", "update", row.id);
    return this.sync(updated);
  }

  /** Uang muka proforma yang dipotongkan ke invoice resmi: nilai bruto dan porsi PPN yang sudah diakui. */
  private async proformaAdvanceOf(proformaId: number): Promise<{ gross: number; ppn: number }> {
    const pf = await this.prisma.main.invoiceOut.findUnique({
      where: { id: proformaId },
      include: { payments: { select: { amount: true } } },
    });
    if (!pf) return { gross: 0, ppn: 0 };
    let gross = 0;
    let ppn = 0;
    for (const p of pf.payments) {
      const amt = Number(p.amount);
      gross += amt;
      ppn += advancePpnPortion(amt, pf);
    }
    return { gross: Math.round(gross * 100) / 100, ppn };
  }

  /** Porsi PPN dari uang muka proforma yang sudah dipotongkan ke invoice ini (0 bila bukan hasil proforma). */
  private async appliedAdvancePpn(inv: { proformaId: number | null; dpApplied: unknown; ppn: unknown }): Promise<number> {
    if (!inv.proformaId || !(Number(inv.dpApplied || 0) > 0)) return 0;
    const { ppn } = await this.proformaAdvanceOf(inv.proformaId);
    return Math.min(ppn, Math.round(Number(inv.ppn || 0)));
  }

  /**
   * Void (batalkan) satu pembayaran yang salah catat / dobel.
   * Jurnal kasnya dibalik, baris Payment dihapus, dan sisa tagihan invoice kembali bertambah.
   */
  async voidPayment(id: number, paymentId: number, reason: string | undefined, user: RequestUser) {
    this.assertFinanceOrAdmin(user, "Hanya tim Finance yang dapat membatalkan pembayaran invoice");
    const why = reason?.trim() || "Pembayaran dibatalkan (void)";
    const pay = await this.prisma.main.payment.findFirst({ where: { id: paymentId, invoiceOutId: id } });
    if (!pay) throw new NotFoundException("Pembayaran tidak ditemukan pada invoice ini");
    const row = await this.prisma.main.invoiceOut.findUniqueOrThrow({ where: { id } });
    if (row.isProforma) {
      const linked = await this.prisma.main.invoiceOut.findFirst({ where: { proformaId: id }, select: { number: true } });
      if (linked) {
        throw new BadRequestException(
          `Uang muka ini sudah dipotongkan ke invoice ${linked.number}. Batalkan invoice tersebut dulu bila uang muka ingin di-void.`,
        );
      }
    }

    const updated = await this.prisma.main.$transaction(
      async (tx) => {
        await this.postingService.reverseAllForSource("Payment", pay.id, why, user.id, tx);
        await tx.payment.delete({ where: { id: pay.id } });
        let fresh = await tx.invoiceOut.update({ where: { id }, data: { paidAmount: { decrement: pay.amount } } });
        if (Number(fresh.paidAmount) < 0) {
          fresh = await tx.invoiceOut.update({ where: { id }, data: { paidAmount: 0 } });
        }
        return tx.invoiceOut.update({
          where: { id },
          data: {
            status:
              fresh.status === "BATAL" ? "BATAL" : row.isProforma ? fresh.status : this.statusAfterPayment(fresh),
          },
          include: { customer: true, payments: { orderBy: { date: "desc" } } },
        });
      },
      { timeout: 20_000 },
    );

    await this.audit.log({
      actor: user,
      action: "VOID_PEMBAYARAN_INVOICE_KELUAR",
      entityType: "invoice-out",
      entityId: id,
      detail: `${row.number}: pembayaran #${pay.id} Rp${Number(pay.amount)} dibatalkan — ${why}`,
    });
    await this.syncProjectPayment(row.projectId);
    this.notifications.dataChange("invoices", "update", id);
    return this.sync(updated);
  }

  /**
   * Terbitkan invoice resmi dari proforma: semua isi (item, nilai, pajak, diskon, kop) disalin,
   * invoice resmi mendapat nomor INV sendiri dan baru dijurnal saat terbit. Proforma tetap tersimpan
   * sebagai riwayat dan tidak bisa dikonversi dua kali.
   */
  async convertProforma(id: number, dto: ConvertProformaDto, user: RequestUser) {
    const pf = await this.prisma.main.invoiceOut.findUnique({
      where: { id },
      include: { convertedTo: { select: { id: true, number: true } } },
    });
    if (!pf) throw new NotFoundException("Proforma invoice tidak ditemukan");
    if (!pf.isProforma) throw new BadRequestException(`${pf.number} bukan proforma invoice`);
    if (pf.status === "BATAL") throw new BadRequestException("Proforma yang dibatalkan tidak bisa diterbitkan");
    if (pf.convertedTo) {
      throw new BadRequestException(`Proforma ${pf.number} sudah diterbitkan menjadi invoice ${pf.convertedTo.number}`);
    }

    const cleanDesc = String(pf.description || "")
      .replace(/\[by:\d+\]/g, "")
      .trim();
    const subject = pf.subject && !/proforma/i.test(pf.subject) ? pf.subject : undefined;

    // Uang muka yang sudah diterima di proforma dipotongkan ke invoice ini. Invoice bertipe DP dijurnal
    // sebagai penerimaan uang muka baru (Dr Piutang / Cr Uang Muka), padahal uangnya sudah tercatat -> jadi PELUNASAN.
    const advance = await this.proformaAdvanceOf(pf.id);
    const hasAdvance = advance.gross > 0;
    const invoiceType = hasAdvance && pf.type === "DP" ? "PELUNASAN" : pf.type;
    const created: any = await this.create(
      {
        number: dto.number,
        clientPoId: pf.clientPoId ?? undefined,
        projectId: pf.projectId ?? undefined,
        customerId: pf.customerId ?? undefined,
        quotationId: pf.quotationId ?? undefined,
        description: cleanDesc ? `${cleanDesc} (dari proforma ${pf.number})` : `Invoice dari proforma ${pf.number}`,
        type: invoiceType,
        amount: Number(pf.amount),
        ppn: Number(pf.ppn),
        total: Number(pf.total),
        discount: pf.discount != null ? Number(pf.discount) : 0,
        pph: pf.pph != null ? Number(pf.pph) : undefined,
        pphMode: pf.pphMode ?? undefined,
        tipePph: pf.tipePph ?? undefined,
        date: dto.date ?? toWibDateIso(),
        dueDate: dto.dueDate ?? pf.dueDate.toISOString().slice(0, 10),
        // Uang muka sudah masuk kas & kewajiban: invoice yang memotongnya tidak boleh berhenti sebagai draft.
        status: dto.send === false && !hasAdvance ? "DRAFT" : "SENT",
        items: Array.isArray(pf.items) ? (pf.items as any[]) : undefined,
        subject,
        intro: pf.intro ?? undefined,
        notesList: Array.isArray(pf.notesList) ? (pf.notesList as string[]) : undefined,
        city: pf.city ?? undefined,
        kopText: pf.kopText ?? undefined,
        kopLogoUrl: pf.kopLogoUrl ?? undefined,
        customerAddress: pf.customerAddress ?? undefined,
        signerName: pf.signerName ?? undefined,
        signerTitle: pf.signerTitle ?? undefined,
        dpLabel: pf.dpLabel ?? undefined,
        dpAmount: pf.dpAmount != null ? Number(pf.dpAmount) : undefined,
        isContinuation: pf.isContinuation,
        parentInvoiceId: pf.parentInvoiceId ?? undefined,
        isProforma: false,
      } as InvoiceOutDto,
      user,
      { proformaId: pf.id },
    );

    await this.prisma.main.invoiceOut.update({
      where: { id: created.id },
      data: { tipePpn: pf.tipePpn, ppnMode: pf.ppnMode },
    });
    await this.audit.log({
      actor: user,
      action: "TERBITKAN_DARI_PROFORMA",
      entityType: "invoice-out",
      entityId: created.id,
      detail: `${pf.number} → ${created.number}`,
    });
    this.notifications.dataChange("invoices", "update", pf.id);
    return { ...created, proformaId: pf.id, proformaNumber: pf.number };
  }

  async setStatus(id: number, status: string, user: RequestUser) {
    if ((user.role || "").toLowerCase() === "sales" && ["PAID", "BATAL"].includes(status)) {
      throw new ForbiddenException("Hanya tim Finance yang dapat menandai invoice Lunas atau Batal");
    }
    if (!["DRAFT", "SENT", "PARTIAL", "PAID", "OVERDUE", "BATAL"].includes(status)) {
      throw new BadRequestException(`Status tidak dikenal: ${status}`);
    }
    const row = await this.prisma.main.invoiceOut.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Invoice tidak ditemukan");
    if (row.status === "BATAL" && status !== "BATAL") {
      throw new BadRequestException("Invoice batal tidak bisa diaktifkan lagi. Buat invoice baru.");
    }

    const paid = Number(row.paidAmount);
    const total = Number(row.total);
    // Uang muka proforma yang terpotong bukan pembayaran invoice ini: membatalkan invoice mengembalikannya jadi uang muka proforma.
    const advance = row.proformaId ? Number(row.dpApplied || 0) : 0;
    this.assertManualStatus(status, { paid: status === "BATAL" ? paid - advance : paid, total });

    // PARTIAL / OVERDUE / PAID adalah status turunan pembayaran -> dihitung ulang, bukan dipaksa.
    const target: StatusFilter =
      status === "DRAFT" || status === "SENT" || status === "BATAL"
        ? (status as StatusFilter)
        : this.statusAfterPayment({ ...row, status: row.status === "DRAFT" ? "SENT" : row.status });

    if (target === "BATAL" || (target === "DRAFT" && row.status !== "DRAFT")) {
      // Balik jurnal penerbitan (+ pelepasan DP) dulu; bila periode sudah tutup, perubahan status ditolak.
      await this.postingService.reverseAllForSource(
        "InvoiceOut",
        id,
        target === "BATAL" ? "Invoice dibatalkan" : "Invoice dikembalikan ke draft",
        user.id,
      );
    }

    const updated = await this.prisma.main.invoiceOut.update({
      where: { id },
      data: {
        status: target as never,
        ...(target === "BATAL" && advance > 0
          ? { proformaId: null, dpApplied: 0, paidAmount: { decrement: advance } }
          : {}),
      },
      include: { customer: true, clientPo: { select: { id: true, number: true, amount: true } } },
    });
    await this.audit.log({
      actor: user,
      action: "UBAH_STATUS_INVOICE",
      entityType: "invoice-out",
      entityId: id,
      detail: `${row.number}: ${row.status} → ${target}`,
    });
    await this.syncProjectPayment(row.projectId);
    if (target === "BATAL") {
      await this.reservations.releaseForDocument({ invoiceId: id }).catch(() => {});
    } else if (target !== "DRAFT") {
      await this.postInvoiceJournalIfEligible(id, user.id);
    }
    if (target === "PAID" && row.status !== "PAID") {
      await this.syncRelatedInvoicesOnPaid(updated, user);
    }
    this.notifications.dataChange("invoices", "status", id);
    return this.sync(updated);
  }

  async remove(id: number, user: RequestUser) {
    this.assertFinanceOrAdmin(user, "Hanya tim Finance yang dapat menghapus invoice");
    const row = await this.prisma.main.invoiceOut.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Invoice tidak ditemukan");
    const payCount = await this.prisma.main.payment.count({ where: { invoiceOutId: id } });
    const advance = row.proformaId ? Number(row.dpApplied || 0) : 0;
    if (payCount > 0 || Number(row.paidAmount) - advance > 0) {
      throw new BadRequestException(
        "Invoice yang sudah menerima pembayaran tidak bisa dihapus. Void pembayarannya dulu, atau batalkan invoice.",
      );
    }
    await this.prisma.main.$transaction(async (tx) => {
      // Wajib berhasil: jangan sampai invoice hilang tapi jurnal piutangnya tertinggal
      await this.postingService.reverseAllForSource("InvoiceOut", id, "Invoice dihapus", user.id, tx);
      // Lepas reservasi SEBELUM delete agar FK ON DELETE SET NULL tidak mengosongkan invoiceId dulu
      await this.reservations.releaseForDocument({ invoiceId: id }, tx);
      await tx.invoiceOut.delete({ where: { id } });
    });
    await this.audit.log({
      actor: user,
      action: "HAPUS_INVOICE_KELUAR",
      entityType: "invoice-out",
      entityId: id,
      detail: `${row.number} dihapus`,
    });
    await this.syncProjectPayment(row.projectId);
    this.notifications.dataChange("invoices", "delete", id);
    return { id, deleted: true };
  }

  /**
   * Saat Invoice baru dibuat dari Penawaran, cek apakah ada SN di dalamnya yang sudah terkunci oleh Invoice Lunas lain.
   * Jika ada, langsung jalankan auto-swap FIFO (atau flag + buat PR Darurat bila stok habis).
   */
  private async checkAndSwapAgainstAlreadyPaidInvoices(
    invoice: InvoiceOut,
    items: any[],
    user: RequestUser,
  ) {
    if (this.entitlements && !this.entitlements.isEnabled("supply_chain")) return;
    const requestedSns = new Set<string>();
    const requestedIds = new Set<number>();
    for (const it of items ?? []) {
      for (const sn of it.serialNumbers ?? []) {
        if (sn) requestedSns.add(String(sn).trim());
      }
      for (const id of it.serialUnitIds ?? []) {
        if (Number(id) > 0) requestedIds.add(Number(id));
      }
    }
    if (requestedSns.size === 0 && requestedIds.size === 0) return;

    const siblings = await this.findSiblingInvoices(invoice);
    const siblingIds = new Set<number>([invoice.id, ...siblings.map((s) => s.id)]);

    // Cari reservasi aktif milik invoice LAIN yang sudah PAID atau unit yang sudah TERPASANG/DIKIRIM
    const units = await this.prisma.main.serialUnit.findMany({
      where: {
        OR: [
          ...(requestedIds.size > 0 ? [{ id: { in: Array.from(requestedIds) } }] : []),
          ...(requestedSns.size > 0 ? [{ sn: { in: Array.from(requestedSns) } }] : []),
        ],
      },
      include: {
        product: { select: { id: true, name: true, sku: true, unit: true } },
        reservations: {
          where: { releasedAt: null },
          include: {
            invoice: { select: { id: true, number: true, status: true } },
          },
        },
      },
    });

    const lockedSns = new Map<string, { unitId: number; sn: string; productId: number; productName: string; unitLabel: string; lockedByInvoice: string }>();
    for (const u of units) {
      const paidRes = u.reservations.find(
        (r) => r.invoice && !siblingIds.has(r.invoice.id) && r.invoice.status === "PAID",
      );
      if (paidRes?.invoice) {
        lockedSns.set(u.sn, {
          unitId: u.id,
          sn: u.sn,
          productId: u.productId,
          productName: u.product.name,
          unitLabel: u.product.unit || "Unit",
          lockedByInvoice: paidRes.invoice.number,
        });
      } else if (u.status === "TERPASANG" || u.status === "DIKIRIM" || u.status === "RUSAK") {
        lockedSns.set(u.sn, {
          unitId: u.id,
          sn: u.sn,
          productId: u.productId,
          productName: u.product.name,
          unitLabel: u.product.unit || "Unit",
          lockedByInvoice: `Status ${u.status}`,
        });
      }
    }

    if (lockedSns.size === 0) return;

    await this.swapCollidingItemsForDocument({
      docType: "INVOICE",
      docId: invoice.id,
      docNumber: invoice.number,
      projectId: invoice.projectId,
      items,
      lockedSns,
      usedReplacementUnitIds: new Set<number>(),
      user,
    });
  }

  /**
   * Engine Anti-Tabrakan & Auto-Swap FIFO saat sebuah Invoice dinyatakan LUNAS (PAID):
   * 1. Mengunci seluruh SN yang ada pada Invoice Lunas ini.
   * 2. Mencari seluruh Invoice lain yang belum lunas (DRAFT/SENT/PARTIAL/OVERDUE) dan Penawaran aktif lain
   *    yang memakai SN yang sama (baik diinput satuan maupun banyak sekaligus).
   * 3. Mengganti otomatis SN yang tabrakan dengan SN lain dari model/produk yang sama secara FIFO (status DI_GUDANG).
   * 4. Bila stok SN pengganti habis (0), memberi flag konflik pada Invoice/Penawaran tersebut dan otomatis membuat Purchase Request (PR) Darurat.
   */
  private async lockAndAutoSwapOnPaid(paidInvoice: InvoiceOut, user: RequestUser) {
    const paidMeta = (await this.getMeta(paidInvoice.id)) || {};
    const siblings = await this.findSiblingInvoices(paidInvoice);
    const siblingIds = new Set<number>([paidInvoice.id, ...siblings.map((s) => s.id)]);

    const relatedInfo = await this.resolveRelatedQuotationAndMeta({
      quotationId: paidMeta.quotationId,
      quotationNumber: paidMeta.quotation,
      clientPoId: paidInvoice.clientPoId,
      projectId: paidInvoice.projectId,
      description: paidInvoice.description,
    });
    const paidQuoteId = relatedInfo.quotationId;

    let paidItems: any[] =
      Array.isArray(paidMeta.items) && paidMeta.items.length > 0 && !paidMeta.isContinuation
        ? paidMeta.items
        : Array.isArray(relatedInfo.quoteMeta?.items)
          ? relatedInfo.quoteMeta.items
          : [];

    if (paidItems.length === 0) {
      for (const sib of siblings) {
        const sibMeta = (await this.getMeta(sib.id)) || {};
        if (Array.isArray(sibMeta.items) && sibMeta.items.length > 0 && !sibMeta.isContinuation) {
          paidItems = sibMeta.items;
          break;
        }
      }
    }

    // Pastikan reservasi SN untuk invoice yang lunas ini tercatat & terkunci
    const lockedUnits = await this.reservations.syncDocumentReservations({
      invoiceId: paidInvoice.id,
      quotationId: paidQuoteId ?? null,
      projectId: paidInvoice.projectId ?? null,
      noteLabel: `Invoice Lunas ${paidInvoice.number}`,
      userId: user.id,
      markSerialReserved: true,
      items: paidItems,
    });

    if (lockedUnits.length === 0) return;

    const productIds = Array.from(new Set(lockedUnits.map((u) => u.productId)));
    const products = await this.prisma.main.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, sku: true, unit: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    const lockedSns = new Map<
      string,
      { unitId: number; sn: string; productId: number; productName: string; unitLabel: string; lockedByInvoice: string }
    >();
    for (const u of lockedUnits) {
      const prod = productMap.get(u.productId);
      lockedSns.set(u.sn, {
        unitId: u.id,
        sn: u.sn,
        productId: u.productId,
        productName: prod?.name || `Produk #${u.productId}`,
        unitLabel: prod?.unit || "Unit",
        lockedByInvoice: paidInvoice.number,
      });
    }

    const usedReplacementUnitIds = new Set<number>(lockedUnits.map((u) => u.id));

    // 1. Cek semua Invoice lain yang belum lunas (bukan sibling dari invoice ini)
    const unpaidInvoices = await this.prisma.main.invoiceOut.findMany({
      where: {
        id: { notIn: Array.from(siblingIds) },
        status: { notIn: ["PAID", "BATAL"] },
      },
    });

    for (const otherInv of unpaidInvoices) {
      const otherMeta = (await this.getMeta(otherInv.id)) || {};
      const otherItems: any[] = Array.isArray(otherMeta.items) ? otherMeta.items : [];
      if (otherItems.length === 0) continue;

      const hasCollision = otherItems.some((it) => {
        const sns: string[] = Array.isArray(it.serialNumbers) ? it.serialNumbers : [];
        const ids: number[] = Array.isArray(it.serialUnitIds) ? it.serialUnitIds.map(Number) : [];
        return (
          sns.some((sn) => lockedSns.has(String(sn).trim())) ||
          ids.some((id) => Array.from(lockedSns.values()).some((l) => l.unitId === id))
        );
      });

      if (!hasCollision) continue;

      await this.swapCollidingItemsForDocument({
        docType: "INVOICE",
        docId: otherInv.id,
        docNumber: otherInv.number,
        projectId: otherInv.projectId,
        items: otherItems,
        lockedSns,
        usedReplacementUnitIds,
        user,
      });
    }

    // 2. Cek semua Penawaran (Quotation) lain yang masih aktif (bukan penawaran milik invoice lunas ini)
    const otherQuotations = await this.prisma.main.quotation.findMany({
      where: { status: { notIn: ["REJECTED", "EXPIRED"] } },
    });

    for (const qRow of otherQuotations) {
      const qId = qRow.id;
      if (qId === paidQuoteId) continue;
      const qItems: any[] = Array.isArray(qRow.items) ? (qRow.items as any[]) : [];
      if (qItems.length === 0) continue;

      const hasCollision = qItems.some((it) => {
        const sns: string[] = Array.isArray(it.serialNumbers) ? it.serialNumbers : [];
        const ids: number[] = Array.isArray(it.serialUnitIds) ? it.serialUnitIds.map(Number) : [];
        return (
          sns.some((sn) => lockedSns.has(String(sn).trim())) ||
          ids.some((id) => Array.from(lockedSns.values()).some((l) => l.unitId === id))
        );
      });
      if (!hasCollision) continue;

      await this.swapCollidingItemsForDocument({
        docType: "QUOTATION",
        docId: qRow.id,
        docNumber: qRow.number,
        projectId: null,
        items: qItems,
        lockedSns,
        usedReplacementUnitIds,
        user,
      });
    }
  }

  private async swapCollidingItemsForDocument(params: {
    docType: "INVOICE" | "QUOTATION";
    docId: number;
    docNumber: string;
    projectId?: number | null;
    items: any[];
    lockedSns: Map<
      string,
      { unitId: number; sn: string; productId: number; productName: string; unitLabel: string; lockedByInvoice: string }
    >;
    usedReplacementUnitIds: Set<number>;
    user: RequestUser;
  }) {
    const { docType, docId, docNumber, projectId, items, lockedSns, usedReplacementUnitIds, user } = params;
    const lockedById = new Map(Array.from(lockedSns.values()).map((v) => [v.unitId, v]));

    const updatedItems = JSON.parse(JSON.stringify(items)) as any[];
    const swapLogs: Array<{
      date: string;
      productId: number;
      productName: string;
      oldSn: string;
      newSn: string | null;
      triggeredByInvoice: string;
    }> = [];
    const shortageByProduct = new Map<
      number,
      { productId: number; productName: string; unitLabel: string; missingQty: number; oldSns: string[]; triggeredBy: string }
    >();

    for (const it of updatedItems) {
      const sns: string[] = Array.isArray(it.serialNumbers)
        ? it.serialNumbers.map((s: any) => String(s ?? "").trim()).filter(Boolean)
        : [];
      const ids: number[] = Array.isArray(it.serialUnitIds)
        ? it.serialUnitIds.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
        : [];

      if (sns.length === 0 && ids.length === 0) continue;

      const newSns: string[] = [];
      const newIds: number[] = [];
      const count = Math.max(sns.length, ids.length);

      for (let i = 0; i < count; i++) {
        const snVal = sns[i];
        const idVal = ids[i];
        const lockedInfo = (snVal && lockedSns.get(snVal)) || (idVal && lockedById.get(idVal));

        if (!lockedInfo) {
          if (snVal) newSns.push(snVal);
          if (idVal) newIds.push(idVal);
          continue;
        }

        // Cari SN pengganti yang statusnya DI_GUDANG secara FIFO (id ASC)
        const replacement = await this.prisma.main.serialUnit.findFirst({
          where: {
            productId: lockedInfo.productId,
            status: "DI_GUDANG",
            id: { notIn: Array.from(usedReplacementUnitIds) },
          },
          orderBy: { id: "asc" },
        });

        if (replacement) {
          usedReplacementUnitIds.add(replacement.id);
          newSns.push(replacement.sn);
          newIds.push(replacement.id);
          if (typeof it.item === "string" && it.item.includes(lockedInfo.sn)) {
            it.item = it.item.replaceAll(lockedInfo.sn, replacement.sn);
          }
          swapLogs.push({
            date: new Date().toISOString(),
            productId: lockedInfo.productId,
            productName: lockedInfo.productName,
            oldSn: lockedInfo.sn,
            newSn: replacement.sn,
            triggeredByInvoice: lockedInfo.lockedByInvoice,
          });
        } else {
          // Stok habis untuk model ini!
          it.outOfStockAutoSwap = true;
          if (typeof it.item === "string" && !it.item.includes("[STOK SN HABIS")) {
            it.item = `${it.item.replace(lockedInfo.sn, `${lockedInfo.sn} [TERPAKAI]`)} [STOK SN HABIS - PR DARURAT]`;
          }
          swapLogs.push({
            date: new Date().toISOString(),
            productId: lockedInfo.productId,
            productName: lockedInfo.productName,
            oldSn: lockedInfo.sn,
            newSn: null,
            triggeredByInvoice: lockedInfo.lockedByInvoice,
          });
          const curShortage = shortageByProduct.get(lockedInfo.productId) ?? {
            productId: lockedInfo.productId,
            productName: lockedInfo.productName,
            unitLabel: lockedInfo.unitLabel,
            missingQty: 0,
            oldSns: [],
            triggeredBy: lockedInfo.lockedByInvoice,
          };
          curShortage.missingQty += 1;
          curShortage.oldSns.push(lockedInfo.sn);
          shortageByProduct.set(lockedInfo.productId, curShortage);
        }
      }

      it.serialNumbers = newSns;
      it.serialUnitIds = newIds;
    }

    if (swapLogs.length === 0) return;

    // Jika ada kekurangan stok SN, buat Purchase Request (PR) Darurat otomatis ke Procurement & Flag dokumen
    let emergencyPr: { id: number; number: string } | null = null;
    if (shortageByProduct.size > 0) {
      const prNumber = await this.docnum.next("permintaan");
      const shortageList = Array.from(shortageByProduct.values());
      const detailSummary = shortageList
        .map((s) => `${s.productName} (${s.missingQty} ${s.unitLabel}, eks SN: ${s.oldSns.join(", ")})`)
        .join("; ");

      const createdPr = await this.prisma.main.purchaseRequest.create({
        data: {
          number: prNumber,
          date: new Date(),
          costType: "STOK",
          purpose: `[AUTO-PR DARURAT] Kekurangan stok SN pada ${docType === "INVOICE" ? "Invoice" : "Penawaran"} ${docNumber}`,
          otherNote: `[AUTO-PR DARURAT] Kekurangan stok SN pada ${docType === "INVOICE" ? "Invoice" : "Penawaran"} ${docNumber} karena SN sebelumnya telah terkunci di Invoice Lunas (${shortageList[0]?.triggeredBy}). Detail: ${detailSummary}`,
          projectId: projectId ?? null,
          requesterId: user.id,
          status: "DIAJUKAN",
          items: {
            create: shortageList.map((s) => ({
              productId: s.productId,
              qty: s.missingQty,
              unitCost: 0,
            })),
          },
        },
      });
      emergencyPr = { id: createdPr.id, number: createdPr.number };

      await this.approvals
        .request({
          kind: "PURCHASE_REQUEST",
          entityId: createdPr.id,
          title: `[DARURAT] Purchase Request ${createdPr.number} — Konflik Stok SN ${docNumber}`,
          amount: 0,
          requestedBy: user,
          href: "/purchase-requests",
        })
        .catch(() => {});
    }

    const swappedSuccessCount = swapLogs.filter((l) => l.newSn !== null).length;
    const missingCount = swapLogs.filter((l) => l.newSn === null).length;

    const conflictMessage =
      missingCount > 0
        ? `Stok SN habis untuk ${missingCount} unit (SN sebelumnya telah dibayar di Invoice ${swapLogs[0]?.triggeredByInvoice}). Otomatis dibuat PR Darurat ${emergencyPr?.number ?? ""} ke Procurement.`
        : null;

    if (docType === "INVOICE") {
      const existingMeta = (await this.getMeta(docId)) || {};
      const prevLogs = Array.isArray(existingMeta.autoSwapLogs) ? existingMeta.autoSwapLogs : [];
      await this.saveMeta(docId, {
        items: updatedItems,
        stockConflictFlag: missingCount > 0,
        stockConflictMessage: conflictMessage,
        autoSwapLogs: [...swapLogs, ...prevLogs].slice(0, 50),
        ...(emergencyPr ? { emergencyPrId: emergencyPr.id, emergencyPrNumber: emergencyPr.number } : {}),
      });

      await this.reservations
        .syncDocumentReservations({
          invoiceId: docId,
          projectId: projectId ?? null,
          noteLabel: `Auto-Swap FIFO Invoice ${docNumber}`,
          userId: user.id,
          markSerialReserved: true,
          items: updatedItems,
        })
        .catch(() => {});

      await this.audit.log({
        actor: user,
        action: missingCount > 0 ? "KONFLIK_STOK_SN_INVOICE" : "AUTO_SWAP_SN_INVOICE",
        entityType: "invoice-out",
        entityId: docId,
        detail:
          missingCount > 0
            ? `${docNumber}: ${missingCount} SN kehabisan stok saat auto-swap → PR Darurat ${emergencyPr?.number}`
            : `${docNumber}: ${swappedSuccessCount} SN otomatis diganti (FIFO) karena SN lama lunas di invoice lain`,
      });

      await this.notifications
        .notify({
          roles: ["FINANCE", "SALES", "GUDANG", "PROCUREMENT"],
          kind: "STOK",
          text:
            missingCount > 0
              ? `⚠️ [FLAG INVOICE ${docNumber}] Stok SN habis saat auto-swap! PR Darurat ${emergencyPr?.number} telah dibuat otomatis.`
              : `🔄 [Auto-Swap SN FIFO] ${swappedSuccessCount} unit SN pada Invoice ${docNumber} telah diganti otomatis ke SN baru karena SN sebelumnya telah dibayar di invoice lain.`,
          href: "/invoices",
        })
        .catch(() => {});
    } else {
      // QUOTATION
      const current = await this.prisma.main.quotation.findUnique({ where: { id: docId }, select: { autoSwapLogs: true } });
      const prevLogs: any[] = Array.isArray(current?.autoSwapLogs) ? (current!.autoSwapLogs as any[]) : [];
      await this.prisma.main.quotation
        .update({
          where: { id: docId },
          data: {
            items: updatedItems as unknown as Prisma.InputJsonValue,
            stockConflictFlag: missingCount > 0,
            stockConflictMessage: conflictMessage,
            autoSwapLogs: [...swapLogs, ...prevLogs].slice(0, 50) as unknown as Prisma.InputJsonValue,
            ...(emergencyPr ? { emergencyPrId: emergencyPr.id, emergencyPrNumber: emergencyPr.number } : {}),
          },
        })
        .catch(() => {});

      await this.reservations
        .syncDocumentReservations({
          quotationId: docId,
          noteLabel: `Auto-Swap FIFO Penawaran ${docNumber}`,
          userId: user.id,
          markSerialReserved: false,
          items: updatedItems,
        })
        .catch(() => {});

      await this.notifications
        .notify({
          roles: ["SALES", "FINANCE", "GUDANG", "PROCUREMENT"],
          kind: "STOK",
          text:
            missingCount > 0
              ? `⚠️ [FLAG PENAWARAN ${docNumber}] Stok SN habis saat auto-swap! PR Darurat ${emergencyPr?.number} telah dibuat otomatis.`
              : `🔄 [Auto-Swap SN FIFO] ${swappedSuccessCount} unit SN pada Penawaran ${docNumber} otomatis diganti ke SN baru karena SN sebelumnya telah dibayar di invoice lain.`,
          href: "/quotations",
        })
        .catch(() => {});
    }
  }

  suggestNumber() {
    return this.docnum.suggest("invoiceOut");
  }

  /**
   * Ekspor Faktur Pajak Keluaran ke format CSV baku aplikasi e-Faktur Direktorat Jenderal Pajak (DJP).
   * Format sesuai petunjuk teknis DJP:
   * Record FK (Faktur Keluaran) & Record OF (Objek Faktur)
   */
  async exportEfakturCsv(query: {
    from?: string;
    to?: string;
    month?: number;
    year?: number;
    customerId?: number;
    invoiceId?: number;
    nsfpStart?: string;
  }): Promise<{ csv: string; filename: string }> {
    const where: any = {
      status: { not: "BATAL" },
      ...(query.invoiceId ? { id: Number(query.invoiceId) } : {}),
      ...(query.customerId ? { customerId: Number(query.customerId) } : {}),
      ...(query.from || query.to
        ? {
            date: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };

    const invoices = await this.prisma.main.invoiceOut.findMany({
      where,
      include: {
        customer: true,
      },
      orderBy: { date: "asc" },
    });

    const header = [
      "FK,KD_JENIS_TRANSAKSI,FG_PENGGANTI,NOMOR_FAKTUR,MASA_PAJAK,TAHUN_PAJAK,TANGGAL_FAKTUR,NPWP,NAMA,ALAMAT_LENGKAP,JUMLAH_DPP,JUMLAH_PPN,JUMLAH_PPNBM,ID_KETERANGAN_TAMBAHAN,FG_UANG_MUKA,UANG_MUKA_DPP,UANG_MUKA_PPN,UANG_MUKA_PPNBM,REFERENSI,KODE_DOKUMEN_PENDUKUNG",
      "LT_NPWP,NAMA,ALAMAT_LENGKAP,NOMOR_TELEPON",
      "OF,KODE_OBJEK,NAMA,HARGA_SATUAN,JUMLAH_BARANG,HARGA_TOTAL,DISKON,DPP,PPN,TARIF_PPNBM,PPNBM",
    ];

    const lines: string[] = [header[0], header[2]];

    let currentNsfpNum = 1;
    let nsfpPrefix = "";
    if (query.nsfpStart) {
      const match = query.nsfpStart.match(/^(.*?)(\d{8})$/);
      if (match) {
        nsfpPrefix = match[1];
        currentNsfpNum = parseInt(match[2], 10);
      }
    }

    for (let i = 0; i < invoices.length; i++) {
      const inv = invoices[i];
      const d = new Date(inv.date);
      const day = String(d.getDate()).padStart(2, "0");
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const year = String(d.getFullYear());
      const tanggalFaktur = `${day}/${month}/${year}`;
      const masaPajak = String(d.getMonth() + 1);

      let noFaktur = "";
      if (nsfpPrefix) {
        noFaktur = `${nsfpPrefix}${String(currentNsfpNum++).padStart(8, "0")}`;
      } else {
        noFaktur = `010000${year.slice(-2)}${String(i + 1).padStart(8, "0")}`;
      }

      let npwp = "0000000000000000";
      const notes = inv.customer?.notes || "";
      const npwpMatch = notes.match(/npwp\s*[:=]?\s*([0-9.\-]+)/i);
      if (npwpMatch) {
        const cleaned = npwpMatch[1].replace(/\D/g, "");
        if (cleaned.length >= 15) {
          npwp = cleaned.slice(0, 16);
        }
      }

      const nama = (inv.customer?.name || "Customer").replace(/"/g, '""');
      const alamat = (inv.customer?.address || inv.customer?.city || "Indonesia").replace(/"/g, '""');
      const dpp = Math.round(Number(inv.amount));
      const ppn = Math.round(Number(inv.ppn) || dpp * 0.11);
      const isDp = inv.type === "DP";
      const referensi = inv.number.replace(/"/g, '""');

      // FK row
      lines.push(
        `"FK","01","0","${noFaktur}","${masaPajak}","${year}","${tanggalFaktur}","${npwp}","${nama}","${alamat}",${dpp},${ppn},0,"",${isDp ? 1 : 0},0,0,0,"${referensi}",""`,
      );

      // OF row
      const itemDesc = (inv.description || "Pengadaan Barang & Jasa").replace(/"/g, '""');
      lines.push(
        `"OF","000000","${itemDesc}",${dpp},1,${dpp},0,${dpp},${ppn},0,0`,
      );
    }

    const periodStr =
      query.year && query.month
        ? `${query.year}-${String(query.month).padStart(2, "0")}`
        : toWibDateIso();
    const filename = `efaktur-pajak-keluaran-${periodStr}.csv`;
    return { csv: lines.join("\r\n"), filename };
  }

  async extractFile(buffer: Buffer, originalName?: string, user?: RequestUser) {
    const filename = originalName || "invoice.xlsx";
    let parsed: any = null;
    if (filename.toLowerCase().endsWith(".xlsx")) {
      const { parseQuotationXlsx } = await import("../crm/quotation-excel.js");
      parsed = await parseQuotationXlsx(buffer).catch(() => null);
    }
    let savedFileId: number | null = null;
    if (user) {
      const saved = await this.upload.saveNamed(buffer, "dokumen", filename, user, "invoiceExtract");
      savedFileId = saved?.id ?? null;
    }
    return {
      fileId: savedFileId,
      filename,
      items: parsed?.items ?? [],
      amount: parsed?.total ?? 0,
      ppn: parsed?.ppn ?? (parsed?.total ? Math.round(parsed.total * 0.11) : 0),
      discount: parsed?.discount ?? 0,
      total: parsed?.grandTotal ?? 0,
      subject: parsed?.subject ? parsed.subject.replace(/penawaran/gi, "Invoice") : "Invoice",
      notes: parsed?.notes?.join("\n") ?? "",
      customerName: parsed?.customerName,
    };
  }

  async uploadExcel(id: number, buffer: Buffer, originalName?: string, user?: RequestUser) {
    const row = await this.prisma.main.invoiceOut.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Invoice tidak ditemukan");
    const filename = originalName || `Invoice-${row.number.replace(/\//g, "-")}.xlsx`;
    const saved = await this.upload.saveNamed(buffer, "dokumen", filename, user!, "invoiceOut", String(id));

    let parsed: any = null;
    if (filename.toLowerCase().endsWith(".xlsx")) {
      const { parseQuotationXlsx } = await import("../crm/quotation-excel.js");
      parsed = await parseQuotationXlsx(buffer).catch(() => null);
    }

    const patchData: any = { fileId: saved.id };
    if (parsed && parsed.total > 0) {
      patchData.amount = parsed.total;
      patchData.ppn = parsed.ppn ?? Math.round(parsed.total * 0.11);
      patchData.total = parsed.grandTotal || (patchData.amount + patchData.ppn);
    }

    if (parsed) {
      await this.saveMeta(id, {
        items: parsed.items,
        notesList: parsed.notes,
        subject: parsed.subject ? parsed.subject.replace(/penawaran/gi, "Invoice") : undefined,
        customerAddress: parsed.customerAddress,
        city: parsed.city,
      });
    }

    await this.prisma.main.invoiceOut.update({
      where: { id },
      data: patchData,
    });
    return this.get(id);
  }

  private async resolveInvoiceExportContext(id: number) {
    const row = await this.prisma.main.invoiceOut.findUnique({
      where: { id },
      include: {
        customer: true,
        clientPo: { include: { quotation: true } },
        project: { include: { quotation: true } },
        parentInvoice: { select: { ppnMode: true } },
      },
    });
    if (!row) throw new NotFoundException("Invoice tidak ditemukan");

    const meta = (await this.getMeta(id)) || {};
    let relatedQuote = row.clientPo?.quotation || row.project?.quotation;
    if (!relatedQuote && (meta.quotationId || row.description)) {
      try {
        const qId = meta.quotationId ? Number(meta.quotationId) : null;
        if (qId) {
          relatedQuote = await this.prisma.main.quotation.findUnique({ where: { id: qId } });
        } else {
          const match = (row.description || "").match(/(?:QUO|PNW)[-\w\/]+/i);
          if (match) {
            relatedQuote = await this.prisma.main.quotation.findFirst({
              where: { number: { contains: match[0] } },
            });
          }
        }
      } catch {}
    }

    const quoteMeta: any = relatedQuote ? quotationMetaFromRow(relatedQuote) : null;

    const items = meta.items ?? quoteMeta?.items ?? [
      {
        id: "1",
        item: row.description?.replace(/\[by:\d+\]/g, "").trim() || "Pengadaan Barang & Jasa",
        qty: 1,
        satuan: "Lot",
        harga: Number(row.amount),
      },
    ];

    // Diskon penawaran hanya berlaku bila item yang dicetak berasal dari penawaran (harga kotor).
    const discount = Number(meta.discount ?? (meta.items == null ? relatedQuote?.discount ?? 0 : 0));
    const itemsGrossTotal = items.reduce((acc: number, it: any) => acc + (Number(it.qty) || 0) * (Number(it.harga) || 0), 0);
    const isDp = row.type === "DP" || /dp/i.test(String(row.description || ""));
    const isTermin = row.type === "TERMIN" || /termin/i.test(String(row.description || ""));
    const parsedPctMatch = String(row.description || "").match(/\((\d+)%\)/);
    const parsedPct = parsedPctMatch ? Number(parsedPctMatch[1]) : undefined;
    const quoteTot = Number(relatedQuote?.total || (itemsGrossTotal > 0 ? itemsGrossTotal : row.amount)) || 1;
    const dpPct = parsedPct || Math.round((Number(row.amount) / quoteTot) * 100) || 50;

    const dpLabel = meta.dpLabel ?? (isDp ? `DP (${dpPct}%)` : isTermin ? `Termin (${dpPct}%)` : undefined);
    const dpAmount = meta.dpAmount ?? (isDp || isTermin ? Number(row.total) : undefined);
    const notes = meta.notesList ?? meta.notes ?? [
      "Pembayaran dapat di Transfer ke:",
      "Bank : Bank Mandiri",
      "No. Rek : 1670011359410",
      "Nama : Ghina Multi Prima",
      "Alamat : Jl. Bintara Jaya VIII RT.008/RW.009",
      "Bekasi Barat Bintara Jaya Bekasi",
    ];

    const ppnIncluded =
      this.resolvePpnMode(meta.ppnMode, Number(row.ppn || 0), {
        soPpnMode: row.clientPo?.ppnMode,
        parentPpnMode: (row as any).parentInvoice?.ppnMode,
        quote: relatedQuote ?? null,
      }).ppnMode === "include";
    return { row, meta, quoteMeta, items, discount, itemsGrossTotal, dpLabel, dpAmount, notes, ppnIncluded };
  }

  async exportExcel(id: number): Promise<{ buffer: Buffer; filename: string }> {
    const [ctx, lh] = await Promise.all([
      this.resolveInvoiceExportContext(id),
      this.letterhead.resolve(),
    ]);
    const { buildQuotationXlsx } = await import("../crm/quotation-excel.js");
    const buffer = await buildQuotationXlsx({
      quoteNo: ctx.row.number,
      date: ctx.row.date,
      city: ctx.meta.city || ctx.quoteMeta?.city || lh.city || "Bekasi",
      customerName: ctx.row.customer?.name || "-",
      customerAddress: ctx.meta.customerAddress || ctx.quoteMeta?.customerAddress || ctx.row.customer?.address || "Di Tempat",
      leadName: ctx.row.project?.name || ctx.row.clientPo?.number || "Pekerjaan",
      kopText: ctx.meta.kopText || ctx.quoteMeta?.kopText,
      letterhead: lh,
      subject: this.exportSubject(ctx.row, ctx.meta.subject),
      intro: ctx.meta.intro || "Bersama surat ini kami sampaikan invoice penagihan untuk pekerjaan berikut :",
      items: ctx.items,
      total: ctx.itemsGrossTotal > 0 ? ctx.itemsGrossTotal : Number(ctx.row.amount),
      discount: ctx.discount,
      ppn: Number(ctx.row.ppn),
      grandTotal: Number(ctx.row.total),
      ...this.exportPphFields(ctx.row),
      ppnIncluded: ctx.ppnIncluded,
      dpLabel: ctx.dpLabel,
      dpAmount: ctx.dpAmount,
      notes: ctx.notes,
      signerName: ctx.meta.signerName || "Finance",
      signerTitle: ctx.meta.signerTitle || "Finance & Accounting",
    });

    const filename = `${ctx.row.isProforma ? "Proforma" : "Invoice"}-${ctx.row.number.replace(/\//g, "-")}.xlsx`;
    return { buffer, filename };
  }

  async exportPdf(id: number): Promise<{ buffer: Buffer; filename: string }> {
    const [ctx, lh] = await Promise.all([
      this.resolveInvoiceExportContext(id),
      this.letterhead.resolve(),
    ]);
    const { buildQuotationPdf } = await import("../crm/quotation-excel.js");
    const buffer = await buildQuotationPdf({
      quoteNo: ctx.row.number,
      date: ctx.row.date,
      city: ctx.meta.city || ctx.quoteMeta?.city || lh.city || "Bekasi",
      customerName: ctx.row.customer?.name || "-",
      customerAddress: ctx.meta.customerAddress || ctx.quoteMeta?.customerAddress || ctx.row.customer?.address || "Di Tempat",
      leadName: ctx.row.project?.name || ctx.row.clientPo?.number || "Pekerjaan",
      kopText: ctx.meta.kopText || ctx.quoteMeta?.kopText,
      kopLogoUrl: ctx.meta.kopLogoUrl || ctx.quoteMeta?.kopLogoUrl,
      letterhead: lh,
      subject: this.exportSubject(ctx.row, ctx.meta.subject),
      intro: ctx.meta.intro || "Bersama surat ini kami sampaikan invoice penagihan untuk pekerjaan berikut :",
      items: ctx.items,
      total: ctx.itemsGrossTotal > 0 ? ctx.itemsGrossTotal : Number(ctx.row.amount),
      discount: ctx.discount,
      ppn: Number(ctx.row.ppn),
      grandTotal: Number(ctx.row.total),
      ...this.exportPphFields(ctx.row),
      ppnIncluded: ctx.ppnIncluded,
      dpLabel: ctx.dpLabel,
      dpAmount: ctx.dpAmount,
      notes: ctx.notes,
      signerName: ctx.meta.signerName || "Finance",
      signerTitle: ctx.meta.signerTitle || "Finance & Accounting",
    });

    const filename = `${ctx.row.isProforma ? "Proforma" : "Invoice"}-${ctx.row.number.replace(/\//g, "-")}.pdf`;
    return { buffer, filename };
  }

  /** Klasifikasi item invoice untuk pemisahan pendapatan barang vs jasa. */
  private revenueItems(rawItems: any[]) {
    return invoiceRevenueItems(rawItems);
  }

  /**
   * Posting Jurnal Penerbitan Invoice Keluar (E1 / E2) + pelepasan uang muka (E2b) untuk invoice pelunasan.
   * Memakai repost(): bila nilai invoice berubah, jurnal lama dibalik & versi baru diposting; bila sama, tidak ada perubahan.
   */
  async postInvoiceJournalIfEligible(invoiceId: number, userId?: number): Promise<void> {
    try {
      const inv = await this.prisma.main.invoiceOut.findUnique({
        where: { id: invoiceId },
        include: { customer: true },
      });
      if (!inv || inv.status === "BATAL") return;
      // Proforma bukan tagihan resmi: tidak ada piutang / pendapatan / PPN keluaran.
      if (inv.isProforma) return;
      const hasPayment = Number(inv.paidAmount) > 0;
      if (inv.status === "DRAFT" && !hasPayment) return;

      const rawItems: any[] = Array.isArray((inv as any).items) ? (inv as any).items : [];
      const mappings = await this.mappingService.getAll();

      const targetDpp = Number(inv.amount || (Number(inv.total) - Number(inv.ppn || 0)));
      const pph = Number((inv as any).pph || 0);
      const dpPpnApplied = await this.appliedAdvancePpn(inv);
      const lines = (inv.type === "DP")
        ? PostingRules.buildCustomerDpLines(
            {
              number: inv.number,
              customerId: inv.customerId || 0,
              projectId: inv.projectId,
              dpp: targetDpp,
              ppn: Number(inv.ppn || 0),
              total: Number(inv.total),
              pph,
            },
            mappings,
          )
        : PostingRules.buildInvoiceOutLines(
            {
              id: inv.id,
              number: inv.number,
              type: inv.type,
              customerId: inv.customerId || 0,
              projectId: inv.projectId,
              dpp: targetDpp,
              ppn: Number(inv.ppn || 0),
              total: Number(inv.total),
              dpApplied: Number((inv as any).dpApplied || 0),
              dpPpnApplied,
              retentionPercent: Number((inv as any).retentionPercent || 0),
              retentionAmount: Number((inv as any).retentionAmount || 0),
              pph,
              items: this.revenueItems(rawItems),
            },
            mappings,
          );

      const effectiveDate = inv.date
        ? new Date(inv.date)
        : (inv.createdAt ? new Date(inv.createdAt) : new Date());
      const validDate = isNaN(effectiveDate.getTime()) ? new Date() : effectiveDate;

      await this.postingService.repost({
        sourceType: "InvoiceOut",
        sourceId: inv.id,
        event: "issued",
        source: "INVOICE_OUT",
        date: validDate,
        memo: `Penerbitan Invoice Penjualan ${inv.number}`,
        refNo: inv.number,
        projectId: inv.projectId,
        createdById: userId,
        lines,
      });

      // Uang muka dari proforma sudah dipotong lewat dpApplied; pelepasan DP berbasis invoice DP tidak boleh menggandakannya.
      if (inv.type === "PELUNASAN" && !(Number(inv.dpApplied || 0) > 0)) {
        await this.postDpRelease(inv, validDate, mappings, userId);
      }
    } catch (err) {
      console.error(`Posting invoice out #${invoiceId} error:`, err);
    }
  }

  /**
   * E2b: Saat invoice pelunasan terbit, uang muka (invoice DP) pada kontrak yang sama diakui menjadi pendapatan.
   * Kontrak yang sama = penawaran / SO / nomor induk invoice / invoice induk yang sama (bukan sekadar satu project).
   * Tiap DP hanya dilepas sekali (ditandai [dp:id] di memo jurnal).
   */
  private async postDpRelease(inv: InvoiceOut, date: Date, mappings: Record<string, string>, userId?: number) {
    const base = inv.number.match(/^(INV\/\d{4}\/\d{2}\/\d+)/i)?.[1] ?? null;
    const siblings = await this.findSiblingInvoices(inv);
    const dps = siblings.filter(
      (s) =>
        s.type === "DP" &&
        !s.isProforma &&
        s.status !== "BATAL" &&
        s.status !== "DRAFT" &&
        ((inv.quotationId && s.quotationId === inv.quotationId) ||
          (inv.clientPoId && s.clientPoId === inv.clientPoId) ||
          (base && s.number.startsWith(base)) ||
          (inv.parentInvoiceId && s.id === inv.parentInvoiceId)),
    );

    const otherReleases = await (this.prisma.main as any).journalEntry.findMany({
      where: { sourceType: "InvoiceOut", event: "dp-release", status: "POSTED", NOT: { sourceId: inv.id } },
      select: { memo: true },
    });
    const alreadyReleased = new Set<number>();
    for (const r of otherReleases) {
      const m = String(r.memo || "").match(/\[dp:([\d,]+)\]/);
      for (const idStr of m?.[1]?.split(",") ?? []) alreadyReleased.add(Number(idStr));
    }

    let amount = 0;
    let service = 0;
    const used: number[] = [];
    for (const d of dps) {
      if (alreadyReleased.has(d.id)) continue;
      const dDpp = Number(d.amount || Number(d.total) - Number(d.ppn || 0));
      const withheld = withheldTax({ dpp: dDpp, ppn: Number(d.ppn || 0), total: Number(d.total), pph: Number((d as any).pph || 0) });
      const advance = Math.max(0, Math.round(Number(d.total) + withheld - Number(d.ppn || 0)));
      if (advance <= 0) continue;
      const items = this.revenueItems(Array.isArray((d as any).items) ? (d as any).items : []);
      const itemsTotal = items.reduce((s, it) => s + it.amount, 0);
      const srvTotal = items.filter((it) => it.type === "SERVICE").reduce((s, it) => s + it.amount, 0);
      service += itemsTotal > 0 ? Math.round(advance * (srvTotal / itemsTotal)) : 0;
      amount += advance;
      used.push(d.id);
    }

    if (amount <= 0) {
      // Tidak ada DP (lagi) -> pastikan tidak ada sisa jurnal pelepasan versi lama
      await this.postingService.reverse("InvoiceOut", inv.id, "dp-release", "Tidak ada uang muka untuk dilepas", userId).catch(() => {});
      return;
    }

    await this.postingService.repost({
      sourceType: "InvoiceOut",
      sourceId: inv.id,
      event: "dp-release",
      source: "INVOICE_OUT",
      date,
      memo: `Pelepasan Uang Muka Penjualan ke Pendapatan via ${inv.number} [dp:${used.join(",")}]`,
      refNo: inv.number,
      projectId: inv.projectId,
      createdById: userId,
      lines: PostingRules.buildDpReleaseLines(
        { number: inv.number, customerId: inv.customerId || 0, projectId: inv.projectId, amount, serviceAmount: service },
        mappings,
      ),
    });
  }
}
