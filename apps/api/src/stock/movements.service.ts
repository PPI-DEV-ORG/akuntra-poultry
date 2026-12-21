import { BadRequestException, Injectable, NotFoundException, Optional } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { StockService } from "./stock.service.js";
import { MappingService } from "../accounting/mapping.service.js";
import { PostingService } from "../accounting/posting.service.js";
import { PostingRules } from "../accounting/posting.rules.js";
import { round } from "../accounting/accounting.types.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { canSeeModulePrice } from "../common/utils/price-privacy.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import type {
  AddNonSerialStockDto,
  MovementListQuery,
  SummaryQuery,
  TransferBatchDto,
  TransferDto,
  ValuateMovementDto,
} from "./dto.js";
import { toWibDateIso } from "../common/utils/wib.js";

const VALUATION_CATEGORIES = [
  "SALDO_AWAL",
  "PENERIMAAN_SUPPLIER",
  "PENYESUAIAN_OPNAME",
  "LAINNYA",
] as const;

@Injectable()
export class MovementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockService,
    @Optional() private readonly postingService?: PostingService,
    @Optional() private readonly mappingService?: MappingService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async list(q: MovementListQuery) {
    const where = {
      ...(q.productId ? { productId: q.productId } : {}),
      ...(q.warehouseId ? { OR: [{ fromWarehouseId: q.warehouseId }, { toWarehouseId: q.warehouseId }] } : {}),
      ...(q.type ? { type: q.type as "IN" | "OUT" | "TRANSFER" } : {}),
      ...(q.category ? { category: q.category as never } : {}),
      ...(q.projectId ? { projectId: q.projectId } : {}),
      ...(q.from || q.to
        ? {
            date: {
              ...(q.from ? { gte: new Date(q.from) } : {}),
              ...(q.to ? { lte: new Date(q.to) } : {}),
            },
          }
        : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.main.stockMovement.count({ where }),
      this.prisma.main.stockMovement.findMany({
        where,
        include: {
          product: { select: { name: true, sku: true, unit: true, hasSerial: true } },
          serialUnit: { select: { sn: true } },
          fromWarehouse: { select: { name: true, city: true, pic: true } },
          toWarehouse: { select: { name: true, city: true, pic: true } },
          creator: { select: { name: true } },
          project: { select: { name: true } },
        },
        orderBy: [{ date: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
    ]);
    return { items: rows, total, page: q.page, limit: q.limit };
  }

  /** Agregat per SKU per gudang: masuk, keluar, transfer masuk/keluar, saldo, low stock (PRD gudang). */
  async summary(q: SummaryQuery) {
    const balanceWhere = {
      ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
      ...(q.productId ? { productId: q.productId } : {}),
    };
    const balances = await this.prisma.main.stockBalance.findMany({
      where: balanceWhere,
      include: {
        warehouse: { select: { id: true, name: true } },
        product: { select: { name: true, sku: true, unit: true, minStock: true, hasSerial: true } },
      },
      orderBy: { id: "asc" },
    });
    const moves = await this.prisma.main.stockMovement.groupBy({
      by: ["productId", "type", "fromWarehouseId", "toWarehouseId"],
      _sum: { qty: true },
      where: {
        ...(q.productId ? { productId: q.productId } : {}),
        ...(q.warehouseId
          ? { OR: [{ fromWarehouseId: q.warehouseId }, { toWarehouseId: q.warehouseId }] }
          : {}),
      },
    });
    const totals = await this.prisma.main.stockBalance.groupBy({
      by: ["productId"],
      _sum: { qty: true },
    });
    const totalByProduct = new Map(totals.map((t) => [t.productId, t._sum?.qty ?? 0]));

    const agg = new Map<string, { masuk: number; keluar: number; transferIn: number; transferOut: number }>();
    for (const m of moves) {
      const whs = new Set<number>();
      if (m.type === "IN" && m.toWarehouseId != null) whs.add(m.toWarehouseId);
      if (m.type === "OUT" && m.fromWarehouseId != null) whs.add(m.fromWarehouseId);
      if (m.type === "TRANSFER") {
        if (m.toWarehouseId != null) whs.add(m.toWarehouseId);
        if (m.fromWarehouseId != null) whs.add(m.fromWarehouseId);
      }
      for (const w of whs) {
        const key = `${m.productId}:${w}`;
        const row = agg.get(key) ?? { masuk: 0, keluar: 0, transferIn: 0, transferOut: 0 };
        const qty = m._sum?.qty ?? 0;
        if (m.type === "IN" && m.toWarehouseId === w) row.masuk += qty;
        if (m.type === "OUT" && m.fromWarehouseId === w) row.keluar += qty;
        if (m.type === "TRANSFER" && m.toWarehouseId === w) row.transferIn += qty;
        if (m.type === "TRANSFER" && m.fromWarehouseId === w) row.transferOut += qty;
        agg.set(key, row);
      }
    }

    let rows = balances.map((b) => {
      const a = agg.get(`${b.productId}:${b.warehouseId}`) ?? { masuk: 0, keluar: 0, transferIn: 0, transferOut: 0 };
      const productTotal = totalByProduct.get(b.productId) ?? 0;
      return {
        productId: b.productId,
        warehouseId: b.warehouseId,
        warehouseName: (b as any).warehouse?.name ?? `Gudang #${b.warehouseId}`,
        sku: b.product.sku,
        name: b.product.name,
        unit: b.product.unit,
        hasSerial: b.product.hasSerial,
        minStock: b.product.minStock,
        masuk: a.masuk,
        keluar: a.keluar,
        transferMasuk: a.transferIn,
        transferKeluar: a.transferOut,
        saldo: b.qty,
        productTotal,
        lowStock: b.product.minStock > 0 && productTotal < b.product.minStock,
      };
    });
    if (q.lowOnly === "true") rows = rows.filter((r) => r.lowStock);
    const total = rows.length;
    const start = (q.page - 1) * q.limit;
    return { items: rows.slice(start, start + q.limit), total, page: q.page, limit: q.limit };
  }

  async transfer(dto: TransferDto, user: RequestUser) {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw new BadRequestException("Gudang asal dan tujuan tidak boleh sama");
    }
    const product = await this.prisma.main.product.findUnique({ where: { id: dto.productId } });
    if (!product) throw new NotFoundException("Produk tidak ditemukan");

    const from = await this.prisma.main.warehouse.findUnique({ where: { id: dto.fromWarehouseId } });
    const to = await this.prisma.main.warehouse.findUnique({ where: { id: dto.toWarehouseId } });
    if (!from || !to) throw new NotFoundException("Gudang tidak ditemukan");
    if (dto.deliveryNoteId) {
      const dn = await this.prisma.main.deliveryNote.findUnique({ where: { id: dto.deliveryNoteId } });
      if (!dn) throw new NotFoundException("Surat jalan tidak ditemukan");
    }

    if (product.hasSerial) {
      const sns = dto.serials ?? [];
      if (sns.length !== dto.qty) {
        throw new BadRequestException("Barang ber-SN: jumlah serial harus sama dengan qty transfer");
      }
      const units = await this.prisma.main.serialUnit.findMany({
        where: { sn: { in: sns } },
      });
      if (units.length !== sns.length) throw new BadRequestException("Ada serial number yang tidak ditemukan");
      for (const u of units) {
        if (u.productId !== product.id) throw new BadRequestException(`Serial ${u.sn} bukan milik produk ini`);
        if (u.status !== "DI_GUDANG") throw new BadRequestException(`Serial ${u.sn} status ${u.status}, harus DI_GUDANG`);
        if (u.warehouseId !== dto.fromWarehouseId) throw new BadRequestException(`Serial ${u.sn} tidak berada di gudang asal`);
      }
    }

    const movement = await this.stock.applyMovement({
      date: dto.date ? new Date(dto.date) : new Date(),
      type: "TRANSFER",
      category: "TRANSFER",
      productId: dto.productId,
      fromWarehouseId: dto.fromWarehouseId,
      toWarehouseId: dto.toWarehouseId,
      qty: dto.qty,
      deliveryNoteId: dto.deliveryNoteId ?? null,
      reason: dto.reason ?? null,
      createdById: user.id,
    });

    if (product.hasSerial) {
      for (const sn of dto.serials ?? []) {
        await this.prisma.main.serialUnit.updateMany({
          where: { sn },
          data: { warehouseId: dto.toWarehouseId },
        });
        const unit = await this.prisma.main.serialUnit.findUnique({ where: { sn } });
        if (unit) {
          await this.prisma.main.serialUnitHistory.create({
            data: {
              serialUnitId: unit.id,
              status: unit.status,
              warehouseId: dto.toWarehouseId,
              note: `Transfer ${from.name} → ${to.name}`,
              changedById: user.id,
            },
          });
        }
      }
    }
    return movement;
  }

  /** Transfer banyak barang sekaligus antar gudang dengan nomor batch TG/YYYY/MM/NNN. */
  async transferBatch(dto: TransferBatchDto, user: RequestUser) {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw new BadRequestException("Gudang asal dan tujuan tidak boleh sama");
    }
    if (!Array.isArray(dto.items) || dto.items.length === 0) {
      throw new BadRequestException("Minimal pilih 1 barang untuk ditransfer");
    }

    const [from, to] = await Promise.all([
      this.prisma.main.warehouse.findUnique({ where: { id: dto.fromWarehouseId } }),
      this.prisma.main.warehouse.findUnique({ where: { id: dto.toWarehouseId } }),
    ]);
    if (!from || !to) throw new NotFoundException("Gudang tidak ditemukan");

    const prodIds = [...new Set(dto.items.map((i) => i.productId))];
    const products = await this.prisma.main.product.findMany({ where: { id: { in: prodIds } } });
    const prodMap = new Map(products.map((p) => [p.id, p]));

    // Validasi semua item & SN sebelum mutasi stok
    for (const item of dto.items) {
      const product = prodMap.get(item.productId);
      if (!product) throw new NotFoundException(`Produk ID ${item.productId} tidak ditemukan`);
      if (product.hasSerial) {
        const sns = (item.serials ?? []).map((s) => s.trim()).filter(Boolean);
        if (sns.length !== item.qty) {
          throw new BadRequestException(
            `${product.name}: jumlah serial number (${sns.length}) harus sama dengan qty transfer (${item.qty})`,
          );
        }
        const units = await this.prisma.main.serialUnit.findMany({ where: { sn: { in: sns } } });
        if (units.length !== sns.length) {
          throw new BadRequestException(`${product.name}: ada serial number yang tidak ditemukan`);
        }
        for (const u of units) {
          if (u.productId !== product.id) throw new BadRequestException(`Serial ${u.sn} bukan milik ${product.name}`);
          if (u.status !== "DI_GUDANG") throw new BadRequestException(`Serial ${u.sn} status ${u.status}, harus DI_GUDANG`);
          if (u.warehouseId !== dto.fromWarehouseId) {
            throw new BadRequestException(`Serial ${u.sn} tidak berada di ${from.name}`);
          }
        }
      }
    }

    // Generate nomor transfer batch unik berbasis tanggal WIB
    const todayWib = toWibDateIso();
    const ym = todayWib.slice(0, 7).replace("-", "/");
    const monthStart = new Date(`${todayWib.slice(0, 7)}-01T00:00:00.000Z`);
    const existingCount = await this.prisma.main.stockMovement.count({
      where: { type: "TRANSFER", date: { gte: monthStart } },
    });
    const transferNumber = `TG/${ym}/${String(existingCount + 1).padStart(3, "0")}`;
    const moveDate = dto.date ? new Date(dto.date) : new Date(`${todayWib}T00:00:00.000Z`);
    const cleanReason = dto.reason?.trim() || "";

    const results: Array<{
      movementId: number;
      productId: number;
      sku: string;
      name: string;
      unit: string;
      qty: number;
      serials: string[];
    }> = [];

    for (const item of dto.items) {
      const product = prodMap.get(item.productId)!;
      const sns = (item.serials ?? []).map((s) => s.trim()).filter(Boolean);
      const snNote = sns.length > 0 ? ` | SN: ${sns.join(", ")}` : "";
      const fullReason = `[${transferNumber}]${cleanReason ? ` ${cleanReason}` : ""}${snNote}`;

      const movement = await this.stock.applyMovement({
        date: moveDate,
        type: "TRANSFER",
        category: "TRANSFER",
        productId: item.productId,
        fromWarehouseId: dto.fromWarehouseId,
        toWarehouseId: dto.toWarehouseId,
        qty: item.qty,
        reason: fullReason,
        createdById: user.id,
      });

      if (product.hasSerial && sns.length > 0) {
        for (const sn of sns) {
          await this.prisma.main.serialUnit.updateMany({
            where: { sn },
            data: { warehouseId: dto.toWarehouseId },
          });
          const unit = await this.prisma.main.serialUnit.findUnique({ where: { sn } });
          if (unit) {
            await this.prisma.main.serialUnitHistory.create({
              data: {
                serialUnitId: unit.id,
                status: unit.status,
                warehouseId: dto.toWarehouseId,
                note: `Transfer ${transferNumber}: ${from.name} → ${to.name}`,
                changedById: user.id,
              },
            });
          }
        }
      }

      results.push({
        movementId: movement.id,
        productId: product.id,
        sku: product.sku ?? "",
        name: product.name,
        unit: product.unit ?? "Unit",
        qty: item.qty,
        serials: sns,
      });
    }

    return {
      transferNumber,
      date: todayWib,
      fromWarehouse: { id: from.id, name: from.name, address: from.city ?? "" },
      toWarehouse: { id: to.id, name: to.name, address: to.city ?? "" },
      reason: cleanReason,
      items: results,
    };
  }

  /**
   * Daftar mutasi stok masuk yang belum memiliki valuasi harga (unitCost = 0 / null),
   * mis. barang baru / saldo awal / penerimaan non-PO yang diinput oleh Gudang tanpa harga.
   */
  async listPendingValuation() {
    const rows = await this.prisma.main.stockMovement.findMany({
      where: {
        type: "IN",
        category: { in: [...VALUATION_CATEGORIES] as never },
        qty: { gt: 0 },
        OR: [{ unitCost: null }, { unitCost: { lte: 0 } }],
      },
      include: {
        product: { select: { id: true, name: true, sku: true, unit: true, purchasePrice: true, avgCost: true } },
        toWarehouse: { select: { id: true, name: true } },
        creator: { select: { id: true, name: true } },
        receiving: { select: { id: true, number: true, supplierPoId: true } },
      },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      take: 200,
    });

    // Kecualikan mutasi penerimaan yang jurnal Receiving-nya sudah terposting (agar data lama dari PO tidak muncul ganda)
    const receivingIds = Array.from(
      new Set(rows.map((r) => r.receivingId).filter((id): id is number => typeof id === "number")),
    );
    let postedReceivingIds = new Set<number>();
    if (receivingIds.length > 0) {
      const posted = await (this.prisma.main as any).journalEntry.findMany({
        where: {
          sourceType: "Receiving",
          sourceId: { in: receivingIds },
          status: "POSTED",
        },
        select: { sourceId: true },
      });
      postedReceivingIds = new Set(posted.map((j: any) => Number(j.sourceId)));
    }

    const items = rows.filter((r) => !(r.receivingId && postedReceivingIds.has(r.receivingId)));
    return { items, total: items.length };
  }

  /**
   * Melengkapi harga modal (HPP) mutasi stok masuk & langsung mem-posting jurnal persediaan dalam satu transaksi.
   */
  async valuate(id: number, dto: ValuateMovementDto, user: RequestUser) {
    const unitCost = Number(dto.unitCost);
    if (!Number.isFinite(unitCost) || unitCost <= 0) {
      throw new BadRequestException("Harga modal per unit harus lebih dari 0.");
    }
    const mappings: Record<string, string> = this.mappingService
      ? await this.mappingService.getAll()
      : {};

    return this.prisma.main.$transaction(async (tx) => {
      const movement = await tx.stockMovement.findUnique({
        where: { id },
        include: {
          product: true,
          toWarehouse: { select: { id: true, name: true } },
          receiving: { select: { id: true, number: true } },
        },
      });
      if (!movement) {
        throw new NotFoundException("Mutasi stok tidak ditemukan.");
      }
      if (movement.type !== "IN" || movement.qty <= 0) {
        throw new BadRequestException("Hanya mutasi stok masuk dengan qty > 0 yang dapat divaluasi.");
      }
      if (Number(movement.unitCost ?? 0) > 0) {
        throw new BadRequestException("Mutasi stok ini sudah divaluasi sebelumnya.");
      }

      const totalCost = Math.round(movement.qty * unitCost);
      const updatedMovement = await tx.stockMovement.update({
        where: { id },
        data: { unitCost, totalCost },
      });

      // Hitung ulang rata-rata tertimbang avgCost & isi purchasePrice jika masih 0
      const balances = await tx.stockBalance.findMany({
        where: { productId: movement.productId },
        select: { qty: true },
      });
      const totalCurrentQty = balances.reduce((sum, b) => sum + Math.max(0, Number(b.qty || 0)), 0);
      const priorQty = Math.max(0, totalCurrentQty - movement.qty);
      const oldAvg = Number(movement.product.avgCost || movement.product.purchasePrice || 0);
      const newAvg =
        totalCurrentQty > 0 && oldAvg > 0
          ? (priorQty * oldAvg + movement.qty * unitCost) / totalCurrentQty
          : unitCost;

      const prodUpdate: Record<string, unknown> = { avgCost: newAvg };
      if (Number(movement.product.purchasePrice || 0) <= 0) {
        prodUpdate.purchasePrice = unitCost;
      }
      await tx.product.update({
        where: { id: movement.productId },
        data: prodUpdate,
      });

      const contraMode: "EQUITY_INITIAL" | "ADJUSTMENT" | "GRNI" =
        dto.contraMode ??
        (movement.category === "PENERIMAAN_SUPPLIER"
          ? "GRNI"
          : movement.category === "SALDO_AWAL"
            ? "EQUITY_INITIAL"
            : "ADJUSTMENT");

      const lines = PostingRules.buildInventoryValuationLines(
        {
          productName: movement.product.name,
          qty: movement.qty,
          unitCost,
          unit: movement.product.unit,
          contraMode,
          note: dto.note,
        },
        mappings,
      );

      let journalId: number | null = null;
      if (this.postingService && lines.length > 0) {
        const entry = await this.postingService.post(
          {
            date: movement.date,
            source: "INVENTORY_VALUATION",
            sourceType: "StockMovement",
            sourceId: movement.id,
            event: "valuate",
            memo: lines[0]!.memo || `Valuasi Stok Masuk: ${movement.product.name}`,
            refNo: movement.receiving?.number || movement.product.sku,
            projectId: movement.projectId ?? null,
            createdById: user.id,
            lines,
          },
          tx,
        );
        journalId = entry?.id ?? null;
      }

      return {
        movement: updatedMovement,
        unitCost,
        totalCost,
        contraMode,
        journalId,
      };
    });
  }

  /**
   * Tambah stok masuk langsung untuk barang Non-SN (selaras dengan tambah batch SN):
   * memperbarui StockBalance, mencatat StockMovement, dan otomatis posting jurnal COA bila ada HPP.
   */
  async addNonSerialStock(dto: AddNonSerialStockDto, user: RequestUser) {
    const product = await this.prisma.main.product.findUnique({ where: { id: dto.productId } });
    if (!product) throw new NotFoundException("Produk tidak ditemukan");
    if (product.type === "JASA") {
      throw new BadRequestException("Item jasa tidak memiliki stok fisik.");
    }
    if (product.hasSerial) {
      throw new BadRequestException("Produk ini ber-SN. Gunakan tambah stok per Serial Number.");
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
    if (!warehouseId) {
      throw new BadRequestException("Gudang penyimpanan belum tersedia.");
    }

    const canPrice = canSeeModulePrice(user.role, "products");
    const providedCost =
      canPrice && dto.unitCost !== undefined && Number.isFinite(Number(dto.unitCost)) && Number(dto.unitCost) > 0
        ? Number(dto.unitCost)
        : 0;
    const existingCost = Number(product.avgCost || product.purchasePrice || 0);
    const unitCost = providedCost > 0 ? providedCost : existingCost;

    const mappings: Record<string, string> =
      unitCost > 0 && this.mappingService ? await this.mappingService.getAll() : {};
    const now = new Date();
    const unitLabel = product.unit || "unit";
    const cleanNote = dto.note?.trim() || "";

    const { movement, journalId } = await this.prisma.main.$transaction(async (tx) => {
      const balancesBefore =
        providedCost > 0
          ? await tx.stockBalance.findMany({
              where: { productId: product.id },
              select: { qty: true },
            })
          : [];
      const priorQty = balancesBefore.reduce((sum, b) => sum + Math.max(0, Number(b.qty || 0)), 0);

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
          qty: dto.qty,
        },
        update: {
          qty: { increment: dto.qty },
        },
      });

      if (providedCost > 0) {
        const totalAfter = priorQty + dto.qty;
        const newAvg =
          totalAfter > 0 && priorQty > 0 && existingCost > 0
            ? (priorQty * existingCost + dto.qty * providedCost) / totalAfter
            : providedCost;
        const prodUpdate: Record<string, unknown> = { avgCost: newAvg };
        if (Number(product.purchasePrice || 0) <= 0) {
          prodUpdate.purchasePrice = providedCost;
        }
        await tx.product.update({
          where: { id: product.id },
          data: prodUpdate,
        });
      } else if (unitCost > 0 && Number(product.avgCost || 0) <= 0) {
        await tx.product.update({
          where: { id: product.id },
          data: { avgCost: unitCost },
        });
      }

      const createdMovement = await tx.stockMovement.create({
        data: {
          date: now,
          type: "IN",
          category: "SALDO_AWAL",
          productId: product.id,
          toWarehouseId: warehouseId,
          qty: dto.qty,
          unitCost: unitCost > 0 ? unitCost : null,
          totalCost: unitCost > 0 ? round(unitCost * dto.qty) : null,
          reason: cleanNote || `Tambah stok non-SN (${dto.qty} ${unitLabel})`,
          createdById: user.id,
        },
      });

      let postedJournalId: number | null = null;
      if (unitCost > 0 && this.postingService) {
        const lines = PostingRules.buildInventoryValuationLines(
          {
            productName: product.name,
            qty: dto.qty,
            unitCost,
            unit: product.unit,
            contraMode: "EQUITY_INITIAL",
            note: cleanNote || `Tambah ${dto.qty} ${unitLabel} non-SN`,
          },
          mappings,
        );
        if (lines.length > 0) {
          const entry = await this.postingService.post(
            {
              date: now,
              source: "INVENTORY_VALUATION",
              sourceType: "StockMovement",
              sourceId: createdMovement.id,
              event: "non-serial-in",
              memo: lines[0]!.memo || `Tambah Stok Non-SN: ${product.name} (${dto.qty} ${unitLabel})`,
              refNo: product.sku,
              createdById: user.id,
              lines,
            },
            tx,
          );
          postedJournalId = entry?.id ?? null;
        }
      }

      return { movement: createdMovement, journalId: postedJournalId };
    });

    const needsValuation = unitCost <= 0;
    if (needsValuation && this.notifications) {
      const actorName = user?.name || "Gudang";
      void this.notifications
        .notifyByPermission({
          module: "accounting",
          action: "C",
          kind: "STOK",
          title: "Stok Non-SN Masuk Menunggu Valuasi",
          text: `${actorName} menambah ${dto.qty} ${unitLabel} untuk ${product.name} tanpa harga modal. Lengkapi HPP di menu Akuntansi → Valuasi Stok.`,
          href: "/accounting?tab=valuation",
        })
        .catch(() => {});
    }
    this.notifications?.dataChange("stock", "update", product.id);
    this.notifications?.dataChange("movements", "create", movement.id);

    return {
      productId: product.id,
      productName: product.name,
      warehouseId,
      addedQty: dto.qty,
      unit: unitLabel,
      movementId: movement.id,
      journalId,
      needsValuation,
    };
  }
}
