import { describe, expect, it } from "vitest";
import { computePostReturnStatus, daysUntilDueWib, isOverdueWib, remainingQty } from "./lending.rules.js";

describe("lending.rules", () => {
  it("menghitung sisa barang belum kembali dengan benar", () => {
    expect(remainingQty({ qtyBorrowed: 5, qtyReturned: 2, qtyLostDamaged: 1 })).toBe(2);
    expect(remainingQty({ qtyBorrowed: 3, qtyReturned: 3, qtyLostDamaged: 0 })).toBe(0);
  });

  it("menghitung status setelah pengembalian parsial, penuh, terlambat, dan rusak/hilang", () => {
    expect(
      computePostReturnStatus(
        [{ qtyBorrowed: 4, qtyReturned: 2, qtyLostDamaged: 0 }],
        "2026-12-30",
        "2026-12-22",
      ),
    ).toBe("PARTIALLY_RETURNED");

    expect(
      computePostReturnStatus(
        [{ qtyBorrowed: 4, qtyReturned: 2, qtyLostDamaged: 0 }],
        "2026-12-20",
        "2026-12-22",
      ),
    ).toBe("OVERDUE");

    expect(
      computePostReturnStatus(
        [{ qtyBorrowed: 4, qtyReturned: 4, qtyLostDamaged: 0 }],
        "2026-12-20",
        "2026-12-22",
      ),
    ).toBe("RETURNED");

    expect(
      computePostReturnStatus(
        [
          { qtyBorrowed: 2, qtyReturned: 2, qtyLostDamaged: 0 },
          { qtyBorrowed: 1, qtyReturned: 0, qtyLostDamaged: 1 },
        ],
        "2026-12-30",
        "2026-12-22",
      ),
    ).toBe("LOST_DAMAGED");
  });

  it("mendeteksi keterlambatan & selisih hari jatuh tempo berdasarkan WIB", () => {
    expect(isOverdueWib("ON_LOAN", "2026-12-21", "2026-12-22")).toBe(true);
    expect(isOverdueWib("ON_LOAN", "2026-12-22", "2026-12-22")).toBe(false);
    expect(isOverdueWib("RETURNED", "2026-12-01", "2026-12-22")).toBe(false);
    expect(daysUntilDueWib("2026-12-25", "2026-12-22")).toBe(3);
    expect(daysUntilDueWib("2026-12-20", "2026-12-22")).toBe(-2);
  });
});
