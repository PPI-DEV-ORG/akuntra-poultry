import { describe, expect, it } from "vitest";
import { canSeeProductSellPrice, stripAllPrices, stripPricesForModule } from "./price-privacy.js";

describe("price-privacy", () => {
  it("menghapus field harga proyek/SO/BOQ termasuk costPrice, sellingPrice, grandTotal, paidAmount", () => {
    const raw = {
      items: [
        {
          id: 1,
          name: "Kamera UNV",
          qty: 5,
          price: 1000000,
          costPrice: 700000,
          sellingPrice: 1200000,
          grandTotal: 6000000,
          paidAmount: 2000000,
          total: 6000000,
          product: { id: 10, sku: "CAM-1", purchasePrice: 700000, avgCost: 710000 },
        },
      ],
      total: 1,
      page: 1,
    };

    const stripped = stripAllPrices(raw) as any;
    // Total pagination dipertahankan
    expect(stripped.total).toBe(1);
    const item = stripped.items[0];
    expect(item.name).toBe("Kamera UNV");
    expect(item.qty).toBe(5);
    expect(item.price).toBeUndefined();
    expect(item.costPrice).toBeUndefined();
    expect(item.sellingPrice).toBeUndefined();
    expect(item.grandTotal).toBeUndefined();
    expect(item.paidAmount).toBeUndefined();
    expect(item.total).toBeUndefined();
    expect(item.product.purchasePrice).toBeUndefined();
    expect(item.product.avgCost).toBeUndefined();
  });

  it("role GUDANG tidak boleh melihat harga jual produk maupun harga po-client", () => {
    expect(canSeeProductSellPrice("GUDANG")).toBe(false);
    const po = stripPricesForModule({ id: 1, number: "SO-001", total: 5000000, amount: 5000000 }, "GUDANG", "po-client") as any;
    expect(po.number).toBe("SO-001");
    expect(po.total).toBeUndefined();
    expect(po.amount).toBeUndefined();
  });
});
