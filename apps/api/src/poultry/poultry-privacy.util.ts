import { canSeeModulePrice } from "../common/utils/price-privacy.js";

/** Field finansial/HPP/amortisasi spesifik Poultry yang wajib di-strip untuk role tanpa hak "P" (mis. KANDANG). */
const POULTRY_PRICE_KEYS = new Set([
  "pulletUnitCost",
  "totalPulletCost",
  "estSalvagePrice",
  "estSalvageValue",
  "depreciableBase",
  "dailyAmortAmount",
  "accumulatedAmort",
  "writtenOffAssetCost",
  "writtenOffAccumAmort",
  "oldDailyAmortAmount",
  "newDailyAmortAmount",
  "oldDailyAmort",
  "newDailyAmort",
  "oldEstSalvageValue",
  "newEstSalvageValue",
  "grossAssetReduction",
  "accumAmortReduction",
  "bookValueWrittenOff",
  "salePricePerBird",
  "revenueAmount",
  "gainLossAmount",
  "feedUnitCostKg",
  "feedCostTotal",
  "amortCostApplied",
  "ovkCostApplied",
  "totalProdCost",
  "lockedHppPerKg",
  "lockedHppPerIkat",
  "lockedHppPerEgg",
  "unitCogsKg",
  "cogsAmount",
  "grossProfit",
  "movingAvgHppPerKg",
  "movingAvgCostPerKg",
  "unitHppPerKg",
  "unitCostPerKg",
  "unitPriceKg",
  "priceGradeAPerKg",
  "priceGradeBPerKg",
  "totalInvoiceAmount",
  "totalValue",
  "totalCost",
  "actualPricePerBird",
  "totalDisposalRevenue",
  "originalAssetCost",
  "totalAccumulatedAmort",
  "remainingBookValue",
]);

function stripPoultryDeep(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map(stripPoultryDeep);

  const rec = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    if (POULTRY_PRICE_KEYS.has(k)) continue;
    out[k] = stripPoultryDeep(v);
  }
  return out;
}

/** Hapus field harga/HPP/amortisasi Poultry jika role tidak memiliki hak "P" pada modul terkait. */
export function stripPoultryPrices<T>(
  data: T,
  role: string | undefined | null,
  moduleKey: string,
): T {
  if (canSeeModulePrice(role, moduleKey)) return data;
  return stripPoultryDeep(data) as T;
}
