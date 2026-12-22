import type { LendingStatus } from "../generated/prisma/client.js";
import { toWibDateIso } from "../common/utils/wib.js";

export interface LendingItemProgress {
  qtyBorrowed: number;
  qtyReturned: number;
  qtyLostDamaged: number;
}

/** Hitung sisa barang yang belum kembali pada 1 baris item. */
export function remainingQty(item: LendingItemProgress): number {
  return Math.max(0, item.qtyBorrowed - item.qtyReturned - item.qtyLostDamaged);
}

/** Hitung status transaksi setelah pencatatan pengembalian penuh/parsial. */
export function computePostReturnStatus(
  items: LendingItemProgress[],
  dueDateIso: string,
  todayWibIso: string = toWibDateIso(),
): LendingStatus {
  const totalBorrowed = items.reduce((s, i) => s + i.qtyBorrowed, 0);
  const totalReturned = items.reduce((s, i) => s + i.qtyReturned, 0);
  const totalLostDamaged = items.reduce((s, i) => s + i.qtyLostDamaged, 0);
  const totalResolved = totalReturned + totalLostDamaged;

  if (totalResolved < totalBorrowed) {
    return dueDateIso < todayWibIso ? "OVERDUE" : "PARTIALLY_RETURNED";
  }

  // Semua barang telah dipertanggungjawabkan
  if (totalLostDamaged > 0 && totalReturned === 0) {
    return "LOST_DAMAGED";
  }
  if (totalLostDamaged > 0) {
    return "LOST_DAMAGED";
  }
  return "RETURNED";
}

/** Cek apakah transaksi aktif sudah melewati tanggal jatuh tempo (WIB). */
export function isOverdueWib(
  status: LendingStatus,
  dueDate: Date | string,
  todayWibIso: string = toWibDateIso(),
): boolean {
  if (status !== "ON_LOAN" && status !== "PARTIALLY_RETURNED") return false;
  const dueIso = typeof dueDate === "string" ? dueDate.slice(0, 10) : toWibDateIso(dueDate);
  return dueIso < todayWibIso;
}

/** Hitung selisih hari menuju jatuh tempo (positif = sisa hari, 0 = hari ini, negatif = terlambat). */
export function daysUntilDueWib(
  dueDate: Date | string,
  todayWibIso: string = toWibDateIso(),
): number {
  const dueIso = typeof dueDate === "string" ? dueDate.slice(0, 10) : toWibDateIso(dueDate);
  const d1 = new Date(`${todayWibIso}T00:00:00.000Z`).getTime();
  const d2 = new Date(`${dueIso}T00:00:00.000Z`).getTime();
  return Math.round((d2 - d1) / 86_400_000);
}
