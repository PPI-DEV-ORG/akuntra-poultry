import { describe, it, expect, vi, beforeEach } from "vitest";
import { BadRequestException } from "@nestjs/common";
import { MovementsService } from "./movements.service.js";

describe("MovementsService.addNonSerialStock", () => {
  let service: MovementsService;
  let mockPrisma: any;
  let txClient: any;
  let mockPosting: any;
  let mockMapping: any;
  let mockNotifications: any;

  const baseProduct = {
    id: 21,
    sku: "CBL-RG59-100M",
    name: "Kabel Coaxial RG59 100m",
    type: "BARANG",
    hasSerial: false,
    unit: "meter",
    avgCost: 2500,
    purchasePrice: 2500,
  };

  const financeUser = { id: 1, role: "FINANCE", name: "Finance" } as any;
  const gudangUser = { id: 2, role: "GUDANG", name: "Gudang" } as any;

  beforeEach(() => {
    txClient = {
      stockBalance: {
        findMany: vi.fn().mockResolvedValue([{ qty: 100 }]),
        upsert: vi.fn().mockResolvedValue({ id: 1, qty: 150 }),
      },
      product: {
        update: vi.fn().mockResolvedValue(baseProduct),
      },
      stockMovement: {
        create: vi.fn().mockResolvedValue({ id: 501 }),
      },
    };

    mockPrisma = {
      main: {
        product: {
          findUnique: vi.fn().mockResolvedValue({ ...baseProduct }),
        },
        warehouse: {
          findUnique: vi.fn().mockResolvedValue({ id: 3, name: "Gudang Utama" }),
          findFirst: vi.fn().mockResolvedValue({ id: 3, name: "Gudang Utama" }),
        },
        $transaction: vi.fn(async (fn: any) => fn(txClient)),
      },
    };

    mockPosting = {
      post: vi.fn().mockResolvedValue({ id: 9001 }),
    };

    mockMapping = {
      getAll: vi.fn().mockResolvedValue({
        INVENTORY: "1200",
        EQUITY_INITIAL: "3101",
      }),
    };

    mockNotifications = {
      notifyByPermission: vi.fn().mockResolvedValue(undefined),
      dataChange: vi.fn(),
    };

    service = new MovementsService(
      mockPrisma,
      {} as any,
      mockPosting,
      mockMapping,
      mockNotifications,
    );
  });

  it("menolak produk ber-SN dan item JASA", async () => {
    mockPrisma.main.product.findUnique.mockResolvedValueOnce({ ...baseProduct, hasSerial: true });
    await expect(
      service.addNonSerialStock({ productId: 21, warehouseId: 3, qty: 10 }, financeUser),
    ).rejects.toThrow(BadRequestException);

    mockPrisma.main.product.findUnique.mockResolvedValueOnce({ ...baseProduct, type: "JASA" });
    await expect(
      service.addNonSerialStock({ productId: 21, warehouseId: 3, qty: 10 }, financeUser),
    ).rejects.toThrow(BadRequestException);
  });

  it("menambah stok non-SN dan otomatis posting jurnal COA saat ada HPP", async () => {
    const res = await service.addNonSerialStock(
      { productId: 21, warehouseId: 3, qty: 50, note: "Stok tambahan" },
      financeUser,
    );

    expect(res).toEqual({
      productId: 21,
      productName: baseProduct.name,
      warehouseId: 3,
      addedQty: 50,
      unit: "meter",
      movementId: 501,
      journalId: 9001,
      needsValuation: false,
    });
    expect(txClient.stockBalance.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: { qty: { increment: 50 } },
      }),
    );
    expect(mockPosting.post).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "INVENTORY_VALUATION",
        sourceType: "StockMovement",
        sourceId: 501,
        event: "non-serial-in",
        lines: [
          expect.objectContaining({ accountCode: "1200", debit: 125000, credit: 0 }),
          expect.objectContaining({ accountCode: "3101", debit: 0, credit: 125000 }),
        ],
      }),
      txClient,
    );
    expect(mockNotifications.notifyByPermission).not.toHaveBeenCalled();
  });

  it("mengabaikan unitCost dari role tanpa izin harga (GUDANG) dan tetap memakai HPP master", async () => {
    await service.addNonSerialStock(
      { productId: 21, warehouseId: 3, qty: 10, unitCost: 999999 },
      gudangUser,
    );

    expect(txClient.stockMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          unitCost: 2500,
          totalCost: 25000,
        }),
      }),
    );
    expect(mockPosting.post).toHaveBeenCalledWith(
      expect.objectContaining({
        lines: [
          expect.objectContaining({ accountCode: "1200", debit: 25000, credit: 0 }),
          expect.objectContaining({ accountCode: "3101", debit: 0, credit: 25000 }),
        ],
      }),
      txClient,
    );
  });

  it("tidak memposting jurnal Rp 0 dan mengirim notifikasi ke Akuntansi jika HPP = 0", async () => {
    mockPrisma.main.product.findUnique.mockResolvedValueOnce({
      ...baseProduct,
      avgCost: 0,
      purchasePrice: 0,
    });

    const res = await service.addNonSerialStock(
      { productId: 21, warehouseId: 3, qty: 20 },
      gudangUser,
    );

    expect(res.journalId).toBeNull();
    expect(res.needsValuation).toBe(true);
    expect(mockPosting.post).not.toHaveBeenCalled();
    expect(mockNotifications.notifyByPermission).toHaveBeenCalledWith(
      expect.objectContaining({
        module: "accounting",
        action: "C",
        href: "/accounting?tab=valuation",
      }),
    );
  });
});
