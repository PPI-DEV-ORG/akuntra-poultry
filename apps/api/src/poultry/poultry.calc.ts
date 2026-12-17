import { round } from "../accounting/accounting.types.js";
import { toWibDateIso } from "../common/utils/wib.js";

const MS_PER_DAY = 86_400_000;

export type CyclePhase = "GROWING" | "ADAPTATION" | "PEAK_PRODUCTIVE" | "POST_PEAK";

export interface PoultryUnitSettings {
  eggsPerTray: number;
  traysPerIkat: number;
  kgPerIkat: number;
  eggsPerIkat: number;
  kgPerTray: number;
}

export const DEFAULT_POULTRY_UNIT_SETTINGS: PoultryUnitSettings = {
  eggsPerTray: 30,
  traysPerIkat: 8,
  kgPerIkat: 15,
  eggsPerIkat: 240,
  kgPerTray: 1.875,
};

export function normalizePoultryUnitSettings(raw?: Partial<PoultryUnitSettings> | null): PoultryUnitSettings {
  const eggsPerTray = Math.max(1, Math.round(Number(raw?.eggsPerTray) || 30));
  const traysPerIkat = Math.max(1, Math.round(Number(raw?.traysPerIkat) || 8));
  const kgPerIkat = Math.max(0.1, round4(Number(raw?.kgPerIkat) || 15));
  return {
    eggsPerTray,
    traysPerIkat,
    kgPerIkat,
    eggsPerIkat: eggsPerTray * traysPerIkat,
    kgPerTray: round4(kgPerIkat / traysPerIkat),
  };
}

export function round2(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round4(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 10_000) / 10_000;
}

/**
 * Parse tanggal bisnis YYYY-MM-DD ke UTC midnight untuk kolom Prisma @db.Date
 * agar tidak bergeser 1 hari oleh timezone server.
 */
export function parseBusinessDate(iso: string | Date): Date {
  if (iso instanceof Date) {
    const s = toIsoDate(iso);
    return new Date(`${s}T00:00:00.000Z`);
  }
  const clean = String(iso).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    throw new Error(`Format tanggal tidak valid: "${iso}". Gunakan format YYYY-MM-DD.`);
  }
  return new Date(`${clean}T00:00:00.000Z`);
}

export function toIsoDate(d: Date | string): string {
  if (typeof d === "string") return d.trim().slice(0, 10);
  return d.toISOString().slice(0, 10);
}

export function todayWibIso(): string {
  return toWibDateIso(new Date());
}

/** Selisih hari kalender (endIso - startIso), kebal timezone/DST. */
export function diffCalendarDays(startIso: string, endIso: string): number {
  const a = parseBusinessDate(startIso).getTime();
  const b = parseBusinessDate(endIso).getTime();
  return Math.round((b - a) / MS_PER_DAY);
}

/** Tambah N hari kalender pada ISO date YYYY-MM-DD. */
export function addCalendarDaysIso(iso: string, days: number): string {
  const base = parseBusinessDate(iso).getTime();
  return new Date(base + days * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Tahap 1: Parameter Batch & Amortisasi Aset Biologis (PSAK 69).
 * Menggunakan rumus inklusif: productiveWeeks = (weekPeakEnd - weekPeakStart + 1), productiveDays = productiveWeeks * 7.
 * Contoh W25-W110 => 86 minggu = 602 hari => Rp 255.000.000 / 602 = Rp 423.588,04/hari.
 */
export function calcBatchAmortizationParams(input: {
  initPopulation: number;
  pulletUnitCost: number;
  estSalvageBirds: number;
  estSalvagePrice: number;
  estSalvageValueOverride?: number | null;
  weekPeakStart: number;
  weekPeakEnd: number;
}) {
  const totalPulletCost = round(input.initPopulation * input.pulletUnitCost);
  const rawSalvage = input.estSalvageBirds * input.estSalvagePrice;
  // Default pembulatan ke ratusan ribu terdekat (sesuai Excel ROUND(..., -5): 4.571 * 35.000 -> Rp 160.000.000)
  const estSalvageValue =
    input.estSalvageValueOverride != null
      ? round(input.estSalvageValueOverride)
      : round(Math.round(rawSalvage / 100_000) * 100_000);
  const depreciableBase = Math.max(0, round(totalPulletCost - estSalvageValue));
  const productiveWeeks = Math.max(1, input.weekPeakEnd - input.weekPeakStart + 1);
  const productiveDays = productiveWeeks * 7;
  const dailyAmortAmount = round2(depreciableBase / productiveDays);

  return {
    totalPulletCost,
    estSalvageValue,
    depreciableBase,
    productiveWeeks,
    productiveDays,
    dailyAmortAmount,
  };
}

/** Hitung umur minggu (W) & fase siklus berdasarkan intakeDate & targetDate. */
export function calcCyclePhaseAndAgeWeeks(input: {
  intakeDateIso: string;
  targetDateIso: string;
  weekIntake: number;
  weekAdaptStart: number;
  weekAdaptEnd: number;
  weekPeakStart: number;
  weekPeakEnd: number;
}): { ageDaysFromIntake: number; ageWeeks: number; cyclePhase: CyclePhase } {
  const ageDaysFromIntake = Math.max(0, diffCalendarDays(input.intakeDateIso, input.targetDateIso));
  const ageWeeks = input.weekIntake + Math.floor(ageDaysFromIntake / 7);

  let cyclePhase: CyclePhase;
  if (ageWeeks < input.weekAdaptStart) {
    cyclePhase = "GROWING";
  } else if (ageWeeks <= input.weekAdaptEnd) {
    cyclePhase = "ADAPTATION";
  } else if (ageWeeks <= input.weekPeakEnd) {
    cyclePhase = "PEAK_PRODUCTIVE";
  } else {
    cyclePhase = "POST_PEAK";
  }

  return { ageDaysFromIntake, ageWeeks, cyclePhase };
}

/**
 * Hitung amortisasi harian yang diterapkan:
 * - W13-W24 (di luar weekPeakStart..weekPeakEnd): Rp 0.
 * - W25-W110: MIN(dailyAmortAmount, sisa dasar penyusutan bersih) agar nilai buku tidak pernah di bawah nilai sisa afkir.
 */
export function calcDailyAmortApplied(input: {
  ageWeeks: number;
  weekPeakStart: number;
  weekPeakEnd: number;
  dailyAmortAmount: number;
  depreciableBase: number;
  netAccumulatedAmort: number;
}): number {
  if (input.ageWeeks < input.weekPeakStart || input.ageWeeks > input.weekPeakEnd) {
    return 0;
  }
  const remaining = Math.max(0, round2(input.depreciableBase - input.netAccumulatedAmort));
  return round2(Math.min(Math.max(0, input.dailyAmortAmount), remaining));
}

/** Hitung sisa hari produktif dari tanggal tertentu hingga akhir weekPeakEnd (inklusif). */
export function calcRemainingProductiveDays(input: {
  intakeDateIso: string;
  asOfDateIso: string;
  weekIntake: number;
  weekPeakStart: number;
  weekPeakEnd: number;
}): number {
  const peakStartDayOffset = Math.max(0, (input.weekPeakStart - input.weekIntake) * 7);
  const peakEndDayOffset = Math.max(0, (input.weekPeakEnd - input.weekIntake + 1) * 7 - 1);
  const currentOffset = Math.max(0, diffCalendarDays(input.intakeDateIso, input.asOfDateIso));

  if (currentOffset <= peakStartDayOffset) {
    return Math.max(1, (input.weekPeakEnd - input.weekPeakStart + 1) * 7);
  }
  if (currentOffset > peakEndDayOffset) {
    return 1;
  }
  return Math.max(1, peakEndDayOffset - currentOffset + 1);
}

/**
 * Addendum #6: Hitung pengurangan proporsional & rekalkulasi amortisasi harian
 * saat terjadi Wabah (ABNORMAL_MORTALITY) atau Afkir Parsial (PARTIAL_CULL_SALE).
 */
export function calcDepletionRebalance(input: {
  totalPulletCost: number;
  writtenOffAssetCost: number;
  accumulatedAmort: number;
  writtenOffAccumAmort: number;
  estSalvageValue: number;
  livePopulationBefore: number;
  affectedBirds: number;
  remainingProductiveDays: number;
  salePricePerBird?: number | null;
}) {
  const netOriginalCost = Math.max(0, round2(input.totalPulletCost - input.writtenOffAssetCost));
  const netAccumAmort = Math.max(0, round2(input.accumulatedAmort - input.writtenOffAccumAmort));
  const ratio =
    input.livePopulationBefore > 0
      ? Math.min(1, Math.max(0, input.affectedBirds / input.livePopulationBefore))
      : 0;

  const grossAssetReduction = round(netOriginalCost * ratio);
  const accumAmortReduction = round(netAccumAmort * ratio);
  const bookValueWrittenOff = round(grossAssetReduction - accumAmortReduction);

  const newNetOriginalCost = Math.max(0, round(netOriginalCost - grossAssetReduction));
  const newNetAccumAmort = Math.max(0, round(netAccumAmort - accumAmortReduction));
  const newEstSalvageValue = Math.max(0, round(input.estSalvageValue * (1 - ratio)));
  const newDepreciableBase = Math.max(0, round(newNetOriginalCost - newEstSalvageValue));
  const remainingDepreciable = Math.max(0, round2(newDepreciableBase - newNetAccumAmort));
  const newDailyAmort =
    input.remainingProductiveDays > 0 && input.livePopulationBefore > input.affectedBirds
      ? round2(remainingDepreciable / input.remainingProductiveDays)
      : 0;

  const revenueAmount =
    input.salePricePerBird != null ? round(input.affectedBirds * input.salePricePerBird) : 0;
  const gainLossAmount =
    input.salePricePerBird != null
      ? round(revenueAmount - bookValueWrittenOff)
      : round(-bookValueWrittenOff);

  return {
    ratio: round4(ratio),
    netOriginalCost,
    netAccumAmort,
    grossAssetReduction,
    accumAmortReduction,
    bookValueWrittenOff,
    newEstSalvageValue,
    newDepreciableBase,
    newDailyAmort,
    revenueAmount,
    gainLossAmount,
  };
}

/**
 * Tahap 2: Metrik Panen Kandang Harian (2x/hari: Sesi 10:00 & 16:00).
 * Konversi Tray (30 butir/tray), HDP%, gram pakan/ekor, dan flag alert.
 */
export function calcDailyFarmMetrics(input: {
  livePopulationStart: number;
  mortalityCount: number;
  cullCount: number;
  s1GoodEggs: number;
  s1BrokenEggs: number;
  s1FeedKg: number;
  s2GoodEggs: number;
  s2BrokenEggs: number;
  s2FeedKg: number;
  eggsPerTray?: number;
}) {
  const livePopulationEnd = Math.max(
    0,
    input.livePopulationStart - input.mortalityCount - input.cullCount,
  );
  const totalGoodEggs = input.s1GoodEggs + input.s2GoodEggs;
  const totalBrokenEggs = input.s1BrokenEggs + input.s2BrokenEggs;
  const perTray = Math.max(1, Math.round(input.eggsPerTray ?? 30));
  const totalTrays = Math.floor(totalGoodEggs / perTray);
  const remainderEggs = totalGoodEggs % perTray;
  const totalFeedKg = round4(input.s1FeedKg + input.s2FeedKg);
  const feedGramPerBird =
    input.livePopulationStart > 0
      ? round4((totalFeedKg * 1000) / input.livePopulationStart)
      : 0;
  const hdpPct =
    input.livePopulationStart > 0
      ? round4((totalGoodEggs / input.livePopulationStart) * 100)
      : 0;

  return {
    livePopulationEnd,
    totalGoodEggs,
    totalBrokenEggs,
    totalTrays,
    remainderEggs,
    totalFeedKg,
    feedGramPerBird,
    hdpPct,
    feedOverAlert: feedGramPerBird > 130,
    feedUnderAlert: feedGramPerBird > 0 && feedGramPerBird < 95,
    mortalityAlert: input.mortalityCount > 5,
  };
}

/**
 * Tahap 3: Timbang Gudang Sortir (1 Ikat = 15 Kg) & Kunci HPP Harian.
 */
export function calcWarehouseSortingHpp(input: {
  gradeAIkat: number;
  gradeBIkat: number;
  kgPerIkat?: number;
  totalGoodEggs: number;
  totalFeedKg: number;
  feedUnitCostKg: number;
  feedCostTotalOverride?: number | null;
  amortCostApplied: number;
  ovkCostApplied: number;
}) {
  const kgPerIkat = input.kgPerIkat && input.kgPerIkat > 0 ? input.kgPerIkat : 15;
  const gradeAKg = round4(input.gradeAIkat * kgPerIkat);
  const gradeBKg = round4(input.gradeBIkat * kgPerIkat);
  const totalWeightKg = round4(gradeAKg + gradeBKg);

  const avgGramPerEgg =
    input.totalGoodEggs > 0 && totalWeightKg > 0
      ? round4((totalWeightKg * 1000) / input.totalGoodEggs)
      : 0;
  const dailyFcr = totalWeightKg > 0 ? round4(input.totalFeedKg / totalWeightKg) : 0;

  const feedCostTotal =
    input.feedCostTotalOverride != null
      ? round2(input.feedCostTotalOverride)
      : round2(input.totalFeedKg * input.feedUnitCostKg);
  const amortCostApplied = round2(input.amortCostApplied);
  const ovkCostApplied = round2(input.ovkCostApplied);
  const totalProdCost = round2(feedCostTotal + amortCostApplied + ovkCostApplied);

  const lockedHppPerKg = totalWeightKg > 0 ? round4(totalProdCost / totalWeightKg) : 0;
  const lockedHppPerIkat = totalWeightKg > 0 ? round2(lockedHppPerKg * kgPerIkat) : 0;
  const lockedHppPerEgg =
    input.totalGoodEggs > 0 ? round4(totalProdCost / input.totalGoodEggs) : 0;

  return {
    kgPerIkat,
    gradeAKg,
    gradeBKg,
    totalWeightKg,
    avgGramPerEgg,
    dailyFcr,
    feedCostTotal,
    amortCostApplied,
    ovkCostApplied,
    totalProdCost,
    lockedHppPerKg,
    lockedHppPerIkat,
    lockedHppPerEgg,
  };
}

/** Hitung Moving Average Cost saat stok masuk (Telur maupun Pakan/OVK). */
export function calcMovingAvgInbound(input: {
  currentQtyKg: number;
  currentTotalValue: number;
  inboundQtyKg: number;
  inboundTotalValue: number;
}) {
  const newQtyKg = round4(input.currentQtyKg + input.inboundQtyKg);
  const newTotalValue = round2(input.currentTotalValue + input.inboundTotalValue);
  const newAvgCostPerKg = newQtyKg > 0 ? round4(newTotalValue / newQtyKg) : 0;
  return { newQtyKg, newTotalValue, newAvgCostPerKg };
}

/**
 * Tahap 4: Validasi PO Nota Induk & Surat Jalan Parsial B2B.
 * - Tempo PO wajib 0..7 hari
 * - SJ wajib dalam window poDate <= sjDate <= poDate + pickupWindowDays (default 10 hari)
 * - Jatuh tempo piutang = sjDate + paymentTermDays
 */
export function validatePoAndSjRules(input: {
  poDateIso: string;
  pickupWindowDays: number;
  paymentTermDays: number;
  sjDateIso: string;
  qtyIkat: number;
  kgPerIkat?: number;
  remainingPoGradeIkat: number;
  availableStockKg: number;
}):
  | { valid: true; maxPickupDateIso: string; dueDateIso: string; qtyKg: number }
  | { valid: false; message: string } {
  if (input.paymentTermDays < 0 || input.paymentTermDays > 7) {
    return {
      valid: false,
      message: "Tempo pembayaran PO tidak boleh melebihi 7 hari (0 s/d 7 hari).",
    };
  }
  const maxPickupDateIso = addCalendarDaysIso(input.poDateIso, input.pickupWindowDays);
  if (diffCalendarDays(input.poDateIso, input.sjDateIso) < 0) {
    return {
      valid: false,
      message: `Tanggal Surat Jalan (${input.sjDateIso}) tidak boleh sebelum tanggal PO (${input.poDateIso}).`,
    };
  }
  if (diffCalendarDays(maxPickupDateIso, input.sjDateIso) > 0) {
    return {
      valid: false,
      message: `Masa pengambilan PO sudah kedaluwarsa (maks. ${maxPickupDateIso}, ${input.pickupWindowDays} hari dari PO). Silakan buka Nota Induk PO baru.`,
    };
  }
  if (input.qtyIkat <= 0) {
    return { valid: false, message: "Jumlah ikat pengiriman harus lebih dari 0." };
  }
  if (input.qtyIkat > input.remainingPoGradeIkat + 0.0001) {
    return {
      valid: false,
      message: `Jumlah pengiriman (${input.qtyIkat} Ikat) melebihi sisa kuota PO (${round4(input.remainingPoGradeIkat)} Ikat).`,
    };
  }
  const kgPerIkat = input.kgPerIkat && input.kgPerIkat > 0 ? input.kgPerIkat : 15;
  const qtyKg = round4(input.qtyIkat * kgPerIkat);
  if (qtyKg > input.availableStockKg + 0.0001) {
    return {
      valid: false,
      message: `Stok telur di gudang tidak mencukupi (tersedia ${round4(input.availableStockKg)} Kg, dibutuhkan ${qtyKg} Kg).`,
    };
  }

  const dueDateIso = addCalendarDaysIso(input.sjDateIso, input.paymentTermDays);
  return { valid: true, maxPickupDateIso, dueDateIso, qtyKg };
}
