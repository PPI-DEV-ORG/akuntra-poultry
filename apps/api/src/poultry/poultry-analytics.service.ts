import { Injectable, NotFoundException } from "@nestjs/common";
import ExcelJS from "exceljs";
import { PrismaService } from "../prisma/prisma.service.js";
import { round } from "../accounting/accounting.types.js";
import { canSeeModulePrice } from "../common/utils/price-privacy.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import {
  calcCyclePhaseAndAgeWeeks,
  round2,
  round4,
  todayWibIso,
  toIsoDate,
} from "./poultry.calc.js";

@Injectable()
export class PoultryAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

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

    const [eggBalances, feedBalances, deliveryAgg] = await Promise.all([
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
          totalInvoiceAmount: true,
          cogsAmount: true,
          grossProfit: true,
          qtyKg: true,
          arStatus: true,
        },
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

    const productiveLogs = batch.dailyLogs.filter((l) => l.totalGoodEggs > 0);
    const avgHdpPct =
      productiveLogs.length > 0
        ? round2(
            productiveLogs.reduce((s, l) => s + Number(l.hdpPct), 0) / productiveLogs.length,
          )
        : 0;
    const avgFeedGramPerBird =
      batch.dailyLogs.length > 0
        ? round2(
            batch.dailyLogs.reduce((s, l) => s + Number(l.feedGramPerBird), 0) /
              batch.dailyLogs.length,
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
    const recent14 = batch.dailyLogs.slice(-14).filter((l) => Number(l.totalFeedKg) > 0);
    const recentAvgDailyFeedKg =
      recent14.length > 0
        ? round4(recent14.reduce((s, l) => s + Number(l.totalFeedKg), 0) / recent14.length)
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
        daysLogged: number;
        endPopulation: number;
        mortality: number;
        goodEggs: number;
        brokenEggs: number;
        feedKg: number;
        eggWeightKg: number;
        hdpSum: number;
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
        daysLogged: 0,
        endPopulation: log.livePopulationEnd,
        mortality: 0,
        goodEggs: 0,
        brokenEggs: 0,
        feedKg: 0,
        eggWeightKg: 0,
        hdpSum: 0,
        feedCost: 0,
        amortCost: 0,
        ovkCost: 0,
        totalProdCost: 0,
      };
      cur.daysLogged += 1;
      cur.endPopulation = log.livePopulationEnd;
      cur.mortality += log.mortalityCount;
      cur.goodEggs += log.totalGoodEggs;
      cur.brokenEggs += log.totalBrokenEggs;
      cur.feedKg = round4(cur.feedKg + Number(log.totalFeedKg));
      cur.eggWeightKg = round4(cur.eggWeightKg + Number(sort?.totalWeightKg ?? 0));
      cur.hdpSum += Number(log.hdpPct);
      cur.feedCost = round2(cur.feedCost + Number(sort?.feedCostTotal ?? 0));
      cur.amortCost = round2(cur.amortCost + Number(sort?.amortCostApplied ?? 0));
      cur.ovkCost = round2(cur.ovkCost + Number(sort?.ovkCostApplied ?? log.ovkCost ?? 0));
      cur.totalProdCost = round2(cur.totalProdCost + Number(sort?.totalProdCost ?? 0));
      weekMap.set(log.ageWeeks, cur);
    }

    const weeklyRollup = Array.from(weekMap.values())
      .sort((a, b) => a.week - b.week)
      .map((w) => {
        const avgHdp = w.daysLogged > 0 ? round2(w.hdpSum / w.daysLogged) : 0;
        const fcr = w.eggWeightKg > 0 ? round4(w.feedKg / w.eggWeightKg) : 0;
        const gramPerEgg =
          w.goodEggs > 0 && w.eggWeightKg > 0 ? round2((w.eggWeightKg * 1000) / w.goodEggs) : 0;
        const hppPerKg = w.eggWeightKg > 0 ? round2(w.totalProdCost / w.eggWeightKg) : 0;
        return {
          week: w.week,
          phase: w.phase,
          daysLogged: w.daysLogged,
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

    const totalEggSalesRevenue = round(
      deliveryAgg.reduce((s, d) => s + Number(d.totalInvoiceAmount), 0),
    );
    const totalEggCogs = round(deliveryAgg.reduce((s, d) => s + Number(d.cogsAmount), 0));
    const arOutstanding = round(
      deliveryAgg
        .filter((d) => d.arStatus !== "PAID")
        .reduce((s, d) => s + Number(d.totalInvoiceAmount), 0),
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

  /** Export Excel 1 Siklus dengan rumus dinamis (SUM, AVERAGE) & format mata uang Rupiah (Rp). */
  async exportBatchExcel(batchId: number, user: RequestUser): Promise<{ buffer: Buffer; fileName: string }> {
    const analytics = await this.getBatchAnalytics(batchId, user);
    const batch = await this.prisma.main.lpBatch.findUniqueOrThrow({
      where: { id: batchId },
      include: {
        dailyLogs: { orderBy: { logDate: "asc" } },
        sortings: { orderBy: { sortingDate: "asc" } },
      },
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = "Akuntra ERP — Layer Poultry (PSAK 69)";
    wb.created = new Date();
    const rpFmt = '"Rp" #,##0';

    // Sheet 1: Ringkasan KPI
    const s1 = wb.addWorksheet("Ringkasan_KPI");
    s1.columns = [
      { header: "Parameter / KPI", key: "label", width: 34 },
      { header: "Nilai", key: "value", width: 24 },
      { header: "Keterangan", key: "note", width: 36 },
    ];
    s1.getRow(1).font = { bold: true };
    const kpiRows: Array<[string, string | number, string]> = [
      ["Kode Batch", analytics.batch.batchCode, analytics.batch.coopName],
      ["Strain Bibit", analytics.batch.strainType ?? "-", `Masuk W${analytics.batch.weekIntake} (${analytics.batch.intakeDate})`],
      ["Umur & Fase Saat Ini", `W${analytics.kpi.currentAgeWeeks} (${analytics.kpi.currentCyclePhase})`, `Puncak W${analytics.batch.weekPeakStart}–W${analytics.batch.weekPeakEnd} (${analytics.batch.productiveDays} hr)`],
      ["Populasi Awal / Hidup", `${analytics.batch.initPopulation} / ${analytics.batch.livePopulation} ekor`, `Survival Rate ${analytics.kpi.survivalRatePct}%`],
      ["Rata-Rata HDP (%)", analytics.kpi.avgHdpPct, "Standar Puncak: 90% – 94%"],
      ["Rata-Rata FCR", analytics.kpi.avgFcr, "Standar Ideal Layer: 2.00 – 2.15"],
      ["Rata-Rata Gram / Butir", analytics.kpi.avgGramPerEgg, "Standar Prima: > 60 gr"],
      ["Estimasi Hari Stok Pakan", analytics.kpi.daysOfFeedLeft ?? "-", `Stok saat ini ${analytics.kpi.totalFeedStockKg} Kg`],
    ];
    for (const [label, value, note] of kpiRows) {
      s1.addRow({ label, value, note });
    }

    // Sheet 2: Log Harian & Sortir HPP
    const s2 = wb.addWorksheet("Log_Harian_HPP");
    s2.columns = [
      { header: "Tanggal", key: "date", width: 13 },
      { header: "Minggu", key: "week", width: 9 },
      { header: "Fase", key: "phase", width: 16 },
      { header: "Pop. Akhir", key: "pop", width: 11 },
      { header: "Mati", key: "mort", width: 8 },
      { header: "Sakit", key: "sick", width: 8 },
      { header: "Telur Utuh (Btr)", key: "eggs", width: 15 },
      { header: "Pakan (Kg)", key: "feedKg", width: 12 },
      { header: "Telur Timbang (Kg)", key: "eggKg", width: 16 },
      { header: "FCR", key: "fcr", width: 9 },
      { header: "Biaya Pakan (Rp)", key: "feedCost", width: 18 },
      { header: "Amortisasi (Rp)", key: "amortCost", width: 18 },
      { header: "Biaya OVK (Rp)", key: "ovkCost", width: 16 },
      { header: "Total HPP Harian (Rp)", key: "totalCost", width: 20 },
      { header: "HPP / Kg (Rp)", key: "hppKg", width: 16 },
    ];
    s2.getRow(1).font = { bold: true };

    const sortByLog = new Map(batch.sortings.map((x) => [x.dailyLogId, x]));
    const canSeePrice = canSeeModulePrice(user.role, "poultryAnalytics");

    batch.dailyLogs.forEach((log, idx) => {
      const rowNum = idx + 2;
      const sort = sortByLog.get(log.id);
      const row = s2.addRow({
        date: toIsoDate(log.logDate),
        week: log.ageWeeks,
        phase: log.cyclePhase,
        pop: log.livePopulationEnd,
        mort: log.mortalityCount,
        sick: log.sickCount,
        eggs: log.totalGoodEggs,
        feedKg: Number(log.totalFeedKg),
        eggKg: Number(sort?.totalWeightKg ?? 0),
        fcr: { formula: `IF(I${rowNum}>0,H${rowNum}/I${rowNum},0)` },
        feedCost: canSeePrice ? Number(sort?.feedCostTotal ?? 0) : 0,
        amortCost: canSeePrice ? Number(sort?.amortCostApplied ?? 0) : 0,
        ovkCost: canSeePrice ? Number(sort?.ovkCostApplied ?? log.ovkCost ?? 0) : 0,
        totalCost: { formula: `SUM(K${rowNum}:M${rowNum})` },
        hppKg: { formula: `IF(I${rowNum}>0,N${rowNum}/I${rowNum},0)` },
      });
      for (const col of ["K", "L", "M", "N", "O"]) {
        row.getCell(col).numFmt = rpFmt;
      }
      row.getCell("J").numFmt = "0.00";
    });

    const lastDataRow = batch.dailyLogs.length + 1;
    if (lastDataRow >= 2) {
      const totalRow = s2.addRow({
        date: "TOTAL / RATA2",
        mort: { formula: `SUM(E2:E${lastDataRow})` },
        eggs: { formula: `SUM(G2:G${lastDataRow})` },
        feedKg: { formula: `SUM(H2:H${lastDataRow})` },
        eggKg: { formula: `SUM(I2:I${lastDataRow})` },
        fcr: { formula: `IF(I${lastDataRow + 1}>0,H${lastDataRow + 1}/I${lastDataRow + 1},0)` },
        feedCost: { formula: `SUM(K2:K${lastDataRow})` },
        amortCost: { formula: `SUM(L2:L${lastDataRow})` },
        ovkCost: { formula: `SUM(M2:M${lastDataRow})` },
        totalCost: { formula: `SUM(N2:N${lastDataRow})` },
        hppKg: { formula: `IF(I${lastDataRow + 1}>0,N${lastDataRow + 1}/I${lastDataRow + 1},0)` },
      });
      totalRow.font = { bold: true };
      for (const col of ["K", "L", "M", "N", "O"]) {
        totalRow.getCell(col).numFmt = rpFmt;
      }
    }

    // Sheet 3: Laba Rugi 1 Siklus
    if (analytics.profitAndLoss) {
      const pnl = analytics.profitAndLoss;
      const s3 = wb.addWorksheet("Laba_Rugi_1_Siklus");
      s3.columns = [
        { header: "Komponen Laba / Rugi 1 Siklus", key: "item", width: 42 },
        { header: "Nominal (Rp)", key: "amount", width: 22 },
      ];
      s3.getRow(1).font = { bold: true };
      s3.addRow({ item: "Penjualan Telur (Grade A & B)", amount: pnl.totalEggSalesRevenue }); // Row 2
      s3.addRow({ item: "HPP Telur Terjual (5110)", amount: -pnl.totalEggCogs }); // Row 3
      s3.addRow({ item: "Beban Pembesaran Tanpa Telur (W13-W16)", amount: -pnl.growingPeriodCost }); // Row 4
      const rGross = s3.addRow({ item: "Laba Kotor Telur", amount: { formula: "SUM(B2:B4)" } }); // Row 5
      rGross.font = { bold: true };
      s3.addRow({ item: "Laba / (Rugi) Afkir Final W110", amount: pnl.finalAfkirGainLoss }); // Row 6
      s3.addRow({ item: "Laba / (Rugi) Afkir Parsial (EVT-06)", amount: pnl.partialCullGainLoss }); // Row 7
      s3.addRow({ item: "Kerugian Mortalitas Abnormal / Wabah (7204)", amount: -pnl.mortalityWriteOffLoss }); // Row 8
      const rNet = s3.addRow({ item: "LABA BERSIH 1 SIKLUS", amount: { formula: "B5+SUM(B6:B8)" } }); // Row 9
      rNet.font = { bold: true };
      for (let r = 2; r <= 9; r++) {
        s3.getRow(r).getCell("B").numFmt = rpFmt;
      }
    }

    const arrayBuf = await wb.xlsx.writeBuffer();
    const buffer = Buffer.from(arrayBuf);
    return {
      buffer,
      fileName: `Laporan_1_Siklus_${analytics.batch.batchCode}.xlsx`,
    };
  }
}
