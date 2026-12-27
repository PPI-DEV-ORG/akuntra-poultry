import { can } from "../rbac/permissions.js";
import { PETTY_CASH_SOURCE, pettyCashFreeWallet } from "./petty-cash-wallet.js";
import { buildPettyCashSpendLines, pettyCashUsage } from "../accounting/cash-advance.rules.js";
import { projectIdForSurvey } from "../accounting/project-cost.rules.js";
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { ApprovalsService } from "../approvals/approvals.service.js";
import { PostingService } from "../accounting/posting.service.js";
import { MappingService } from "../accounting/mapping.service.js";
import { PostingRules } from "../accounting/posting.rules.js";
import { paginate, type PageQuery } from "../common/dto/page-query.js";
import { orderBy, pageSkip } from "../common/utils/query.js";
import type { ApprovalStatus } from "../generated/prisma/client.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import { BulkPayReimbursementDto, ExpenseDto, ExpenseStatusDto } from "./dto.js";

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly approvals: ApprovalsService,
    private readonly postingService: PostingService,
    private readonly mappingService: MappingService,
  ) {
    this.approvals.onChange("PENGELUARAN", (entityId, status) => this.onApproval(entityId, status));
  }

  private async syncSurveyCost(surveyId: number | null | undefined) {
    if (!surveyId) return;
    try {
      this.notifications.dataChange("surveys", "update", surveyId);
    } catch {}
  }

  private async syncPocCost(pocReportId: number | null | undefined) {
    if (!pocReportId) return;
    try {
      const expenses = await this.prisma.main.expense.findMany({
        where: { pocReportId, status: { not: "DITOLAK" } },
        select: { amount: true },
      });
      const total = expenses.reduce((sum, e) => sum + Number(e.amount), 0);
      await this.prisma.main.pocReport.update({
        where: { id: pocReportId },
        data: { actualCost: total },
      });
      this.notifications.dataChange("poc-reports", "update", pocReportId);
    } catch {}
  }

  private async where(
    q: PageQuery & {
      status?: string;
      reporterId?: number;
      projectId?: number;
      surveyId?: number;
      deliveryNoteId?: number;
      pocReportId?: number;
      visitReportId?: number;
      maintenanceReportId?: number;
      fundingSource?: string;
      from?: string;
      to?: string;
    },
    user: RequestUser,
  ) {
    const role = (user.role || "").toUpperCase();
    const scope =
      ["SUPER_ADMIN", "FINANCE", "BOS", "ADMIN"].includes(role) ||
      q.surveyId ||
      // semua pengeluaran satu proyek hanya untuk pengelola proyek (PM / pimpinan); karyawan lain tetap miliknya sendiri
      (q.projectId && can(user.role, "projects", "U")) ||
      q.pocReportId ||
      q.visitReportId ||
      q.maintenanceReportId
        ? {}
        : { reporterId: user.id };
    return {
      ...scope,
      ...(q.status ? { status: q.status as never } : {}),
      ...(q.reporterId ? { reporterId: q.reporterId } : {}),
      ...(q.projectId ? { projectId: q.projectId } : {}),
      ...(q.surveyId ? { surveyId: q.surveyId } : {}),
      ...(q.pocReportId ? { pocReportId: q.pocReportId } : {}),
      ...(q.visitReportId ? { visitReportId: q.visitReportId } : {}),
      ...(q.maintenanceReportId ? { maintenanceReportId: q.maintenanceReportId } : {}),
      ...(q.fundingSource ? { fundingSource: q.fundingSource } : {}),
      ...(q.deliveryNoteId ? { deliveryNoteId: q.deliveryNoteId } : {}),
      ...(q.from || q.to
        ? { date: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } }
        : {}),
      ...(q.q ? { OR: [{ description: { contains: q.q } }, { reporter: { name: { contains: q.q } } }] } : {}),
    };
  }

  async list(
    q: PageQuery & {
      status?: string;
      reporterId?: number;
      projectId?: number;
      surveyId?: number;
      deliveryNoteId?: number;
      from?: string;
      to?: string;
    },
    user: RequestUser,
  ) {
    const where = await this.where(q, user);
    const [items, total] = await Promise.all([
      this.prisma.main.expense.findMany({
        where,
        include: {
          reporter: { select: { id: true, name: true, role: true, bankName: true, bankAccountNo: true, bankAccountName: true } },
          category: { select: { id: true, name: true } },
          costCenter: { select: { id: true, name: true } },
          project: { select: { id: true, name: true } },
          survey: { select: { id: true, location: true, lead: { select: { id: true, name: true } } } },
          deliveryNote: { select: { id: true, number: true } },
          pocReport: { select: { id: true, number: true, title: true } },
          visitReport: { select: { id: true, number: true, title: true } },
          maintenanceReport: { select: { id: true, number: true, title: true } },
        },
        orderBy: orderBy(q.sort, q.dir, ["date", "createdAt"], "date"),
        ...pageSkip(q),
      }),
      this.prisma.main.expense.count({ where }),
    ]);

    // Ambil metadata file untuk receiptFileId dan paidFileId
    const fileIds = Array.from(
      new Set(
        items
          .flatMap((it) => [it.receiptFileId, it.paidFileId])
          .filter((id): id is number => typeof id === "number" && id > 0),
      ),
    );
    const files = fileIds.length
      ? await this.prisma.main.file.findMany({
          where: { id: { in: fileIds } },
          select: { id: true, originalName: true, mimeType: true, size: true },
        })
      : [];
    const fileMap = new Map(files.map((f) => [f.id, f]));

    const enriched = items.map((it) => ({
      ...it,
      receiptFile: it.receiptFileId ? fileMap.get(it.receiptFileId) ?? null : null,
      paidFile: it.paidFileId ? fileMap.get(it.paidFileId) ?? null : null,
    }));

    return paginate(enriched, total, q);
  }

  async get(id: number) {
    const row = await this.prisma.main.expense.findUnique({
      where: { id },
      include: {
        reporter: { select: { id: true, name: true, role: true, bankName: true, bankAccountNo: true, bankAccountName: true } },
        category: true,
        costCenter: true,
        project: { select: { id: true, name: true } },
        survey: { select: { id: true, location: true, lead: { select: { id: true, name: true } } } },
        deliveryNote: { select: { id: true, number: true } },
        pocReport: { select: { id: true, number: true, title: true } },
        visitReport: { select: { id: true, number: true, title: true } },
        maintenanceReport: { select: { id: true, number: true, title: true } },
      },
    });
    if (!row) throw new NotFoundException("Pengeluaran tidak ditemukan");
    const [approval, receiptFile, paidFile] = await Promise.all([
      this.approvals.getFor("PENGELUARAN", id),
      row.receiptFileId
        ? this.prisma.main.file.findUnique({
            where: { id: row.receiptFileId },
            select: { id: true, originalName: true, mimeType: true, size: true },
          })
        : null,
      row.paidFileId
        ? this.prisma.main.file.findUnique({
            where: { id: row.paidFileId },
            select: { id: true, originalName: true, mimeType: true, size: true },
          })
        : null,
    ]);
    return { ...row, approval, receiptFile, paidFile };
  }

  async create(dto: ExpenseDto, user: RequestUser) {
    let costCenterId = dto.projectId ? undefined : dto.costCenterId;
    if (!dto.projectId && !dto.surveyId && !dto.deliveryNoteId && !dto.pocReportId && !dto.visitReportId && !dto.maintenanceReportId && !costCenterId) {
      const cc = await this.prisma.main.costCenter.findFirst();
      costCenterId = cc?.id;
    }

    const amount = dto.amount ?? 0;
    if (!Number.isFinite(Number(amount)) || Number(amount) < 0 || Number(amount) > 1_000_000_000_000) {
      throw new BadRequestException("Nominal pengeluaran tidak valid atau melebihi batas maksimum.");
    }
    const description = dto.description || "Pengeluaran operasional";
    const date = dto.date ? new Date(dto.date) : new Date();
    const isPettyCash = dto.fundingSource === PETTY_CASH_SOURCE;
    if (isPettyCash) {
      const { freeAvailable, lockedInAdvances } = await pettyCashFreeWallet(this.prisma.main, user.id);
      if (Number(amount) > freeAvailable) {
        if (lockedInAdvances > 0) {
          throw new BadRequestException(
            `Saldo dompet petty cash bebas hanya Rp${freeAvailable.toLocaleString("id-ID")}. Dana Rp${lockedInAdvances.toLocaleString("id-ID")} masih terikat di petty cash tugas — catat nota di menu Petty Cash (dokumen tugas terkait), atau minta Finance menyelesaikannya dengan simpan sisa ke saldo dompet bebas.`,
          );
        }
        throw new BadRequestException(
          `Saldo petty cash Anda tidak cukup (tersedia Rp${freeAvailable.toLocaleString("id-ID")}). Minta Finance mengisi saldo terlebih dahulu.`,
        );
      }
    }

    const row = await this.prisma.main.expense.create({
      data: {
        date,
        reporterId: user.id,
        categoryId: dto.categoryId,
        amount,
        description,
        projectId: dto.projectId,
        surveyId: dto.surveyId,
        deliveryNoteId: dto.deliveryNoteId,
        pocReportId: dto.pocReportId,
        visitReportId: dto.visitReportId,
        maintenanceReportId: dto.maintenanceReportId,
        fundingSource: dto.fundingSource ?? "PERUSAHAAN",
        reimbursementStatus: dto.fundingSource === "TALANGAN_PRIBADI" ? (dto.reimbursementStatus ?? "DRAFT") : null,
        paymentMethod: dto.paymentMethod,
        approvedAmount: dto.approvedAmount,
        paidAmount: dto.paidAmount,
        adminFee: !isPettyCash && dto.adminFee && dto.adminFee > 0 ? Math.round(dto.adminFee) : null,
        receiptFileIds: dto.receiptFileIds,
        costCenterId,
        receiptFileId: dto.receiptFileId,
        paidFileId: dto.paidFileId,
        status: dto.status ?? "DILAPORKAN",
      },
      include: {
        reporter: { select: { id: true, name: true, role: true, bankName: true, bankAccountNo: true, bankAccountName: true } },
        category: { select: { id: true, name: true } },
        costCenter: { select: { id: true, name: true } },
        project: { select: { id: true, name: true } },
        survey: { select: { id: true, location: true, lead: { select: { id: true, name: true } } } },
        pocReport: { select: { id: true, number: true, title: true } },
        visitReport: { select: { id: true, number: true, title: true } },
        maintenanceReport: { select: { id: true, number: true, title: true } },
      },
    });

    if (dto.receiptFileId) {
      await this.prisma.main.file.update({
        where: { id: dto.receiptFileId },
        data: { refType: "expense", refId: String(row.id) },
      }).catch(() => {});
    }

    if (dto.surveyId) {
      await this.syncSurveyCost(dto.surveyId);
    }
    if (dto.pocReportId) {
      await this.syncPocCost(dto.pocReportId);
    }

    await this.approvals.request({
      kind: "PENGELUARAN",
      entityId: row.id,
      title: `${isPettyCash ? "Pemakaian petty cash" : "Pengeluaran"} ${row.project?.name ?? "harian"} — Rp${amount}`,
      amount: Number(amount),
      requestedBy: user,
      href: `/expenses/${row.id}`,
    });

    await this.audit.log({
      actor: user,
      action: "BUAT_PENGELUARAN",
      entityType: "expense",
      entityId: row.id,
      detail: `Rp${amount} — ${description.slice(0, 120)}`,
    });
    this.notifications.dataChange("expenses", "create", row.id);
    const receiptFile = dto.receiptFileId
      ? await this.prisma.main.file.findUnique({
          where: { id: dto.receiptFileId },
          select: { id: true, originalName: true, mimeType: true, size: true },
        })
      : null;
    return { ...row, receiptFile, paidFile: null };
  }

  async update(id: number, dto: ExpenseDto, user: RequestUser) {
    const row = await this.prisma.main.expense.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Pengeluaran tidak ditemukan");
    if (row.cashAdvanceId) {
      throw new BadRequestException("Pengeluaran ini berasal dari laporan petty cash dan dikelola lewat menu Petty Cash.");
    }
    const role = (user.role || "").toUpperCase();
    const isReporter = !row.reporterId || row.reporterId === user.id;
    const canEditExpense =
      ["SUPER_ADMIN", "FINANCE", "BOS", "ADMIN"].includes(role) ||
      (["SALES", "PROCUREMENT", "PM", "TEKNISI", "SE"].includes(role) && isReporter && row.status !== "DIBAYAR");
    if (!canEditExpense) {
      throw new BadRequestException("Hanya Finance atau pelapor pengeluaran yang memiliki hak untuk mengubah data pengeluaran ini");
    }

    const nextSource = dto.fundingSource !== undefined ? dto.fundingSource : row.fundingSource;
    if (nextSource === PETTY_CASH_SOURCE && row.status === "DILAPORKAN") {
      const nextAmount = Number(dto.amount ?? row.amount);
      // saldo dompet bebas sudah dikurangi nilai lama pengeluaran ini (bila sebelumnya juga petty cash)
      const { freeAvailable, lockedInAdvances } = await pettyCashFreeWallet(this.prisma.main, row.reporterId);
      const effectiveFree = freeAvailable + (row.fundingSource === PETTY_CASH_SOURCE ? Number(row.amount) : 0);
      if (nextAmount > effectiveFree) {
        if (lockedInAdvances > 0) {
          throw new BadRequestException(
            `Saldo dompet petty cash bebas hanya Rp${effectiveFree.toLocaleString("id-ID")}. Dana Rp${lockedInAdvances.toLocaleString("id-ID")} terikat di petty cash tugas — catat nota di menu Petty Cash, atau minta Finance menyelesaikannya dengan simpan sisa ke saldo dompet bebas.`,
          );
        }
        throw new BadRequestException(`Saldo petty cash tidak cukup (tersedia Rp${effectiveFree.toLocaleString("id-ID")})`);
      }
    }

    if (dto.receiptFileId && dto.receiptFileId !== row.receiptFileId) {
      await this.prisma.main.file.update({
        where: { id: dto.receiptFileId },
        data: { refType: "expense", refId: String(id) },
      }).catch(() => {});
    }
    if (dto.paidFileId && dto.paidFileId !== row.paidFileId) {
      await this.prisma.main.file.update({
        where: { id: dto.paidFileId },
        data: { refType: "expense-paid", refId: String(id) },
      }).catch(() => {});
    }

    const nextPaidAccountCode =
      dto.paidAccountCode !== undefined ? dto.paidAccountCode || null : row.paidAccountCode;
    let nextPaymentMethod = dto.paymentMethod !== undefined ? dto.paymentMethod : row.paymentMethod;
    if (dto.paidAccountCode && dto.paymentMethod === undefined) {
      const acc = await this.prisma.main.coaAccount.findUnique({
        where: { code: dto.paidAccountCode },
        select: { code: true, name: true },
      });
      if (acc) {
        nextPaymentMethod = acc.code === "1000.01" || /kas/i.test(acc.name) ? "Kas Kecil" : "Transfer Bank";
      }
    }

    const updated = await this.prisma.main.$transaction(async (tx) => {
      const saved = await tx.expense.update({
        where: { id },
        data: {
          date: dto.date ? new Date(dto.date) : row.date,
          categoryId: dto.categoryId !== undefined ? dto.categoryId : row.categoryId,
          amount: dto.amount ?? row.amount,
          description: dto.description ?? row.description,
          projectId: dto.projectId !== undefined ? dto.projectId : row.projectId,
          surveyId: dto.surveyId !== undefined ? dto.surveyId : row.surveyId,
          deliveryNoteId: dto.deliveryNoteId !== undefined ? dto.deliveryNoteId : row.deliveryNoteId,
          pocReportId: dto.pocReportId !== undefined ? dto.pocReportId : row.pocReportId,
          visitReportId: dto.visitReportId !== undefined ? dto.visitReportId : row.visitReportId,
          maintenanceReportId: dto.maintenanceReportId !== undefined ? dto.maintenanceReportId : row.maintenanceReportId,
          fundingSource: dto.fundingSource !== undefined ? dto.fundingSource : row.fundingSource,
          reimbursementStatus: dto.reimbursementStatus !== undefined ? dto.reimbursementStatus : row.reimbursementStatus,
          paymentMethod: nextPaymentMethod,
          paidAccountCode: nextPaidAccountCode,
          approvedAmount: dto.approvedAmount !== undefined ? dto.approvedAmount : row.approvedAmount,
          paidAmount: dto.paidAmount !== undefined ? dto.paidAmount : row.paidAmount,
          adminFee:
            dto.adminFee !== undefined
              ? nextSource !== PETTY_CASH_SOURCE && dto.adminFee > 0
                ? Math.round(dto.adminFee)
                : null
              : row.adminFee,
          receiptFileIds: dto.receiptFileIds !== undefined ? dto.receiptFileIds : row.receiptFileIds,
          costCenterId: dto.costCenterId !== undefined ? dto.costCenterId : row.costCenterId,
          receiptFileId: dto.receiptFileId !== undefined ? dto.receiptFileId : row.receiptFileId,
          paidFileId: dto.paidFileId !== undefined ? dto.paidFileId : row.paidFileId,
          ...(dto.status ? { status: dto.status } : {}),
        },
        include: {
          reporter: { select: { id: true, name: true, role: true, bankName: true, bankAccountNo: true, bankAccountName: true } },
          category: { select: { id: true, name: true } },
          costCenter: { select: { id: true, name: true } },
          project: { select: { id: true, name: true } },
          survey: { select: { id: true, location: true, lead: { select: { id: true, name: true } } } },
          pocReport: { select: { id: true, number: true, title: true } },
          visitReport: { select: { id: true, number: true, title: true } },
          maintenanceReport: { select: { id: true, number: true, title: true } },
        },
      });

      if (saved.status === "DISETUJUI" || saved.status === "DIBAYAR") {
        await this.syncExpenseJournals(tx, saved, "repost", user.id);
      }

      return saved;
    });

    if (updated.surveyId) {
      await this.syncSurveyCost(updated.surveyId);
    }
    if (row.surveyId && row.surveyId !== updated.surveyId) {
      await this.syncSurveyCost(row.surveyId);
    }
    if (updated.pocReportId) {
      await this.syncPocCost(updated.pocReportId);
    }
    if (row.pocReportId && row.pocReportId !== updated.pocReportId) {
      await this.syncPocCost(row.pocReportId);
    }

    await this.audit.log({
      actor: user,
      action: "UBAH_PENGELUARAN",
      entityType: "expense",
      entityId: id,
      detail: `Rp${updated.amount} — ${updated.description.slice(0, 120)}`,
    });
    this.notifications.dataChange("expenses", "update", id);
    const [receiptFile, paidFile] = await Promise.all([
      updated.receiptFileId
        ? this.prisma.main.file.findUnique({
            where: { id: updated.receiptFileId },
            select: { id: true, originalName: true, mimeType: true, size: true },
          })
        : null,
      updated.paidFileId
        ? this.prisma.main.file.findUnique({
            where: { id: updated.paidFileId },
            select: { id: true, originalName: true, mimeType: true, size: true },
          })
        : null,
    ]);
    return { ...updated, receiptFile, paidFile };
  }

  async bulkPayReimbursement(dto: BulkPayReimbursementDto, user: RequestUser) {
    const role = (user.role || "").toUpperCase();
    if (!["SUPER_ADMIN", "BOS", "ADMIN", "FINANCE"].includes(role) && !can(user.role, "expenses", "P")) {
      throw new ForbiddenException("Hanya Finance / Admin yang boleh membayar reimbursement sekaligus.");
    }

    const ids = Array.from(new Set((dto.expenseIds ?? []).map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0)));
    if (ids.length === 0) {
      throw new BadRequestException("Pilih minimal 1 pengeluaran reimbursement.");
    }

    const rows = await this.prisma.main.expense.findMany({
      where: { id: { in: ids } },
      include: { reporter: { select: { id: true, name: true } } },
      orderBy: { id: "asc" },
    });
    if (rows.length !== ids.length) {
      throw new NotFoundException("Sebagian pengeluaran yang dipilih tidak ditemukan.");
    }

    const reporterIds = new Set(rows.map((r) => r.reporterId));
    if (reporterIds.size !== 1) {
      throw new BadRequestException("Pembayaran reimbursement sekaligus hanya bisa untuk 1 pelapor (karyawan) yang sama.");
    }

    for (const r of rows) {
      if (r.cashAdvanceId) {
        throw new BadRequestException(`Pengeluaran #${r.id} berasal dari laporan petty cash, bukan reimbursement.`);
      }
      if (r.fundingSource !== "TALANGAN_PRIBADI") {
        throw new BadRequestException(`Pengeluaran #${r.id} bukan Talangan Pribadi (Reimbursement).`);
      }
      if (!["DILAPORKAN", "DISETUJUI"].includes(r.status)) {
        throw new BadRequestException(`Pengeluaran #${r.id} berstatus ${r.status} dan tidak bisa dibayar.`);
      }
    }

    const mappings = await this.mappingService.getAll();
    const resolvedPaidAccount = this.resolveExpensePayAccount(dto.paidAccountCode, dto.paymentMethod, mappings);
    const acc = await this.prisma.main.coaAccount.findUnique({
      where: { code: resolvedPaidAccount },
      select: { code: true, name: true, isCash: true, isPostable: true, status: true },
    });
    if (!acc || !acc.isPostable || acc.status !== "AKTIF") {
      throw new BadRequestException("Akun sumber pembayaran tidak valid atau tidak aktif.");
    }

    const paymentMethod =
      dto.paymentMethod?.trim() ||
      (acc.code === "1000.01" || /kas/i.test(acc.name) ? "Kas Kecil" : "Transfer Bank");
    const adminFee = Math.max(0, Math.round(Number(dto.adminFee || 0)));
    if (adminFee > 1_000_000_000_000) {
      throw new BadRequestException("Biaya admin tidak valid.");
    }

    const paidAt = new Date();
    const totalAmount = rows.reduce((s, r) => s + Math.round(Number(r.amount || 0)), 0);
    const reporter = rows[0]!.reporter;

    const updatedRows = await this.prisma.main.$transaction(async (tx) => {
      const savedList = [];
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]!;
        // Biaya admin transfer dicatat 1x saja di item pertama agar COA 7200.01 tidak dobel
        const itemAdminFee = i === 0 && adminFee > 0 ? adminFee : null;
        let resolvedProjectId = r.projectId;
        if (!resolvedProjectId && r.surveyId) {
          const pid = await projectIdForSurvey(tx, r.surveyId).catch(() => null);
          if (pid) resolvedProjectId = pid;
        }
        const saved = await tx.expense.update({
          where: { id: r.id },
          data: {
            status: "DIBAYAR",
            ...(resolvedProjectId !== r.projectId ? { projectId: resolvedProjectId } : {}),
            paidAt,
            paidById: user.id,
            paidAmount: r.amount,
            adminFee: itemAdminFee,
            paidAccountCode: resolvedPaidAccount,
            paymentMethod,
            reimbursementStatus: "DIBAYAR",
            ...(dto.paidFileId ? { paidFileId: dto.paidFileId } : {}),
          },
          include: { reporter: { select: { id: true, name: true } } },
        });
        await this.syncExpenseJournals(tx, saved, "post", user.id, mappings);
        savedList.push(saved);
      }

      // Selesaikan approval & step-nya yang masih MENUNGGU agar tidak menggantung di halaman Persetujuan
      const pendingApprovals = await tx.approval.findMany({
        where: { kind: "PENGELUARAN", entityId: { in: ids }, status: "MENUNGGU" },
        select: { id: true },
      });
      if (pendingApprovals.length > 0) {
        const approvalIds = pendingApprovals.map((a) => a.id);
        const approvalNote = (dto.note?.trim() || "Disetujui & dibayar sekaligus").slice(0, 191);
        await tx.approvalStep.updateMany({
          where: { approvalId: { in: approvalIds }, status: "MENUNGGU" },
          data: { status: "DISETUJUI", decidedById: user.id, decidedAt: paidAt, reason: approvalNote },
        });
        await tx.approval.updateMany({
          where: { id: { in: approvalIds } },
          data: { status: "DISETUJUI", reason: approvalNote },
        });
      }

      return savedList;
    });

    if (dto.paidFileId) {
      await this.prisma.main.file
        .update({
          where: { id: dto.paidFileId },
          data: { refType: "expense-paid", refId: String(ids[0]) },
        })
        .catch(() => {});
    }

    const surveyIds = Array.from(new Set(rows.map((r) => r.surveyId).filter((x): x is number => x != null)));
    const pocIds = Array.from(new Set(rows.map((r) => r.pocReportId).filter((x): x is number => x != null)));
    for (const sid of surveyIds) await this.syncSurveyCost(sid);
    for (const pid of pocIds) await this.syncPocCost(pid);

    await this.audit.log({
      actor: user,
      action: "BAYAR_REIMBURSEMENT_SEKALIGUS",
      entityType: "expense",
      entityId: ids[0]!,
      detail: `${ids.length} reimbursement (${ids.map((x) => `#${x}`).join(", ")}) untuk ${reporter.name} total Rp${totalAmount.toLocaleString("id-ID")}${adminFee > 0 ? ` + adm Rp${adminFee.toLocaleString("id-ID")}` : ""} via ${resolvedPaidAccount}${dto.note?.trim() ? ` (${dto.note.trim()})` : ""}`,
    });

    await this.notifications.notify({
      userIds: [reporter.id],
      kind: "APPROVAL",
      text: `${ids.length} klaim reimbursement Anda senilai total Rp${totalAmount.toLocaleString("id-ID")} telah dibayar Finance.`,
      href: "/expenses",
    });
    this.notifications.dataChange("expenses", "status");
    this.notifications.dataChange("approvals", "status");

    return {
      count: updatedRows.length,
      totalAmount,
      adminFee,
      totalTransferred: totalAmount + adminFee,
      reporter,
      paidAccountCode: resolvedPaidAccount,
      expenseIds: ids,
    };
  }

  async setStatus(id: number, dto: ExpenseStatusDto, user: RequestUser) {
    const row = await this.prisma.main.expense.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Pengeluaran tidak ditemukan");
    if (row.cashAdvanceId) {
      throw new BadRequestException("Pengeluaran ini berasal dari laporan petty cash dan dikelola lewat menu Petty Cash.");
    }

    if (dto.paidFileId) {
      await this.prisma.main.file.update({
        where: { id: dto.paidFileId },
        data: { refType: "expense-paid", refId: String(id) },
      }).catch(() => {});
    }

    // Pemakaian petty cash: uangnya sudah dipegang karyawan, jadi "disetujui" = langsung selesai (tanpa pembayaran lagi).
    const isPettyCash = row.fundingSource === PETTY_CASH_SOURCE;
    const effStatus = isPettyCash && (dto.status === "DISETUJUI" || dto.status === "DIBAYAR") ? "DIBAYAR" : dto.status;

    // Jika tetap DIBAYAR, cukup lengkapi bukti bayar tanpa membuat jurnal / kas keluar baru.
    if (row.status === "DIBAYAR" && effStatus === "DIBAYAR") {
      const kept = await this.prisma.main.expense.update({
        where: { id },
        data: { ...(dto.paidFileId ? { paidFileId: dto.paidFileId } : {}) },
        include: { reporter: { select: { id: true, name: true } } },
      });
      const [receiptFile, paidFile] = await Promise.all([
        kept.receiptFileId
          ? this.prisma.main.file.findUnique({
              where: { id: kept.receiptFileId },
              select: { id: true, originalName: true, mimeType: true, size: true },
            })
          : null,
        kept.paidFileId
          ? this.prisma.main.file.findUnique({
              where: { id: kept.paidFileId },
              select: { id: true, originalName: true, mimeType: true, size: true },
            })
          : null,
      ]);
      return { ...kept, receiptFile, paidFile };
    }
    if (dto.status === "DIBAYAR" && row.status === "DITOLAK") {
      throw new BadRequestException("Pengeluaran yang ditolak tidak bisa dibayar");
    }

    const isPaid = Boolean(effStatus === "DIBAYAR");
    const revertingAll =
      (row.status === "DISETUJUI" || row.status === "DIBAYAR") &&
      (effStatus === "DITOLAK" || effStatus === "DILAPORKAN");
    const revertingPaidOnly = row.status === "DIBAYAR" && effStatus === "DISETUJUI";

    // Bungkus pembalikan/posting jurnal & update status dalam satu $transaction agar atomik (409 CLOSED membatalkan keduanya)
    const mappings = await this.mappingService.getAll();
    const effPaymentMethod = dto.paymentMethod ?? row.paymentMethod;
    const resolvedPaidAccount = !isPettyCash
      ? this.resolveExpensePayAccount(dto.paidAccountCode ?? row.paidAccountCode, effPaymentMethod, mappings)
      : null;

    const updated = await this.prisma.main.$transaction(async (tx) => {
      if (revertingAll) {
        await this.postingService.reverseAllForSource(
          "Expense",
          id,
          `Pengeluaran ${effStatus === "DITOLAK" ? "ditolak" : "dikembalikan ke dilaporkan"}`,
          user.id,
          tx,
        );
      } else if (revertingPaidOnly) {
        await this.postingService.reverse(
          "Expense",
          id,
          "paid",
          "Pembayaran pengeluaran dibatalkan",
          user.id,
          tx,
        );
      }

      // Biaya survey untuk prospek yang sudah menjadi project = biaya project (HPP project)
      let resolvedProjectId = row.projectId;
      if (!resolvedProjectId && row.surveyId && (effStatus === "DISETUJUI" || effStatus === "DIBAYAR")) {
        const pid = await projectIdForSurvey(tx, row.surveyId).catch(() => null);
        if (pid) resolvedProjectId = pid;
      }

      const saved = await tx.expense.update({
        where: { id },
        data: {
          status: effStatus,
          ...(resolvedProjectId !== row.projectId ? { projectId: resolvedProjectId } : {}),
          ...(dto.reason ? { rejectReason: dto.reason } : {}),
          ...(dto.paidFileId ? { paidFileId: dto.paidFileId } : {}),
          ...(isPaid
            ? {
                paidAt: row.paidAt ?? new Date(),
                paidById: user.id,
                paidAmount: row.amount,
                adminFee: isPettyCash
                  ? null
                  : dto.adminFee !== undefined
                    ? dto.adminFee > 0
                      ? Math.round(dto.adminFee)
                      : null
                    : row.adminFee,
                reimbursementStatus: row.fundingSource === "TALANGAN_PRIBADI" ? "DIBAYAR" : undefined,
                paidAccountCode: isPettyCash ? null : resolvedPaidAccount,
              }
            : revertingAll || revertingPaidOnly
              ? {
                  paidAt: null,
                  paidById: null,
                  paidAmount: null,
                  ...(row.fundingSource === "TALANGAN_PRIBADI"
                    ? {
                        reimbursementStatus:
                          effStatus === "DITOLAK"
                            ? "REJECTED"
                            : effStatus === "DISETUJUI"
                              ? "APPROVED"
                              : "SUBMITTED",
                      }
                    : {}),
                }
              : {}),
          ...(dto.paymentMethod ? { paymentMethod: dto.paymentMethod } : {}),
          ...(dto.fundingSource && !isPettyCash ? { fundingSource: dto.fundingSource } : {}),
          ...(!isPaid && dto.paidAccountCode && !isPettyCash ? { paidAccountCode: dto.paidAccountCode } : {}),
        },
        include: { reporter: { select: { id: true, name: true } } },
      });

      if (effStatus === "DISETUJUI" || effStatus === "DIBAYAR") {
        await this.syncExpenseJournals(tx, saved, "post", user.id, mappings);
      }

      return saved;
    });

    if (row.surveyId) {
      await this.syncSurveyCost(row.surveyId);
    }
    if (row.pocReportId) {
      await this.syncPocCost(row.pocReportId);
    }

    await this.audit.log({
      actor: user,
      action: "UBAH_STATUS_PENGELUARAN",
      entityType: "expense",
      entityId: id,
      detail: `${row.status} → ${effStatus}${dto.reason ? ` (${dto.reason})` : ""}`,
    });
    await this.notifications.notify({
      userIds: [row.reporterId],
      kind: "APPROVAL",
      text: isPettyCash && effStatus === "DIBAYAR"
        ? `Pemakaian petty cash #${id} diverifikasi Finance. Saldo petty cash Anda berkurang Rp${Number(row.amount).toLocaleString("id-ID")}.`
        : `Pengeluaran #${id}: ${effStatus}${dto.reason ? ` — ${dto.reason}` : ""}`,
      href: `/expenses/${id}`,
    });
    const pendingAppr = await this.approvals.getFor("PENGELUARAN", id);
    if (pendingAppr && pendingAppr.status === "MENUNGGU") {
      if (effStatus === "DISETUJUI" || effStatus === "DIBAYAR") {
        await this.approvals.decide(pendingAppr.id, user, true, dto.reason).catch(() => {});
      } else if (dto.status === "DITOLAK") {
        await this.approvals.decide(pendingAppr.id, user, false, dto.reason).catch(() => {});
      }
    }

    this.notifications.dataChange("expenses", "status", updated.id);
    const [receiptFile, paidFile] = await Promise.all([
      updated.receiptFileId
        ? this.prisma.main.file.findUnique({
            where: { id: updated.receiptFileId },
            select: { id: true, originalName: true, mimeType: true, size: true },
          })
        : null,
      updated.paidFileId
        ? this.prisma.main.file.findUnique({
            where: { id: updated.paidFileId },
            select: { id: true, originalName: true, mimeType: true, size: true },
          })
        : null,
    ]);
    return { ...updated, receiptFile, paidFile };
  }

  async remove(id: number, user: RequestUser) {
    const row = await this.prisma.main.expense.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Pengeluaran tidak ditemukan");
    if (row.cashAdvanceId) {
      throw new BadRequestException("Pengeluaran ini berasal dari laporan petty cash dan dikelola lewat menu Petty Cash.");
    }
    if (row.status === "DIBAYAR") {
      throw new BadRequestException("Pengeluaran yang sudah dibayar tidak bisa dihapus (kas sudah keluar). Buat jurnal koreksi bila perlu.");
    }
    await this.prisma.main.$transaction(async (tx) => {
      // Beban yang sudah diakui (disetujui) dibalik dulu agar tidak tertinggal di buku besar
      await this.postingService.reverseAllForSource("Expense", id, "Pengeluaran dihapus", user.id, tx);
      await tx.approval.deleteMany({ where: { kind: "PENGELUARAN", entityId: id } });
      await tx.expense.delete({ where: { id } });
    });
    if (row.surveyId) {
      await this.syncSurveyCost(row.surveyId);
    }
    if (row.pocReportId) {
      await this.syncPocCost(row.pocReportId);
    }
    await this.audit.log({
      actor: user,
      action: "HAPUS_PENGELUARAN",
      entityType: "expense",
      entityId: id,
      detail: `Pengeluaran #${id} dihapus`,
    });
    this.notifications.dataChange("expenses", "delete", id);
    return { id, deleted: true };
  }

  private resolveExpensePayAccount(
    paidAccountCode: string | null | undefined,
    paymentMethod: string | null | undefined,
    mappings: Record<string, string>,
  ): string {
    const explicit = (paidAccountCode || "").trim();
    if (explicit) return explicit;
    if (paymentMethod && /kas\s*kecil|tunai|cash/i.test(paymentMethod)) {
      return mappings.CASH_PETTY || "1000.01";
    }
    return mappings.CASH_DEFAULT || "1000.02";
  }

  /**
   * Sinkronisasi jurnal pengeluaran secara atomik di dalam transaksi pemanggil.
   * mode "post": membuat jurnal baru jika belum ada; mode "repost": memperbarui jurnal saat sumber kas / nominal / kategori diubah.
   */
  private async syncExpenseJournals(
    tx: any,
    exp: {
      id: number;
      date: Date;
      paidAt?: Date | null;
      amount: unknown;
      adminFee?: unknown;
      description?: string | null;
      status: string;
      fundingSource?: string | null;
      paymentMethod?: string | null;
      paidAccountCode?: string | null;
      categoryId?: number | null;
      reporterId: number;
      projectId?: number | null;
      surveyId?: number | null;
      deliveryNoteId?: number | null;
      reporter?: { name?: string | null } | null;
    },
    mode: "post" | "repost",
    actorId: number | null,
    preloadedMappings?: Record<string, string>,
  ) {
    const mappings = preloadedMappings ?? (await this.mappingService.getAll());
    const cat = exp.categoryId
      ? await tx.expenseCategory.findUnique({ where: { id: exp.categoryId } })
      : null;
    const expenseCoa = cat?.coaAccount || undefined;
    const expCode = `EXP-${String(exp.id).padStart(3, "0")}`;
    const who =
      exp.reporter?.name ||
      (await tx.user.findUnique({ where: { id: exp.reporterId }, select: { name: true } }))?.name ||
      undefined;
    const what = exp.description || cat?.name || undefined;
    const isPettyCash = exp.fundingSource === PETTY_CASH_SOURCE;
    const runPost = (req: Parameters<PostingService["post"]>[0]) =>
      mode === "repost" ? this.postingService.repost(req, tx) : this.postingService.post(req, tx);

    if (isPettyCash) {
      if (exp.status !== "DIBAYAR") return;
      const usage = pettyCashUsage({
        survey: exp.surveyId
          ? await tx.survey.findUnique({
              where: { id: exp.surveyId },
              select: { location: true, lead: { select: { name: true } } },
            })
          : null,
        project: exp.projectId
          ? await tx.project.findUnique({ where: { id: exp.projectId }, select: { name: true } })
          : null,
        deliveryNote: exp.deliveryNoteId
          ? await tx.deliveryNote.findUnique({ where: { id: exp.deliveryNoteId }, select: { number: true } })
          : null,
      });
      await runPost({
        sourceType: "Expense",
        sourceId: exp.id,
        event: "approved",
        source: "EXPENSE",
        date: exp.date,
        memo: `Pemakaian petty cash ${expCode} — ${what || "operasional"}${usage ? ` untuk ${usage}` : ""} (${who || "Karyawan"})`,
        refNo: expCode,
        projectId: exp.projectId,
        createdById: actorId,
        lines: buildPettyCashSpendLines(
          {
            number: expCode,
            amount: Number(exp.amount),
            employeeId: exp.reporterId,
            employeeName: who,
            expenseAccountCode: expenseCoa,
            projectId: exp.projectId,
            description: exp.description,
            categoryName: cat?.name,
            usage,
          },
          mappings,
        ),
      });
      return;
    }

    if (exp.status === "DISETUJUI" || exp.status === "DIBAYAR") {
      const aLines = PostingRules.buildExpenseApprovedLines(
        {
          id: exp.id,
          number: expCode,
          amount: Number(exp.amount),
          expenseAccountCode: expenseCoa,
          projectId: exp.projectId,
          partyId: exp.reporterId,
          description: exp.description || undefined,
          reporterName: who,
          categoryName: cat?.name || undefined,
        },
        mappings,
      );
      await runPost({
        sourceType: "Expense",
        sourceId: exp.id,
        event: "approved",
        source: "EXPENSE",
        date: exp.date,
        memo: `Beban ${cat?.name || "Operasional"}${exp.description ? `: ${exp.description}` : ""} (${who || "Karyawan"})`,
        refNo: expCode,
        projectId: exp.projectId,
        createdById: actorId,
        lines: aLines,
      });
    }

    if (exp.status === "DIBAYAR") {
      const payAccount = this.resolveExpensePayAccount(exp.paidAccountCode, exp.paymentMethod, mappings);
      const pLines = PostingRules.buildExpensePaidLines(
        {
          id: exp.id,
          number: `${expCode}/PAY`,
          amount: Number(exp.amount),
          adminFee: Number(exp.adminFee || 0),
          paidAccountCode: payAccount,
          projectId: exp.projectId,
          partyId: exp.reporterId,
          description: exp.description || undefined,
          reporterName: who,
          categoryName: cat?.name || undefined,
        },
        mappings,
      );
      await runPost({
        sourceType: "Expense",
        sourceId: exp.id,
        event: "paid",
        source: "EXPENSE_PAYMENT",
        date: exp.paidAt ?? new Date(),
        memo: `Pelunasan Biaya/Reimbursement ${expCode} kepada ${who || "Karyawan"}`,
        refNo: `${expCode}/PAY`,
        projectId: exp.projectId,
        createdById: actorId,
        lines: pLines,
      });
    }
  }

  private async onApproval(entityId: number, status: ApprovalStatus) {
    const row = await this.prisma.main.expense.findUnique({ where: { id: entityId } });
    if (!row || ["DISETUJUI", "DIBAYAR", "DITOLAK"].includes(row.status)) return;
    const isPettyCash = row.fundingSource === PETTY_CASH_SOURCE;
    const next = status === "DISETUJUI" ? (isPettyCash ? "DIBAYAR" : "DISETUJUI") : "DITOLAK";

    await this.prisma.main.$transaction(async (tx) => {
      let resolvedProjectId = row.projectId;
      if (!resolvedProjectId && row.surveyId && (next === "DISETUJUI" || next === "DIBAYAR")) {
        const pid = await projectIdForSurvey(tx, row.surveyId).catch(() => null);
        if (pid) resolvedProjectId = pid;
      }
      const saved = await tx.expense.update({
        where: { id: entityId },
        data: {
          status: next,
          ...(resolvedProjectId !== row.projectId ? { projectId: resolvedProjectId } : {}),
          ...(next === "DITOLAK" ? { rejectReason: "Ditolak lewat persetujuan" } : {}),
          ...(isPettyCash && next === "DIBAYAR"
            ? { paidAt: new Date(), paidAmount: row.amount, paidAccountCode: null }
            : {}),
        },
        include: { reporter: { select: { id: true, name: true } } },
      });
      if (next === "DISETUJUI" || next === "DIBAYAR") {
        await this.syncExpenseJournals(tx, saved, "post", null);
      }
    });
    if (row.surveyId) {
      await this.syncSurveyCost(row.surveyId);
    }
    if (row.pocReportId) {
      await this.syncPocCost(row.pocReportId);
    }
    await this.notifications.notify({
      userIds: [row.reporterId],
      kind: "APPROVAL",
      text: `Pengeluaran #${entityId}: ${next.toLowerCase()}`,
      href: `/expenses/${entityId}`,
    });
    this.notifications.dataChange("expenses", "status", entityId);
  }

  /** Ringkasan untuk Finance: per project / per orang / per bulan (agregasi di DB). */
  async summary(user: RequestUser, from?: string, to?: string) {
    const role = (user.role || "").toUpperCase();
    const scope = ["SUPER_ADMIN", "FINANCE", "BOS", "ADMIN"].includes(role) ? {} : { reporterId: user.id };
    const where = {
      ...scope,
      ...(from || to ? { date: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } } : {}),
    };

    const [byStatus, projectGroups, personGroups, dateGroups] = await Promise.all([
      this.prisma.main.expense.groupBy({ by: ["status"], where, _sum: { amount: true } }),
      this.prisma.main.expense.groupBy({ by: ["projectId"], where, _sum: { amount: true } }),
      this.prisma.main.expense.groupBy({ by: ["reporterId"], where, _sum: { amount: true } }),
      this.prisma.main.expense.groupBy({ by: ["date"], where, _sum: { amount: true } }),
    ]);

    const projectIds = projectGroups.map((g) => g.projectId).filter((id): id is number => id != null);
    const reporterIds = personGroups.map((g) => g.reporterId);
    const [projects, reporters] = await Promise.all([
      projectIds.length
        ? this.prisma.main.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, name: true } })
        : Promise.resolve([]),
      reporterIds.length
        ? this.prisma.main.user.findMany({ where: { id: { in: reporterIds } }, select: { id: true, name: true } })
        : Promise.resolve([]),
    ]);
    const projName = new Map(projects.map((p) => [p.id, p.name]));
    const repName = new Map(reporters.map((u) => [u.id, u.name]));

    let total = 0;
    let approved = 0;
    let pending = 0;
    for (const s of byStatus) {
      const amt = Number(s._sum.amount ?? 0);
      total += amt;
      if (s.status === "DISETUJUI" || s.status === "DIBAYAR") approved += amt;
      if (s.status === "DILAPORKAN") pending += amt;
    }

    const byMonth = new Map<string, number>();
    for (const d of dateGroups) {
      const m = d.date.toISOString().slice(0, 7);
      byMonth.set(m, (byMonth.get(m) ?? 0) + Number(d._sum.amount ?? 0));
    }

    return {
      total,
      approved,
      pending,
      byProject: projectGroups.map((g) => ({
        name: g.projectId ? projName.get(g.projectId) ?? `Project #${g.projectId}` : "Tanpa project",
        amount: Number(g._sum.amount ?? 0),
      })),
      byPerson: personGroups.map((g) => ({
        name: repName.get(g.reporterId) ?? `User #${g.reporterId}`,
        amount: Number(g._sum.amount ?? 0),
      })),
      byMonth: [...byMonth].map(([month, amount]) => ({ month, amount })).sort((a, b) => a.month.localeCompare(b.month)),
    };
  }
}
