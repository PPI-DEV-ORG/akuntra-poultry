import { describe, expect, it } from "vitest";
import {
  calcBatchAmortizationParams,
  calcCyclePhaseAndAgeWeeks,
  calcDailyAmortApplied,
  calcDailyFarmMetrics,
  calcDepletionRebalance,
  calcWarehouseSortingHpp,
  validatePoAndSjRules,
} from "./poultry.calc.js";

describe("poultry.calc — Rumus Baku W13-W110 & Addendum #6/#7", () => {
  it("Tahap 1: 5.000 pullet @ Rp 83.000, W25-W110 inklusif = 86 minggu / 602 hari = Rp 423.588,04/hari", () => {
    const p = calcBatchAmortizationParams({
      initPopulation: 5000,
      pulletUnitCost: 83_000,
      estSalvageBirds: 4571,
      estSalvagePrice: 35_000,
      weekPeakStart: 25,
      weekPeakEnd: 110,
    });

    expect(p.totalPulletCost).toBe(415_000_000);
    expect(p.estSalvageValue).toBe(160_000_000);
    expect(p.depreciableBase).toBe(255_000_000);
    expect(p.productiveWeeks).toBe(86);
    expect(p.productiveDays).toBe(602);
    expect(p.dailyAmortAmount).toBe(423_588.04);
  });

  it("UAT-01: W13-W24 amortisasi Rp 0; W25-W110 Rp 423.588,04/hr dan di-cap <= depreciableBase", () => {
    const w20Phase = calcCyclePhaseAndAgeWeeks({
      intakeDateIso: "2025-03-01",
      targetDateIso: "2025-04-19", // +49 hari = +7 minggu => W20
      weekIntake: 13,
      weekAdaptStart: 17,
      weekAdaptEnd: 24,
      weekPeakStart: 25,
      weekPeakEnd: 110,
    });
    expect(w20Phase.ageWeeks).toBe(20);
    expect(w20Phase.cyclePhase).toBe("ADAPTATION");
    expect(
      calcDailyAmortApplied({
        ageWeeks: 20,
        weekPeakStart: 25,
        weekPeakEnd: 110,
        dailyAmortAmount: 423_588.04,
        depreciableBase: 255_000_000,
        netAccumulatedAmort: 0,
      }),
    ).toBe(0);

    // W30 puncak
    expect(
      calcDailyAmortApplied({
        ageWeeks: 30,
        weekPeakStart: 25,
        weekPeakEnd: 110,
        dailyAmortAmount: 423_588.04,
        depreciableBase: 255_000_000,
        netAccumulatedAmort: 10_000_000,
      }),
    ).toBe(423_588.04);

    // Cap saat sisa tinggal Rp 100.000
    expect(
      calcDailyAmortApplied({
        ageWeeks: 110,
        weekPeakStart: 25,
        weekPeakEnd: 110,
        dailyAmortAmount: 423_588.04,
        depreciableBase: 255_000_000,
        netAccumulatedAmort: 254_900_000,
      }),
    ).toBe(100_000);
  });

  it("Tahap 2 & 3 (W30): 4.520 butir = 150 Tray + 20 Btr, 18.6 Ikat = 279 Kg, 61.73 gr/btr, FCR 2.01, HPP Rp 17.110/Kg", () => {
    const farm = calcDailyFarmMetrics({
      livePopulationStart: 4940,
      mortalityCount: 1,
      cullCount: 0,
      s1GoodEggs: 2850,
      s1BrokenEggs: 12,
      s1FeedKg: 280,
      s2GoodEggs: 1670,
      s2BrokenEggs: 8,
      s2FeedKg: 280,
    });
    expect(farm.totalGoodEggs).toBe(4520);
    expect(farm.totalTrays).toBe(150);
    expect(farm.remainderEggs).toBe(20);
    expect(farm.totalFeedKg).toBe(560);
    expect(farm.feedGramPerBird).toBeCloseTo(113.36, 2);
    expect(farm.hdpPct).toBeCloseTo(91.5, 1);
    expect(farm.feedOverAlert).toBe(false);
    expect(farm.feedUnderAlert).toBe(false);
    expect(farm.mortalityAlert).toBe(false);

    const hpp = calcWarehouseSortingHpp({
      gradeAIkat: 17.6,
      gradeBIkat: 1.0,
      kgPerIkat: 15,
      totalGoodEggs: farm.totalGoodEggs,
      totalFeedKg: farm.totalFeedKg,
      feedUnitCostKg: 7500,
      amortCostApplied: 423_588.04,
      ovkCostApplied: 150_000,
    });
    expect(hpp.gradeAKg).toBe(264);
    expect(hpp.gradeBKg).toBe(15);
    expect(hpp.totalWeightKg).toBe(279);
    expect(hpp.avgGramPerEgg).toBeCloseTo(61.73, 2);
    expect(hpp.dailyFcr).toBeCloseTo(2.01, 2);
    expect(hpp.feedCostTotal).toBe(4_200_000);
    expect(hpp.totalProdCost).toBe(4_773_588.04);
    expect(hpp.lockedHppPerKg).toBeCloseTo(17_109.63, 2);
    expect(hpp.lockedHppPerIkat).toBeCloseTo(256_644.52, 0);
    expect(hpp.lockedHppPerEgg).toBeCloseTo(1_056.1, 2);
  });

  it("Addendum #7 Alert: pakan > 130 gr, pakan < 95 gr, dan mortalitas > 5 ekor", () => {
    const high = calcDailyFarmMetrics({
      livePopulationStart: 1000,
      mortalityCount: 7,
      cullCount: 0,
      s1GoodEggs: 800,
      s1BrokenEggs: 0,
      s1FeedKg: 140,
      s2GoodEggs: 0,
      s2BrokenEggs: 0,
      s2FeedKg: 0,
    });
    expect(high.feedOverAlert).toBe(true);
    expect(high.mortalityAlert).toBe(true);

    const low = calcDailyFarmMetrics({
      livePopulationStart: 1000,
      mortalityCount: 1,
      cullCount: 0,
      s1GoodEggs: 800,
      s1BrokenEggs: 0,
      s1FeedKg: 80,
      s2GoodEggs: 0,
      s2BrokenEggs: 0,
      s2FeedKg: 0,
    });
    expect(low.feedUnderAlert).toBe(true);
  });

  it("UAT-02 & UAT-03: validasi PO tempo <= 7 hari, window SJ <= 10 hari, dan dueDate = sjDate + tempo", () => {
    // Tempo > 7 hari ditolak
    const badTerm = validatePoAndSjRules({
      poDateIso: "2025-07-01",
      pickupWindowDays: 10,
      paymentTermDays: 14,
      sjDateIso: "2025-07-05",
      qtyIkat: 10,
      remainingPoGradeIkat: 50,
      availableStockKg: 500,
    });
    expect(badTerm.valid).toBe(false);

    // SJ > PO + 10 hari ditolak
    const expired = validatePoAndSjRules({
      poDateIso: "2025-07-01",
      pickupWindowDays: 10,
      paymentTermDays: 7,
      sjDateIso: "2025-07-12",
      qtyIkat: 10,
      remainingPoGradeIkat: 50,
      availableStockKg: 500,
    });
    expect(expired.valid).toBe(false);

    // Valid: SJ 2025-07-10 + tempo 7 hari => dueDate 2025-07-17
    const ok = validatePoAndSjRules({
      poDateIso: "2025-07-01",
      pickupWindowDays: 10,
      paymentTermDays: 7,
      sjDateIso: "2025-07-10",
      qtyIkat: 10,
      kgPerIkat: 15,
      remainingPoGradeIkat: 50,
      availableStockKg: 500,
    });
    expect(ok.valid).toBe(true);
    if (ok.valid) {
      expect(ok.qtyKg).toBe(150);
      expect(ok.dueDateIso).toBe("2025-07-17");
    }
  });

  it("UAT-06 (Addendum #6): Deplesi 500 ekor dari 5.000 ekor menghapus 10% 1510/1511 & hitung ulang dailyAmort", () => {
    const dep = calcDepletionRebalance({
      totalPulletCost: 415_000_000,
      writtenOffAssetCost: 0,
      accumulatedAmort: 100_000_000,
      writtenOffAccumAmort: 0,
      estSalvageValue: 160_000_000,
      livePopulationBefore: 5000,
      affectedBirds: 500,
      remainingProductiveDays: 366,
      salePricePerBird: null,
    });
    expect(dep.ratio).toBe(0.1);
    expect(dep.grossAssetReduction).toBe(41_500_000);
    expect(dep.accumAmortReduction).toBe(10_000_000);
    expect(dep.bookValueWrittenOff).toBe(31_500_000);
    expect(dep.newEstSalvageValue).toBe(144_000_000);
    // Sisa netOriginal = 373.5jt, newSalvage = 144jt => newDepreciable = 229.5jt
    // Sisa netAccum = 90jt => remainingDepreciable = 139.5jt / 366 hr = 381.147,54/hr
    expect(dep.newDepreciableBase).toBe(229_500_000);
    expect(dep.newDailyAmort).toBe(381_147.54);
  });
});
