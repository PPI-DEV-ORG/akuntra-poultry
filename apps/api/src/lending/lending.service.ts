import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { DocumentNumberService } from "../document-number/document-number.service.js";
import { ApprovalsService } from "../approvals/approvals.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { AuditService } from "../audit/audit.service.js";
import { LetterheadService } from "../common/letterhead/letterhead.service.js";
import { DocumentTemplatesService, type DocumentTemplateSnapshot } from "../settings/document-templates.service.js";
import { WhatsappService } from "../whatsapp/whatsapp.service.js";
import { can } from "../rbac/permissions.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import type { ApprovalStatus, LendingStatus, Prisma } from "../generated/prisma/client.js";
import { toWibDateIso } from "../common/utils/wib.js";
import type {
  CreateLendingDto,
  DecideExtensionDto,
  DecideLendingDto,
  HandoverLendingDto,
  LendingListQueryDto,
  RecordReturnDto,
  RequestExtensionDto,
  UpdateLendingDto,
} from "./dto.js";
import { computePostReturnStatus, daysUntilDueWib, remainingQty } from "./lending.rules.js";
import {
  buildLendingReceiptPdf,
  buildLendingReportExcel,
  buildLendingReportPdf,
} from "./lending-pdf.builder.js";

const DETAIL_INCLUDE = {
  warehouse: { select: { id: true, name: true, city: true } },
  borrowerUser: { select: { id: true, name: true, email: true, phone: true, role: true } },
  borrowerCustomer: { select: { id: true, name: true, phone: true } },
  borrowerSupplier: { select: { id: true, name: true, phone: true } },
  createdBy: { select: { id: true, name: true, role: true } },
  approvedBy: { select: { id: true, name: true, role: true } },
  handoverBy: { select: { id: true, name: true, role: true } },
  items: {
    include: {
      product: { select: { id: true, sku: true, name: true, brand: true, unit: true, hasSerial: true } },
      warehouse: { select: { id: true, name: true } },
      serialUnit: { select: { id: true, sn: true, status: true, warehouseId: true } },
    },
    orderBy: { id: "asc" as const },
  },
  returns: {
    include: {
      receivedBy: { select: { id: true, name: true } },
      items: {
        include: {
          lendingItem: {
            include: {
              product: { select: { id: true, sku: true, name: true, unit: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" as const },
  },
  extensions: {
    include: {
      requestedBy: { select: { id: true, name: true } },
      approvedBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" as const },
  },
  auditLogs: {
    include: { performedBy: { select: { id: true, name: true, role: true } } },
    orderBy: { createdAt: "desc" as const },
    take: 50,
  },
};

@Injectable()
export class LendingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly docnum: DocumentNumberService,
    private readonly approvals: ApprovalsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly letterhead: LetterheadService,
    @Optional() private readonly docTemplates?: DocumentTemplatesService,
    @Optional() private readonly whatsapp?: WhatsappService,
  ) {
    this.approvals.onChange("PEMINJAMAN_BARANG", (entityId, status) => this.onApprovalChanged(entityId, status));
  }

  private isManagerOrWarehouse(user: RequestUser): boolean {
    return can(user.role, "lending", "U") || can(user.role, "lending", "V") || can(user.role, "lending", "E");
  }

  private assertCanView(tx: { createdById: number; borrowerUserId: number | null }, user: RequestUser) {
    if (this.isManagerOrWarehouse(user)) return;
    if (tx.createdById !== user.id && tx.borrowerUserId !== user.id) {
      throw new ForbiddenException("Anda hanya dapat melihat transaksi peminjaman milik Anda sendiri");
    }
  }

  /** Hitung stok tersedia pada gudang tertentu (StockBalance - StockReservation aktif untuk non-SN). */
  private async getAvailableNonSnStock(
    db: Prisma.TransactionClient | PrismaService["main"],
    productId: number,
    warehouseId: number,
    excludeLendingId?: number,
  ): Promise<number> {
    const balance = await db.stockBalance.findUnique({
      where: { productId_warehouseId: { productId, warehouseId } },
      select: { qty: true },
    });
    const reserved = await db.stockReservation.aggregate({
      where: {
        productId,
        serialUnitId: null,
        releasedAt: null,
        ...(excludeLendingId ? { NOT: { lendingTransactionId: excludeLendingId } } : {}),
      },
      _sum: { qty: true },
    });
    return Math.max(0, (balance?.qty ?? 0) - (reserved._sum?.qty ?? 0));
  }

  /** Validasi ketersediaan stok seluruh item sebelum submit/approve. */
  private async validateItemsAvailability(
    db: Prisma.TransactionClient | PrismaService["main"],
    items: Array<{ productId: number; warehouseId: number; serialUnitId?: number | null; qtyBorrowed: number }>,
    excludeLendingId?: number,
  ) {
    const nonSnNeed = new Map<string, { productId: number; warehouseId: number; qty: number }>();
    const snIds: number[] = [];

    for (const item of items) {
      const product = await db.product.findUnique({
        where: { id: item.productId },
        select: { id: true, name: true, hasSerial: true, unit: true },
      });
      if (!product) {
        throw new NotFoundException(`Produk #${item.productId} tidak ditemukan`);
      }

      if (product.hasSerial) {
        if (item.serialUnitId) {
          if (item.qtyBorrowed !== 1) {
            throw new BadRequestException(`Barang ber-SN (${product.name}) harus memiliki jumlah 1 per baris SN`);
          }
          if (snIds.includes(item.serialUnitId)) {
            throw new BadRequestException(`Serial number yang sama tidak boleh dipilih dua kali`);
          }
          snIds.push(item.serialUnitId);
          const unit = await db.serialUnit.findUnique({ where: { id: item.serialUnitId } });
          if (!unit || unit.productId !== product.id) {
            throw new BadRequestException(`Unit SN tidak sesuai dengan produk ${product.name}`);
          }
          if (unit.warehouseId !== item.warehouseId) {
            throw new BadRequestException(`Unit SN ${unit.sn} tidak berada di gudang yang dipilih`);
          }
          if (unit.status !== "DI_GUDANG") {
            throw new BadRequestException(`Unit SN ${unit.sn} berstatus ${unit.status}, tidak tersedia untuk dipinjam`);
          }
        } else {
          // Boleh ajukan qty dulu tanpa pilih SN spesifik; pastikan jumlah unit DI_GUDANG di gudang cukup
          const availableSnCount = await db.serialUnit.count({
            where: { productId: product.id, warehouseId: item.warehouseId, status: "DI_GUDANG" },
          });
          if (availableSnCount < item.qtyBorrowed) {
            throw new BadRequestException(
              `Stok SN tersedia untuk ${product.name} tidak mencukupi (tersedia ${availableSnCount}, diminta ${item.qtyBorrowed})`,
            );
          }
        }
      } else {
        const key = `${product.id}:${item.warehouseId}`;
        const cur = nonSnNeed.get(key) ?? { productId: product.id, warehouseId: item.warehouseId, qty: 0 };
        cur.qty += item.qtyBorrowed;
        nonSnNeed.set(key, cur);
      }
    }

    for (const req of nonSnNeed.values()) {
      const avail = await this.getAvailableNonSnStock(db, req.productId, req.warehouseId, excludeLendingId);
      if (avail < req.qty) {
        const prod = await db.product.findUnique({ where: { id: req.productId }, select: { name: true, unit: true } });
        throw new BadRequestException(
          `Stok tersedia untuk ${prod?.name ?? "barang"} tidak mencukupi di gudang terpilih (tersedia ${avail} ${prod?.unit ?? ""}, diminta ${req.qty})`,
        );
      }
    }
  }

  private buildWhere(q: LendingListQueryDto, user: RequestUser): Prisma.LendingTransactionWhereInput {
    const where: Prisma.LendingTransactionWhereInput = {};
    if (!this.isManagerOrWarehouse(user)) {
      where.OR = [{ createdById: user.id }, { borrowerUserId: user.id }];
    }
    if (q.status && q.status !== "ALL") {
      where.status = q.status as LendingStatus;
    }
    if (q.borrowerType && q.borrowerType !== "ALL") {
      where.borrowerType = q.borrowerType as "INTERNAL" | "EXTERNAL";
    }
    if (q.warehouseId) {
      where.warehouseId = q.warehouseId;
    }
    if (q.productId) {
      where.items = { some: { productId: q.productId } };
    }
    if (q.from || q.to) {
      where.loanDate = {
        ...(q.from ? { gte: new Date(`${q.from.slice(0, 10)}T00:00:00.000Z`) } : {}),
        ...(q.to ? { lte: new Date(`${q.to.slice(0, 10)}T23:59:59.999Z`) } : {}),
      };
    }
    if (q.search?.trim()) {
      const s = q.search.trim();
      const searchOr: Prisma.LendingTransactionWhereInput[] = [
        { loanNumber: { contains: s } },
        { borrowerName: { contains: s } },
        { borrowerOrg: { contains: s } },
        { picContact: { contains: s } },
        { purpose: { contains: s } },
        { usageLocation: { contains: s } },
        { items: { some: { product: { name: { contains: s } } } } },
        { items: { some: { serialNumber: { contains: s } } } },
      ];
      if (where.OR) {
        where.AND = [{ OR: where.OR }, { OR: searchOr }];
        delete where.OR;
      } else {
        where.OR = searchOr;
      }
    }
    return where;
  }

  async list(q: LendingListQueryDto, user: RequestUser) {
    const page = Math.max(1, q.page ?? 1);
    const limit = Math.min(200, Math.max(1, q.limit ?? 30));
    const where = this.buildWhere(q, user);

    const [total, items] = await Promise.all([
      this.prisma.main.lendingTransaction.count({ where }),
      this.prisma.main.lendingTransaction.findMany({
        where,
        include: {
          warehouse: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
          approvedBy: { select: { id: true, name: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, brand: true, unit: true, hasSerial: true } },
            },
          },
          _count: { select: { returns: true, extensions: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return { items, total, page, limit };
  }

  async getDashboardSummary(user: RequestUser) {
    const baseWhere: Prisma.LendingTransactionWhereInput = this.isManagerOrWarehouse(user)
      ? {}
      : { OR: [{ createdById: user.id }, { borrowerUserId: user.id }] };

    const todayIso = toWibDateIso();
    const soonDate = new Date(`${todayIso}T00:00:00.000Z`);
    soonDate.setUTCDate(soonDate.getUTCDate() + 3);

    const [onLoanCount, overdueCount, pendingApprovalCount, lostDamagedCount, dueSoonCount] = await Promise.all([
      this.prisma.main.lendingTransaction.count({
        where: { ...baseWhere, status: { in: ["ON_LOAN", "PARTIALLY_RETURNED"] } },
      }),
      this.prisma.main.lendingTransaction.count({
        where: { ...baseWhere, status: "OVERDUE" },
      }),
      this.prisma.main.lendingTransaction.count({
        where: { ...baseWhere, status: "PENDING_APPROVAL" },
      }),
      this.prisma.main.lendingTransaction.count({
        where: { ...baseWhere, status: "LOST_DAMAGED" },
      }),
      this.prisma.main.lendingTransaction.count({
        where: {
          ...baseWhere,
          status: { in: ["ON_LOAN", "PARTIALLY_RETURNED"] },
          dueDate: { gte: new Date(`${todayIso}T00:00:00.000Z`), lte: soonDate },
        },
      }),
    ]);

    return {
      onLoanCount,
      dueSoonCount,
      overdueCount,
      pendingApprovalCount,
      lostDamagedCount,
    };
  }

  async findOne(id: number, user: RequestUser) {
    const row = await this.prisma.main.lendingTransaction.findUnique({
      where: { id },
      include: DETAIL_INCLUDE,
    });
    if (!row) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");
    this.assertCanView(row, user);
    return row;
  }

  /** Lengkapi serialUnitId & warehouseId bila item dikirim dengan serialNumber (dari SerialItemPicker). */
  private async resolveItemSerials<
    T extends { productId: number; warehouseId: number; serialUnitId: number | null; serialNumber: string | null },
  >(items: T[]): Promise<T[]> {
    const out: T[] = [];
    for (const it of items) {
      let serialUnitId = it.serialUnitId;
      let serialNumber = it.serialNumber;
      let warehouseId = it.warehouseId;

      if (!serialUnitId && serialNumber) {
        const u = await this.prisma.main.serialUnit.findUnique({
          where: { sn: serialNumber },
          select: { id: true, sn: true, warehouseId: true },
        });
        if (u) {
          serialUnitId = u.id;
          serialNumber = u.sn;
          if (u.warehouseId) warehouseId = u.warehouseId;
        }
      } else if (serialUnitId) {
        const u = await this.prisma.main.serialUnit.findUnique({
          where: { id: serialUnitId },
          select: { id: true, sn: true, warehouseId: true },
        });
        if (u) {
          serialNumber = serialNumber || u.sn;
          if (u.warehouseId) warehouseId = u.warehouseId;
        }
      }
      out.push({ ...it, serialUnitId, serialNumber, warehouseId });
    }
    return out;
  }

  async create(dto: CreateLendingDto, user: RequestUser) {
    const loanDateIso = dto.loanDate.slice(0, 10);
    const dueDateIso = dto.dueDate.slice(0, 10);
    if (dueDateIso < loanDateIso) {
      throw new BadRequestException("Tanggal jatuh tempo kembali tidak boleh lebih awal dari tanggal pinjam");
    }

    const normalizedItems = await this.resolveItemSerials(
      dto.items.map((it) => ({
        productId: it.productId,
        warehouseId: it.warehouseId ?? dto.warehouseId,
        serialUnitId: it.serialUnitId ?? null,
        serialNumber: it.serialNumber?.trim() || null,
        qtyBorrowed: it.qtyBorrowed,
        conditionOut: it.conditionOut ?? "BAIK",
        notes: it.notes?.trim() || null,
      })),
    );

    await this.validateItemsAvailability(this.prisma.main, normalizedItems);
    const loanNumber = await this.docnum.next("peminjaman");

    const created = await this.prisma.main.$transaction(async (tx) => {
      // Lengkapi serialNumber dari SerialUnit bila dipilih berdasarkan serialUnitId
      const enrichedItems = [];
      for (const item of normalizedItems) {
        let snText = item.serialNumber;
        if (item.serialUnitId && !snText) {
          const u = await tx.serialUnit.findUnique({ where: { id: item.serialUnitId }, select: { sn: true } });
          snText = u?.sn ?? null;
        }
        enrichedItems.push({ ...item, serialNumber: snText });
      }

      const row = await tx.lendingTransaction.create({
        data: {
          loanNumber,
          borrowerType: dto.borrowerType,
          borrowerUserId: dto.borrowerUserId ?? (dto.borrowerType === "INTERNAL" ? user.id : null),
          borrowerCustomerId: dto.borrowerCustomerId ?? null,
          borrowerSupplierId: dto.borrowerSupplierId ?? null,
          borrowerName: dto.borrowerName.trim(),
          borrowerOrg: dto.borrowerOrg?.trim() || null,
          picName: dto.picName?.trim() || null,
          picContact: dto.picContact.trim(),
          picIdentity: dto.picIdentity?.trim() || null,
          warehouseId: dto.warehouseId,
          usageLocation: dto.usageLocation.trim(),
          purpose: dto.purpose.trim(),
          loanDate: new Date(`${loanDateIso}T00:00:00.000Z`),
          dueDate: new Date(`${dueDateIso}T00:00:00.000Z`),
          originalDueDate: new Date(`${dueDateIso}T00:00:00.000Z`),
          status: "DRAFT",
          supportingDocIds: dto.supportingDocIds?.length ? (dto.supportingDocIds as unknown as Prisma.InputJsonValue) : undefined,
          createdById: user.id,
          items: { create: enrichedItems },
        },
        include: DETAIL_INCLUDE,
      });

      await tx.lendingAuditLog.create({
        data: {
          transactionId: row.id,
          action: "CREATED",
          performedById: user.id,
          newValue: { status: "DRAFT", loanNumber, itemCount: enrichedItems.length },
          note: "Draf peminjaman barang dibuat",
        },
      });
      return row;
    });

    await this.audit.log({
      actor: user,
      action: "CREATE",
      entityType: "LendingTransaction",
      entityId: String(created.id),
      detail: `Buat draf peminjaman ${created.loanNumber}`,
    });

    return created;
  }

  async update(id: number, dto: UpdateLendingDto, user: RequestUser) {
    const existing = await this.prisma.main.lendingTransaction.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");
    this.assertCanView(existing, user);
    if (existing.status !== "DRAFT" && existing.status !== "REJECTED") {
      throw new ConflictException("Hanya draf atau pengajuan yang ditolak yang dapat diubah");
    }

    const loanDateIso = dto.loanDate.slice(0, 10);
    const dueDateIso = dto.dueDate.slice(0, 10);
    if (dueDateIso < loanDateIso) {
      throw new BadRequestException("Tanggal jatuh tempo kembali tidak boleh lebih awal dari tanggal pinjam");
    }

    const normalizedItems = await this.resolveItemSerials(
      dto.items.map((it) => ({
        productId: it.productId,
        warehouseId: it.warehouseId ?? dto.warehouseId,
        serialUnitId: it.serialUnitId ?? null,
        serialNumber: it.serialNumber?.trim() || null,
        qtyBorrowed: it.qtyBorrowed,
        conditionOut: it.conditionOut ?? "BAIK",
        notes: it.notes?.trim() || null,
      })),
    );

    await this.validateItemsAvailability(this.prisma.main, normalizedItems, id);

    const updated = await this.prisma.main.$transaction(async (tx) => {
      await tx.lendingItem.deleteMany({ where: { transactionId: id } });
      const row = await tx.lendingTransaction.update({
        where: { id },
        data: {
          borrowerType: dto.borrowerType,
          borrowerUserId: dto.borrowerUserId ?? null,
          borrowerCustomerId: dto.borrowerCustomerId ?? null,
          borrowerSupplierId: dto.borrowerSupplierId ?? null,
          borrowerName: dto.borrowerName.trim(),
          borrowerOrg: dto.borrowerOrg?.trim() || null,
          picName: dto.picName?.trim() || null,
          picContact: dto.picContact.trim(),
          picIdentity: dto.picIdentity?.trim() || null,
          warehouseId: dto.warehouseId,
          usageLocation: dto.usageLocation.trim(),
          purpose: dto.purpose.trim(),
          loanDate: new Date(`${loanDateIso}T00:00:00.000Z`),
          dueDate: new Date(`${dueDateIso}T00:00:00.000Z`),
          originalDueDate: new Date(`${dueDateIso}T00:00:00.000Z`),
          status: "DRAFT",
          rejectionReason: null,
          supportingDocIds: dto.supportingDocIds?.length ? (dto.supportingDocIds as unknown as Prisma.InputJsonValue) : undefined,
          items: { create: normalizedItems },
        },
        include: DETAIL_INCLUDE,
      });

      await tx.lendingAuditLog.create({
        data: {
          transactionId: id,
          action: "UPDATED",
          performedById: user.id,
          oldValue: { status: existing.status },
          newValue: { status: "DRAFT" },
          note: "Draf peminjaman diperbarui",
        },
      });
      return row;
    });

    return updated;
  }

  async remove(id: number, user: RequestUser) {
    const existing = await this.prisma.main.lendingTransaction.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");
    this.assertCanView(existing, user);
    if (existing.status !== "DRAFT" && existing.status !== "REJECTED" && existing.status !== "CANCELLED") {
      throw new ConflictException("Transaksi yang sudah diajukan/dipinjam tidak dapat dihapus");
    }
    await this.prisma.main.lendingTransaction.delete({ where: { id } });
    return { deleted: true, id };
  }

  /** Kirim draf peminjaman ke Approver (FINANCE / PROCUREMENT / BOS). */
  async submit(id: number, user: RequestUser) {
    const existing = await this.prisma.main.lendingTransaction.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!existing) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");
    this.assertCanView(existing, user);
    if (existing.status !== "DRAFT" && existing.status !== "REJECTED") {
      throw new ConflictException("Hanya transaksi berstatus Draf atau Ditolak yang dapat diajukan");
    }
    if (existing.items.length === 0) {
      throw new BadRequestException("Minimal harus ada 1 barang sebelum mengajukan peminjaman");
    }

    await this.validateItemsAvailability(this.prisma.main, existing.items, id);

    const updated = await this.prisma.main.$transaction(async (tx) => {
      const row = await tx.lendingTransaction.update({
        where: { id },
        data: { status: "PENDING_APPROVAL", rejectionReason: null },
        include: DETAIL_INCLUDE,
      });
      await tx.lendingAuditLog.create({
        data: {
          transactionId: id,
          action: "SUBMITTED",
          performedById: user.id,
          oldValue: { status: existing.status },
          newValue: { status: "PENDING_APPROVAL" },
          note: "Pengajuan dikirim untuk persetujuan",
        },
      });
      return row;
    });

    // Daftarkan ke antrean Persetujuan terpusat (setelah commit)
    await this.approvals.request({
      kind: "PEMINJAMAN_BARANG",
      entityId: id,
      title: `Peminjaman Barang ${updated.loanNumber} — ${updated.borrowerName}`,
      amount: 0,
      requestedBy: user,
      href: `/lending`,
    });

    return updated;
  }

  /** Listener dari ApprovalsService ketika keputusan dibuat lewat halaman Persetujuan. */
  private async onApprovalChanged(entityId: number, status: ApprovalStatus) {
    const existing = await this.prisma.main.lendingTransaction.findUnique({
      where: { id: entityId },
      include: { items: { include: { product: true } } },
    });
    if (!existing || existing.status !== "PENDING_APPROVAL") return;

    if (status === "DISETUJUI") {
      await this.finalizeApproval(entityId, existing.createdById);
    } else if (status === "DITOLAK") {
      await this.finalizeRejection(entityId, null, "Ditolak melalui menu Persetujuan");
    }
  }

  /** Setujui peminjaman langsung dari halaman detail peminjaman (hanya role dengan izin V). */
  async approve(id: number, user: RequestUser) {
    if (!can(user.role, "lending", "V")) {
      throw new ForbiddenException("Anda tidak memiliki hak persetujuan peminjaman barang");
    }
    const existing = await this.prisma.main.lendingTransaction.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");
    if (existing.status !== "PENDING_APPROVAL") {
      throw new ConflictException("Transaksi tidak sedang menunggu persetujuan");
    }

    const result = await this.finalizeApproval(id, user.id);

    // Sinkronkan status di tabel Approval bila ada
    await this.prisma.main.approval.updateMany({
      where: { kind: "PEMINJAMAN_BARANG", entityId: id, status: "MENUNGGU" },
      data: { status: "DISETUJUI" },
    });

    return result;
  }

  /** Tolak peminjaman langsung dari halaman detail peminjaman. */
  async reject(id: number, dto: DecideLendingDto, user: RequestUser) {
    if (!can(user.role, "lending", "V")) {
      throw new ForbiddenException("Anda tidak memiliki hak menolak peminjaman barang");
    }
    const existing = await this.prisma.main.lendingTransaction.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");
    if (existing.status !== "PENDING_APPROVAL") {
      throw new ConflictException("Transaksi tidak sedang menunggu persetujuan");
    }

    const result = await this.finalizeRejection(id, user.id, dto.reason?.trim() || "Pengajuan ditolak");

    await this.prisma.main.approval.updateMany({
      where: { kind: "PEMINJAMAN_BARANG", entityId: id, status: "MENUNGGU" },
      data: { status: "DITOLAK", reason: dto.reason?.trim() || "Ditolak" },
    });

    return result;
  }

  /** Reservasi stok & ubah status menjadi APPROVED dalam 1 transaksi atomik. */
  private async finalizeApproval(id: number, approverId: number) {
    const updated = await this.prisma.main.$transaction(async (tx) => {
      const loan = await tx.lendingTransaction.findUnique({
        where: { id },
        include: { items: { include: { product: true } } },
      });
      if (!loan) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");
      if (loan.status !== "PENDING_APPROVAL") {
        throw new ConflictException("Status peminjaman sudah berubah");
      }

      await this.validateItemsAvailability(tx, loan.items, id);

      // Reserve stok per baris item
      for (const item of loan.items) {
        if (item.product.hasSerial && item.serialUnitId) {
          await tx.serialUnit.update({
            where: { id: item.serialUnitId },
            data: { status: "RESERVED" },
          });
          await tx.serialUnitHistory.create({
            data: {
              serialUnitId: item.serialUnitId,
              status: "RESERVED",
              warehouseId: item.warehouseId,
              note: `Reservasi peminjaman ${loan.loanNumber}`,
              changedById: approverId,
            },
          });
          await tx.stockReservation.create({
            data: {
              lendingTransactionId: loan.id,
              productId: item.productId,
              serialUnitId: item.serialUnitId,
              qty: 1,
            },
          });
        } else if (!item.product.hasSerial) {
          await tx.stockReservation.create({
            data: {
              lendingTransactionId: loan.id,
              productId: item.productId,
              serialUnitId: null,
              qty: item.qtyBorrowed,
            },
          });
        }
      }

      const row = await tx.lendingTransaction.update({
        where: { id },
        data: {
          status: "APPROVED",
          approvedById: approverId,
          approvedAt: new Date(),
        },
        include: DETAIL_INCLUDE,
      });

      await tx.lendingAuditLog.create({
        data: {
          transactionId: id,
          action: "APPROVED",
          performedById: approverId,
          oldValue: { status: "PENDING_APPROVAL" },
          newValue: { status: "APPROVED" },
          note: "Peminjaman disetujui dan stok direservasi",
        },
      });

      return row;
    });

    await this.notifications
      .notify({
        userIds: [updated.createdById],
        roles: ["GUDANG"],
        kind: "STOK",
        text: `Peminjaman ${updated.loanNumber} (${updated.borrowerName}) disetujui — siap serah terima gudang`,
        href: "/lending",
      })
      .catch(() => {});

    return updated;
  }

  private async finalizeRejection(id: number, approverId: number | null, reason: string) {
    const updated = await this.prisma.main.$transaction(async (tx) => {
      const row = await tx.lendingTransaction.update({
        where: { id },
        data: {
          status: "REJECTED",
          rejectionReason: reason,
        },
        include: DETAIL_INCLUDE,
      });
      await tx.lendingAuditLog.create({
        data: {
          transactionId: id,
          action: "REJECTED",
          performedById: approverId,
          oldValue: { status: "PENDING_APPROVAL" },
          newValue: { status: "REJECTED", reason },
          note: reason,
        },
      });
      return row;
    });

    await this.notifications
      .notify({
        userIds: [updated.createdById],
        kind: "APPROVAL",
        text: `Peminjaman ${updated.loanNumber} ditolak: ${reason}`,
        href: "/lending",
      })
      .catch(() => {});

    return updated;
  }

  /** Serah terima barang oleh Admin Gudang (APPROVED -> ON_LOAN). Tanpa jurnal akuntansi. */
  async handover(id: number, dto: HandoverLendingDto, user: RequestUser) {
    if (!can(user.role, "lending", "U")) {
      throw new ForbiddenException("Hanya Admin Gudang atau pengurus berwenang yang dapat mencatat serah terima");
    }

    const snapshot = this.docTemplates
      ? ((await this.docTemplates.buildSnapshot("LENDING").catch(() => null)) as unknown as Prisma.InputJsonValue)
      : undefined;

    const updated = await this.prisma.main.$transaction(async (tx) => {
      const loan = await tx.lendingTransaction.findUnique({
        where: { id },
        include: { items: { include: { product: true } } },
      });
      if (!loan) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");
      if (loan.status !== "APPROVED") {
        throw new ConflictException("Serah terima hanya dapat dilakukan pada peminjaman berstatus Disetujui");
      }

      const itemOverrides = new Map((dto.items ?? []).map((i) => [i.lendingItemId, i]));
      const todayDate = new Date(`${toWibDateIso()}T00:00:00.000Z`);

      for (const item of loan.items) {
        const ov = itemOverrides.get(item.id);
        const targetSnId = ov?.serialUnitId ?? item.serialUnitId;
        const condOut = ov?.conditionOut ?? item.conditionOut ?? "BAIK";

        if (item.product.hasSerial) {
          if (item.qtyBorrowed === 1 && targetSnId) {
            const unit = await tx.serialUnit.findUnique({ where: { id: targetSnId } });
            if (!unit || unit.productId !== item.productId) {
              throw new BadRequestException(`Serial unit tidak cocok untuk ${item.product.name}`);
            }
            if (unit.status !== "DI_GUDANG" && unit.status !== "RESERVED") {
              throw new BadRequestException(`Unit SN ${unit.sn} berstatus ${unit.status}, tidak bisa diserahkan`);
            }
            await tx.serialUnit.update({
              where: { id: unit.id },
              data: { status: "DIPINJAM" },
            });
            await tx.serialUnitHistory.create({
              data: {
                serialUnitId: unit.id,
                status: "DIPINJAM",
                warehouseId: item.warehouseId,
                note: `Dipinjam melalui ${loan.loanNumber} (${loan.borrowerName})`,
                changedById: user.id,
              },
            });
            await tx.lendingItem.update({
              where: { id: item.id },
              data: {
                serialUnitId: unit.id,
                serialNumber: unit.sn,
                conditionOut: condOut,
                ...(ov?.notes !== undefined ? { notes: ov.notes } : {}),
              },
            });
          } else if (item.product.hasSerial && !targetSnId) {
            throw new BadRequestException(
              `Barang ber-SN (${item.product.name}) wajib memilih unit Serial Number saat serah terima`,
            );
          }
        } else {
          // Non-SN: kurangi StockBalance di gudang asal + catat StockMovement OUT (tanpa jurnal COA)
          const bal = await tx.stockBalance.findUnique({
            where: { productId_warehouseId: { productId: item.productId, warehouseId: item.warehouseId } },
          });
          if (!bal || bal.qty < item.qtyBorrowed) {
            throw new BadRequestException(
              `Stok fisik ${item.product.name} di gudang tidak cukup untuk serah terima (tersedia ${bal?.qty ?? 0}, butuh ${item.qtyBorrowed})`,
            );
          }
          await tx.stockBalance.update({
            where: { id: bal.id },
            data: { qty: { decrement: item.qtyBorrowed } },
          });
          await tx.stockMovement.create({
            data: {
              date: todayDate,
              type: "OUT",
              category: "PEMINJAMAN_KELUAR",
              productId: item.productId,
              fromWarehouseId: item.warehouseId,
              qty: item.qtyBorrowed,
              reason: `Peminjaman ${loan.loanNumber} — ${loan.borrowerName}`,
              createdById: user.id,
            },
          });
          await tx.lendingItem.update({
            where: { id: item.id },
            data: {
              conditionOut: condOut,
              ...(ov?.notes !== undefined ? { notes: ov.notes } : {}),
            },
          });
        }
      }

      // Lepaskan StockReservation terkait karena stok sudah keluar fisik / berstatus DIPINJAM
      await tx.stockReservation.updateMany({
        where: { lendingTransactionId: id, releasedAt: null },
        data: { releasedAt: new Date() },
      });

      const row = await tx.lendingTransaction.update({
        where: { id },
        data: {
          status: "ON_LOAN",
          handoverAt: new Date(),
          handoverById: user.id,
          handoverNotes: dto.handoverNotes?.trim() || null,
          handoverPhotoIds: dto.handoverPhotoIds?.length
            ? (dto.handoverPhotoIds as unknown as Prisma.InputJsonValue)
            : undefined,
          ...(snapshot ? { templateSnapshot: snapshot } : {}),
        },
        include: DETAIL_INCLUDE,
      });

      await tx.lendingAuditLog.create({
        data: {
          transactionId: id,
          action: "HANDOVER",
          performedById: user.id,
          oldValue: { status: "APPROVED" },
          newValue: { status: "ON_LOAN" },
          note: dto.handoverNotes?.trim() || "Barang diserahkan ke peminjam",
        },
      });

      return row;
    });

    await this.notifications
      .notify({
        userIds: [updated.createdById],
        kind: "STOK",
        text: `Barang peminjaman ${updated.loanNumber} telah diserahkan. Jatuh tempo kembali: ${toWibDateIso(updated.dueDate)}`,
        href: "/lending",
      })
      .catch(() => {});

    return updated;
  }

  /** Catat pengembalian penuh atau parsial per baris item + verifikasi kondisi. */
  async recordReturn(id: number, dto: RecordReturnDto, user: RequestUser) {
    if (!can(user.role, "lending", "U")) {
      throw new ForbiddenException("Hanya Admin Gudang atau pengurus berwenang yang dapat memproses pengembalian");
    }

    const returnDateIso = dto.returnDate ? dto.returnDate.slice(0, 10) : toWibDateIso();
    const returnDateObj = new Date(`${returnDateIso}T00:00:00.000Z`);

    const updated = await this.prisma.main.$transaction(async (tx) => {
      const loan = await tx.lendingTransaction.findUnique({
        where: { id },
        include: { items: { include: { product: true } }, _count: { select: { returns: true } } },
      });
      if (!loan) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");
      if (loan.status !== "ON_LOAN" && loan.status !== "OVERDUE" && loan.status !== "PARTIALLY_RETURNED") {
        throw new ConflictException("Pengembalian hanya dapat dicatat untuk transaksi yang sedang dipinjam");
      }

      const itemMap = new Map(loan.items.map((i) => [i.id, i]));
      const returnNumber = `${loan.loanNumber}-R${loan._count.returns + 1}`;

      const retRecord = await tx.lendingReturn.create({
        data: {
          transactionId: id,
          returnNumber,
          returnDate: returnDateObj,
          receivedById: user.id,
          remarks: dto.remarks?.trim() || null,
          attachmentFileIds: dto.attachmentFileIds?.length
            ? (dto.attachmentFileIds as unknown as Prisma.InputJsonValue)
            : undefined,
        },
      });

      for (const inp of dto.items) {
        const line = itemMap.get(inp.lendingItemId);
        if (!line) {
          throw new BadRequestException(`Item peminjaman #${inp.lendingItemId} tidak ditemukan pada transaksi ini`);
        }
        const rem = remainingQty(line);
        if (inp.qtyReturned > rem) {
          throw new BadRequestException(
            `Jumlah kembali (${inp.qtyReturned}) melebihi sisa belum kembali (${rem}) untuk ${line.product.name}`,
          );
        }
        if (inp.conditionStatus !== "BAIK" && !inp.damageNotes?.trim()) {
          throw new BadRequestException(
            `Catatan kerusakan/kehilangan wajib diisi untuk ${line.product.name} (${inp.conditionStatus})`,
          );
        }

        await tx.lendingReturnItem.create({
          data: {
            returnId: retRecord.id,
            lendingItemId: line.id,
            qtyReturned: inp.qtyReturned,
            conditionStatus: inp.conditionStatus,
            damageNotes: inp.damageNotes?.trim() || null,
            photoFileIds: inp.photoFileIds?.length
              ? (inp.photoFileIds as unknown as Prisma.InputJsonValue)
              : undefined,
          },
        });

        const isGood = inp.conditionStatus === "BAIK";
        if (isGood) {
          line.qtyReturned += inp.qtyReturned;
        } else {
          line.qtyLostDamaged += inp.qtyReturned;
        }

        await tx.lendingItem.update({
          where: { id: line.id },
          data: {
            qtyReturned: line.qtyReturned,
            qtyLostDamaged: line.qtyLostDamaged,
            conditionIn: inp.conditionStatus,
          },
        });

        // Kembalikan stok ke tersedia KHUSUS kondisi BAIK
        if (line.product.hasSerial && line.serialUnitId) {
          const nextSnStatus = isGood ? "DI_GUDANG" : inp.conditionStatus === "HILANG" ? "HILANG" : "RUSAK";
          await tx.serialUnit.update({
            where: { id: line.serialUnitId },
            data: { status: nextSnStatus, warehouseId: line.warehouseId },
          });
          await tx.serialUnitHistory.create({
            data: {
              serialUnitId: line.serialUnitId,
              status: nextSnStatus,
              warehouseId: line.warehouseId,
              note: `Pengembalian ${returnNumber} — kondisi ${inp.conditionStatus}${inp.damageNotes ? `: ${inp.damageNotes}` : ""}`,
              changedById: user.id,
            },
          });
        } else if (!line.product.hasSerial && isGood) {
          await tx.stockBalance.upsert({
            where: { productId_warehouseId: { productId: line.productId, warehouseId: line.warehouseId } },
            create: { productId: line.productId, warehouseId: line.warehouseId, qty: inp.qtyReturned },
            update: { qty: { increment: inp.qtyReturned } },
          });
          await tx.stockMovement.create({
            data: {
              date: returnDateObj,
              type: "IN",
              category: "PENGEMBALIAN_PINJAM",
              productId: line.productId,
              toWarehouseId: line.warehouseId,
              qty: inp.qtyReturned,
              reason: `Pengembalian ${returnNumber} — ${loan.borrowerName}`,
              createdById: user.id,
            },
          });
        }
      }

      const nextStatus = computePostReturnStatus(loan.items, toWibDateIso(loan.dueDate));
      const row = await tx.lendingTransaction.update({
        where: { id },
        data: { status: nextStatus },
        include: DETAIL_INCLUDE,
      });

      await tx.lendingAuditLog.create({
        data: {
          transactionId: id,
          action: "RETURN_RECORDED",
          performedById: user.id,
          oldValue: { status: loan.status },
          newValue: { status: nextStatus, returnNumber },
          note: dto.remarks?.trim() || `Pengembalian ${returnNumber} diverifikasi`,
        },
      });

      return row;
    });

    await this.notifications
      .notify({
        userIds: [updated.createdById],
        roles: updated.status === "LOST_DAMAGED" ? ["FINANCE", "PROCUREMENT", "BOS"] : undefined,
        kind: "STOK",
        text: `Pengembalian peminjaman ${updated.loanNumber} dicatat (Status: ${updated.status})`,
        href: "/lending",
      })
      .catch(() => {});

    return updated;
  }

  /** Fase 2: Ajukan perpanjangan waktu peminjaman. */
  async requestExtension(id: number, dto: RequestExtensionDto, user: RequestUser) {
    const loan = await this.prisma.main.lendingTransaction.findUnique({ where: { id } });
    if (!loan) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");
    this.assertCanView(loan, user);
    if (loan.status !== "ON_LOAN" && loan.status !== "OVERDUE" && loan.status !== "PARTIALLY_RETURNED") {
      throw new ConflictException("Perpanjangan hanya dapat diajukan saat barang sedang dipinjam");
    }

    const currentDueIso = toWibDateIso(loan.dueDate);
    const reqDueIso = dto.requestedDueDate.slice(0, 10);
    if (reqDueIso <= currentDueIso) {
      throw new BadRequestException("Tanggal jatuh tempo baru harus lebih lambat dari jatuh tempo saat ini");
    }

    const pendingCount = await this.prisma.main.lendingExtension.count({
      where: { transactionId: id, status: "PENDING" },
    });
    if (pendingCount > 0) {
      throw new ConflictException("Masih ada pengajuan perpanjangan yang menunggu persetujuan");
    }

    const ext = await this.prisma.main.$transaction(async (tx) => {
      const created = await tx.lendingExtension.create({
        data: {
          transactionId: id,
          previousDueDate: loan.dueDate,
          requestedDueDate: new Date(`${reqDueIso}T00:00:00.000Z`),
          reason: dto.reason.trim(),
          status: "PENDING",
          requestedById: user.id,
        },
        include: { requestedBy: { select: { id: true, name: true } } },
      });
      await tx.lendingAuditLog.create({
        data: {
          transactionId: id,
          action: "EXTENSION_REQUESTED",
          performedById: user.id,
          oldValue: { dueDate: currentDueIso },
          newValue: { requestedDueDate: reqDueIso },
          note: dto.reason.trim(),
        },
      });
      return created;
    });

    await this.notifications
      .notify({
        roles: ["FINANCE", "PROCUREMENT", "BOS"],
        kind: "APPROVAL",
        text: `Permintaan perpanjangan peminjaman ${loan.loanNumber} hingga ${reqDueIso}`,
        href: "/lending",
      })
      .catch(() => {});

    return ext;
  }

  /** Fase 2: Putuskan perpanjangan waktu peminjaman (FINANCE / PROCUREMENT / BOS). */
  async decideExtension(id: number, extId: number, dto: DecideExtensionDto, user: RequestUser) {
    if (!can(user.role, "lending", "V")) {
      throw new ForbiddenException("Anda tidak memiliki hak menyetujui perpanjangan peminjaman");
    }

    const updated = await this.prisma.main.$transaction(async (tx) => {
      const ext = await tx.lendingExtension.findFirst({
        where: { id: extId, transactionId: id },
        include: { transaction: { include: { items: true } } },
      });
      if (!ext) throw new NotFoundException("Pengajuan perpanjangan tidak ditemukan");
      if (ext.status !== "PENDING") {
        throw new ConflictException("Pengajuan perpanjangan ini sudah diputuskan");
      }

      await tx.lendingExtension.update({
        where: { id: extId },
        data: {
          status: dto.decision,
          approvedById: user.id,
          approvedAt: new Date(),
          decisionNote: dto.note?.trim() || null,
        },
      });

      const todayIso = toWibDateIso();
      const newDueIso = toWibDateIso(ext.requestedDueDate);
      let nextStatus = ext.transaction.status;

      if (dto.decision === "APPROVED") {
        if (nextStatus === "OVERDUE" && newDueIso >= todayIso) {
          const hasReturnedSome = ext.transaction.items.some((i) => i.qtyReturned + i.qtyLostDamaged > 0);
          nextStatus = hasReturnedSome ? "PARTIALLY_RETURNED" : "ON_LOAN";
        }
        await tx.lendingTransaction.update({
          where: { id },
          data: {
            dueDate: ext.requestedDueDate,
            status: nextStatus,
          },
        });
      }

      await tx.lendingAuditLog.create({
        data: {
          transactionId: id,
          action: dto.decision === "APPROVED" ? "EXTENSION_APPROVED" : "EXTENSION_REJECTED",
          performedById: user.id,
          oldValue: { dueDate: toWibDateIso(ext.previousDueDate), status: ext.transaction.status },
          newValue: { dueDate: dto.decision === "APPROVED" ? newDueIso : toWibDateIso(ext.previousDueDate), status: nextStatus },
          note: dto.note?.trim() || `Perpanjangan ${dto.decision}`,
        },
      });

      return tx.lendingTransaction.findUnique({ where: { id }, include: DETAIL_INCLUDE });
    });

    if (updated) {
      await this.notifications
        .notify({
          userIds: [updated.createdById],
          kind: "APPROVAL",
          text: `Perpanjangan peminjaman ${updated.loanNumber} ${dto.decision === "APPROVED" ? "disetujui" : "ditolak"}`,
          href: "/lending",
        })
        .catch(() => {});
    }

    return updated;
  }

  /** Tambahkan lampiran (Surat Serah Terima / Dokumen Pendukung) langsung dari halaman detail. */
  async addAttachment(
    id: number,
    input: { fileId: number; category?: "handover" | "supporting" },
    user: RequestUser,
  ) {
    const loan = await this.prisma.main.lendingTransaction.findUnique({ where: { id } });
    if (!loan) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");
    this.assertCanView(loan, user);

    const fileId = Number(input.fileId);
    if (!Number.isFinite(fileId) || fileId <= 0) {
      throw new BadRequestException("ID file tidak valid");
    }

    const isHandover = (input.category ?? "handover") === "handover";
    const currentIds = Array.isArray(isHandover ? loan.handoverPhotoIds : loan.supportingDocIds)
      ? ((isHandover ? loan.handoverPhotoIds : loan.supportingDocIds) as number[])
      : [];
    const nextIds = Array.from(new Set([...currentIds, fileId]));

    const updated = await this.prisma.main.$transaction(async (tx) => {
      const row = await tx.lendingTransaction.update({
        where: { id },
        data: isHandover
          ? { handoverPhotoIds: nextIds as unknown as Prisma.InputJsonValue }
          : { supportingDocIds: nextIds as unknown as Prisma.InputJsonValue },
        include: DETAIL_INCLUDE,
      });
      await tx.lendingAuditLog.create({
        data: {
          transactionId: id,
          action: "ATTACHMENT_UPLOADED",
          performedById: user.id,
          newValue: { fileId, category: isHandover ? "handover" : "supporting" },
          note: isHandover
            ? "Surat / bukti serah terima diunggah"
            : "Dokumen pendukung peminjaman diunggah",
        },
      });
      return row;
    });

    return updated;
  }

  /** Kirim pengingat manual (in-app + WhatsApp bila tersedia). */
  async sendManualReminder(id: number, user: RequestUser) {
    if (!can(user.role, "lending", "U") && !can(user.role, "lending", "V")) {
      throw new ForbiddenException("Anda tidak memiliki izin mengirim pengingat peminjaman");
    }
    const loan = await this.prisma.main.lendingTransaction.findUnique({
      where: { id },
      include: { borrowerUser: { select: { id: true, phone: true } } },
    });
    if (!loan) throw new NotFoundException("Transaksi peminjaman tidak ditemukan");

    const dueIso = toWibDateIso(loan.dueDate);
    const diff = daysUntilDueWib(loan.dueDate);
    const msg =
      diff < 0
        ? `Pengingat Terlambat: Peminjaman ${loan.loanNumber} (${loan.borrowerName}) sudah melewati jatuh tempo ${dueIso} (${Math.abs(diff)} hari). Mohon segera dikembalikan.`
        : `Pengingat Jatuh Tempo: Peminjaman ${loan.loanNumber} (${loan.borrowerName}) jatuh tempo pada ${dueIso}.`;

    await this.prisma.main.lendingTransaction.update({
      where: { id },
      data: { lastReminderAt: new Date() },
    });

    await this.notifications
      .notify({
        userIds: [loan.createdById, ...(loan.borrowerUserId ? [loan.borrowerUserId] : [])],
        kind: "STOK",
        text: msg,
        href: "/lending",
      })
      .catch(() => {});

    const phone = loan.picContact || loan.borrowerUser?.phone;
    if (phone && this.whatsapp) {
      await this.whatsapp.sendMessage(phone, msg).catch(() => {});
    }

    return { sent: true, message: msg };
  }

  /** Cetak PDF Bukti Peminjaman / Serah Terima (menghormati templateSnapshot jika sudah serah terima). */
  async generateReceiptPdf(id: number, user: RequestUser): Promise<{ buffer: Buffer; filename: string }> {
    const row = await this.findOne(id, user);
    const snap = (row.templateSnapshot as Partial<DocumentTemplateSnapshot> | null) ?? null;
    const lh = await this.letterhead.resolveForTemplate("LENDING", snap);
    const buffer = await buildLendingReceiptPdf(row, lh);
    const safeNo = row.loanNumber.replace(/[^a-zA-Z0-9._-]+/g, "-");
    return { buffer, filename: `Peminjaman-${safeNo}.pdf` };
  }

  /** Fase 2: Ekspor Laporan Riwayat Peminjaman ke PDF / Excel. */
  async exportReport(format: "pdf" | "excel", q: LendingListQueryDto, user: RequestUser) {
    const where = this.buildWhere(q, user);
    const rows = await this.prisma.main.lendingTransaction.findMany({
      where,
      include: {
        warehouse: { select: { id: true, name: true } },
        items: { select: { qtyBorrowed: true, qtyReturned: true, qtyLostDamaged: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 2000,
    });
    const lh = await this.letterhead.resolveForTemplate("LENDING");
    const today = toWibDateIso();
    if (format === "excel") {
      const buffer = await buildLendingReportExcel(rows, lh);
      return {
        buffer,
        filename: `Laporan-Peminjaman-${today}.xlsx`,
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      };
    }
    const buffer = await buildLendingReportPdf(rows, lh);
    return {
      buffer,
      filename: `Laporan-Peminjaman-${today}.pdf`,
      mimeType: "application/pdf",
    };
  }
}
