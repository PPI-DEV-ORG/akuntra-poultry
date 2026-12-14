import { describe, expect, it, vi } from "vitest";
import { SerialsService } from "./serials.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";

function makeMocks(productOverride: Record<string, unknown> = {}) {
  let serialSeq = 100;
  let moveSeq = 500;

  const tx = {
    product: {
      update: vi.fn().mockResolvedValue({}),
    },
    serialUnit: {
      create: vi.fn().mockImplementation(({ data }) =>
        Promise.resolve({ id: ++serialSeq, ...data }),
      ),
    },
    serialUnitHistory: {
      create: vi.fn().mockResolvedValue({}),
    },
    stockBalance: {
      upsert: vi.fn().mockResolvedValue({}),
    },
    stockMovement: {
      create: vi.fn().mockImplementation(({ data }) =>
        Promise.resolve({ id: ++moveSeq, ...data }),
      ),
    },
  };

  const prisma = {
    main: {
      product: {
        findUnique: vi.fn().mockResolvedValue({
          id: 7,
          sku: "UNV-CAM",
          name: "Kamera UNV 4MP",
          unit: "unit",
          hasSerial: true,
          warrantyMonths: 12,
          avgCost: 0,
          purchasePrice: 500000,
          ...productOverride,
        }),
      },
      warehouse: {
        findUnique: vi.fn().mockResolvedValue({ id: 1, name: "Gudang Utama" }),
      },
      serialUnit: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      $transaction: vi.fn().mockImplementation(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  };

  const stock = { applyMovement: vi.fn() };
  const postingService = {
    post: vi.fn().mockResolvedValue({ id: 901, number: "JU/2026/12/0001" }),
  };
  const mappingService = {
    getAll: vi.fn().mockResolvedValue({
      INVENTORY: "1200",
      EQUITY_INITIAL: "3101",
    }),
  };
  const notifications = {
    notifyByPermission: vi.fn().mockResolvedValue(undefined),
  };

  const service = new SerialsService(
    prisma as never,
    stock as never,
    postingService as never,
    mappingService as never,
    notifications as never,
  );

  const user: RequestUser = {
    id: 1,
    email: "gudang@akuntra.co.id",
    name: "Staff Gudang",
    role: "GUDANG",
  };

  return { service, tx, prisma, postingService, mappingService, notifications, user };
}

describe("SerialsService.createBatch — COA Posting", () => {
  it("memposting jurnal persediaan seimbang ke COA dalam satu transaksi saat produk memiliki harga modal", async () => {
    const { service, tx, postingService, notifications, user } = makeMocks({
      avgCost: 0,
      purchasePrice: 500000,
    });

    const res = await service.createBatch(
      {
        productId: 7,
        warehouseId: 1,
        serials: ["UNV-001", "UNV-002", "UNV-003"],
      },
      user,
    );

    expect(res.addedCount).toBe(3);
    expect(res.journalId).toBe(901);
    expect(res.needsValuation).toBe(false);

    // Saldo stok & avgCost terupdate di dalam transaksi
    expect(tx.stockBalance.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: { qty: { increment: 3 } },
      }),
    );
    expect(tx.product.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { avgCost: 500000 },
    });

    // 1 baris StockMovement per batch dengan qty=3, category SALDO_AWAL, unitCost & totalCost terisi
    expect(tx.stockMovement.create).toHaveBeenCalledTimes(1);
    expect(tx.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: "IN",
          category: "SALDO_AWAL",
          qty: 3,
          unitCost: 500000,
          totalCost: 1500000,
          serialUnitId: null,
        }),
      }),
    );

    // Jurnal diposting melalui PostingService dengan tx yang sama (Dr Persediaan 1200 / Cr Ekuitas 3101)
    expect(postingService.post).toHaveBeenCalledTimes(1);
    const [postReq, passedTx] = postingService.post.mock.calls[0]!;
    expect(passedTx).toBe(tx);
    expect(postReq.source).toBe("INVENTORY_VALUATION");
    expect(postReq.sourceType).toBe("StockMovement");
    expect(postReq.sourceId).toBe(501);
    expect(postReq.event).toBe("serial-batch");
    expect(postReq.lines).toEqual([
      expect.objectContaining({ accountCode: "1200", debit: 1500000, credit: 0 }),
      expect.objectContaining({ accountCode: "3101", debit: 0, credit: 1500000 }),
    ]);

    expect(notifications.notifyByPermission).not.toHaveBeenCalled();
  });

  it("tidak memposting jurnal nol dan mengirim notifikasi Valuasi Stok bila produk belum punya harga modal", async () => {
    const { service, tx, postingService, notifications, user } = makeMocks({
      avgCost: 0,
      purchasePrice: 0,
    });

    const res = await service.createBatch(
      {
        productId: 7,
        warehouseId: 1,
        serials: ["UNV-010"],
      },
      user,
    );

    expect(res.addedCount).toBe(1);
    expect(res.journalId).toBeNull();
    expect(res.needsValuation).toBe(true);
    expect(postingService.post).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).toHaveBeenCalledTimes(1);
    expect(tx.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          category: "SALDO_AWAL",
          qty: 1,
          unitCost: null,
          totalCost: null,
        }),
      }),
    );
    expect(notifications.notifyByPermission).toHaveBeenCalledWith(
      expect.objectContaining({
        module: "accounting",
        href: "/accounting?tab=valuation",
      }),
    );
  });
});
