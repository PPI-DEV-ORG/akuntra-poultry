import { describe, it, expect, vi, beforeEach } from "vitest";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { ProductsService } from "./products.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";

const adminUser: RequestUser = {
  id: 1,
  email: "admin@akuntra.test",
  name: "Super Admin",
  role: "SUPER_ADMIN",
};

const gudangUser: RequestUser = {
  id: 2,
  email: "gudang@akuntra.test",
  name: "Admin Gudang",
  role: "GUDANG",
};

describe("ProductsService (Edit Satuan & Konversi Ber-SN ke Non-SN)", () => {
  let service: ProductsService;
  let prisma: any;
  let tx: any;

  const cableProduct = {
    id: 55,
    sku: "KBL-COAX-01",
    name: "Kabel Coaxial RG6",
    brand: "Belden",
    unit: "roll",
    hasSerial: true,
    minStock: 2,
    purchasePrice: 500_000,
    avgCost: 500_000,
    status: "AKTIF",
    category: { id: 3, name: "Kabel" },
  };

  beforeEach(() => {
    tx = {
      stockMovement: { updateMany: vi.fn().mockResolvedValue({ count: 2 }) },
      serialUnit: {
        deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
        count: vi.fn().mockResolvedValue(0),
      },
      stockBalance: {
        findMany: vi.fn().mockResolvedValue([{ id: 7, productId: 55, warehouseId: 1, qty: 2 }]),
        update: vi.fn().mockResolvedValue({ id: 7, qty: 200 }),
        create: vi.fn().mockResolvedValue({ id: 8, qty: 100 }),
      },
      product: {
        update: vi.fn().mockImplementation(async ({ data }: any) => ({
          ...cableProduct,
          ...data,
        })),
      },
    };

    prisma = {
      main: {
        product: {
          findUnique: vi.fn().mockResolvedValue({ ...cableProduct }),
          update: vi.fn().mockImplementation(async ({ data }: any) => ({
            ...cableProduct,
            ...data,
          })),
        },
        serialUnit: {
          count: vi.fn().mockResolvedValue(0),
          findMany: vi.fn().mockResolvedValue([]),
        },
        stockReservation: { findMany: vi.fn().mockResolvedValue([]) },
        damageReport: { findMany: vi.fn().mockResolvedValue([]) },
        stockMovement: { findMany: vi.fn().mockResolvedValue([]) },
        $transaction: vi.fn(async (fn: any) => fn(tx)),
      },
    };

    service = new ProductsService(prisma, {} as any, {} as any);
  });

  it("mengizinkan edit satuan barang melalui update()", async () => {
    const updated = await service.update(55, { unit: "meter" }, adminUser);
    expect(prisma.main.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 55 },
        data: expect.objectContaining({ unit: "meter" }),
      }),
    );
    expect((updated as any).unit).toBe("meter");
  });

  it("menolak ubah hasSerial true->false langsung di update() jika masih ada SN aktif", async () => {
    prisma.main.serialUnit.count.mockResolvedValueOnce(3);
    await expect(service.update(55, { hasSerial: false }, adminUser)).rejects.toThrow(
      BadRequestException,
    );
  });

  it("convertToNonSerial menolak role non-admin (GUDANG)", async () => {
    await expect(
      service.convertToNonSerial(55, { newUnit: "meter", mode: "CONVERT_STOCK", multiplier: 100 }, gudangUser),
    ).rejects.toThrow(ForbiddenException);
  });

  it("convertToNonSerial menolak jika masih ada SN berstatus RESERVED atau DIPINJAM", async () => {
    prisma.main.serialUnit.count.mockResolvedValueOnce(1);
    await expect(
      service.convertToNonSerial(55, { newUnit: "meter", mode: "CONVERT_STOCK", multiplier: 100 }, adminUser),
    ).rejects.toThrow(BadRequestException);
  });

  it("convertToNonSerial mode CONVERT_STOCK mengubah 2 roll -> 200 meter dan membagi HPP ÷ 100 agar valuasi COA tetap", async () => {
    prisma.main.serialUnit.findMany
      .mockResolvedValueOnce([
        { id: 201, warehouseId: 1 },
        { id: 202, warehouseId: 1 },
      ])
      .mockResolvedValueOnce([]); // replacedFromId

    const res = await service.convertToNonSerial(
      55,
      { newUnit: "meter", mode: "CONVERT_STOCK", multiplier: 100 },
      adminUser,
    );

    expect(res.deletedSerialCount).toBe(2);
    expect(res.totalNewQty).toBe(200);
    expect(res.newUnit).toBe("meter");
    expect(tx.serialUnit.deleteMany).toHaveBeenCalledWith({ where: { id: { in: [201, 202] } } });
    expect(tx.stockBalance.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { qty: 200 },
    });
    expect(tx.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 55 },
        data: expect.objectContaining({
          hasSerial: false,
          unit: "meter",
          purchasePrice: 5000,
          avgCost: 5000,
        }),
      }),
    );
  });

  it("convertToNonSerial mode CLEAR_STOCK menghapus SN di gudang dan menolkan StockBalance", async () => {
    prisma.main.serialUnit.findMany
      .mockResolvedValueOnce([{ id: 201, warehouseId: 1 }])
      .mockResolvedValueOnce([]);

    const res = await service.convertToNonSerial(
      55,
      { newUnit: "meter", mode: "CLEAR_STOCK" },
      adminUser,
    );

    expect(res.deletedSerialCount).toBe(1);
    expect(res.totalNewQty).toBe(0);
    expect(tx.stockBalance.update).toHaveBeenCalledWith({
      where: { id: 7 },
      data: { qty: 0 },
    });
    expect(tx.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ hasSerial: false, unit: "meter" }),
      }),
    );
  });
});
