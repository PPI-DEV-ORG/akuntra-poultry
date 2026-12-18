import type { Row } from "@/constants/modules";
import {
  getInitialPpnMode,
  sumItemDiscounts,
  sumItemGross,
} from "@/modules/quotation/lib";

function getWibNow(): Date {
  // Geser ke WIB (UTC+7) lalu baca komponen UTC agar konsisten di semua zona waktu perangkat
  return new Date(Date.now() + 7 * 60 * 60 * 1000);
}

function getYearMonth(dateIso?: string): { year: number; month: string } {
  if (dateIso && /^\d{4}-\d{2}/.test(dateIso.trim())) {
    const [y, m] = dateIso.trim().slice(0, 7).split("-");
    const year = Number(y);
    const monthNum = Number(m);
    if (year >= 2000 && monthNum >= 1 && monthNum <= 12) {
      return { year, month: String(monthNum).padStart(2, "0") };
    }
  }
  const wib = getWibNow();
  return {
    year: wib.getUTCFullYear(),
    month: String(wib.getUTCMonth() + 1).padStart(2, "0"),
  };
}

export function getTodayIso(): string {
  return getWibNow().toISOString().slice(0, 10);
}

export function getDefaultDueDateIso(): string {
  const d = getWibNow();
  d.setUTCDate(d.getUTCDate() + 30);
  return d.toISOString().slice(0, 10);
}

export function generateInvoiceNumber(
  isLanjut: boolean,
  currentScheme: "sekaligus" | "dp" | "termin",
  existingInvoices: Row[],
  totalInvoiceCount: number,
  allInvoices?: Row[],
  dateIso?: string,
): string {
  const { year, month } = getYearMonth(dateIso);

  let maxSeq = 0;
  const prefix = `INV/${year}/${month}/`;
  for (const inv of allInvoices || []) {
    const num = String(inv.nomor || inv.number || "");
    if (num.startsWith(prefix)) {
      const parts = num.slice(prefix.length).split("/");
      const seq = parseInt(parts[0] ?? "", 10);
      if (!isNaN(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }
  const count = maxSeq > 0 ? maxSeq + 1 : allInvoices ? 1 : totalInvoiceCount + 1;
  const baseSeq = String(count).padStart(3, "0");

  if (isLanjut) {
    const nextTermNum = existingInvoices.length + 1;
    // Selalu gunakan tahun & bulan berjalan (bukan menyalin bulan invoice DP/Termin lama)
    return `INV/${year}/${month}/${baseSeq}/${nextTermNum}`;
  }

  if (currentScheme === "dp" || currentScheme === "termin") {
    return `INV/${year}/${month}/${baseSeq}/1`;
  }
  return `INV/${year}/${month}/${baseSeq}`;
}

export function generateInvoiceInNumber(
  scheme: "sekaligus" | "dp" | "termin",
  existingInvoices: Row[],
  totalInvoiceInCount: number,
  allInvoiceIn?: Row[],
  continuationType?: "termin" | "pelunasan",
  dateIso?: string,
): string {
  const { year, month } = getYearMonth(dateIso);
  const prefix = `INV-IN/${year}/${month}/`;

  let maxSeq = 0;
  for (const inv of allInvoiceIn || []) {
    const num = String(inv.nomor || inv.number || "");
    if (num.startsWith(prefix)) {
      const parts = num.slice(prefix.length).split(/[/_-]/);
      const seq = parseInt(parts[0] ?? "", 10);
      if (!isNaN(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }
  const count = maxSeq > 0 ? maxSeq + 1 : allInvoiceIn ? 1 : totalInvoiceInCount + 1;
  const baseSeq = String(count).padStart(3, "0");

  if (existingInvoices.length > 0) {
    const nextTermNum = existingInvoices.length + 1;
    const base = `INV-IN/${year}/${month}/${baseSeq}`;
    if (continuationType === "pelunasan") {
      return `${base}/PELUNASAN`;
    }
    return `${base}/${nextTermNum}`;
  }

  if (scheme === "dp") {
    return `INV-IN/${year}/${month}/${baseSeq}/DP`;
  }
  if (scheme === "termin") {
    return `INV-IN/${year}/${month}/${baseSeq}/1`;
  }
  return `INV-IN/${year}/${month}/${baseSeq}`;
}

export type InvoiceSourceType =
  "direct_sale" | "direct_purchase" | "po" | "quotation" | "lead" | "customer";

/**
 * Diskon yang masih "tersisa" di Sales Order: selisih total harga item SO dengan nilai SO sebelum pajak.
 * SO baru menyimpan harga item yang sudah net -> 0. SO lama yang menyimpan harga kotor -> nilai diskonnya.
 */
export function soImpliedDiscount(po: Row | null | undefined): number {
  if (!po) return 0;
  const explicitDisc = Number(po.discount || po.disc || 0);
  if (!Array.isArray(po.items) || po.items.length === 0) return explicitDisc;
  const gross = sumItemGross(po.items);
  const itemDisc = sumItemDiscounts(po.items);
  const base =
    getInitialPpnMode(po) === "include"
      ? Number(po.total || po.nilai || 0)
      : Number(po.nilai || 0);
  const diff = base > 0 && gross - base > 2 ? Math.round(gross - base) : 0;
  return Math.max(explicitDisc, itemDisc, diff);
}
