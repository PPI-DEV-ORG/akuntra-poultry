import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { StockService } from "./stock.service.js";
import { MappingService } from "../accounting/mapping.service.js";
import { PostingService } from "../accounting/posting.service.js";
import { PostingRules } from "../accounting/posting.rules.js";
import { round } from "../accounting/accounting.types.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import type {
  CheckSerialDuplicatesDto,
  CreateSerialBatchDto,
  ReplaceSerialDto,
  SerialListQuery,
  SerialStatusDto,
  UpdateSerialDto,
} from "./dto.js";

const DELETE_SERIAL_ROLES = new Set(["SUPER_ADMIN", "ADMIN", "BOS"]);

type SerialStatus = "DI_GUDANG" | "RESERVED" | "DIKIRIM" | "TERPASANG" | "RETUR" | "DIGANTI" | "RUSAK" | "DIPINJAM" | "HILANG";

/** Transisi status SN (PRD: SN unik, status tercatat, keluar harus diretur dulu). */
const ALLOWED: Record<SerialStatus, SerialStatus[]> = {
  DI_GUDANG: ["RESERVED", "DIKIRIM", "DIPINJAM", "RUSAK"],
  RESERVED: ["DI_GUDANG", "DIKIRIM", "DIPINJAM", "RUSAK"],
  DIKIRIM: ["TERPASANG", "RETUR", "DI_GUDANG", "RUSAK"],
  TERPASANG: ["RETUR", "RUSAK"],
  RETUR: ["DI_GUDANG", "RUSAK"],
  RUSAK: ["DI_GUDANG"],
  DIPINJAM: ["DI_GUDANG", "RUSAK", "HILANG"],
  HILANG: ["DI_GUDANG"],
  DIGANTI: [],
};

@Injectable()
export class SerialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    @Optional() private readonly postingService?: PostingService,
    @Optional() private readonly mappingService?: MappingService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  /** Pastikan unit SN di DB sinkron dengan saldo fisik di StockBalance untuk produk serialized */
  async ensureSerialsForProduct(productId: number) {
    try {
      const product = await this.prisma.main.product.findUnique({
        where: { id: productId },
        include: { category: true },
      });
      if (!product || !product.hasSerial) return;

      const balances = await this.prisma.main.stockBalance.findMany({
        where: { productId, qty: { gt: 0 } },
      });

      for (const b of balances) {
        const existingCount = await this.prisma.main.serialUnit.count({
          where: {
            productId,
            warehouseId: b.warehouseId,
            status: { in: ["DI_GUDANG", "RESERVED"] },
          },
        });

        const missingCount = b.qty - existingCount;
        if (missingCount > 0) {
          const brandOrPrefix =
            product.brand ||
            product.category?.prefix ||
            (product.name.match(/\b([A-Z]{3,})\b/)?.[1]) ||
            "SN";
          const now = new Date();
          const warrantyEndsAt = product.warrantyMonths
            ? new Date(now.getFullYear(), now.getMonth() + product.warrantyMonths, now.getDate())
            : null;

          for (let i = 0; i < missingCount; i++) {
            let candidate = "";
            let exists = true;
            let attempts = 0;
            while (exists && attempts < 30) {
              attempts++;
              const randomSuffix = Math.floor(1000 + Math.random() * 9000);
              candidate = `${brandOrPrefix}-${randomSuffix}`;
              const found = await this.prisma.main.serialUnit.findUnique({ where: { sn: candidate } });
              exists = Boolean(found);
            }
            if (candidate) {
              await this.prisma.main.serialUnit.create({
                data: {
                  sn: candidate,
                  productId,
                  status: "DI_GUDANG",
                  warehouseId: b.warehouseId,
                  warrantyEndsAt,
                },
              }).catch(() => {});
            }
          }
        }
      }
    } catch (e) {
      console.warn(`Gagal memastikan serials untuk produk #${productId}:`, (e as Error).message);
    }
  }

  async list(q: SerialListQuery) {
    if (q.productId) {
      await this.ensureSerialsForProduct(q.productId);
    }

    const keyword = q.q?.trim();
    const where = {
      ...(q.sn ? { sn: { contains: q.sn } } : {}),
      ...(keyword
        ? {
            OR: [
              { sn: { contains: keyword } },
              { product: { name: { contains: keyword } } },
              { product: { sku: { contains: keyword } } },
              { warehouse: { name: { contains: keyword } } },
              { project: { name: { contains: keyword } } },
            ],
          }
        : {}),
      ...(q.status ? { status: q.status as SerialStatus } : {}),
      ...(q.productId ? { productId: q.productId } : {}),
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.main.serialUnit.count({ where }),
      this.prisma.main.serialUnit.findMany({
        where,
        include: {
          product: { select: { id: true, name: true, sku: true, unit: true, brand: true } },
          warehouse: { select: { id: true, name: true } },
          project: { select: { id: true, name: true } },
          reservations: {
            where: { releasedAt: null },
            include: {
              invoice: { select: { id: true, number: true, status: true } },
              quotation: { select: { id: true, number: true, status: true } },
              project: { select: { id: true, name: true } },
              purchaseRequest: { select: { id: true, number: true, status: true } },
              lendingTransaction: { select: { id: true, loanNumber: true, status: true, borrowerName: true } },
            },
            orderBy: { id: "desc" },
          },
          history: {
            orderBy: { id: "desc" },
            take: 1,
            select: { status: true, note: true, createdAt: true },
          },
        },
        orderBy: q.fifo === "true" ? { id: "asc" } : { id: "desc" },
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
    ]);
    return { items: rows, total, page: q.page, limit: q.limit };
  }

  async get(id: number) {
    const unit = await this.prisma.main.serialUnit.findUnique({
      where: { id },
      include: {
        product: { select: { id: true, name: true, sku: true, unit: true, brand: true } },
        warehouse: { select: { id: true, name: true } },
        project: { select: { id: true, name: true } },
        replacedFrom: { select: { id: true, sn: true } },
        replacedBy: { select: { id: true, sn: true } },
        reservations: {
          where: { releasedAt: null },
          include: {
            invoice: { select: { id: true, number: true, status: true, clientPoId: true } },
            quotation: { select: { id: true, number: true, status: true } },
            project: { select: { id: true, name: true, status: true } },
            purchaseRequest: { select: { id: true, number: true, status: true } },
            lendingTransaction: { select: { id: true, loanNumber: true, status: true, borrowerName: true } },
          },
        },
        lendingItems: {
          where: {
            transaction: { status: { in: ["APPROVED", "ON_LOAN", "OVERDUE", "PARTIALLY_RETURNED"] } },
          },
          include: {
            transaction: { select: { id: true, loanNumber: true, status: true, borrowerName: true } },
          },
          take: 3,
        },
        history: {
          orderBy: { id: "desc" },
          include: { changer: { select: { name: true } } },
        },
      },
    });
    if (!unit) throw new NotFoundException("Serial number tidak ditemukan");

    const rawDnItems = await this.prisma.main.deliveryNoteItem.findMany({
      where: {
        productId: unit.productId,
        serials: { contains: unit.sn },
      },
      include: {
        deliveryNote: {
          select: {
            id: true,
            number: true,
            status: true,
            clientPo: { select: { id: true, number: true } },
          },
        },
      },
      orderBy: { id: "desc" },
      take: 10,
    });
    const normalizedSn = unit.sn.trim().toUpperCase();
    const dnItems = rawDnItems.filter((dni) =>
      String(dni.serials ?? "")
        .split(/[\n,;]+/)
        .some((tok) => tok.trim().toUpperCase() === normalizedSn),
    );

    const reservationSources: Array<{ type: string; label: string; status?: string }> = [];
    const seen = new Set<string>();
    const pushSrc = (type: string, label: string, status?: string) => {
      const k = `${type}:${label}`;
      if (seen.has(k)) return;
      seen.add(k);
      reservationSources.push({ type, label, ...(status ? { status } : {}) });
    };

    for (const rv of unit.reservations ?? []) {
      if (rv.invoice?.number) pushSrc("INVOICE", `Invoice ${rv.invoice.number}`, rv.invoice.status);
      if (rv.quotation?.number) pushSrc("QUOTATION", `Penawaran ${rv.quotation.number}`, rv.quotation.status);
      if (rv.project?.name) pushSrc("PROJECT", `Proyek ${rv.project.name}`, rv.project.status);
      if (rv.purchaseRequest?.number) pushSrc("PR", `PR ${rv.purchaseRequest.number}`, rv.purchaseRequest.status);
      if (rv.lendingTransaction?.loanNumber) {
        pushSrc(
          "LENDING",
          `Peminjaman ${rv.lendingTransaction.loanNumber} (${rv.lendingTransaction.borrowerName})`,
          rv.lendingTransaction.status,
        );
      }
    }
    for (const li of unit.lendingItems ?? []) {
      if (li.transaction?.loanNumber) {
        pushSrc(
          "LENDING",
          `Peminjaman ${li.transaction.loanNumber} (${li.transaction.borrowerName})`,
          li.transaction.status,
        );
      }
    }
    for (const dni of dnItems) {
      if (dni.deliveryNote?.number) {
        pushSrc("SURAT_JALAN", `Surat Jalan ${dni.deliveryNote.number}`, dni.deliveryNote.status);
      }
      if (dni.deliveryNote?.clientPo?.number) {
        pushSrc("SO", `Sales Order ${dni.deliveryNote.clientPo.number}`);
      }
    }
    if (unit.project?.name) {
      pushSrc("PROJECT", `Proyek ${unit.project.name}`);
    }
    if (reservationSources.length === 0 && unit.status === "RESERVED" && unit.history?.[0]?.note) {
      pushSrc("HISTORY", unit.history[0].note);
    }

    return {
      ...unit,
      deliveryNoteItems: dnItems,
      reservationSources,
    };
  }

  async setStatus(id: number, dto: SerialStatusDto, user: RequestUser) {
    const unit = await this.prisma.main.serialUnit.findUnique({ where: { id } });
    if (!unit) throw new NotFoundException("Serial number tidak ditemukan");
    const target = dto.status as SerialStatus;
    if (!ALLOWED[unit.status].includes(target)) {
      throw new BadRequestException(
        `Transisi ${unit.status} → ${target} tidak diizinkan${unit.status === "DIGANTI" ? " (unit sudah diganti)" : ""}`,
      );
    }
    if (dto.warehouseId) {
      const wh = await this.prisma.main.warehouse.findUnique({ where: { id: dto.warehouseId } });
      if (!wh) throw new NotFoundException("Gudang tidak ditemukan");
    }
    if (dto.projectId) {
      const project = await this.prisma.main.project.findUnique({ where: { id: dto.projectId } });
      if (!project) throw new NotFoundException("Project tidak ditemukan");
    }

    const updated = await this.prisma.main.serialUnit.update({
      where: { id },
      data: {
        status: target,
        ...(dto.warehouseId !== undefined ? { warehouseId: dto.warehouseId } : {}),
        ...(dto.projectId !== undefined ? { projectId: dto.projectId } : {}),
        ...(target === "DI_GUDANG" ? { projectId: null } : {}),
      },
    });
    await this.prisma.main.serialUnitHistory.create({
      data: {
        serialUnitId: id,
        status: target,
        warehouseId: updated.warehouseId,
        projectId: updated.projectId,
        note: dto.note ?? null,
        changedById: user.id,
      },
    });
    return updated;
  }

  /** Penggantian unit (PRD: alasan wajib, SN lama & SN baru terhubung). */
  async replace(id: number, dto: ReplaceSerialDto, user: RequestUser) {
    const old = await this.prisma.main.serialUnit.findUnique({ where: { id } });
    if (!old) throw new NotFoundException("Serial number tidak ditemukan");
    if (old.status === "DIGANTI") throw new BadRequestException("Unit sudah diganti sebelumnya");
    const cleanNewSn = dto.newSn.trim();
    const dup = await this.prisma.main.serialUnit.findUnique({ where: { sn: cleanNewSn } });
    if (dup) throw new BadRequestException(`Serial ${cleanNewSn} sudah tercatat`);

    // Cek apakah SN lama sebelumnya sudah dikurangi stoknya oleh Laporan Kerusakan / Retur
    const wasAlreadyDeducted = old.status === "RUSAK" || old.status === "RETUR";
    const wh = old.warehouseId
      ? { id: old.warehouseId }
      : await this.prisma.main.warehouse.findFirst({ select: { id: true } });

    const created = await this.prisma.main.$transaction(async (tx) => {
      const unit = await tx.serialUnit.create({
        data: {
          sn: cleanNewSn,
          productId: old.productId,
          status: "DI_GUDANG",
          warehouseId: wh?.id ?? old.warehouseId,
          replacedFromId: old.id,
          warrantyEndsAt: dto.warrantyEndsAt ? new Date(dto.warrantyEndsAt) : old.warrantyEndsAt,
        },
      });
      await tx.serialUnit.update({ where: { id: old.id }, data: { status: "DIGANTI" } });
      await tx.serialUnitHistory.createMany({
        data: [
          {
            serialUnitId: old.id,
            status: "DIGANTI" as SerialStatus,
            warehouseId: wh?.id ?? old.warehouseId,
            note: `Diganti dengan SN ${cleanNewSn} — ${dto.reason}`,
            changedById: user.id,
          },
          {
            serialUnitId: unit.id,
            status: "DI_GUDANG" as SerialStatus,
            warehouseId: wh?.id ?? old.warehouseId,
            note: `Unit pengganti dari SN ${old.sn}: ${dto.reason}`,
            changedById: user.id,
          },
        ],
      });

      // Tandai laporan kerusakan/retur terkait SN lama ini menjadi SELESAI
      await tx.damageReport.updateMany({
        where: {
          OR: [
            { serialUnitId: old.id },
            ...(dto.damageReportId ? [{ id: dto.damageReportId }] : []),
          ],
          status: { not: "SELESAI" },
        },
        data: {
          status: "SELESAI",
        },
      });
      return unit;
    });

    if (wh?.id) {
      const date = new Date();
      // Jika sebelumnya masih DI_GUDANG (belum dikurangi oleh laporan rusak/retur), kurangi dulu 1 unit
      if (!wasAlreadyDeducted) {
        await this.stock.applyMovement({
          date,
          type: "OUT",
          category: "PENGGANTIAN",
          productId: old.productId,
          fromWarehouseId: wh.id,
          qty: 1,
          serialUnitId: old.id,
          reason: `Unit rusak keluar (${old.sn} → ${cleanNewSn}): ${dto.reason}`,
          createdById: user.id,
        }).catch(() => {});
      }
      // Tambahkan +1 stok untuk unit pengganti baru yang masuk ke gudang
      await this.stock.applyMovement({
        date,
        type: "IN",
        category: "PENGGANTIAN",
        productId: old.productId,
        toWarehouseId: wh.id,
        qty: 1,
        serialUnitId: created.id,
        reason: `Terima unit pengganti SN ${cleanNewSn} (menggantikan SN ${old.sn}): ${dto.reason}`,
        createdById: user.id,
      });
    }
    return created;
  }

  /** Registrasi batch Serial Number untuk suatu barang (contoh: 10 unit kamera UNV dengan SN berbeda). */
  async createBatch(dto: CreateSerialBatchDto, user: RequestUser) {
    const product = await this.prisma.main.product.findUnique({ where: { id: dto.productId } });
    if (!product) throw new NotFoundException("Produk tidak ditemukan");

    const cleanedSerials = Array.from(
      new Set(
        (dto.serials ?? [])
          .flatMap((s) => String(s).split(/[\n,;]+/))
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );
    if (cleanedSerials.length === 0) {
      throw new BadRequestException("Masukkan minimal 1 Serial Number (SN)");
    }

    let warehouseId = dto.warehouseId;
    if (warehouseId) {
      const wh = await this.prisma.main.warehouse.findUnique({ where: { id: warehouseId } });
      if (!wh) throw new NotFoundException("Gudang tidak ditemukan");
    } else {
      const defaultWh =
        (await this.prisma.main.warehouse.findFirst({ where: { status: "AKTIF" } })) ??
        (await this.prisma.main.warehouse.findFirst());
      warehouseId = defaultWh?.id;
    }

    const existing = await this.prisma.main.serialUnit.findMany({
      where: { sn: { in: cleanedSerials } },
      select: { sn: true },
    });
    const existingSet = new Set(existing.map((e) => e.sn.toLowerCase()));
    const newSerials = cleanedSerials.filter((sn) => !existingSet.has(sn.toLowerCase()));

    if (newSerials.length === 0) {
      throw new BadRequestException(
        `Semua Serial Number yang dimasukkan sudah terdaftar (${existing.map((e) => e.sn).join(", ")})`,
      );
    }

    let warrantyEndsAt: Date | null = null;
    if (dto.warrantyEndsAt) {
      warrantyEndsAt = new Date(dto.warrantyEndsAt);
    } else if (product.warrantyMonths && product.warrantyMonths > 0) {
      const d = new Date();
      d.setMonth(d.getMonth() + product.warrantyMonths);
      warrantyEndsAt = d;
    }

    const unitCost = Number(product.avgCost || product.purchasePrice || 0);
    const mappings: Record<string, string> =
      warehouseId && unitCost > 0 && this.mappingService ? await this.mappingService.getAll() : {};
    const now = new Date();

    const { createdUnits, journalId } = await this.prisma.main.$transaction(async (tx) => {
      if (!product.hasSerial) {
        await tx.product.update({
          where: { id: product.id },
          data: { hasSerial: true },
        });
      }

      const units = [];
      for (const sn of newSerials) {
        const u = await tx.serialUnit.create({
          data: {
            sn,
            productId: product.id,
            status: "DI_GUDANG",
            warehouseId: warehouseId ?? null,
            warrantyEndsAt,
          },
        });
        await tx.serialUnitHistory.create({
          data: {
            serialUnitId: u.id,
            status: "DI_GUDANG",
            warehouseId: warehouseId ?? null,
            note: dto.note || `Registrasi unit SN baru (${product.name})`,
            changedById: user.id,
          },
        });
        units.push(u);
      }

      let postedJournalId: number | null = null;
      if (warehouseId && units.length > 0) {
        await tx.stockBalance.upsert({
          where: {
            productId_warehouseId: {
              productId: product.id,
              warehouseId,
            },
          },
          create: {
            productId: product.id,
            warehouseId,
            qty: units.length,
          },
          update: {
            qty: { increment: units.length },
          },
        });

        // Sinkronkan avgCost agar rekonsiliasi fisik vs Buku Besar 1200 cocok
        if (unitCost > 0 && Number(product.avgCost || 0) <= 0) {
          await tx.product.update({
            where: { id: product.id },
            data: { avgCost: unitCost },
          });
        }

        const previewSns =
          units.length <= 3
            ? units.map((u) => u.sn).join(", ")
            : `${units
                .slice(0, 3)
                .map((u) => u.sn)
                .join(", ")} (+${units.length - 3} lainnya)`;
        const movementReason =
          dto.note ||
          (units.length === 1
            ? `Tambah unit SN ${units[0]!.sn}`
            : `Tambah ${units.length} unit SN (${previewSns})`);

        const movement = await tx.stockMovement.create({
          data: {
            date: now,
            type: "IN",
            category: "SALDO_AWAL",
            productId: product.id,
            toWarehouseId: warehouseId,
            qty: units.length,
            unitCost: unitCost > 0 ? unitCost : null,
            totalCost: unitCost > 0 ? round(unitCost * units.length) : null,
            serialUnitId: units.length === 1 ? units[0]!.id : null,
            reason: movementReason,
            createdById: user.id,
          },
        });

        if (unitCost > 0 && this.postingService) {
          const lines = PostingRules.buildInventoryValuationLines(
            {
              productName: product.name,
              qty: units.length,
              unitCost,
              unit: product.unit,
              contraMode: "EQUITY_INITIAL",
              note: dto.note || `Tambah ${units.length} unit SN`,
            },
            mappings,
          );
          if (lines.length > 0) {
            const entry = await this.postingService.post(
              {
                date: now,
                source: "INVENTORY_VALUATION",
                sourceType: "StockMovement",
                sourceId: movement.id,
                event: "serial-batch",
                memo: lines[0]!.memo || `Tambah Stok Unit SN: ${product.name} (${units.length} ${product.unit})`,
                refNo: product.sku,
                createdById: user.id,
                lines,
              },
              tx,
            );
            postedJournalId = entry?.id ?? null;
          }
        }
      }

      return { createdUnits: units, journalId: postedJournalId };
    });

    // Setelah commit: bila stok SN masuk tanpa harga modal, kirim notifikasi ke tim Akuntansi untuk valuasi
    const needsValuation = Boolean(warehouseId && createdUnits.length > 0 && unitCost <= 0);
    if (needsValuation && this.notifications) {
      const actorName = user?.name || "Gudang";
      const unitLabel = product.unit || "unit";
      void this.notifications
        .notifyByPermission({
          module: "accounting",
          action: "C",
          kind: "STOK",
          title: "Stok SN Masuk Menunggu Valuasi",
          text: `${actorName} menambah ${createdUnits.length} ${unitLabel} SN untuk ${product.name} tanpa harga modal. Lengkapi HPP di menu Akuntansi → Valuasi Stok.`,
          href: "/accounting?tab=valuation",
        })
        .catch(() => {});
    }

    return {
      productId: product.id,
      productName: product.name,
      addedCount: createdUnits.length,
      skippedDuplicates: cleanedSerials.length - newSerials.length,
      journalId,
      needsValuation,
      units: createdUnits,
    };
  }

  /** Cek daftar Serial Number mana saja yang sudah terdaftar di database (read-only). */
  async checkDuplicates(dto: CheckSerialDuplicatesDto) {
    const cleanedMap = new Map<string, string>();
    for (const raw of dto.serials ?? []) {
      const sn = String(raw).trim();
      if (!sn) continue;
      const key = sn.toLowerCase();
      if (!cleanedMap.has(key)) cleanedMap.set(key, sn);
    }
    const cleaned = Array.from(cleanedMap.values());
    if (cleaned.length === 0) {
      return { existing: [] };
    }
    const rows = await this.prisma.main.serialUnit.findMany({
      where: { sn: { in: cleaned } },
      select: {
        sn: true,
        productId: true,
        status: true,
        product: { select: { name: true } },
        warehouse: { select: { name: true } },
      },
    });
    return {
      existing: rows.map((r) => ({
        sn: r.sn,
        productId: r.productId,
        productName: r.product?.name ?? null,
        status: r.status,
        warehouseName: r.warehouse?.name ?? null,
      })),
    };
  }

  /** Koreksi teks Serial Number (hanya untuk unit berstatus DI_GUDANG). */
  async updateSn(id: number, dto: UpdateSerialDto, user: RequestUser) {
    const newSn = String(dto.sn ?? "").trim();
    if (!newSn) {
      throw new BadRequestException("Serial Number baru wajib diisi.");
    }

    const unit = await this.prisma.main.serialUnit.findUnique({ where: { id } });
    if (!unit) throw new NotFoundException("Unit serial tidak ditemukan.");
    if (unit.status !== "DI_GUDANG") {
      throw new BadRequestException(
        `Serial Number hanya dapat diedit saat berstatus DI_GUDANG (status saat ini: ${unit.status}).`,
      );
    }
    if (newSn === unit.sn) {
      return unit;
    }

    const dup = await this.prisma.main.serialUnit.findFirst({
      where: { sn: newSn, id: { not: id } },
      select: { id: true, sn: true },
    });
    if (dup) {
      throw new BadRequestException(`Serial Number ${newSn} sudah terdaftar di sistem.`);
    }

    return this.prisma.main.$transaction(async (tx) => {
      const updated = await tx.serialUnit.update({
        where: { id },
        data: { sn: newSn },
        include: { product: true, warehouse: true },
      });
      await tx.serialUnitHistory.create({
        data: {
          serialUnitId: id,
          status: unit.status,
          warehouseId: unit.warehouseId,
          projectId: unit.projectId,
          note: dto.note?.trim() || `Koreksi SN dari ${unit.sn} menjadi ${newSn}`,
          changedById: user.id,
        },
      });
      return updated;
    });
  }

  /** Hapus Serial Number salah input (khusus SUPER_ADMIN / ADMIN / BOS, hanya unit DI_GUDANG tanpa riwayat keluar/reservasi/kerusakan). */
  async remove(id: number, user: RequestUser) {
    if (!DELETE_SERIAL_ROLES.has(String(user?.role ?? "").toUpperCase())) {
      throw new ForbiddenException(
        "Hanya Super Admin, Admin, atau Direktur/Bos yang dapat menghapus Serial Number.",
      );
    }

    const unit = await this.prisma.main.serialUnit.findUnique({ where: { id } });
    if (!unit) throw new NotFoundException("Unit serial tidak ditemukan.");
    if (unit.status !== "DI_GUDANG") {
      throw new BadRequestException(
        `Serial Number hanya dapat dihapus saat berstatus DI_GUDANG (status saat ini: ${unit.status}).`,
      );
    }

    const [reservationCount, damageCount, replacementCount, blockingMovementCount] = await Promise.all([
      this.prisma.main.stockReservation.count({ where: { serialUnitId: id } }),
      this.prisma.main.damageReport.count({ where: { serialUnitId: id } }),
      this.prisma.main.serialUnit.count({ where: { replacedFromId: id } }),
      this.prisma.main.stockMovement.count({
        where: { serialUnitId: id, type: { in: ["OUT", "TRANSFER"] } },
      }),
    ]);

    if (reservationCount > 0 || damageCount > 0 || replacementCount > 0 || blockingMovementCount > 0) {
      throw new BadRequestException(
        `Serial Number ${unit.sn} sudah memiliki riwayat transaksi (reservasi/pengiriman/transfer/kerusakan) sehingga tidak dapat dihapus.`,
      );
    }

    await this.prisma.main.$transaction(async (tx) => {
      // Lepas referensi movement masuk agar delete tidak gagal FK
      await tx.stockMovement.updateMany({
        where: { serialUnitId: id },
        data: { serialUnitId: null },
      });
      await tx.serialUnit.delete({ where: { id } });
      if (unit.warehouseId) {
        await tx.stockBalance.updateMany({
          where: { productId: unit.productId, warehouseId: unit.warehouseId, qty: { gt: 0 } },
          data: { qty: { decrement: 1 } },
        });
      }
    });

    return { deleted: true, id, sn: unit.sn };
  }

  /**
   * Hapus banyak Serial Number salah input sekaligus (khusus SUPER_ADMIN / ADMIN / BOS).
   * Hanya menghapus unit berstatus DI_GUDANG tanpa riwayat reservasi/pengiriman/transfer/kerusakan;
   * unit lain dilewati dan dilaporkan dalam daftar `failed`.
   */
  async bulkRemove(rawIds: number[], user: RequestUser) {
    if (!DELETE_SERIAL_ROLES.has(String(user?.role ?? "").toUpperCase())) {
      throw new ForbiddenException(
        "Hanya Super Admin, Admin, atau Direktur/Bos yang dapat menghapus Serial Number.",
      );
    }

    const ids = Array.from(
      new Set((rawIds ?? []).map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)),
    );
    if (ids.length === 0) {
      throw new BadRequestException("Pilih minimal satu Serial Number untuk dihapus.");
    }

    const units = await this.prisma.main.serialUnit.findMany({
      where: { id: { in: ids } },
    });
    const unitById = new Map(units.map((u) => [u.id, u]));

    const failed: { id: number; sn: string; reason: string }[] = [];
    const candidates: typeof units = [];

    for (const id of ids) {
      const u = unitById.get(id);
      if (!u) {
        failed.push({ id, sn: "", reason: "Unit serial tidak ditemukan." });
        continue;
      }
      if (u.status !== "DI_GUDANG") {
        failed.push({
          id: u.id,
          sn: u.sn,
          reason: `Status saat ini ${u.status} (hanya DI_GUDANG yang dapat dihapus).`,
        });
        continue;
      }
      candidates.push(u);
    }

    const candidateIds = candidates.map((u) => u.id);
    const blockedIds = new Set<number>();

    if (candidateIds.length > 0) {
      const [resRows, dmgRows, repRows, movRows] = await Promise.all([
        this.prisma.main.stockReservation.findMany({
          where: { serialUnitId: { in: candidateIds } },
          select: { serialUnitId: true },
        }),
        this.prisma.main.damageReport.findMany({
          where: { serialUnitId: { in: candidateIds } },
          select: { serialUnitId: true },
        }),
        this.prisma.main.serialUnit.findMany({
          where: { replacedFromId: { in: candidateIds } },
          select: { replacedFromId: true },
        }),
        this.prisma.main.stockMovement.findMany({
          where: { serialUnitId: { in: candidateIds }, type: { in: ["OUT", "TRANSFER"] } },
          select: { serialUnitId: true },
        }),
      ]);

      for (const r of resRows) if (r.serialUnitId) blockedIds.add(r.serialUnitId);
      for (const r of dmgRows) if (r.serialUnitId) blockedIds.add(r.serialUnitId);
      for (const r of repRows) if (r.replacedFromId) blockedIds.add(r.replacedFromId);
      for (const r of movRows) if (r.serialUnitId) blockedIds.add(r.serialUnitId);
    }

    const deletable: typeof units = [];
    for (const u of candidates) {
      if (blockedIds.has(u.id)) {
        failed.push({
          id: u.id,
          sn: u.sn,
          reason: "Sudah memiliki riwayat transaksi (reservasi/pengiriman/transfer/kerusakan).",
        });
      } else {
        deletable.push(u);
      }
    }

    const deletableIds = deletable.map((u) => u.id);
    if (deletableIds.length > 0) {
      const decMap = new Map<string, { productId: number; warehouseId: number; count: number }>();
      for (const u of deletable) {
        if (!u.warehouseId) continue;
        const key = `${u.productId}:${u.warehouseId}`;
        const prev = decMap.get(key);
        if (prev) prev.count += 1;
        else decMap.set(key, { productId: u.productId, warehouseId: u.warehouseId, count: 1 });
      }

      await this.prisma.main.$transaction(async (tx) => {
        await tx.stockMovement.updateMany({
          where: { serialUnitId: { in: deletableIds } },
          data: { serialUnitId: null },
        });
        await tx.serialUnit.deleteMany({ where: { id: { in: deletableIds } } });
        for (const entry of decMap.values()) {
          const bal = await tx.stockBalance.findFirst({
            where: { productId: entry.productId, warehouseId: entry.warehouseId },
          });
          if (bal && bal.qty > 0) {
            await tx.stockBalance.update({
              where: { id: bal.id },
              data: { qty: Math.max(0, bal.qty - entry.count) },
            });
          }
        }
      });
    }

    return {
      deletedCount: deletable.length,
      deletedIds: deletableIds,
      deletedSns: deletable.map((u) => u.sn),
      failed,
    };
  }

  /**
   * Batalkan reservasi unit SN (RESERVED -> DI_GUDANG) dan lepas semua StockReservation aktif.
   * Ditolak jika unit sudah dikirim (DIKIRIM), terpasang/dipakai proyek (TERPASANG), atau sudah masuk Surat Jalan terkirim.
   */
  async cancelReservation(id: number, user: RequestUser) {
    const unit = await this.prisma.main.serialUnit.findUnique({
      where: { id },
      include: {
        reservations: { where: { releasedAt: null } },
      },
    });
    if (!unit) throw new NotFoundException("Serial number tidak ditemukan.");

    if (unit.status === "DIKIRIM" || unit.status === "TERPASANG") {
      throw new BadRequestException(
        `SN ${unit.sn} sudah ${unit.status === "DIKIRIM" ? "dikirim" : "terpasang / dipakai di proyek"}, reservasi tidak dapat dibatalkan.`,
      );
    }
    if (unit.status !== "RESERVED") {
      throw new BadRequestException(
        `Reservasi hanya dapat dibatalkan saat status unit RESERVED (status saat ini: ${unit.status}).`,
      );
    }

    const sentDeliveryCandidates = await this.prisma.main.deliveryNoteItem.findMany({
      where: {
        productId: unit.productId,
        serials: { contains: unit.sn },
        deliveryNote: { status: { in: ["DIKIRIM", "DITERIMA"] } },
      },
      include: { deliveryNote: { select: { number: true, status: true } } },
      take: 10,
    });
    const normalizedSn = unit.sn.trim().toUpperCase();
    const sentDelivery = sentDeliveryCandidates.find((dni) =>
      String(dni.serials ?? "")
        .split(/[\n,;]+/)
        .some((tok) => tok.trim().toUpperCase() === normalizedSn),
    );
    if (sentDelivery?.deliveryNote) {
      throw new BadRequestException(
        `SN ${unit.sn} sudah tercantum pada Surat Jalan terkirim (${sentDelivery.deliveryNote.number}), reservasi tidak dapat dibatalkan.`,
      );
    }

    const activeLendingOut = await this.prisma.main.lendingItem.findFirst({
      where: {
        serialUnitId: id,
        transaction: { status: { in: ["ON_LOAN", "OVERDUE", "PARTIALLY_RETURNED"] } },
      },
      include: { transaction: { select: { loanNumber: true } } },
    });
    if (activeLendingOut?.transaction) {
      throw new BadRequestException(
        `SN ${unit.sn} sedang dipinjam pada transaksi ${activeLendingOut.transaction.loanNumber}, tidak dapat dibatalkan dari sini.`,
      );
    }

    const updated = await this.prisma.main.$transaction(async (tx) => {
      await tx.stockReservation.updateMany({
        where: { serialUnitId: id, releasedAt: null },
        data: { releasedAt: new Date() },
      });
      const next = await tx.serialUnit.update({
        where: { id },
        data: { status: "DI_GUDANG", projectId: null },
      });
      await tx.serialUnitHistory.create({
        data: {
          serialUnitId: id,
          status: "DI_GUDANG",
          warehouseId: unit.warehouseId,
          note: `Reservasi dibatalkan manual oleh ${user.name || user.email || "Admin"}`,
          changedById: user.id,
        },
      });
      return next;
    });

    this.notifications?.dataChange("serials", "update", id);
    this.notifications?.dataChange("reservations", "update", id);
    return {
      released: true,
      releasedCount: unit.reservations?.length ?? 0,
      unit: updated,
    };
  }
}
