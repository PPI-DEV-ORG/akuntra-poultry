import type { CareChecklistItem } from "./types";

export const DEFAULT_CARE_CHECKLIST: CareChecklistItem[] = [
  { key: "clean_coop", label: "Bersihkan kandang & kotoran", done: false, time: "07:30", note: "" },
  { key: "check_water", label: "Cek saluran air minum & nipple", done: false, time: "08:00", note: "" },
  { key: "biosecurity", label: "Sanitasi & semprot biosekuriti", done: false, time: "09:00", note: "" },
  { key: "ventilation", label: "Cek suhu, kipas & ventilasi kandang", done: false, time: "14:00", note: "" },
];

export const POULTRY_COA_MAPPING_ITEMS: {
  key: string;
  label: string;
  defaultCode: string;
  group: "Persediaan & Aset Biologis" | "Pendapatan & WIP/HPP" | "Afkir & Mortalitas";
}[] = [
  { key: "POULTRY_FEED_INVENTORY", label: "Persediaan Pakan Jadi", defaultCode: "1141", group: "Persediaan & Aset Biologis" },
  { key: "POULTRY_OVK_INVENTORY", label: "Persediaan OVK & Vitamin", defaultCode: "1142", group: "Persediaan & Aset Biologis" },
  { key: "POULTRY_EGG_GRADE_A_INV", label: "Persediaan Telur — Grade A", defaultCode: "1143", group: "Persediaan & Aset Biologis" },
  { key: "POULTRY_EGG_GRADE_B_INV", label: "Persediaan Telur — Grade B", defaultCode: "1144", group: "Persediaan & Aset Biologis" },
  { key: "POULTRY_BIO_ASSET", label: "Aset Biologis — Ayam Petelur (Pullet)", defaultCode: "1510", group: "Persediaan & Aset Biologis" },
  { key: "POULTRY_BIO_ACCUM_AMORT", label: "Akumulasi Amortisasi Aset Biologis", defaultCode: "1511", group: "Persediaan & Aset Biologis" },
  { key: "POULTRY_EGG_REVENUE", label: "Penjualan Telur (Grade A & B)", defaultCode: "4101", group: "Pendapatan & WIP/HPP" },
  { key: "POULTRY_EGG_COGS", label: "HPP Telur Terjual", defaultCode: "5110", group: "Pendapatan & WIP/HPP" },
  { key: "POULTRY_WIP_FEED", label: "WIP Produksi — Pakan", defaultCode: "5201", group: "Pendapatan & WIP/HPP" },
  { key: "POULTRY_WIP_AMORT", label: "WIP Produksi — Amortisasi", defaultCode: "5202", group: "Pendapatan & WIP/HPP" },
  { key: "POULTRY_WIP_OVK", label: "WIP Produksi — OVK & Vitamin", defaultCode: "5203", group: "Pendapatan & WIP/HPP" },
  { key: "POULTRY_AFKIR_GAIN", label: "Laba Pelepasan Aset Biologis (Afkir)", defaultCode: "7101", group: "Afkir & Mortalitas" },
  { key: "POULTRY_AFKIR_LOSS", label: "Rugi Pelepasan Aset Biologis (Afkir)", defaultCode: "7203", group: "Afkir & Mortalitas" },
  { key: "POULTRY_MORTALITY_LOSS", label: "Kerugian Mortalitas Abnormal / Wabah", defaultCode: "7204", group: "Afkir & Mortalitas" },
];

export function todayWibIsoClient(): string {
  const wibMs = Date.now() + 7 * 60 * 60 * 1000;
  return new Date(wibMs).toISOString().slice(0, 10);
}

export function addDaysIsoClient(iso: string, days: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const t = new Date(`${iso}T00:00:00.000Z`).getTime();
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

export function previewBatchAmortization(input: {
  initPopulation: number;
  pulletUnitCost: number;
  estSalvageBirds: number;
  estSalvagePrice: number;
  weekPeakStart: number;
  weekPeakEnd: number;
}) {
  const totalPulletCost = Math.round(input.initPopulation * input.pulletUnitCost);
  const estSalvageValue = Math.round((input.estSalvageBirds * input.estSalvagePrice) / 100_000) * 100_000;
  const depreciableBase = Math.max(0, totalPulletCost - estSalvageValue);
  const productiveWeeks = Math.max(1, input.weekPeakEnd - input.weekPeakStart + 1);
  const productiveDays = productiveWeeks * 7;
  const dailyAmortAmount = Math.round((depreciableBase / productiveDays) * 100) / 100;
  return { totalPulletCost, estSalvageValue, depreciableBase, productiveWeeks, productiveDays, dailyAmortAmount };
}

export function formatPhaseLabel(phase?: string | null): string {
  switch (phase) {
    case "GROWING":
      return "Pembesaran (W13–W16)";
    case "ADAPTATION":
      return "Adaptasi (Amort Rp 0)";
    case "PEAK_PRODUCTIVE":
      return "Puncak / Produktif";
    case "POST_PEAK":
      return "Pasca Puncak";
    default:
      return phase || "-";
  }
}

export { formatThousands } from "@/lib/format";

export function num(v: string | number | undefined | null): number {
  const parsed = Number(String(v ?? "").replace(/,/g, ".").trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

export function numMoney(v: string | number | undefined | null): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const digits = String(v ?? "").replace(/\D/g, "");
  return digits ? Number(digits) : 0;
}

export interface PoultryUnitSettings {
  eggsPerTray: number;
  traysPerIkat: number;
  kgPerIkat: number;
  eggsPerIkat: number;
  kgPerTray: number;
}

export const EGGS_PER_TRAY = 30;
export const TRAYS_PER_IKAT = 8;
export const EGGS_PER_IKAT = EGGS_PER_TRAY * TRAYS_PER_IKAT; // 240 butir/ikat (15 Kg)

export const DEFAULT_POULTRY_UNIT_SETTINGS: PoultryUnitSettings = {
  eggsPerTray: EGGS_PER_TRAY,
  traysPerIkat: TRAYS_PER_IKAT,
  kgPerIkat: 15,
  eggsPerIkat: EGGS_PER_IKAT,
  kgPerTray: 15 / TRAYS_PER_IKAT,
};

export function normalizeUnitSettings(
  raw?: Partial<PoultryUnitSettings> | null,
): PoultryUnitSettings {
  const eggsPerTray = Math.max(1, Math.round(Number(raw?.eggsPerTray) || EGGS_PER_TRAY));
  const traysPerIkat = Math.max(1, Math.round(Number(raw?.traysPerIkat) || TRAYS_PER_IKAT));
  const kgPerIkat = Math.max(0.1, Number(raw?.kgPerIkat) || 15);
  return {
    eggsPerTray,
    traysPerIkat,
    kgPerIkat,
    eggsPerIkat: eggsPerTray * traysPerIkat,
    kgPerTray: kgPerIkat / traysPerIkat,
  };
}

export function formatEggStockUnits(
  qtyIkat: number,
  unitSettings?: Partial<PoultryUnitSettings> | null,
): { trays: number; butir: number } {
  const safe = Math.max(0, Number(qtyIkat) || 0);
  const cfg = normalizeUnitSettings(unitSettings);
  return {
    trays: Math.round(safe * cfg.traysPerIkat),
    butir: Math.round(safe * cfg.eggsPerIkat),
  };
}

function fmtEggDecimal(val: number, maxDecimals = 2): string {
  return new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  }).format(Math.max(0, Number(val) || 0));
}

export function formatEggIkatKg(qtyIkat: number, qtyKg?: number): string {
  const safeIkat = Math.max(0, Number(qtyIkat) || 0);
  const safeKg = Math.max(0, qtyKg !== undefined ? Number(qtyKg) || 0 : safeIkat * 15);
  return `${fmtEggDecimal(safeIkat, 2)} Ikat / ${fmtEggDecimal(safeKg, 1)} Kg`;
}

export function formatSessionLabel(sessionCode?: string | null): string {
  if (sessionCode === "S1") return "Pagi (10:00)";
  if (sessionCode === "S2") return "Sore (16:00)";
  return "Harian";
}
