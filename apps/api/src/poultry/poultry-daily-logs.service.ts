import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { WhatsappService } from "../whatsapp/whatsapp.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import {
  calcCyclePhaseAndAgeWeeks,
  calcDailyFarmMetrics,
  normalizePoultryUnitSettings,
  parseBusinessDate,
  round2,
  round4,
  toIsoDate,
} from "./poultry.calc.js";
import { stripPoultryPrices } from "./poultry-privacy.util.js";
import type { CreateLpDailyLogDto } from "./dto.js";

function toWaJid(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 9) return null;
  const normalized = digits.startsWith("0") ? `62${digits.slice(1)}` : digits;
  return `${normalized}@s.whatsapp.net`;
}

@Injectable()
export class PoultryDailyLogsService {
  private readonly logger = new Logger(PoultryDailyLogsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly whatsapp?: WhatsappService,
  ) {}

  async list(
    query: { batchId?: number; status?: string; from?: string; to?: string },
    user: RequestUser,
  ) {
    const where: Record<string, unknown> = {};
    if (query.batchId) where.batchId = query.batchId;
    if (query.status) where.status = query.status;
    if (query.from || query.to) {
      where.logDate = {
        ...(query.from ? { gte: parseBusinessDate(query.from) } : {}),
        ...(query.to ? { lte: parseBusinessDate(query.to) } : {}),
      };
    }

    const rows = await this.prisma.main.lpDailyFarmLog.findMany({
      where,
      include: {
        batch: {
          select: {
            id: true,
            batchCode: true,
            coopName: true,
            strainType: true,
            warehouseId: true,
            feedProductId: true,
          },
        },
        feedItems: {
          include: {
            product: { select: { id: true, sku: true, name: true, unit: true, weightPerUnitKg: true } },
          },
          orderBy: { id: "asc" },
        },
        ovkItems: {
          include: {
            product: {
              select: {
                id: true,
                sku: true,
                name: true,
                unit: true,
                ovkCategory: true,
                subUnit: true,
                subUnitsPerUnit: true,
              },
            },
          },
          orderBy: { id: "asc" },
        },
        sorting: true,
      },
      orderBy: [{ logDate: "desc" }, { id: "desc" }],
      take: 200,
    });

    return stripPoultryPrices(rows, user.role, "poultryDailyLogs");
  }

  /**
   * Tahap 2: Pencatatan Harian Kandang 2x/Hari (Sesi 10:00 & 16:00).
   * - Idempoten lewat syncIdempotencyKey (Offline-First Sync Queue).
   * - Mendukung input multi-jenis pakan (Sak <-> Kg) via feedItems[] maupun s1FeedKg/s2FeedKg.
   * - Stock Lock (Addendum #7): blokir bila pakan terpakai melebihi saldo LpFeedBalance gudang.
   * - Menyimpan sickCount, mortalityReason (Addendum #6) & careChecklist harian.
   */
  async upsertDailyLog(dto: CreateLpDailyLogDto, user: RequestUser) {
    // 1. Cek idempotensi offline-first terlebih dahulu
    const idempKey = dto.syncIdempotencyKey?.trim() || null;
    if (idempKey) {
      const duplicate = await this.prisma.main.lpDailyFarmLog.findUnique({
        where: { syncIdempotencyKey: idempKey },
        include: {
          feedItems: { include: { product: { select: { id: true, sku: true, name: true } } } },
          sorting: true,
        },
      });
      if (duplicate) {
        return stripPoultryPrices(
          { ...duplicate, idempotentHit: true },
          user.role,
          "poultryDailyLogs",
        );
      }
    }

    const batch = await this.prisma.main.lpBatch.findUnique({
      where: { id: dto.batchId },
      include: {
        feedProduct: { select: { id: true, name: true, weightPerUnitKg: true } },
      },
    });
    if (!batch) {
      throw new NotFoundException(`Batch poultry #${dto.batchId} tidak ditemukan.`);
    }
    if (batch.status === "CLOSED") {
      throw new BadRequestException(
        `Batch ${batch.batchCode} sudah ditutup (CLOSED) dan tidak dapat menerima log harian baru.`,
      );
    }

    const logDate = parseBusinessDate(dto.logDate);
    const sessionCode = dto.sessionCode ?? "FULL";
    const existingLog = await this.prisma.main.lpDailyFarmLog.findUnique({
      where: {
        batchId_logDate_sessionCode: {
          batchId: batch.id,
          logDate,
          sessionCode,
        },
      },
      include: { feedItems: true, ovkItems: true },
    });

    if (existingLog?.status === "SORTED_LOCKED") {
      throw new BadRequestException(
        `Log harian tanggal ${dto.logDate} (${sessionCode === "S1" ? "Pagi" : sessionCode === "S2" ? "Sore" : "Harian"}) sudah ditimbang & dikunci oleh Gudang Sortir sehingga tidak dapat diubah.`,
      );
    }

    // 2. Persiapkan rincian multi-jenis pakan (Sak <-> Kg) + validasi Stock Lock (Addendum #7)
    const defaultFeedWeightPerSak = Number(batch.feedProduct?.weightPerUnitKg ?? 50) || 50;
    const resolvedFeedItems: Array<{
      session: string;
      fedAtTime: string | null;
      productId: number;
      inputUnit: string;
      inputQty: number;
      weightPerUnitKg: number;
      qtyKg: number;
      unitCostPerKg: number;
      totalCost: number;
      notes: string | null;
    }> = [];

    if (dto.feedItems && dto.feedItems.length > 0) {
      const productIds = Array.from(new Set(dto.feedItems.map((i) => i.productId)));
      const [products, balances] = await Promise.all([
        this.prisma.main.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, name: true, weightPerUnitKg: true },
        }),
        this.prisma.main.lpFeedBalance.findMany({
          where: { warehouseId: batch.warehouseId, productId: { in: productIds } },
        }),
      ]);
      const prodMap = new Map(products.map((p) => [p.id, p]));
      const balMap = new Map(balances.map((b) => [b.productId, b]));
      const requiredByProduct = new Map<number, number>();

      for (const item of dto.feedItems) {
        if (item.inputQty <= 0) continue;
        const prod = prodMap.get(item.productId);
        if (!prod) {
          throw new NotFoundException(`Produk pakan #${item.productId} tidak ditemukan.`);
        }
        const unit = item.inputUnit ?? "KG";
        const weightPerUnit =
          unit === "SAK"
            ? item.weightPerUnitKg && item.weightPerUnitKg > 0
              ? item.weightPerUnitKg
              : Number(prod.weightPerUnitKg ?? 50) || 50
            : 1;
        const qtyKg = round4(item.inputQty * weightPerUnit);
        const bal = balMap.get(item.productId);
        const unitCostPerKg = round4(Number(bal?.movingAvgCostPerKg ?? 0));

        requiredByProduct.set(
          item.productId,
          round4((requiredByProduct.get(item.productId) ?? 0) + qtyKg),
        );

        resolvedFeedItems.push({
          session: item.session ?? "S1",
          fedAtTime: item.fedAtTime?.trim() || null,
          productId: item.productId,
          inputUnit: unit,
          inputQty: round4(item.inputQty),
          weightPerUnitKg: round4(weightPerUnit),
          qtyKg,
          unitCostPerKg,
          totalCost: round2(qtyKg * unitCostPerKg),
          notes: item.notes?.trim() || null,
        });
      }

      // Stock Lock per produk pakan
      for (const [productId, needKg] of requiredByProduct.entries()) {
        const bal = balMap.get(productId);
        const availKg = round4(Number(bal?.qtyKg ?? 0));
        if (needKg > availKg + 0.0001) {
          const prodName = prodMap.get(productId)?.name ?? `#${productId}`;
          throw new BadRequestException(
            `Stok pakan "${prodName}" tidak mencukupi (tersedia ${availKg} Kg, diminta ${needKg} Kg). Lakukan penerimaan PO pakan terlebih dahulu.`,
          );
        }
      }
    }

    // Hitung s1FeedKg & s2FeedKg (dari feedItems bila dikirim, atau langsung dari dto / sak konversi)
    let s1FeedKg = existingLog ? Number(existingLog.s1FeedKg) : 0;
    let s2FeedKg = existingLog ? Number(existingLog.s2FeedKg) : 0;

    if (resolvedFeedItems.length > 0) {
      s1FeedKg = round4(
        resolvedFeedItems
          .filter((i) => i.session === "S1" || i.session === "PAGI")
          .reduce((s, i) => s + i.qtyKg, 0),
      );
      s2FeedKg = round4(
        resolvedFeedItems
          .filter((i) => i.session === "S2" || i.session === "SORE")
          .reduce((s, i) => s + i.qtyKg, 0),
      );
    } else {
      if (dto.s1FeedKg != null) {
        s1FeedKg = round4(dto.s1FeedKg);
      } else if (dto.s1FeedSak != null) {
        s1FeedKg = round4(dto.s1FeedSak * defaultFeedWeightPerSak);
      }
      if (dto.s2FeedKg != null) {
        s2FeedKg = round4(dto.s2FeedKg);
      } else if (dto.s2FeedSak != null) {
        s2FeedKg = round4(dto.s2FeedSak * defaultFeedWeightPerSak);
      }

      // Stock Lock untuk pakan default batch (atau total pakan gudang bila feedProductId belum dipilih)
      const requestedTotalFeedKg = round4(s1FeedKg + s2FeedKg);
      if (requestedTotalFeedKg > 0) {
        if (batch.feedProductId) {
          const defBal = await this.prisma.main.lpFeedBalance.findUnique({
            where: {
              warehouseId_productId: {
                warehouseId: batch.warehouseId,
                productId: batch.feedProductId,
              },
            },
          });
          const availKg = round4(Number(defBal?.qtyKg ?? 0));
          if (requestedTotalFeedKg > availKg + 0.0001) {
            throw new BadRequestException(
              `Stok pakan tidak mencukupi (tersedia ${availKg} Kg, diminta ${requestedTotalFeedKg} Kg). Lakukan penerimaan PO pakan terlebih dahulu.`,
            );
          }
        } else {
          const whFeeds = await this.prisma.main.lpFeedBalance.findMany({
            where: { warehouseId: batch.warehouseId },
            include: { product: { select: { poultryItemType: true } } },
          });
          const totalAvailKg = round4(
            whFeeds
              .filter((f) => f.product?.poultryItemType !== "OVK")
              .reduce((s, f) => s + Number(f.qtyKg ?? 0), 0),
          );
          if (requestedTotalFeedKg > totalAvailKg + 0.0001) {
            throw new BadRequestException(
              `Stok pakan gudang tidak mencukupi (tersedia ${totalAvailKg} Kg, diminta ${requestedTotalFeedKg} Kg). Lakukan penerimaan PO pakan terlebih dahulu.`,
            );
          }
        }
      }
    }

    // Validasi stok & hitung biaya multiple OVK (Vitamin / Vaksin / Desinfektan) + opsi Non-Master (Kas Kecil)
    let resolvedOvkCost = dto.ovkCost;
    const resolvedOvkItems: Array<{
      productId: number | null;
      customItemName: string | null;
      ovkCategory: string;
      qtySubUnit: number;
      subUnit: string;
      unitCost: number;
      totalCost: number;
      isNonMaster: boolean;
      notes: string | null;
    }> = [];

    if (dto.ovkItems !== undefined) {
      const masterOvkIds = Array.from(
        new Set(dto.ovkItems.filter((i) => !i.isNonMaster && i.productId).map((i) => i.productId!)),
      );
      const [ovkProducts, ovkBalances, feedOvkBalances, stockBalances] = masterOvkIds.length
        ? await Promise.all([
            this.prisma.main.product.findMany({
              where: { id: { in: masterOvkIds } },
              select: {
                id: true,
                name: true,
                unit: true,
                ovkCategory: true,
                subUnit: true,
                subUnitsPerUnit: true,
                purchasePrice: true,
                avgCost: true,
              },
            }),
            this.prisma.main.lpOvkBalance.findMany({
              where: { warehouseId: batch.warehouseId, productId: { in: masterOvkIds } },
            }),
            this.prisma.main.lpFeedBalance.findMany({
              where: { warehouseId: batch.warehouseId, productId: { in: masterOvkIds } },
            }),
            this.prisma.main.stockBalance.findMany({
              where: { warehouseId: batch.warehouseId, productId: { in: masterOvkIds } },
            }),
          ])
        : [[], [], [], []];

      const ovkProdMap = new Map(ovkProducts.map((p) => [p.id, p]));
      const ovkBalMap = new Map(ovkBalances.map((b) => [b.productId, b]));
      const feedOvkMap = new Map(feedOvkBalances.map((b) => [b.productId, b]));
      const sbMap = new Map(stockBalances.map((b) => [b.productId, b]));

      for (const item of dto.ovkItems) {
        const qtySub = round4(Number(item.qtySubUnit ?? 0));
        if (qtySub <= 0) continue;

        if (!item.isNonMaster && item.productId) {
          const prod = ovkProdMap.get(item.productId);
          if (!prod) {
            throw new NotFoundException(`Produk OVK #${item.productId} tidak ditemukan.`);
          }
          const conv = Math.max(0.0001, Number(prod.subUnitsPerUnit ?? 1));
          const ob = ovkBalMap.get(prod.id);
          const fb = feedOvkMap.get(prod.id);
          const sb = sbMap.get(prod.id);
          const availSub = ob
            ? round4(Number(ob.qtySubUnit))
            : fb
              ? round4(Number(fb.qtyKg) * conv)
              : round4(Number(sb?.qty ?? 0) * conv);

          if (qtySub > availSub + 0.0001) {
            throw new BadRequestException(
              `Stok ${prod.name} tidak mencukupi (tersedia ${availSub} ${prod.subUnit || prod.unit}, diminta ${qtySub}).`,
            );
          }

          const unitCostSub =
            item.unitCost && item.unitCost > 0
              ? round4(item.unitCost)
              : ob && Number(ob.movingAvgPerSub) > 0
                ? round4(Number(ob.movingAvgPerSub))
                : fb && Number(fb.movingAvgCostPerKg) > 0
                  ? round4(Number(fb.movingAvgCostPerKg) / conv)
                  : round4(Number(prod.avgCost || prod.purchasePrice || 0) / conv);
          const lineCost =
            item.totalCost && item.totalCost > 0 ? round2(item.totalCost) : round2(qtySub * unitCostSub);

          resolvedOvkItems.push({
            productId: prod.id,
            customItemName: prod.name,
            ovkCategory: item.ovkCategory ?? prod.ovkCategory ?? "VITAMIN",
            qtySubUnit: qtySub,
            subUnit: item.subUnit?.trim() || prod.subUnit || prod.unit || "gram",
            unitCost: unitCostSub,
            totalCost: lineCost,
            isNonMaster: false,
            notes: item.notes?.trim() || null,
          });
        } else {
          const customName = item.customItemName?.trim();
          if (!customName) {
            throw new BadRequestException("Nama obat/vitamin non-master wajib diisi.");
          }
          const subUnit = item.subUnit?.trim() || "gram";
          const lineCost =
            item.totalCost && item.totalCost > 0
              ? round2(item.totalCost)
              : round2(qtySub * Number(item.unitCost ?? 0));
          const unitCostSub = qtySub > 0 ? round4(lineCost / qtySub) : round4(Number(item.unitCost ?? 0));

          let savedProductId: number | null = null;
          if (item.saveToMaster) {
            const sku = `OVK-CUSTOM-${Date.now().toString().slice(-6)}`;
            const ovkCat = await this.prisma.main.productCategory.findFirst({
              where: { name: { contains: "OVK" } },
            });
            const createdProd = await this.prisma.main.product.create({
              data: {
                sku,
                name: customName,
                categoryId: ovkCat?.id ?? null,
                unit: subUnit,
                subUnit,
                subUnitsPerUnit: 1,
                ovkCategory: item.ovkCategory ?? "VITAMIN",
                poultryItemType: "OVK",
                purchasePrice: unitCostSub,
                status: "AKTIF",
              },
            });
            savedProductId = createdProd.id;
          }

          resolvedOvkItems.push({
            productId: savedProductId,
            customItemName: customName,
            ovkCategory: item.ovkCategory ?? "VITAMIN",
            qtySubUnit: qtySub,
            subUnit,
            unitCost: unitCostSub,
            totalCost: lineCost,
            isNonMaster: true,
            notes: item.notes?.trim() || null,
          });
        }
      }

      resolvedOvkCost = round2(resolvedOvkItems.reduce((s, i) => s + i.totalCost, 0));
    } else if (dto.ovkProductId && (dto.ovkQty ?? 0) > 0) {
      const ovkQtyReq = round4(Number(dto.ovkQty));
      const ovkBal = await this.prisma.main.lpFeedBalance.findUnique({
        where: {
          warehouseId_productId: {
            warehouseId: batch.warehouseId,
            productId: dto.ovkProductId,
          },
        },
        include: { product: { select: { name: true } } },
      });
      const availOvk = round4(Number(ovkBal?.qtyKg ?? 0));
      if (!ovkBal || ovkQtyReq > availOvk + 0.0001) {
        const prodName = ovkBal?.product?.name ?? `#${dto.ovkProductId}`;
        throw new BadRequestException(
          `Stok vitamin/OVK "${prodName}" di gudang tidak mencukupi (tersedia ${availOvk}, diminta ${ovkQtyReq}). Lakukan penerimaan PO OVK terlebih dahulu.`,
        );
      }
      const autoCost = round2(ovkQtyReq * Number(ovkBal.movingAvgCostPerKg ?? 0));
      if (!resolvedOvkCost || resolvedOvkCost <= 0) {
        resolvedOvkCost = autoCost;
      }
    }

    const s1GoodEggs = dto.s1GoodEggs ?? existingLog?.s1GoodEggs ?? 0;
    const s1BrokenEggs = dto.s1BrokenEggs ?? existingLog?.s1BrokenEggs ?? 0;
    const s2GoodEggs = dto.s2GoodEggs ?? existingLog?.s2GoodEggs ?? 0;
    const s2BrokenEggs = dto.s2BrokenEggs ?? existingLog?.s2BrokenEggs ?? 0;
    const mortalityCount = dto.mortalityCount ?? existingLog?.mortalityCount ?? 0;
    const cullCount = dto.cullCount ?? existingLog?.cullCount ?? 0;
    const sickCount = dto.sickCount ?? existingLog?.sickCount ?? 0;

    // Populasi awal hari ini: jika edit log yang sama, kembalikan kematian/cull sebelumnya
    const prevLoss = existingLog ? existingLog.mortalityCount + existingLog.cullCount : 0;
    const livePopulationStart = existingLog
      ? existingLog.livePopulationStart
      : batch.livePopulation;
    const newLoss = mortalityCount + cullCount;
    if (newLoss > livePopulationStart) {
      throw new BadRequestException(
        `Total kematian & afkir harian (${newLoss} ekor) melebihi populasi hidup (${livePopulationStart} ekor).`,
      );
    }

    const { ageWeeks, cyclePhase } = calcCyclePhaseAndAgeWeeks({
      intakeDateIso: toIsoDate(batch.intakeDate),
      targetDateIso: dto.logDate,
      weekIntake: batch.weekIntake,
      weekAdaptStart: batch.weekAdaptStart,
      weekAdaptEnd: batch.weekAdaptEnd,
      weekPeakStart: batch.weekPeakStart,
      weekPeakEnd: batch.weekPeakEnd,
    });

    const unitSettingRow = await this.prisma.main.systemSetting?.findUnique({
      where: { key: "poultry.unitSettings" },
    });
    let eggsPerTray = 30;
    if (unitSettingRow?.value) {
      try {
        eggsPerTray = normalizePoultryUnitSettings(JSON.parse(unitSettingRow.value)).eggsPerTray;
      } catch {
        eggsPerTray = 30;
      }
    }

    const metrics = calcDailyFarmMetrics({
      livePopulationStart,
      mortalityCount,
      cullCount,
      s1GoodEggs,
      s1BrokenEggs,
      s1FeedKg,
      s2GoodEggs,
      s2BrokenEggs,
      s2FeedKg,
      eggsPerTray,
    });

    const now = new Date();
    const submittedSession = dto.submittedSession;
    const s1SubmittedAt =
      submittedSession === "S1" || submittedSession === "BOTH" || dto.s1GoodEggs != null || dto.s1FeedKg != null || dto.s1FeedSak != null
        ? existingLog?.s1SubmittedAt ?? now
        : existingLog?.s1SubmittedAt ?? null;
    const s2SubmittedAt =
      submittedSession === "S2" || submittedSession === "BOTH" || dto.s2GoodEggs != null || dto.s2FeedKg != null || dto.s2FeedSak != null
        ? existingLog?.s2SubmittedAt ?? now
        : existingLog?.s2SubmittedAt ?? null;

    const status = s1SubmittedAt || s2SubmittedAt ? "SUBMITTED" : "DRAFT";
    const popDelta = newLoss - prevLoss;
    const updatedBatchLivePop = Math.max(0, batch.livePopulation - popDelta);

    const saved = await this.prisma.main.$transaction(async (tx) => {
      const log = existingLog
        ? await tx.lpDailyFarmLog.update({
            where: { id: existingLog.id },
            data: {
              ageWeeks,
              cyclePhase,
              mortalityCount,
              cullCount,
              sickCount,
              mortalityReason:
                dto.mortalityReason !== undefined
                  ? dto.mortalityReason.trim() || null
                  : existingLog.mortalityReason,
              livePopulationEnd: metrics.livePopulationEnd,
              s1GoodEggs,
              s1BrokenEggs,
              s1FeedKg,
              s1SubmittedAt,
              s1SubmittedById: s1SubmittedAt ? (existingLog.s1SubmittedById ?? user.id) : null,
              s2GoodEggs,
              s2BrokenEggs,
              s2FeedKg,
              s2SubmittedAt,
              s2SubmittedById: s2SubmittedAt ? (existingLog.s2SubmittedById ?? user.id) : null,
              totalGoodEggs: metrics.totalGoodEggs,
              totalBrokenEggs: metrics.totalBrokenEggs,
              totalTrays: metrics.totalTrays,
              remainderEggs: metrics.remainderEggs,
              totalFeedKg: metrics.totalFeedKg,
              feedGramPerBird: metrics.feedGramPerBird,
              hdpPct: metrics.hdpPct,
              ovkCost: resolvedOvkCost ?? existingLog.ovkCost,
              ovkProductId:
                dto.ovkProductId !== undefined ? dto.ovkProductId : existingLog.ovkProductId,
              ovkQty: dto.ovkQty !== undefined ? dto.ovkQty : existingLog.ovkQty,
              ovkNotes:
                dto.ovkNotes !== undefined ? dto.ovkNotes.trim() || null : existingLog.ovkNotes,
              careChecklist:
                dto.careChecklist !== undefined
                  ? (dto.careChecklist as unknown as object)
                  : (existingLog.careChecklist as unknown as object | undefined),
              notes: dto.notes !== undefined ? dto.notes.trim() || null : existingLog.notes,
              ...(idempKey && !existingLog.syncIdempotencyKey
                ? { syncIdempotencyKey: idempKey }
                : {}),
              status,
            },
          })
        : await tx.lpDailyFarmLog.create({
            data: {
              batchId: batch.id,
              logDate,
              sessionCode,
              ageWeeks,
              cyclePhase,
              livePopulationStart,
              mortalityCount,
              cullCount,
              sickCount,
              mortalityReason: dto.mortalityReason?.trim() || null,
              livePopulationEnd: metrics.livePopulationEnd,
              s1GoodEggs,
              s1BrokenEggs,
              s1FeedKg,
              s1SubmittedAt,
              s1SubmittedById: s1SubmittedAt ? user.id : null,
              s2GoodEggs,
              s2BrokenEggs,
              s2FeedKg,
              s2SubmittedAt,
              s2SubmittedById: s2SubmittedAt ? user.id : null,
              totalGoodEggs: metrics.totalGoodEggs,
              totalBrokenEggs: metrics.totalBrokenEggs,
              totalTrays: metrics.totalTrays,
              remainderEggs: metrics.remainderEggs,
              totalFeedKg: metrics.totalFeedKg,
              feedGramPerBird: metrics.feedGramPerBird,
              hdpPct: metrics.hdpPct,
              ovkCost: resolvedOvkCost ?? 0,
              ovkProductId: dto.ovkProductId ?? null,
              ovkQty: dto.ovkQty ?? null,
              ovkNotes: dto.ovkNotes?.trim() || null,
              careChecklist: dto.careChecklist
                ? (dto.careChecklist as unknown as object)
                : undefined,
              notes: dto.notes?.trim() || null,
              syncIdempotencyKey: idempKey,
              status,
              createdById: user.id,
            },
          });

      // Sinkronkan rincian multi-jenis pakan bila dikirim
      if (dto.feedItems !== undefined) {
        await tx.lpDailyFeedItem.deleteMany({ where: { dailyLogId: log.id } });
        if (resolvedFeedItems.length > 0) {
          await tx.lpDailyFeedItem.createMany({
            data: resolvedFeedItems.map((item) => ({
              dailyLogId: log.id,
              ...item,
            })),
          });
        }
      }

      // Sinkronkan rincian multi-jenis OVK / Vitamin / Vaksin / Desinfektan bila dikirim
      if (dto.ovkItems !== undefined) {
        await tx.lpDailyOvkItem.deleteMany({ where: { dailyLogId: log.id } });
        if (resolvedOvkItems.length > 0) {
          await tx.lpDailyOvkItem.createMany({
            data: resolvedOvkItems.map((item) => ({
              dailyLogId: log.id,
              ...item,
            })),
          });
        }
      }

      if (popDelta !== 0) {
        await tx.lpBatch.update({
          where: { id: batch.id },
          data: { livePopulation: updatedBatchLivePop },
        });
      }

      return tx.lpDailyFarmLog.findUniqueOrThrow({
        where: { id: log.id },
        include: {
          feedItems: {
            include: { product: { select: { id: true, sku: true, name: true, unit: true } } },
          },
          ovkItems: {
            include: {
              product: {
                select: { id: true, sku: true, name: true, unit: true, subUnit: true, ovkCategory: true },
              },
            },
          },
        },
      });
    });

    // Post-commit side effects: Audit & Alert (In-App + WhatsApp untuk mortalitas > 5 ekor)
    await this.auditService.log({
      actor: user,
      action: existingLog ? "UPDATE" : "CREATE",
      entityType: "lp-daily-log",
      entityId: saved.id,
      detail: `Log ${batch.batchCode} (${dto.logDate}): ${metrics.totalGoodEggs} btr, ${metrics.totalFeedKg} Kg, mati ${mortalityCount}`,
    });

    const warnings: string[] = [];
    if (metrics.feedOverAlert) {
      warnings.push(
        `Konsumsi pakan tinggi (${metrics.feedGramPerBird.toFixed(1)} gr/ekor > batas 130 gr/ekor).`,
      );
      void this.notifications
        .notify({
          roles: ["BOS", "GUDANG", "FINANCE"],
          kind: "STOK",
          title: "Peringatan Konsumsi Pakan Tinggi",
          text: `Batch ${batch.batchCode} (${dto.logDate}): pakan ${metrics.feedGramPerBird.toFixed(1)} gr/ekor melebihi standar 130 gr/ekor.`,
          href: "/poultry/daily-logs",
        })
        .catch(() => {});
    } else if (metrics.feedUnderAlert) {
      warnings.push(
        `Konsumsi pakan rendah (${metrics.feedGramPerBird.toFixed(1)} gr/ekor < 95 gr/ekor). Cek kesehatan/nafsu makan ayam.`,
      );
    }

    if (metrics.mortalityAlert) {
      const alertText = `⚠️ ALERT MORTALITAS TINGGI — Batch ${batch.batchCode} (${batch.coopName}), tgl ${dto.logDate}: ${mortalityCount} ekor mati (sakit: ${sickCount}${dto.mortalityReason ? `, indikasi: ${dto.mortalityReason}` : ""}). Segera cek kandang / evaluasi write-off wabah.`;
      warnings.push(alertText);
      void this.notifications
        .notify({
          roles: ["BOS", "FINANCE"],
          kind: "LAINNYA",
          title: "Alert Mortalitas Kandang (> 5 Ekor)",
          text: alertText,
          href: "/poultry",
        })
        .catch(() => {});

      // Addendum #7: Kirim alert WA ke Owner/Supervisor bila WhatsApp Bot aktif & terhubung
      if (this.whatsapp?.isConnected()) {
        void this.sendMortalityWaAlert(alertText);
      }
    }

    return stripPoultryPrices(
      { ...saved, warnings, idempotentHit: false },
      user.role,
      "poultryDailyLogs",
    );
  }

  private async sendMortalityWaAlert(message: string): Promise<void> {
    try {
      const recipients = await this.prisma.main.user.findMany({
        where: { status: "AKTIF", role: { in: ["BOS", "SUPER_ADMIN", "ADMIN"] }, phone: { not: null } },
        select: { phone: true },
      });
      for (const r of recipients) {
        if (!r.phone) continue;
        const jid = toWaJid(r.phone);
        if (!jid) continue;
        await this.whatsapp?.sendMessage(jid, message).catch((err: unknown) => {
          this.logger.warn(`Gagal kirim alert WA mortalitas ke ${jid}: ${(err as Error).message}`);
        });
      }
    } catch (err) {
      this.logger.warn(`Gagal memproses alert WA mortalitas: ${(err as Error).message}`);
    }
  }
}
