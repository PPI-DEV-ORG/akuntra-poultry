import { can } from "../../rbac/permissions.js";

/**
 * Utilitas pembatasan visibilitas harga barang/nilai transaksi berbasis RBAC aksi "P" (Lihat harga & laba).
 * Berlaku untuk semua peran bawaan maupun custom role (tanpa hardcode nama peran).
 */

const PRICE_KEYS = new Set([
  "price",
  "sellPrice",
  "sellingPrice",
  "purchasePrice",
  "costPrice",
  "avgCost",
  "unitPrice",
  "unitCost",
  "totalCost",
  "harga",
  "hargaBeli",
  "hargaJual",
  "subtotal",
  "dpp",
  "ppn",
  "ppnAmount",
  "pph",
  "pphAmount",
  "discount",
  "discountAmount",
  "amount",
  "nilai",
  "grandTotal",
  "totalAfterDisc",
  "paidAmount",
]);

/** True bila peran punya izin "P" (Lihat harga & laba) pada modul terkait. */
export function canSeeModulePrice(role: string | undefined | null, moduleKey: string): boolean {
  if (!role) return false;
  return can(role, moduleKey, "P");
}

/**
 * Untuk katalog produk: peran penjualan/tagihan (punya akses quotations/invoices)
 * boleh melihat harga jual meski tidak punya izin HPP/modal (products:P).
 * Peran tanpa products:P maupun quotations/invoices (mis. Gudang & custom role gudang) tidak melihat harga sama sekali.
 */
export function canSeeProductSellPrice(role: string | undefined | null): boolean {
  if (!role) return false;
  return can(role, "products", "P") || can(role, "quotations", "L") || can(role, "invoices", "L");
}

function isPaginationEnvelope(obj: Record<string, unknown>): boolean {
  return Array.isArray(obj.items) && typeof obj.total === "number" && typeof obj.page === "number";
}

function stripDeep(value: unknown): unknown {
  if (value === null || value === undefined || typeof value !== "object") return value;
  if (value instanceof Date) return value;
  if (Array.isArray(value)) return value.map(stripDeep);

  const rec = value as Record<string, unknown>;
  const keepPaginationTotal = isPaginationEnvelope(rec);
  const out: Record<string, unknown> = {};

  for (const [k, v] of Object.entries(rec)) {
    if (PRICE_KEYS.has(k)) continue;
    if (k === "total" && !keepPaginationTotal) continue;
    out[k] = stripDeep(v);
  }
  return out;
}

/** Hapus seluruh field harga secara rekursif (mempertahankan total pagination). */
export function stripAllPrices<T>(data: T): T {
  return stripDeep(data) as T;
}

/** Hapus seluruh field harga dari response bila peran tidak memiliki izin "P" pada modul terkait. */
export function stripPricesForModule<T>(data: T, role: string | undefined | null, moduleKey: string): T {
  if (canSeeModulePrice(role, moduleKey)) return data;
  return stripDeep(data) as T;
}
