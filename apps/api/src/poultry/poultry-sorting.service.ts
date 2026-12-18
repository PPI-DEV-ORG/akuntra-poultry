import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { PostingService } from "../accounting/posting.service.js";
import { MappingService } from "../accounting/mapping.service.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import {
  calcDailyAmortApplied,
  calcMovingAvgInbound,
  calcWarehouseSortingHpp,
  normalizePoultryUnitSettings,
  parseBusinessDate,
  round2,
  round4,
  toIsoDate,
} from "./poultry.calc.js";
import { PoultryPostingRules } from "./poultry-posting.rules.js";
import { stripPoultryPrices } from "./poultry-privacy.util.js";
import type { CreateLpWarehouseSortingDto } from "./dto.js";

@Injectable()
export class PoultrySortingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly postingService: PostingService,
    private readonly mappingService: MappingService,
    private readonly auditService: AuditService,
  ) {}

  async list(query: { batchId?: number; warehouseId?: number }, user: RequestUser) {
    const rows = await this.prisma.main.lpWarehouseSorting.findMany({
      where: {
        ...(query.batchId ? { batchId: query.batchId } : {}),
        ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      },
      include: {
        batch: { select: { id: true, batchCode: true, coopName: true } },
        warehouse: { select: { id: true, name: true } },
        dailyLog: {
          select: {
            id: true,
            logDate: true,
            ageWeeks: true,
            cyclePhase: true,
            totalGoodEggs: true,
            totalBrokenEggs: true,
            totalTrays: true,
            remainderEggs: true,
            totalFeedKg: true,
            hdpPct: true,
          },
        },
      },
      orderBy: [{ sortingDate: "desc" }, { id: "desc" }],
      take: 200,
    });

    return stripPoultryPrices(rows, user.role, "poultrySorting");
  }

  /**
   * Saldo real-time Persediaan Telur (Grade A & B dalam Ikat & Kg + Moving Avg HPP)
   * dan Persediaan Pakan/OVK (Kg + Moving Avg Rp/Kg) + Estimasi Hari Stok Pakan (daysOfFeedLeft).
   */
  async getInventory(warehouseId: number | undefined, user: RequestUser) {
    const whFilter = warehouseId ? { warehouseId } : {};
    const [eggBalances, feedBalances, ovkBalances, recentLogs, brokenAgg] = await Promise.all([
      this.prisma.main.lpEggInventoryBalance.findMany({
        where: whFilter,
        include: { warehouse: { select: { id: true, name: true } } },
        orderBy: [{ warehouseId: "asc" }, { gradeType: "asc" }],
      }),
      this.prisma.main.lpFeedBalance.findMany({
        where: whFilter,
        include: {
          warehouse: { select: { id: true, name: true } },
          product: {
            select: {
              id: true,
              sku: true,
              name: true,
              unit: true,
              poultryItemType: true,
              weightPerUnitKg: true,
              ovkCategory: true,
              subUnit: true,
              subUnitsPerUnit: true,
            },
          },
        },
        orderBy: [{ warehouseId: "asc" }, { productId: "asc" }],
      }),
      this.prisma.main.lpOvkBalance.findMany({
        where: whFilter,
        include: {
          warehouse: { select: { id: true, name: true } },
          product: {
            select: {
              id: true,
              sku: true,
              name: true,
              unit: true,
              ovkCategory: true,
              subUnit: true,
              subUnitsPerUnit: true,
              purchasePrice: true,
            },
          },
        },
        orderBy: [{ warehouseId: "asc" }, { productId: "asc" }],
      }),
      this.prisma.main.lpDailyFarmLog.findMany({
        where: { totalFeedKg: { gt: 0 } },
        select: { totalFeedKg: true },
        orderBy: { logDate: "desc" },
        take: 14,
      }),
      this.prisma.main.lpDailyFarmLog.aggregate({
        where: {
          batch: {
            status: "ACTIVE",
            ...(warehouseId ? { warehouseId } : {}),
          },
        },
        _sum: { totalBrokenEggs: true },
      }),
    ]);

    const totalFeedStockKg = round4(
      feedBalances
        .filter((f) => f.product?.poultryItemType !== "OVK")
        .reduce((s, f) => s + Number(f.qtyKg), 0),
    );
    const avgDailyFeedKg =
      recentLogs.length > 0
        ? round4(recentLogs.reduce((s, r) => s + Number(r.totalFeedKg), 0) / recentLogs.length)
        : 0;
    const daysOfFeedLeft = avgDailyFeedKg > 0 ? round2(totalFeedStockKg / avgDailyFeedKg) : null;

    const payload = {
      eggs: eggBalances,
      feeds: feedBalances.map((f) => {
        const wPerUnit = Number(f.product?.weightPerUnitKg ?? 50) || 50;
        return {
          ...f,
          estUnitsRemaining: round2(Number(f.qtyKg) / wPerUnit),
        };
      }),
      ovks: ovkBalances.map((o) => {
        const conv = Math.max(1, Number(o.product?.subUnitsPerUnit ?? 1));
        return {
          ...o,
          estWholeUnitsRemaining: round2(Number(o.qtySubUnit) / conv),
        };
      }),
      summary: {
        totalFeedStockKg,
        avgDailyFeedKg,
        daysOfFeedLeft,
        totalBrokenEggs: Number(brokenAgg._sum.totalBrokenEggs ?? 0),
      },
    };

    return stripPoultryPrices(payload, user.role, "poultrySorting");
  }

  /**
   * Tahap 3: Konfirmasi Timbang Gudang Sortir (1 Ikat = 15 Kg) & Kunci HPP Harian.
   * Mendukung juga penutupan biaya harian fase W13-W16 tanpa telur (closeWithoutEggs=true -> hanya EVT-02).
   * Seluruh mutasi (potong pakan, tambah stok telur, update akumulasi amortisasi, EVT-02 & EVT-03) dalam 1 $transaction.
   */
  async confirmSorting(dto: CreateLpWarehouseSortingDto, user: RequestUser) {
    const dailyLog = await this.prisma.main.lpDailyFarmLog.findUnique({
      where: { id: dto.dailyLogId },
      include: {
        batch: true,
        feedItems: { include: { product: { select: { id: true, name: true } } } },
        ovkItems: { include: { product: true } },
        sorting: true,
      },
    });
    if (!dailyLog) {
      throw new NotFoundException(`Log harian #${dto.dailyLogId} tidak ditemukan.`);
    }
    if (dailyLog.status === "SORTED_LOCKED" || dailyLog.sorting) {
      throw new ConflictException(
        `Log harian tanggal ${toIsoDate(dailyLog.logDate)} sudah ditimbang dan dikunci.`,
      );
    }

    const totalIkat = round4(dto.gradeAIkat + dto.gradeBIkat);
    if (!dto.closeWithoutEggs && totalIkat <= 0) {
      throw new BadRequestException(
        "Jumlah Ikat Grade A + Grade B harus lebih dari 0 (atau aktifkan opsi Tutup Biaya Tanpa Telur untuk fase W13–W16).",
      );
    }

    const batch = dailyLog.batch;
    const warehouseId = dto.warehouseId ?? batch.warehouseId;
    const sortingDateIso = dto.sortingDate ?? toIsoDate(dailyLog.logDate);
    const sortingDate = parseBusinessDate(sortingDateIso);
    let defaultKgPerIkat = 15;
    if (!dto.kgPerIkat || dto.kgPerIkat <= 0) {
      const unitSettingRow = await this.prisma.main.systemSetting?.findUnique({
        where: { key: "poultry.unitSettings" },
      });
      if (unitSettingRow?.value) {
        try {
          defaultKgPerIkat = normalizePoultryUnitSettings(JSON.parse(unitSettingRow.value)).kgPerIkat;
        } catch {
          defaultKgPerIkat = 15;
        }
      }
    }
    const kgPerIkat = dto.kgPerIkat && dto.kgPerIkat > 0 ? dto.kgPerIkat : defaultKgPerIkat;
    const accMap = await this.mappingService.getAll();

    const result = await this.prisma.main.$transaction(async (tx) => {
      // 1. Potong stok pakan dari LpFeedBalance (per SKU feedItems atau pakan default batch) + Stock Lock
      const totalFeedKg = round4(Number(dailyLog.totalFeedKg));
      let feedCostTotal = 0;
      let effectiveFeedUnitCostKg = 0;

      if (dailyLog.feedItems.length > 0) {
        const grouped = new Map<number, { qtyKg: number; name: string }>();
        for (const fi of dailyLog.feedItems) {
          const cur = grouped.get(fi.productId) ?? {
            qtyKg: 0,
            name: fi.product?.name ?? `#${fi.productId}`,
          };
          cur.qtyKg = round4(cur.qtyKg + Number(fi.qtyKg));
          grouped.set(fi.productId, cur);
        }

        for (const [productId, req] of grouped.entries()) {
          if (req.qtyKg <= 0) continue;
          const bal = await tx.lpFeedBalance.findUnique({
            where: { warehouseId_productId: { warehouseId, productId } },
          });
          const availKg = round4(Number(bal?.qtyKg ?? 0));
          if (req.qtyKg > availKg + 0.0001) {
            throw new BadRequestException(
              `Stok pakan "${req.name}" tidak mencukupi saat kunci sortir (tersedia ${availKg} Kg, terpakai ${req.qtyKg} Kg).`,
            );
          }
          const avgCost = round4(Number(bal?.movingAvgCostPerKg ?? 0));
          const lineCost = round2(req.qtyKg * avgCost);
          const newQty = round4(Math.max(0, availKg - req.qtyKg));
          const newVal = round2(Math.max(0, Number(bal?.totalValue ?? 0) - lineCost));

          await tx.lpFeedBalance.update({
            where: { id: bal!.id },
            data: { qtyKg: newQty, totalValue: newVal },
          });
          if (tx.product && tx.stockBalance) {
            const pRow = await tx.product.findUnique({
              where: { id: productId },
              select: { weightPerUnitKg: true },
            });
            const wUnit = Number(pRow?.weightPerUnitKg ?? 50) || 50;
            await tx.stockBalance.upsert({
              where: { productId_warehouseId: { productId, warehouseId } },
              create: { productId, warehouseId, qty: Math.max(0, Math.round(newQty / wUnit)) },
              update: { qty: Math.max(0, Math.round(newQty / wUnit)) },
            });
          }
          await tx.lpFeedMovement.create({
            data: {
              warehouseId,
              productId,
              movementDate: sortingDate,
              type: "FARM_CONSUMPTION_OUT",
              qtyKg: -req.qtyKg,
              unitCostPerKg: avgCost,
              totalValue: -lineCost,
              refType: "LpDailyFarmLog",
              refId: dailyLog.id,
              notes: `Pemakaian pakan ${batch.batchCode} (${sortingDateIso})`,
              createdById: user.id,
            },
          });
          feedCostTotal = round2(feedCostTotal + lineCost);
        }
        effectiveFeedUnitCostKg = totalFeedKg > 0 ? round4(feedCostTotal / totalFeedKg) : 0;
      } else if (totalFeedKg > 0 && batch.feedProductId) {
        const bal = await tx.lpFeedBalance.findUnique({
          where: {
            warehouseId_productId: { warehouseId, productId: batch.feedProductId },
          },
        });
        const availKg = round4(Number(bal?.qtyKg ?? 0));
        if (totalFeedKg > availKg + 0.0001) {
          throw new BadRequestException(
            `Stok pakan tidak mencukupi saat kunci sortir (tersedia ${availKg} Kg, terpakai ${totalFeedKg} Kg).`,
          );
        }
        effectiveFeedUnitCostKg = round4(Number(bal?.movingAvgCostPerKg ?? 0));
        feedCostTotal = round2(totalFeedKg * effectiveFeedUnitCostKg);
        const newQty = round4(Math.max(0, availKg - totalFeedKg));
        const newVal = round2(Math.max(0, Number(bal?.totalValue ?? 0) - feedCostTotal));

        await tx.lpFeedBalance.update({
          where: { id: bal!.id },
          data: { qtyKg: newQty, totalValue: newVal },
        });
        if (tx.product && tx.stockBalance) {
          const pRow = await tx.product.findUnique({
            where: { id: batch.feedProductId },
            select: { weightPerUnitKg: true },
          });
          const wUnit = Number(pRow?.weightPerUnitKg ?? 50) || 50;
          await tx.stockBalance.upsert({
            where: { productId_warehouseId: { productId: batch.feedProductId, warehouseId } },
            create: { productId: batch.feedProductId, warehouseId, qty: Math.max(0, Math.round(newQty / wUnit)) },
            update: { qty: Math.max(0, Math.round(newQty / wUnit)) },
          });
        }
        await tx.lpFeedMovement.create({
          data: {
            warehouseId,
            productId: batch.feedProductId,
            movementDate: sortingDate,
            type: "FARM_CONSUMPTION_OUT",
            qtyKg: -totalFeedKg,
            unitCostPerKg: effectiveFeedUnitCostKg,
            totalValue: -feedCostTotal,
            refType: "LpDailyFarmLog",
            refId: dailyLog.id,
            notes: `Pemakaian pakan ${batch.batchCode} (${sortingDateIso})`,
            createdById: user.id,
          },
        });
      }

      // 2. Hitung amortisasi harian (maksimal 1x per hari kalender bila ada S1 & S2 terpisah)
      const existingAmortToday = await tx.lpWarehouseSorting.findFirst({
        where: {
          batchId: batch.id,
          amortCostApplied: { gt: 0 },
          dailyLog: { logDate: dailyLog.logDate },
        },
        select: { id: true },
      });
      const netAccumAmort = round2(
        Number(batch.accumulatedAmort) - Number(batch.writtenOffAccumAmort),
      );
      const amortCostApplied = existingAmortToday
        ? 0
        : calcDailyAmortApplied({
            ageWeeks: dailyLog.ageWeeks,
            weekPeakStart: batch.weekPeakStart,
            weekPeakEnd: batch.weekPeakEnd,
            dailyAmortAmount: Number(batch.dailyAmortAmount),
            depreciableBase: Number(batch.depreciableBase),
            netAccumulatedAmort: netAccumAmort,
          });

      let ovkCostApplied = round2(Number(dailyLog.ovkCost));
      let ovkCashCost = 0;
      const ovkQtyUsed = round4(Number(dailyLog.ovkQty ?? 0));

      if (dailyLog.ovkItems && dailyLog.ovkItems.length > 0) {
        let sumInvOvk = 0;
        let sumCashOvk = 0;
        for (const ovkItem of dailyLog.ovkItems) {
          const itemCost = round2(Number(ovkItem.totalCost ?? 0));
          if (ovkItem.isNonMaster || !ovkItem.productId) {
            sumCashOvk = round2(sumCashOvk + itemCost);
            continue;
          }
          const prod = ovkItem.product;
          const conv = Math.max(0.0001, Number(prod?.subUnitsPerUnit ?? 1));
          const reqSub = round4(Number(ovkItem.qtySubUnit ?? 0));
          const ob = await tx.lpOvkBalance.findUnique({
            where: { warehouseId_productId: { warehouseId, productId: ovkItem.productId } },
          });
          const fb = !ob
            ? await tx.lpFeedBalance.findUnique({
                where: { warehouseId_productId: { warehouseId, productId: ovkItem.productId } },
              })
            : null;
          const sb = await tx.stockBalance.findUnique({
            where: { productId_warehouseId: { productId: ovkItem.productId, warehouseId } },
          });

          const availSub = ob
            ? round4(Number(ob.qtySubUnit))
            : fb
              ? round4(Number(fb.qtyKg) * conv)
              : round4(Number(sb?.qty ?? 0) * conv);

          const nextSub = round4(Math.max(0, availSub - reqSub));
          const unitCostSub =
            ob && Number(ob.movingAvgPerSub) > 0
              ? round4(Number(ob.movingAvgPerSub))
              : fb && Number(fb.movingAvgCostPerKg) > 0
                ? round4(Number(fb.movingAvgCostPerKg) / conv)
                : round4(Number(ovkItem.unitCost || 0));
          const lineVal = itemCost > 0 ? itemCost : round2(reqSub * unitCostSub);

          if (ob) {
            await tx.lpOvkBalance.update({
              where: { id: ob.id },
              data: {
                qtySubUnit: nextSub,
                totalValue: round2(Math.max(0, Number(ob.totalValue) - lineVal)),
              },
            });
          } else {
            await tx.lpOvkBalance.create({
              data: {
                warehouseId,
                productId: ovkItem.productId,
                qtySubUnit: nextSub,
                movingAvgPerSub: unitCostSub,
                totalValue: round2(nextSub * unitCostSub),
              },
            });
          }

          if (fb) {
            const nextKg = round4(Math.max(0, Number(fb.qtyKg) - reqSub / conv));
            await tx.lpFeedBalance.update({
              where: { id: fb.id },
              data: {
                qtyKg: nextKg,
                totalValue: round2(Math.max(0, Number(fb.totalValue) - lineVal)),
              },
            });
          }

          const nextWholeUnits = Math.max(0, Math.floor(nextSub / conv));
          await tx.stockBalance.upsert({
            where: { productId_warehouseId: { productId: ovkItem.productId, warehouseId } },
            create: { productId: ovkItem.productId, warehouseId, qty: nextWholeUnits },
            update: { qty: nextWholeUnits },
          });

          if (tx.stockMovement) {
            await tx.stockMovement.create({
              data: {
                date: sortingDate,
                productId: ovkItem.productId,
                type: "OUT",
                category: "BARANG_TERPAKAI",
                qty: Math.max(1, Math.round(reqSub / conv)),
                fromWarehouseId: warehouseId,
                unitCost: unitCostSub,
                totalCost: lineVal,
                notes: `Pemakaian ${ovkItem.ovkCategory} (${reqSub} ${ovkItem.subUnit}) ${batch.batchCode} (${sortingDateIso})`,
                actorId: user.id,
              },
            });
          }

          sumInvOvk = round2(sumInvOvk + lineVal);
        }
        ovkCostApplied = round2(sumInvOvk + sumCashOvk);
        ovkCashCost = sumCashOvk;
      } else if (!dto.ovkFromCash && dailyLog.ovkProductId && ovkQtyUsed > 0) {
        const ovkBal = await tx.lpFeedBalance.findUnique({
          where: {
            warehouseId_productId: { warehouseId, productId: dailyLog.ovkProductId },
          },
        });
        if (ovkBal) {
          const availOvk = round4(Number(ovkBal.qtyKg ?? 0));
          if (ovkQtyUsed > availOvk + 0.0001) {
            throw new BadRequestException(
              `Stok OVK tidak mencukupi saat kunci sortir (tersedia ${availOvk}, terpakai ${ovkQtyUsed}).`,
            );
          }
          const ovkAvgCost = round4(Number(ovkBal.movingAvgCostPerKg ?? 0));
          const ovkLineVal = round2(ovkQtyUsed * ovkAvgCost);
          if (ovkLineVal > 0) {
            ovkCostApplied = ovkLineVal;
          }
          const nextOvkQty = round4(Math.max(0, availOvk - ovkQtyUsed));
          await tx.lpFeedBalance.update({
            where: { id: ovkBal.id },
            data: {
              qtyKg: nextOvkQty,
              totalValue: round2(Math.max(0, Number(ovkBal.totalValue ?? 0) - ovkLineVal)),
            },
          });
          if (tx.product && tx.stockBalance) {
            const ovkProd = await tx.product.findUnique({
              where: { id: dailyLog.ovkProductId },
              select: { weightPerUnitKg: true },
            });
            const wUnit = Number(ovkProd?.weightPerUnitKg ?? 1) || 1;
            await tx.stockBalance.upsert({
              where: { productId_warehouseId: { productId: dailyLog.ovkProductId, warehouseId } },
              create: { productId: dailyLog.ovkProductId, warehouseId, qty: Math.max(0, Math.round(nextOvkQty / wUnit)) },
              update: { qty: Math.max(0, Math.round(nextOvkQty / wUnit)) },
            });
          }
          await tx.lpFeedMovement.create({
            data: {
              warehouseId,
              productId: dailyLog.ovkProductId,
              movementDate: sortingDate,
              type: "OVK_CONSUMPTION_OUT",
              qtyKg: -ovkQtyUsed,
              unitCostPerKg: ovkAvgCost,
              totalValue: -ovkLineVal,
              refType: "LpDailyFarmLog",
              refId: dailyLog.id,
              notes: `Pemakaian OVK ${batch.batchCode} (${sortingDateIso})`,
              createdById: user.id,
            },
          });
        }
      }

      // 3. Hitung KPI Sortir & Kunci HPP (per Kg, per Ikat, per Butir)
      const hpp = calcWarehouseSortingHpp({
        gradeAIkat: dto.closeWithoutEggs ? 0 : dto.gradeAIkat,
        gradeBIkat: dto.closeWithoutEggs ? 0 : dto.gradeBIkat,
        kgPerIkat,
        totalGoodEggs: dailyLog.totalGoodEggs,
        totalFeedKg,
        feedUnitCostKg: effectiveFeedUnitCostKg,
        feedCostTotalOverride: feedCostTotal,
        amortCostApplied,
        ovkCostApplied,
      });

      const crackedEggsCount = dto.crackedEggsCount ?? dailyLog.totalBrokenEggs ?? 0;
      const crackedWeightKg = round4(Number(dto.crackedWeightKg ?? 0));
      const effectiveAvgGram =
        dto.manualAvgGramPerEgg && dto.manualAvgGramPerEgg > 0
          ? round2(dto.manualAvgGramPerEgg)
          : hpp.avgGramPerEgg;

      const sorting = await tx.lpWarehouseSorting.create({
        data: {
          dailyLogId: dailyLog.id,
          batchId: batch.id,
          warehouseId,
          sortingDate,
          kgPerIkat: hpp.kgPerIkat,
          gradeAIkat: dto.closeWithoutEggs ? 0 : round4(dto.gradeAIkat),
          gradeBIkat: dto.closeWithoutEggs ? 0 : round4(dto.gradeBIkat),
          gradeAKg: hpp.gradeAKg,
          gradeBKg: hpp.gradeBKg,
          crackedEggsCount,
          crackedWeightKg,
          totalWeightKg: hpp.totalWeightKg,
          avgGramPerEgg: effectiveAvgGram,
          manualAvgGramPerEgg: dto.manualAvgGramPerEgg ?? null,
          dailyFcr: hpp.dailyFcr,
          feedUnitCostKg: effectiveFeedUnitCostKg,
          feedCostTotal: hpp.feedCostTotal,
          amortCostApplied: hpp.amortCostApplied,
          ovkCostApplied: hpp.ovkCostApplied,
          totalProdCost: hpp.totalProdCost,
          lockedHppPerKg: hpp.lockedHppPerKg,
          lockedHppPerIkat: hpp.lockedHppPerIkat,
          lockedHppPerEgg: hpp.lockedHppPerEgg,
          isLocked: true,
          notes: dto.notes?.trim() || null,
          lockedById: user.id,
          lockedAt: new Date(),
        },
      });

      const isGrowerPrePeak = dailyLog.ageWeeks < batch.weekPeakStart;

      // 4. Update akumulasi amortisasi / kapitalisasi grower pada Batch & kunci status Daily Log
      if (isGrowerPrePeak && (hpp.feedCostTotal > 0 || hpp.ovkCostApplied > 0)) {
        const capDelta = round2(hpp.feedCostTotal + hpp.ovkCostApplied);
        const nextPulletCost = round2(Number(batch.totalPulletCost) + capDelta);
        const nextDepBase = round2(Number(batch.depreciableBase) + capDelta);
        const nextDailyAmort =
          batch.productiveDays > 0 ? round2(nextDepBase / batch.productiveDays) : Number(batch.dailyAmortAmount);
        await tx.lpBatch.update({
          where: { id: batch.id },
          data: {
            capitalizedGrowerCost: round2(Number(batch.capitalizedGrowerCost) + capDelta),
            totalPulletCost: nextPulletCost,
            depreciableBase: nextDepBase,
            dailyAmortAmount: nextDailyAmort,
          },
        });
      }

      if (hpp.amortCostApplied > 0) {
        await tx.lpBatch.update({
          where: { id: batch.id },
          data: {
            accumulatedAmort: round2(Number(batch.accumulatedAmort) + hpp.amortCostApplied),
          },
        });
        if (tx.lpBatchAmortizationLog) {
          await tx.lpBatchAmortizationLog.upsert({
            where: { batchId_amortDate: { batchId: batch.id, amortDate: dailyLog.logDate } },
            create: {
              batchId: batch.id,
              amortDate: dailyLog.logDate,
              amount: hpp.amortCostApplied,
              source: "SORTING",
              createdById: user.id,
            },
            update: {},
          });
        }
      }

      await tx.lpDailyFarmLog.update({
        where: { id: dailyLog.id },
        data: { status: "SORTED_LOCKED" },
      });

      // 5. Posting EVT-02 (Kapitalisasi 1510 pra-W24 atau WIP 5201/5202/5203 fase produktif)
      const evt02Lines = PoultryPostingRules.buildDailyProductionCostLines(
        {
          batchCode: batch.batchCode,
          logDateIso: sortingDateIso,
          feedCostTotal: hpp.feedCostTotal,
          amortCostApplied: isGrowerPrePeak ? 0 : hpp.amortCostApplied,
          ovkCostApplied: hpp.ovkCostApplied,
          ovkCashCost: dto.ovkFromCash ? hpp.ovkCostApplied : ovkCashCost,
          ovkFromCash: dto.ovkFromCash,
          cashAccountCode: dto.cashAccountCode,
          capitalizeToBioAsset: isGrowerPrePeak,
        },
        accMap,
      );

      let wipJournalId: number | null = null;
      if (evt02Lines.length >= 2) {
        const wipJournal = await this.postingService.post(
          {
            date: sortingDate,
            source: "POULTRY_DAILY_PRODUCTION",
            sourceType: "LpWarehouseSorting",
            sourceId: sorting.id,
            event: "evt-02",
            refNo: `${batch.batchCode}/${sortingDateIso}/WIP`,
            memo: `Biaya Produksi Harian ${batch.batchCode} (${sortingDateIso})`,
            createdById: user.id,
            lines: evt02Lines,
          },
          tx,
        );
        wipJournalId = wipJournal?.id ?? null;
      }

      // 6. Jika ada telur (> 0 Kg): Tambah stok telur Grade A & B + Posting EVT-03 (clearing 5201/5202/5203 -> 1143/1144)
      let sortingJournalId: number | null = null;
      if (!isGrowerPrePeak && hpp.totalWeightKg > 0 && hpp.totalProdCost > 0) {
        const evt03Lines = PoultryPostingRules.buildWarehouseSortingLines(
          {
            batchCode: batch.batchCode,
            sortingDateIso,
            gradeAKg: hpp.gradeAKg,
            gradeBKg: hpp.gradeBKg,
            feedCostTotal: hpp.feedCostTotal,
            amortCostApplied: hpp.amortCostApplied,
            ovkCostApplied: hpp.ovkCostApplied,
          },
          accMap,
        );

        // Gunakan alokasi nilai Rupiah persis dari baris EVT-03 agar subledger stok telur 100% sinkron dengan GL
        const gradeAVal =
          evt03Lines.find((l) => l.debit && l.debit > 0 && l.memo?.includes("Grade A"))?.debit ?? 0;
        const gradeBVal =
          evt03Lines.find((l) => l.debit && l.debit > 0 && l.memo?.includes("Grade B"))?.debit ?? 0;

        const addEggGrade = async (
          gradeType: "GRADE_A" | "GRADE_B",
          qtyIkat: number,
          qtyKg: number,
          valueRp: number,
        ) => {
          if (qtyKg <= 0) return;
          const cur = await tx.lpEggInventoryBalance.findUnique({
            where: { warehouseId_gradeType: { warehouseId, gradeType } },
          });
          const next = calcMovingAvgInbound({
            currentQtyKg: Number(cur?.qtyKg ?? 0),
            currentTotalValue: Number(cur?.totalValue ?? 0),
            inboundQtyKg: qtyKg,
            inboundTotalValue: valueRp,
          });
          const nextIkat = round4(Number(cur?.qtyIkat ?? 0) + qtyIkat);
          await tx.lpEggInventoryBalance.upsert({
            where: { warehouseId_gradeType: { warehouseId, gradeType } },
            create: {
              warehouseId,
              gradeType,
              qtyKg: next.newQtyKg,
              qtyIkat: nextIkat,
              movingAvgHppPerKg: next.newAvgCostPerKg,
              totalValue: next.newTotalValue,
            },
            update: {
              qtyKg: next.newQtyKg,
              qtyIkat: nextIkat,
              movingAvgHppPerKg: next.newAvgCostPerKg,
              totalValue: next.newTotalValue,
            },
          });
          // Sinkronkan saldo ke Inventory Barang/Jasa umum (StockBalance)
          if (tx.product && tx.stockBalance) {
            const pType = gradeType === "GRADE_A" ? "EGG_A" : "EGG_B";
            const skuFallback = gradeType === "GRADE_A" ? "TELUR-GRADE-A" : "TELUR-GRADE-B";
            const eggProd = await tx.product.findFirst({
              where: { OR: [{ poultryItemType: pType }, { sku: skuFallback }] },
              select: { id: true },
            });
            if (eggProd) {
              await tx.stockBalance.upsert({
                where: { productId_warehouseId: { productId: eggProd.id, warehouseId } },
                create: { productId: eggProd.id, warehouseId, qty: Math.max(0, Math.round(nextIkat)) },
                update: { qty: Math.max(0, Math.round(nextIkat)) },
              });
            }
          }
          await tx.lpEggStockMovement.create({
            data: {
              warehouseId,
              gradeType,
              movementDate: sortingDate,
              type: "SORTING_IN",
              qtyKg,
              qtyIkat,
              unitHppPerKg: qtyKg > 0 ? round4(valueRp / qtyKg) : 0,
              totalValue: valueRp,
              refType: "LpWarehouseSorting",
              refId: sorting.id,
              notes: `Sortir Gudang ${batch.batchCode} (${sortingDateIso})`,
              createdById: user.id,
            },
          });
        };

        await addEggGrade("GRADE_A", round4(dto.gradeAIkat), hpp.gradeAKg, gradeAVal);
        await addEggGrade("GRADE_B", round4(dto.gradeBIkat), hpp.gradeBKg, gradeBVal);

        if (crackedEggsCount > 0) {
          const estCrackedKg = crackedWeightKg > 0 ? crackedWeightKg : round4(crackedEggsCount * 0.06);
          const curCracked = await tx.lpEggInventoryBalance.findUnique({
            where: { warehouseId_gradeType: { warehouseId, gradeType: "CRACKED" } },
          });
          const nextCrackedButir = round4(Number(curCracked?.qtyIkat ?? 0) + crackedEggsCount);
          const nextCrackedKg = round4(Number(curCracked?.qtyKg ?? 0) + estCrackedKg);
          await tx.lpEggInventoryBalance.upsert({
            where: { warehouseId_gradeType: { warehouseId, gradeType: "CRACKED" } },
            create: {
              warehouseId,
              gradeType: "CRACKED",
              qtyKg: nextCrackedKg,
              qtyIkat: nextCrackedButir,
              movingAvgHppPerKg: 0,
              totalValue: 0,
            },
            update: {
              qtyKg: nextCrackedKg,
              qtyIkat: nextCrackedButir,
            },
          });
          if (tx.product && tx.stockBalance) {
            const crackedProd = await tx.product.findFirst({
              where: { OR: [{ poultryItemType: "EGG_CRACKED" }, { sku: "TELUR-RETAK" }] },
              select: { id: true },
            });
            if (crackedProd) {
              await tx.stockBalance.upsert({
                where: { productId_warehouseId: { productId: crackedProd.id, warehouseId } },
                create: { productId: crackedProd.id, warehouseId, qty: Math.max(0, Math.round(nextCrackedButir)) },
                update: { qty: Math.max(0, Math.round(nextCrackedButir)) },
              });
            }
          }
          await tx.lpEggStockMovement.create({
            data: {
              warehouseId,
              gradeType: "CRACKED",
              movementDate: sortingDate,
              type: "SORTING_IN",
              qtyKg: estCrackedKg,
              qtyIkat: crackedEggsCount,
              unitHppPerKg: 0,
              totalValue: 0,
              refType: "LpWarehouseSorting",
              refId: sorting.id,
              notes: `Telur Retak Sortir ${batch.batchCode} (${crackedEggsCount} butir)`,
              createdById: user.id,
            },
          });
        }

        if (evt03Lines.length >= 2) {
          const sortJournal = await this.postingService.post(
            {
              date: sortingDate,
              source: "POULTRY_SORTING",
              sourceType: "LpWarehouseSorting",
              sourceId: sorting.id,
              event: "evt-03",
              refNo: `${batch.batchCode}/${sortingDateIso}/SORT`,
              memo: `Sortir Gudang ${batch.batchCode} (${hpp.totalWeightKg} Kg, FCR ${hpp.dailyFcr})`,
              createdById: user.id,
              lines: evt03Lines,
            },
            tx,
          );
          sortingJournalId = sortJournal?.id ?? null;
        }
      }

      if (wipJournalId || sortingJournalId) {
        await tx.lpWarehouseSorting.update({
          where: { id: sorting.id },
          data: {
            wipJournalEntryId: wipJournalId,
            sortingJournalEntryId: sortingJournalId,
          },
        });
      }

      return {
        ...sorting,
        wipJournalEntryId: wipJournalId,
        sortingJournalEntryId: sortingJournalId,
      };
    });

    await this.auditService.log({
      actor: user,
      action: "LOCK_SORTING",
      entityType: "lp-warehouse-sorting",
      entityId: result.id,
      detail: `Kunci HPP ${batch.batchCode} (${sortingDateIso}): ${result.totalWeightKg} Kg, FCR ${result.dailyFcr}`,
    });

    return stripPoultryPrices(result, user.role, "poultrySorting");
  }
}
