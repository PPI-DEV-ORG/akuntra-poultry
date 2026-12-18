import { Injectable, NotFoundException, Optional } from "@nestjs/common";
import ExcelJS from "exceljs";
import { PrismaService } from "../prisma/prisma.service.js";
import { round } from "../accounting/accounting.types.js";
import { canSeeModulePrice } from "../common/utils/price-privacy.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import {
  applyExcelLetterhead,
  LINE_ARGB,
  LetterheadService,
  resolveThemeColors,
  type ResolvedLetterhead,
} from "../common/letterhead/letterhead.service.js";
import { renderPdf } from "../common/pdf.js";
import {
  calcCyclePhaseAndAgeWeeks,
  round2,
  round4,
  todayWibIso,
  toIsoDate,
} from "./poultry.calc.js";

@Injectable()
export class PoultryAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly letterhead?: LetterheadService,
  ) {}

  private async resolveLetterheadSafe(): Promise<ResolvedLetterhead> {
    if (this.letterhead) {
      try {
        return await this.letterhead.resolve();
      } catch {
        // fallback below
      }
    }
    return {
      companyName: "AKUNTRA ERP — LAYER POULTRY",
      tagline: "Sistem Akuntansi & Operasional Peternakan (PSAK 69)",
      address: "",
      phone: "",
      email: "",
      website: "",
      npwp: "",
      city: "",
      bankName: "",
      bankAccount: "",
      bankHolder: "",
      signatoryName: "",
      signatoryTitle: "",
      poTerms: "",
      accentColor: "#01A481",
      letterheadImage: undefined,
      logoImage: undefined,
    };
  }

  async getOverviewAnalytics(user: RequestUser, statusFilter: "ACTIVE" | "ALL" = "ACTIVE") {
    const canSeePrice = canSeeModulePrice(user.role, "poultryAnalytics");
    const batches = await this.prisma.main.lpBatch.findMany({
      where: statusFilter === "ACTIVE" ? { status: "ACTIVE" } : {},
      include: {
        coop: { select: { id: true, code: true, name: true } },
        warehouse: { select: { id: true, name: true } },
        dailyLogs: { orderBy: { logDate: "asc" } },
        sortings: { orderBy: { sortingDate: "asc" } },
        depletionEvents: true,
        disposal: true,
      },
      orderBy: [{ status: "asc" }, { intakeDate: "desc" }],
    });

    const [eggBalances, feedBalances, deliveries] = await Promise.all([
      this.prisma.main.lpEggInventoryBalance.findMany(),
      this.prisma.main.lpFeedBalance.findMany({
        include: { product: { select: { poultryItemType: true } } },
      }),
      this.prisma.main.lpDeliveryNote.findMany({
        select: {
          gradeType: true,
          totalInvoiceAmount: true,
          cogsAmount: true,
          arStatus: true,
        },
      }),
    ]);

    const allLogs = batches.flatMap((b) => b.dailyLogs);
    const allSortings = batches.flatMap((b) => b.sortings);
    const initPopulation = batches.reduce((s, b) => s + b.initPopulation, 0);
    const livePopulation = batches.reduce((s, b) => s + b.livePopulation, 0);
    const totalMortality = allLogs.reduce((s, l) => s + l.mortalityCount, 0);
    const totalCull = allLogs.reduce((s, l) => s + l.cullCount, 0);
    const totalDepletionBirds = batches.reduce(
      (s, b) => s + b.depletionEvents.reduce((ds, e) => ds + e.affectedBirds, 0),
      0,
    );
    const totalGoodEggs = allLogs.reduce((s, l) => s + l.totalGoodEggs, 0);
    const totalBrokenEggs = allLogs.reduce((s, l) => s + l.totalBrokenEggs, 0);
    const totalFeedKg = round4(allLogs.reduce((s, l) => s + Number(l.totalFeedKg), 0));
    const totalEggWeightKg = round4(allSortings.reduce((s, x) => s + Number(x.totalWeightKg), 0));
    const totalGradeAKg = round4(allSortings.reduce((s, x) => s + Number(x.gradeAKg), 0));
    const totalGradeBKg = round4(allSortings.reduce((s, x) => s + Number(x.gradeBKg), 0));

    const prodLogs = allLogs.filter((l) => l.totalGoodEggs > 0 && l.livePopulationEnd > 0);
    const avgHdpPct =
      prodLogs.length > 0
        ? round2(
            prodLogs.reduce((s, l) => s + (l.totalGoodEggs / l.livePopulationEnd) * 100, 0) /
              prodLogs.length,
          )
        : 0;
    const feedLogs = allLogs.filter((l) => Number(l.totalFeedKg) > 0 && l.livePopulationEnd > 0);
    const avgFeedGramPerBird =
      feedLogs.length > 0
        ? round2(
            feedLogs.reduce((s, l) => s + (Number(l.totalFeedKg) * 1000) / l.livePopulationEnd, 0) /
              feedLogs.length,
          )
        : 0;
    const avgFcr = totalEggWeightKg > 0 ? round4(totalFeedKg / totalEggWeightKg) : 0;
    const avgGramPerEgg =
      totalGoodEggs > 0 && totalEggWeightKg > 0
        ? round2((totalEggWeightKg * 1000) / totalGoodEggs)
        : 0;
    const survivalRatePct = initPopulation > 0 ? round2((livePopulation / initPopulation) * 100) : 0;

    const totalFeedStockKg = round4(
      feedBalances
        .filter((f) => f.product?.poultryItemType !== "OVK")
        .reduce((s, f) => s + Number(f.qtyKg), 0),
    );
    const totalDailyAmort = round2(batches.reduce((s, b) => s + Number(b.dailyAmortAmount), 0));
    const netOriginalCost = round(
      batches.reduce((s, b) => s + Number(b.totalPulletCost) - Number(b.writtenOffAssetCost), 0),
    );
    const netAccumAmort = round(
      batches.reduce((s, b) => s + Number(b.accumulatedAmort) - Number(b.writtenOffAccumAmort), 0),
    );
    const remainingBookValue = round(Math.max(0, netOriginalCost - netAccumAmort));

    const totalEggSalesRevenue = round(
      deliveries.reduce((s, d) => s + Number(d.totalInvoiceAmount), 0),
    );
    const totalEggCogs = round(deliveries.reduce((s, d) => s + Number(d.cogsAmount), 0));
    const arOutstanding = round(
      deliveries
        .filter((d) => d.arStatus !== "PAID")
        .reduce((s, d) => s + Number(d.totalInvoiceAmount), 0),
    );
    const totalFeedCost = round(allSortings.reduce((s, x) => s + Number(x.feedCostTotal), 0));
    const totalAmortCost = round(allSortings.reduce((s, x) => s + Number(x.amortCostApplied), 0));
    const totalOvkCost = round(allSortings.reduce((s, x) => s + Number(x.ovkCostApplied), 0));
    const totalProductionCost = round(totalFeedCost + totalAmortCost + totalOvkCost);
    const grossEggProfit = round(totalEggSalesRevenue - totalEggCogs);

    const weekMap = new Map<
      number,
      {
        week: number;
        phase: string;
        daysLogged: number;
        endPopulation: number;
        mortality: number;
        goodEggs: number;
        brokenEggs: number;
        feedKg: number;
        eggWeightKg: number;
        feedCost: number;
        amortCost: number;
        ovkCost: number;
        totalProdCost: number;
      }
    >();
    const sortByLogId = new Map(allSortings.map((s) => [s.dailyLogId, s]));
    for (const log of allLogs) {
      const sort = sortByLogId.get(log.id);
      const cur = weekMap.get(log.ageWeeks) ?? {
        week: log.ageWeeks,
        phase: log.cyclePhase,
        daysLogged: 0,
        endPopulation: 0,
        mortality: 0,
        goodEggs: 0,
        brokenEggs: 0,
        feedKg: 0,
        eggWeightKg: 0,
        feedCost: 0,
        amortCost: 0,
        ovkCost: 0,
        totalProdCost: 0,
      };
      cur.daysLogged += 1;
      cur.endPopulation += log.livePopulationEnd;
      cur.mortality += log.mortalityCount;
      cur.goodEggs += log.totalGoodEggs;
      cur.brokenEggs += log.totalBrokenEggs;
      cur.feedKg = round4(cur.feedKg + Number(log.totalFeedKg));
      cur.eggWeightKg = round4(cur.eggWeightKg + Number(sort?.totalWeightKg ?? 0));
      cur.feedCost = round2(cur.feedCost + Number(sort?.feedCostTotal ?? 0));
      cur.amortCost = round2(cur.amortCost + Number(sort?.amortCostApplied ?? 0));
      cur.ovkCost = round2(cur.ovkCost + Number(sort?.ovkCostApplied ?? log.ovkCost ?? 0));
      cur.totalProdCost = round2(cur.totalProdCost + Number(sort?.totalProdCost ?? 0));
      weekMap.set(log.ageWeeks, cur);
    }

    const weeklyRollup = Array.from(weekMap.values())
      .sort((a, b) => a.week - b.week)
      .map((w) => ({
        ...w,
        avgHdpPct:
          w.endPopulation > 0 && w.daysLogged > 0
            ? round2((w.goodEggs / w.endPopulation) * 100)
            : 0,
        fcr: w.eggWeightKg > 0 ? round4(w.feedKg / w.eggWeightKg) : 0,
        gramPerEgg:
          w.goodEggs > 0 && w.eggWeightKg > 0 ? round2((w.eggWeightKg * 1000) / w.goodEggs) : 0,
        ...(canSeePrice
          ? {
              hppPerKg: w.eggWeightKg > 0 ? round2(w.totalProdCost / w.eggWeightKg) : 0,
            }
          : {}),
      }));

    const today = todayWibIso();
    const avgAgeWeeks =
      batches.length > 0
        ? Math.round(
            batches.reduce((s, b) => {
              const { ageWeeks } = calcCyclePhaseAndAgeWeeks({
                intakeDateIso: toIsoDate(b.intakeDate),
                targetDateIso: today,
                weekIntake: b.weekIntake,
                weekAdaptStart: b.weekAdaptStart,
                weekAdaptEnd: b.weekAdaptEnd,
                weekPeakStart: b.weekPeakStart,
                weekPeakEnd: b.weekPeakEnd,
              });
              return s + ageWeeks;
            }, 0) / batches.length,
          )
        : 0;

    const batchesWithHpp = batches
      .map((b) => (b.sortings.length ? b.sortings[b.sortings.length - 1] : null))
      .filter((s): s is NonNullable<typeof s> => Boolean(s && Number(s.lockedHppPerKg) > 0));
    const avgHppPerKg =
      batchesWithHpp.length > 0
        ? round2(batchesWithHpp.reduce((s, x) => s + Number(x.lockedHppPerKg), 0) / batchesWithHpp.length)
        : 0;
    const avgHppPerIkat =
      batchesWithHpp.length > 0
        ? round2(batchesWithHpp.reduce((s, x) => s + Number(x.lockedHppPerIkat), 0) / batchesWithHpp.length)
        : 0;
    const avgHppPerEgg =
      batchesWithHpp.length > 0
        ? round2(batchesWithHpp.reduce((s, x) => s + Number(x.lockedHppPerEgg), 0) / batchesWithHpp.length)
        : 0;

    return {
      isOverview: true,
      batchCount: batches.length,
      batch: {
        id: 0,
        batchCode: `SEMUA FLOCK (${batches.length})`,
        strainType: "Gabungan",
        coopName: `${batches.length} Kandang`,
        warehouseId: 0,
        warehouseName: "Semua Gudang",
        intakeDate: todayWibIso(),
        status: statusFilter,
        initPopulation,
        livePopulation,
        weekIntake: 13,
        weekAdaptStart: 17,
        weekAdaptEnd: 23,
        weekPeakStart: 24,
        weekPeakEnd: 110,
        productiveDays: 602,
      },
      kpi: {
        currentAgeWeeks: avgAgeWeeks,
        currentCyclePhase: "RATA-RATA",
        survivalRatePct,
        totalMortality,
        totalCull,
        totalDepletionBirds,
        totalGoodEggs,
        totalBrokenEggs,
        totalFeedKg,
        totalEggWeightKg,
        totalGradeAKg,
        totalGradeBKg,
        avgHdpPct,
        avgFeedGramPerBird,
        avgFcr,
        avgGramPerEgg,
        totalFeedStockKg,
        daysOfFeedLeft: null,
        eggStockGradeAKg: round4(
          eggBalances.filter((e) => e.gradeType === "GRADE_A").reduce((s, e) => s + Number(e.qtyKg), 0),
        ),
        eggStockGradeBKg: round4(
          eggBalances.filter((e) => e.gradeType === "GRADE_B").reduce((s, e) => s + Number(e.qtyKg), 0),
        ),
        ...(canSeePrice
          ? {
              dailyAmortAmount: totalDailyAmort,
              netOriginalCost,
              netAccumAmort,
              remainingBookValue,
              latestHppPerKg: avgHppPerKg,
              latestHppPerIkat: avgHppPerIkat,
              latestHppPerEgg: avgHppPerEgg,
              arOutstanding,
            }
          : {}),
      },
      weeklyRollup,
      phaseSummary: [],
      profitAndLoss: canSeePrice
        ? {
            totalEggSalesRevenue,
            totalEggCogs,
            growingPeriodCost: 0,
            grossEggProfit,
            totalFeedCost,
            totalAmortCost,
            totalOvkCost,
            totalProductionCost,
            mortalityWriteOffLoss: 0,
            partialCullGainLoss: 0,
            finalAfkirRevenue: 0,
            finalAfkirGainLoss: 0,
            netCycleProfit: grossEggProfit,
          }
        : null,
      batchBreakdown: batches.map((b) => ({
        id: b.id,
        batchCode: b.batchCode,
        coopName: b.coopName,
        strainType: b.strainType,
        status: b.status,
        livePopulation: b.livePopulation,
        initPopulation: b.initPopulation,
        totalGoodEggs: b.dailyLogs.reduce((s, l) => s + l.totalGoodEggs, 0),
        totalFeedKg: round4(b.dailyLogs.reduce((s, l) => s + Number(l.totalFeedKg), 0)),
      })),
    };
  }

  async getBatchAnalytics(batchId: number, user: RequestUser) {
    const batch = await this.prisma.main.lpBatch.findUnique({
      where: { id: batchId },
      include: {
        coop: { select: { id: true, code: true, name: true } },
        warehouse: { select: { id: true, name: true } },
        dailyLogs: { orderBy: { logDate: "asc" } },
        sortings: { orderBy: { sortingDate: "asc" } },
        depletionEvents: { orderBy: { eventDate: "asc" } },
        disposal: true,
      },
    });
    if (!batch) {
      throw new NotFoundException(`Batch poultry #${batchId} tidak ditemukan.`);
    }

    const canSeePrice = canSeeModulePrice(user.role, "poultryAnalytics");
    const today = todayWibIso();
    const { ageWeeks, cyclePhase } = calcCyclePhaseAndAgeWeeks({
      intakeDateIso: toIsoDate(batch.intakeDate),
      targetDateIso: today,
      weekIntake: batch.weekIntake,
      weekAdaptStart: batch.weekAdaptStart,
      weekAdaptEnd: batch.weekAdaptEnd,
      weekPeakStart: batch.weekPeakStart,
      weekPeakEnd: batch.weekPeakEnd,
    });

    const [eggBalances, feedBalances, deliveryAgg, warehouseSortingAgg] = await Promise.all([
      this.prisma.main.lpEggInventoryBalance.findMany({
        where: { warehouseId: batch.warehouseId },
      }),
      this.prisma.main.lpFeedBalance.findMany({
        where: { warehouseId: batch.warehouseId },
        include: { product: { select: { poultryItemType: true } } },
      }),
      this.prisma.main.lpDeliveryNote.findMany({
        where: { warehouseId: batch.warehouseId },
        select: {
          gradeType: true,
          totalInvoiceAmount: true,
          cogsAmount: true,
          grossProfit: true,
          qtyKg: true,
          arStatus: true,
        },
      }),
      this.prisma.main.lpWarehouseSorting.aggregate({
        where: { warehouseId: batch.warehouseId },
        _sum: { gradeAKg: true, gradeBKg: true, totalWeightKg: true },
      }),
    ]);

    // Agregasi harian & mingguan
    const totalMortality = batch.dailyLogs.reduce((s, l) => s + l.mortalityCount, 0);
    const totalCull = batch.dailyLogs.reduce((s, l) => s + l.cullCount, 0);
    const totalDepletionBirds = batch.depletionEvents.reduce((s, e) => s + e.affectedBirds, 0);
    const totalGoodEggs = batch.dailyLogs.reduce((s, l) => s + l.totalGoodEggs, 0);
    const totalBrokenEggs = batch.dailyLogs.reduce((s, l) => s + l.totalBrokenEggs, 0);
    const totalFeedKg = round4(batch.dailyLogs.reduce((s, l) => s + Number(l.totalFeedKg), 0));
    const totalEggWeightKg = round4(
      batch.sortings.reduce((s, x) => s + Number(x.totalWeightKg), 0),
    );
    const totalGradeAKg = round4(batch.sortings.reduce((s, x) => s + Number(x.gradeAKg), 0));
    const totalGradeBKg = round4(batch.sortings.reduce((s, x) => s + Number(x.gradeBKg), 0));

    // Agregasi per tanggal (S1 + S2 digabung per hari agar HDP%, gr/ekor, & hari tercatat akurat)
    const dailyAggMap = new Map<
      string,
      {
        ageWeeks: number;
        goodEggs: number;
        feedKg: number;
        endPop: number;
      }
    >();
    for (const l of batch.dailyLogs) {
      const iso = toIsoDate(l.logDate);
      const prev = dailyAggMap.get(iso) ?? {
        ageWeeks: l.ageWeeks,
        goodEggs: 0,
        feedKg: 0,
        endPop: l.livePopulationEnd,
      };
      prev.goodEggs += l.totalGoodEggs;
      prev.feedKg = round4(prev.feedKg + Number(l.totalFeedKg));
      prev.endPop = l.livePopulationEnd;
      dailyAggMap.set(iso, prev);
    }
    const dailySummaries = Array.from(dailyAggMap.values()).map((d) => ({
      ...d,
      hdpPct: d.endPop > 0 ? round2((d.goodEggs / d.endPop) * 100) : 0,
      feedGramPerBird: d.endPop > 0 ? round2((d.feedKg * 1000) / d.endPop) : 0,
    }));

    const productiveDaysList = dailySummaries.filter((d) => d.goodEggs > 0);
    const avgHdpPct =
      productiveDaysList.length > 0
        ? round2(
            productiveDaysList.reduce((s, d) => s + d.hdpPct, 0) / productiveDaysList.length,
          )
        : 0;
    const avgFeedGramPerBird =
      dailySummaries.length > 0
        ? round2(
            dailySummaries.reduce((s, d) => s + d.feedGramPerBird, 0) / dailySummaries.length,
          )
        : 0;
    const avgFcr = totalEggWeightKg > 0 ? round4(totalFeedKg / totalEggWeightKg) : 0;
    const avgGramPerEgg =
      totalGoodEggs > 0 && totalEggWeightKg > 0
        ? round2((totalEggWeightKg * 1000) / totalGoodEggs)
        : 0;
    const survivalRatePct =
      batch.initPopulation > 0
        ? round2((batch.livePopulation / batch.initPopulation) * 100)
        : 0;

    // Estimasi hari stok pakan (daysOfFeedLeft)
    const totalFeedStockKg = round4(
      feedBalances
        .filter((f) => f.product?.poultryItemType !== "OVK")
        .reduce((s, f) => s + Number(f.qtyKg), 0),
    );
    const recent14 = dailySummaries.slice(-14).filter((d) => d.feedKg > 0);
    const recentAvgDailyFeedKg =
      recent14.length > 0
        ? round4(recent14.reduce((s, d) => s + d.feedKg, 0) / recent14.length)
        : 0;
    const daysOfFeedLeft =
      recentAvgDailyFeedKg > 0 ? round2(totalFeedStockKg / recentAvgDailyFeedKg) : null;

    // Rekap Mingguan W13-W110
    const sortingByLogId = new Map(batch.sortings.map((s) => [s.dailyLogId, s]));
    const weekMap = new Map<
      number,
      {
        week: number;
        phase: string;
        daysSet: Set<string>;
        endPopulation: number;
        mortality: number;
        goodEggs: number;
        brokenEggs: number;
        feedKg: number;
        eggWeightKg: number;
        feedCost: number;
        amortCost: number;
        ovkCost: number;
        totalProdCost: number;
      }
    >();

    for (const log of batch.dailyLogs) {
      const sort = sortingByLogId.get(log.id);
      const cur = weekMap.get(log.ageWeeks) ?? {
        week: log.ageWeeks,
        phase: log.cyclePhase,
        daysSet: new Set<string>(),
        endPopulation: log.livePopulationEnd,
        mortality: 0,
        goodEggs: 0,
        brokenEggs: 0,
        feedKg: 0,
        eggWeightKg: 0,
        feedCost: 0,
        amortCost: 0,
        ovkCost: 0,
        totalProdCost: 0,
      };
      cur.daysSet.add(toIsoDate(log.logDate));
      cur.endPopulation = log.livePopulationEnd;
      cur.mortality += log.mortalityCount;
      cur.goodEggs += log.totalGoodEggs;
      cur.brokenEggs += log.totalBrokenEggs;
      cur.feedKg = round4(cur.feedKg + Number(log.totalFeedKg));
      cur.eggWeightKg = round4(cur.eggWeightKg + Number(sort?.totalWeightKg ?? 0));
      cur.feedCost = round2(cur.feedCost + Number(sort?.feedCostTotal ?? 0));
      cur.amortCost = round2(cur.amortCost + Number(sort?.amortCostApplied ?? 0));
      cur.ovkCost = round2(cur.ovkCost + Number(sort?.ovkCostApplied ?? log.ovkCost ?? 0));
      cur.totalProdCost = round2(cur.totalProdCost + Number(sort?.totalProdCost ?? 0));
      weekMap.set(log.ageWeeks, cur);
    }

    const weeklyRollup = Array.from(weekMap.values())
      .sort((a, b) => a.week - b.week)
      .map((w) => {
        const daysLogged = w.daysSet.size;
        const weekDays = dailySummaries.filter((d) => d.ageWeeks === w.week);
        const avgHdp =
          weekDays.length > 0
            ? round2(weekDays.reduce((s, d) => s + d.hdpPct, 0) / weekDays.length)
            : 0;
        const fcr = w.eggWeightKg > 0 ? round4(w.feedKg / w.eggWeightKg) : 0;
        const gramPerEgg =
          w.goodEggs > 0 && w.eggWeightKg > 0 ? round2((w.eggWeightKg * 1000) / w.goodEggs) : 0;
        const hppPerKg = w.eggWeightKg > 0 ? round2(w.totalProdCost / w.eggWeightKg) : 0;
        return {
          week: w.week,
          phase: w.phase,
          daysLogged,
          endPopulation: w.endPopulation,
          mortality: w.mortality,
          goodEggs: w.goodEggs,
          brokenEggs: w.brokenEggs,
          feedKg: w.feedKg,
          eggWeightKg: w.eggWeightKg,
          avgHdpPct: avgHdp,
          fcr,
          gramPerEgg,
          ...(canSeePrice
            ? {
                feedCost: w.feedCost,
                amortCost: w.amortCost,
                ovkCost: w.ovkCost,
                totalProdCost: w.totalProdCost,
                hppPerKg,
              }
            : {}),
        };
      });

    // Ringkasan Finansial 1 Siklus (hanya untuk role berhak "P")
    const latestSorting = batch.sortings.length
      ? batch.sortings[batch.sortings.length - 1]
      : null;
    const totalFeedCost = round(batch.sortings.reduce((s, x) => s + Number(x.feedCostTotal), 0));
    const totalAmortCost = round(
      batch.sortings.reduce((s, x) => s + Number(x.amortCostApplied), 0),
    );
    const totalOvkCost = round(batch.sortings.reduce((s, x) => s + Number(x.ovkCostApplied), 0));
    const totalProductionCost = round(totalFeedCost + totalAmortCost + totalOvkCost);

    // Alokasikan penjualan telur gudang secara proporsional per grade agar tidak double-count bila >1 batch berbagi 1 gudang
    const whGradeAKg = Number(warehouseSortingAgg._sum.gradeAKg ?? 0);
    const whGradeBKg = Number(warehouseSortingAgg._sum.gradeBKg ?? 0);
    const whTotalKg = Number(warehouseSortingAgg._sum.totalWeightKg ?? 0);
    const shareGradeA = whGradeAKg > 0 ? Math.min(1, totalGradeAKg / whGradeAKg) : 0;
    const shareGradeB = whGradeBKg > 0 ? Math.min(1, totalGradeBKg / whGradeBKg) : 0;
    const shareTotal = whTotalKg > 0 ? Math.min(1, totalEggWeightKg / whTotalKg) : 1;
    const gradeShare = (grade: string) =>
      grade === "GRADE_A" ? shareGradeA || shareTotal : grade === "GRADE_B" ? shareGradeB || shareTotal : shareTotal;

    const totalEggSalesRevenue = round(
      deliveryAgg.reduce((s, d) => s + Number(d.totalInvoiceAmount) * gradeShare(d.gradeType), 0),
    );
    const totalEggCogs = round(
      deliveryAgg.reduce((s, d) => s + Number(d.cogsAmount) * gradeShare(d.gradeType), 0),
    );
    const arOutstanding = round(
      deliveryAgg
        .filter((d) => d.arStatus !== "PAID")
        .reduce((s, d) => s + Number(d.totalInvoiceAmount) * gradeShare(d.gradeType), 0),
    );

    const mortalityWriteOffLoss = round(
      batch.depletionEvents
        .filter((e) => e.eventType === "ABNORMAL_MORTALITY")
        .reduce((s, e) => s + Number(e.bookValueWrittenOff), 0),
    );
    const partialCullGainLoss = round(
      batch.depletionEvents
        .filter((e) => e.eventType === "PARTIAL_CULL_SALE")
        .reduce((s, e) => s + Number(e.gainLossAmount), 0),
    );
    const finalAfkirGainLoss = batch.disposal ? round(Number(batch.disposal.gainLossAmount)) : 0;
    const finalAfkirRevenue = batch.disposal
      ? round(Number(batch.disposal.totalDisposalRevenue))
      : 0;

    const growingPeriodCost = round(
      batch.sortings
        .filter((x) => Number(x.totalWeightKg) <= 0)
        .reduce((s, x) => s + Number(x.totalProdCost), 0),
    );
    const grossEggProfit = round(totalEggSalesRevenue - totalEggCogs - growingPeriodCost);
    const netCycleProfit = round(
      grossEggProfit + finalAfkirGainLoss + partialCullGainLoss - mortalityWriteOffLoss,
    );

    const netOriginalCost = round(
      Number(batch.totalPulletCost) - Number(batch.writtenOffAssetCost),
    );
    const netAccumAmort = round(
      Number(batch.accumulatedAmort) - Number(batch.writtenOffAccumAmort),
    );
    const remainingBookValue =
      batch.status === "CLOSED" ? 0 : round(Math.max(0, netOriginalCost - netAccumAmort));

    // Ringkasan 3 Fase Siklus (Pembesaran, Adaptasi, Puncak)
    const calcPhaseAvgHdp = (phaseKey: string) => {
      const logsInPhase = batch.dailyLogs.filter((l) => l.cyclePhase === phaseKey);
      if (logsInPhase.length === 0) return 0;
      return round2(
        logsInPhase.reduce((s, l) => s + Number(l.hdpPct), 0) / logsInPhase.length,
      );
    };
    const phaseSummary = [
      {
        phase: "GROWING",
        label: "Pullet Masuk & Adaptasi Awal",
        weekRange: `W${batch.weekIntake} – W${Math.max(batch.weekIntake, batch.weekAdaptStart - 1)}`,
        amortActive: false,
        amortNote: canSeePrice ? "Rp 0 (Belum Bertelur)" : "Belum Aktif",
        avgHdpPct: calcPhaseAvgHdp("GROWING"),
      },
      {
        phase: "ADAPTATION",
        label: "Masa Adaptasi Bertelur",
        weekRange: `W${batch.weekAdaptStart} – W${batch.weekAdaptEnd}`,
        amortActive: false,
        amortNote: canSeePrice ? "Rp 0 (Sesuai Kebijakan)" : "Belum Aktif",
        avgHdpPct: calcPhaseAvgHdp("ADAPTATION"),
      },
      {
        phase: "PEAK_PRODUCTIVE",
        label: "Masa Puncak & Produktif",
        weekRange: `W${batch.weekPeakStart} – W${batch.weekPeakEnd}`,
        amortActive: true,
        amortNote: canSeePrice
          ? `Rp ${Math.round(Number(batch.dailyAmortAmount)).toLocaleString("id-ID")} / hari`
          : "Aktif",
        avgHdpPct: calcPhaseAvgHdp("PEAK_PRODUCTIVE"),
      },
    ];

    return {
      batch: {
        id: batch.id,
        batchCode: batch.batchCode,
        strainType: batch.strainType,
        coopName: batch.coopName,
        warehouseId: batch.warehouseId,
        warehouseName: batch.warehouse.name,
        intakeDate: toIsoDate(batch.intakeDate),
        status: batch.status,
        initPopulation: batch.initPopulation,
        livePopulation: batch.livePopulation,
        weekIntake: batch.weekIntake,
        weekAdaptStart: batch.weekAdaptStart,
        weekAdaptEnd: batch.weekAdaptEnd,
        weekPeakStart: batch.weekPeakStart,
        weekPeakEnd: batch.weekPeakEnd,
        productiveDays: batch.productiveDays,
      },
      kpi: {
        currentAgeWeeks: ageWeeks,
        currentCyclePhase: cyclePhase,
        survivalRatePct,
        totalMortality,
        totalCull,
        totalDepletionBirds,
        totalGoodEggs,
        totalBrokenEggs,
        totalFeedKg,
        totalEggWeightKg,
        totalGradeAKg,
        totalGradeBKg,
        avgHdpPct,
        avgFeedGramPerBird,
        avgFcr,
        avgGramPerEgg,
        totalFeedStockKg,
        daysOfFeedLeft,
        eggStockGradeAKg: round4(
          Number(eggBalances.find((e) => e.gradeType === "GRADE_A")?.qtyKg ?? 0),
        ),
        eggStockGradeBKg: round4(
          Number(eggBalances.find((e) => e.gradeType === "GRADE_B")?.qtyKg ?? 0),
        ),
        ...(canSeePrice
          ? {
              dailyAmortAmount: Number(batch.dailyAmortAmount),
              netOriginalCost,
              netAccumAmort,
              remainingBookValue,
              latestHppPerKg: Number(latestSorting?.lockedHppPerKg ?? 0),
              latestHppPerIkat: Number(latestSorting?.lockedHppPerIkat ?? 0),
              latestHppPerEgg: Number(latestSorting?.lockedHppPerEgg ?? 0),
              arOutstanding,
            }
          : {}),
      },
      weeklyRollup,
      phaseSummary,
      profitAndLoss: canSeePrice
        ? {
            totalEggSalesRevenue,
            totalEggCogs,
            growingPeriodCost,
            grossEggProfit,
            totalFeedCost,
            totalAmortCost,
            totalOvkCost,
            totalProductionCost,
            mortalityWriteOffLoss,
            partialCullGainLoss,
            finalAfkirRevenue,
            finalAfkirGainLoss,
            netCycleProfit,
          }
        : null,
      disposal: batch.disposal,
      depletionEvents: canSeePrice
        ? batch.depletionEvents
        : batch.depletionEvents.map((e) => ({
            id: e.id,
            eventDate: e.eventDate,
            eventType: e.eventType,
            affectedBirds: e.affectedBirds,
            reason: e.reason,
          })),
    };
  }

  /** Export Excel 1 Siklus dengan kop resmi, styling tabel Akuntra, rumus dinamis (SUM, IF) & format Rupiah. */
  async exportBatchExcel(batchId: number, user: RequestUser): Promise<{ buffer: Buffer; fileName: string }> {
    const analytics = await this.getBatchAnalytics(batchId, user);
    const batch = await this.prisma.main.lpBatch.findUniqueOrThrow({
      where: { id: batchId },
      include: {
        dailyLogs: { orderBy: { logDate: "asc" } },
        sortings: { orderBy: { sortingDate: "asc" } },
      },
    });
    const lh = await this.resolveLetterheadSafe();
    const { accentArgb, panelArgb } = resolveThemeColors(lh);

    const wb = new ExcelJS.Workbook();
    wb.creator = lh.companyName || "Akuntra ERP — Layer Poultry (PSAK 69)";
    wb.created = new Date();
    const rpFmt = '"Rp "#,##0';
    const thinBorder: Partial<ExcelJS.Borders> = {
      top: { style: "thin", color: { argb: LINE_ARGB } },
      bottom: { style: "thin", color: { argb: LINE_ARGB } },
      left: { style: "thin", color: { argb: LINE_ARGB } },
      right: { style: "thin", color: { argb: LINE_ARGB } },
    };
    const styleHeaderRow = (row: ExcelJS.Row, colCount: number) => {
      row.height = 24;
      for (let c = 1; c <= colCount; c += 1) {
        const cell = row.getCell(c);
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: accentArgb } };
        cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
        cell.border = thinBorder;
      }
    };
    const styleDataCell = (cell: ExcelJS.Cell, isEven: boolean, align: "left" | "center" | "right" = "left") => {
      cell.font = { name: "Calibri", size: 10, color: { argb: "FF1B1F33" } };
      if (isEven) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
      }
      cell.alignment = { vertical: "middle", horizontal: align };
      cell.border = thinBorder;
    };

    // Sheet 1: Ringkasan KPI
    const s1 = wb.addWorksheet("Ringkasan_KPI");
    applyExcelLetterhead(wb, s1, lh, 4);
    s1.getColumn(1).width = 34;
    s1.getColumn(2).width = 28;
    s1.getColumn(3).width = 42;
    s1.mergeCells("A6:C6");
    const s1Title = s1.getCell("A6");
    s1Title.value = `RINGKASAN KPI & PERFORMA SIKLUS — ${analytics.batch.batchCode}`;
    s1Title.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FF0F2942" } };
    s1.getCell("A7").value = `Kandang: ${analytics.batch.coopName} • Status: ${analytics.batch.status} • Tanggal Cetak: ${todayWibIso()}`;
    s1.getCell("A7").font = { name: "Calibri", size: 9, italic: true, color: { argb: "FF64748B" } };

    const s1Header = s1.getRow(9);
    s1Header.values = ["Parameter / KPI", "Nilai", "Keterangan"];
    styleHeaderRow(s1Header, 3);
    s1.views = [{ state: "frozen", ySplit: 9 }];

    const kpiRows: Array<[string, string | number, string]> = [
      ["Kode Batch", analytics.batch.batchCode, analytics.batch.coopName],
      ["Strain Bibit", analytics.batch.strainType ?? "-", `Masuk W${analytics.batch.weekIntake} (${analytics.batch.intakeDate})`],
      ["Umur & Fase Saat Ini", `W${analytics.kpi.currentAgeWeeks} (${analytics.kpi.currentCyclePhase})`, `Puncak W${analytics.batch.weekPeakStart}–W${analytics.batch.weekPeakEnd} (${analytics.batch.productiveDays} hr)`],
      ["Populasi Awal / Hidup", `${analytics.batch.initPopulation.toLocaleString("id-ID")} / ${analytics.batch.livePopulation.toLocaleString("id-ID")} ekor`, `Survival Rate ${analytics.kpi.survivalRatePct}%`],
      ["Rata-Rata HDP (%)", analytics.kpi.avgHdpPct, "Standar Puncak: 90% – 94%"],
      ["Rata-Rata FCR", analytics.kpi.avgFcr, "Standar Ideal Layer: 2.00 – 2.15"],
      ["Rata-Rata Gram / Butir", analytics.kpi.avgGramPerEgg, "Standar Prima: > 60 gr"],
      ["Estimasi Hari Stok Pakan", analytics.kpi.daysOfFeedLeft ?? "-", `Stok saat ini ${analytics.kpi.totalFeedStockKg} Kg`],
    ];
    kpiRows.forEach(([label, value, note], i) => {
      const row = s1.getRow(10 + i);
      row.height = 20;
      row.values = [label, value, note];
      styleDataCell(row.getCell(1), i % 2 === 1, "left");
      styleDataCell(row.getCell(2), i % 2 === 1, typeof value === "number" ? "right" : "left");
      styleDataCell(row.getCell(3), i % 2 === 1, "left");
    });

    // Sheet 2: Log Harian & Sortir HPP
    const s2 = wb.addWorksheet("Log_Harian_HPP");
    applyExcelLetterhead(wb, s2, lh, 15);
    const s2Widths = [13, 9, 18, 12, 8, 8, 16, 13, 17, 9, 18, 18, 16, 20, 17];
    s2Widths.forEach((w, idx) => {
      s2.getColumn(idx + 1).width = w;
    });
    s2.mergeCells("A6:O6");
    const s2Title = s2.getCell("A6");
    s2Title.value = `LOG HARIAN KANDANG & HPP SORTIR — ${analytics.batch.batchCode}`;
    s2Title.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FF0F2942" } };
    s2.getCell("A7").value = `Kandang: ${analytics.batch.coopName} • Total ${batch.dailyLogs.length} hari tercatat`;
    s2.getCell("A7").font = { name: "Calibri", size: 9, italic: true, color: { argb: "FF64748B" } };

    const s2Header = s2.getRow(8);
    s2Header.values = [
      "Tanggal", "Minggu", "Fase", "Pop. Akhir", "Mati", "Sakit",
      "Telur Utuh (Btr)", "Pakan (Kg)", "Telur Timbang (Kg)", "FCR",
      "Biaya Pakan (Rp)", "Amortisasi (Rp)", "Biaya OVK (Rp)",
      "Total HPP Harian (Rp)", "HPP / Kg (Rp)",
    ];
    styleHeaderRow(s2Header, 15);
    s2.views = [{ state: "frozen", ySplit: 8 }];

    const sortByLog = new Map(batch.sortings.map((x) => [x.dailyLogId, x]));
    const canSeePrice = canSeeModulePrice(user.role, "poultryAnalytics");

    batch.dailyLogs.forEach((log, idx) => {
      const rowNum = idx + 9;
      const sort = sortByLog.get(log.id);
      const row = s2.getRow(rowNum);
      row.height = 19;
      row.values = [
        toIsoDate(log.logDate),
        log.ageWeeks,
        log.cyclePhase,
        log.livePopulationEnd,
        log.mortalityCount,
        log.sickCount,
        log.totalGoodEggs,
        Number(log.totalFeedKg),
        Number(sort?.totalWeightKg ?? 0),
        { formula: `IF(I${rowNum}>0,H${rowNum}/I${rowNum},0)` },
        canSeePrice ? Number(sort?.feedCostTotal ?? 0) : 0,
        canSeePrice ? Number(sort?.amortCostApplied ?? 0) : 0,
        canSeePrice ? Number(sort?.ovkCostApplied ?? log.ovkCost ?? 0) : 0,
        { formula: `SUM(K${rowNum}:M${rowNum})` },
        { formula: `IF(I${rowNum}>0,N${rowNum}/I${rowNum},0)` },
      ];
      for (let c = 1; c <= 15; c += 1) {
        const align = c <= 3 ? (c === 2 ? "center" : "left") : "right";
        styleDataCell(row.getCell(c), idx % 2 === 1, align);
      }
      for (const col of ["K", "L", "M", "N", "O"]) {
        row.getCell(col).numFmt = rpFmt;
      }
      row.getCell("J").numFmt = "0.00";
      row.getCell("H").numFmt = "#,##0.0";
      row.getCell("I").numFmt = "#,##0.0";
    });

    const firstDataRow = 9;
    const lastDataRow = batch.dailyLogs.length + 8;
    if (lastDataRow >= firstDataRow) {
      const totalRowNum = lastDataRow + 1;
      const totalRow = s2.getRow(totalRowNum);
      totalRow.height = 22;
      totalRow.values = [
        "TOTAL / RATA2",
        "",
        "",
        "",
        { formula: `SUM(E${firstDataRow}:E${lastDataRow})` },
        "",
        { formula: `SUM(G${firstDataRow}:G${lastDataRow})` },
        { formula: `SUM(H${firstDataRow}:H${lastDataRow})` },
        { formula: `SUM(I${firstDataRow}:I${lastDataRow})` },
        { formula: `IF(I${totalRowNum}>0,H${totalRowNum}/I${totalRowNum},0)` },
        { formula: `SUM(K${firstDataRow}:K${lastDataRow})` },
        { formula: `SUM(L${firstDataRow}:L${lastDataRow})` },
        { formula: `SUM(M${firstDataRow}:M${lastDataRow})` },
        { formula: `SUM(N${firstDataRow}:N${lastDataRow})` },
        { formula: `IF(I${totalRowNum}>0,N${totalRowNum}/I${totalRowNum},0)` },
      ];
      for (let c = 1; c <= 15; c += 1) {
        const cell = totalRow.getCell(c);
        cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF0F2942" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: panelArgb } };
        cell.alignment = { vertical: "middle", horizontal: c <= 3 ? "left" : "right" };
        cell.border = thinBorder;
      }
      for (const col of ["K", "L", "M", "N", "O"]) {
        totalRow.getCell(col).numFmt = rpFmt;
      }
      totalRow.getCell("J").numFmt = "0.00";
    }

    // Sheet 3: Laba Rugi 1 Siklus
    if (analytics.profitAndLoss) {
      const pnl = analytics.profitAndLoss;
      const s3 = wb.addWorksheet("Laba_Rugi_1_Siklus");
      applyExcelLetterhead(wb, s3, lh, 4);
      s3.getColumn(1).width = 46;
      s3.getColumn(2).width = 24;
      s3.mergeCells("A6:B6");
      const s3Title = s3.getCell("A6");
      s3Title.value = `LAPORAN LABA RUGI 1 SIKLUS — ${analytics.batch.batchCode}`;
      s3Title.font = { name: "Calibri", size: 13, bold: true, color: { argb: "FF0F2942" } };
      s3.getCell("A7").value = `Kandang: ${analytics.batch.coopName} • Status: ${analytics.batch.status}`;
      s3.getCell("A7").font = { name: "Calibri", size: 9, italic: true, color: { argb: "FF64748B" } };

      const s3Header = s3.getRow(8);
      s3Header.values = ["Komponen Laba / Rugi 1 Siklus", "Nominal (Rp)"];
      styleHeaderRow(s3Header, 2);

      const pnlEntries: Array<{ item: string; amount: any; highlight?: boolean }> = [
        { item: "Penjualan Telur (Grade A & B)", amount: pnl.totalEggSalesRevenue },
        { item: "HPP Telur Terjual (5110)", amount: -pnl.totalEggCogs },
        { item: "Beban Pembesaran Tanpa Telur (W13-W16)", amount: -pnl.growingPeriodCost },
        { item: "LABA KOTOR TELUR", amount: { formula: "SUM(B9:B11)" }, highlight: true },
        { item: "Laba / (Rugi) Afkir Final W110", amount: pnl.finalAfkirGainLoss },
        { item: "Laba / (Rugi) Afkir Parsial (EVT-06)", amount: pnl.partialCullGainLoss },
        { item: "Kerugian Mortalitas Abnormal / Wabah (7204)", amount: -pnl.mortalityWriteOffLoss },
        { item: "LABA BERSIH 1 SIKLUS", amount: { formula: "B12+SUM(B13:B15)" }, highlight: true },
      ];
      pnlEntries.forEach((entry, i) => {
        const row = s3.getRow(9 + i);
        row.height = entry.highlight ? 22 : 20;
        row.values = [entry.item, entry.amount];
        if (entry.highlight) {
          for (let c = 1; c <= 2; c += 1) {
            const cell = row.getCell(c);
            cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF0F2942" } };
            cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: panelArgb } };
            cell.alignment = { vertical: "middle", horizontal: c === 1 ? "left" : "right" };
            cell.border = thinBorder;
          }
        } else {
          styleDataCell(row.getCell(1), i % 2 === 1, "left");
          styleDataCell(row.getCell(2), i % 2 === 1, "right");
        }
        row.getCell(2).numFmt = rpFmt;
      });
    }

    const arrayBuf = await wb.xlsx.writeBuffer();
    const buffer = Buffer.from(arrayBuf);
    return {
      buffer,
      fileName: `Laporan_1_Siklus_${analytics.batch.batchCode}.xlsx`,
    };
  }

  /** Export PDF Laporan Analitik & Laba Rugi 1 Siklus Layer Poultry dengan kop resmi Akuntra. */
  async exportBatchPdf(batchId: number, user: RequestUser): Promise<{ buffer: Buffer; fileName: string }> {
    const analytics = await this.getBatchAnalytics(batchId, user);
    const lh = await this.resolveLetterheadSafe();
    const fmtRp = (v: number) => `Rp ${Math.round(v).toLocaleString("id-ID")}`;

    const totalEggKg = Number(analytics.kpi.eggStockGradeAKg ?? 0) + Number(analytics.kpi.eggStockGradeBKg ?? 0);
    const totalEggIkat = totalEggKg / 15;

    const kpiBody = [
      [{ text: "Parameter / KPI", bold: true }, { text: "Nilai", bold: true }, { text: "Keterangan", bold: true }],
      ["Kode Batch & Kandang", analytics.batch.batchCode, analytics.batch.coopName],
      ["Umur & Fase Saat Ini", `Minggu ${analytics.kpi.currentAgeWeeks} (${analytics.kpi.currentCyclePhase})`, `Puncak W${analytics.batch.weekPeakStart}–W${analytics.batch.weekPeakEnd}`],
      ["Populasi Awal / Hidup", `${analytics.batch.initPopulation.toLocaleString("id-ID")} / ${analytics.batch.livePopulation.toLocaleString("id-ID")} ekor`, `Survival Rate ${analytics.kpi.survivalRatePct}%`],
      ["Rata-Rata HDP% & FCR", `${analytics.kpi.avgHdpPct}% | FCR ${analytics.kpi.avgFcr}`, `Rata-rata ${analytics.kpi.avgGramPerEgg} gr/butir`],
      ["Stok Telur & Pakan", `${totalEggIkat.toFixed(1)} Ikat (${totalEggKg.toFixed(1)} Kg)`, `Pakan ${analytics.kpi.totalFeedStockKg} Kg`],
    ];

    const phaseBody = [
      [
        { text: "Fase Siklus", bold: true },
        { text: "Minggu", bold: true },
        { text: "Status Amortisasi", bold: true },
        { text: "Rata2 HDP%", bold: true },
      ],
      ...analytics.phaseSummary.map((p) => [
        p.label,
        p.weekRange,
        p.amortNote,
        `${p.avgHdpPct.toFixed(1)}%`,
      ]),
    ];

    const pnlContent = analytics.profitAndLoss
      ? [
          { text: "Laporan Laba Rugi 1 Siklus", fontSize: 11, bold: true, margin: [0, 12, 0, 4], color: "#0F2942" },
          {
            table: {
              headerRows: 1,
              widths: ["*", 140],
              body: [
                [{ text: "Komponen", bold: true }, { text: "Nominal", bold: true, alignment: "right" }],
                ["Penjualan Telur (Grade A & B)", { text: fmtRp(analytics.profitAndLoss.totalEggSalesRevenue), alignment: "right" }],
                ["HPP Telur Terjual (5110)", { text: fmtRp(-analytics.profitAndLoss.totalEggCogs), alignment: "right" }],
                ["Beban Pembesaran Tanpa Telur (W13–W16)", { text: fmtRp(-analytics.profitAndLoss.growingPeriodCost), alignment: "right" }],
                [{ text: "Laba Kotor Telur", bold: true }, { text: fmtRp(analytics.profitAndLoss.grossEggProfit), bold: true, alignment: "right" }],
                ["Laba / (Rugi) Afkir Final W110", { text: fmtRp(analytics.profitAndLoss.finalAfkirGainLoss), alignment: "right" }],
                ["Laba / (Rugi) Afkir Parsial", { text: fmtRp(analytics.profitAndLoss.partialCullGainLoss), alignment: "right" }],
                ["Kerugian Mortalitas Abnormal / Wabah", { text: fmtRp(-analytics.profitAndLoss.mortalityWriteOffLoss), alignment: "right" }],
                [{ text: "LABA BERSIH 1 SIKLUS", bold: true }, { text: fmtRp(analytics.profitAndLoss.netCycleProfit), bold: true, alignment: "right" }],
              ],
            },
            fontSize: 9,
            layout: "lightHorizontalLines",
          },
        ]
      : [];

    const weeklyBody = [
      [
        { text: "Minggu", bold: true },
        { text: "Fase", bold: true },
        { text: "Pop.", bold: true },
        { text: "Mati", bold: true },
        { text: "HDP%", bold: true },
        { text: "Telur (Kg)", bold: true },
        { text: "FCR", bold: true },
        ...(analytics.profitAndLoss ? [{ text: "HPP/Kg", bold: true }] : []),
      ],
      ...analytics.weeklyRollup.slice(0, 40).map((w) => [
        `W${w.week}`,
        w.phase,
        w.endPopulation.toLocaleString("id-ID"),
        String(w.mortality),
        `${w.avgHdpPct.toFixed(1)}%`,
        w.eggWeightKg.toFixed(1),
        w.fcr.toFixed(2),
        ...(analytics.profitAndLoss ? [w.hppPerKg ? fmtRp(w.hppPerKg) : "-"] : []),
      ]),
    ];

    const buffer = await renderPdf({
      pageSize: "A4",
      pageOrientation: "portrait",
      pageMargins: [32, 36, 32, 36],
      content: [
        { text: lh.companyName, fontSize: 13, bold: true, color: "#01A481" },
        ...(lh.tagline ? [{ text: lh.tagline, fontSize: 8, color: "#64748B", margin: [0, 1, 0, 8] }] : []),
        { text: `LAPORAN ANALITIK & LABA RUGI 1 SIKLUS — ${analytics.batch.batchCode}`, fontSize: 12, bold: true, color: "#0F2942" },
        { text: `${analytics.batch.coopName} • Status: ${analytics.batch.status} • Dicetak ${todayWibIso()}`, fontSize: 9, color: "#475569", margin: [0, 2, 0, 10] },
        { text: "Ringkasan KPI Batch", fontSize: 11, bold: true, margin: [0, 2, 0, 4], color: "#0F2942" },
        { table: { headerRows: 1, widths: [140, 150, "*"], body: kpiBody }, fontSize: 9, layout: "lightHorizontalLines" },
        { text: "Rapor Performa per Fase Siklus", fontSize: 11, bold: true, margin: [0, 12, 0, 4], color: "#0F2942" },
        { table: { headerRows: 1, widths: ["*", 75, "*", 60], body: phaseBody }, fontSize: 9, layout: "lightHorizontalLines" },
        ...pnlContent,
        ...(analytics.weeklyRollup.length > 0
          ? [
              { text: `Rekap Performa Mingguan (${analytics.weeklyRollup.length} minggu tercatat)`, fontSize: 11, bold: true, margin: [0, 12, 0, 4], color: "#0F2942" },
              { table: { headerRows: 1, widths: analytics.profitAndLoss ? [40, "*", 48, 34, 44, 52, 36, 70] : [45, "*", 55, 40, 50, 60, 45], body: weeklyBody }, fontSize: 8, layout: "lightHorizontalLines" },
            ]
          : []),
      ],
    });

    return {
      buffer,
      fileName: `Laporan_1_Siklus_${analytics.batch.batchCode}.pdf`,
    };
  }
}
