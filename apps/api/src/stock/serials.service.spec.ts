import { describe, it, expect, vi, beforeEach } from "vitest";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { SerialsService } from "./serials.service.js";

describe("SerialsService (Edit & Hapus SN)", () => {
  let service: SerialsService;
  let mockPrisma: any;
  let txClient: any;

  const baseUnit = {
    id: 101,
    sn: "SN-OLD-001",
    productId: 5,
    status: "DI_GUDANG" as const,
    warehouseId: 2,
    projectId: null,
  };

  const superAdmin = { id: 1, role: "SUPER_ADMIN", name: "Super Admin" } as any;
  const gudangUser = { id: 2, role: "GUDANG", name: "Admin Gudang" } as any;

  beforeEach(() => {
    txClient = {
      serialUnit: {
        update: vi.fn().mockImplementation(async ({ data }: any) => ({ ...baseUnit, ...data })),
        delete: vi.fn().mockResolvedValue(baseUnit),
      },
      serialUnitHistory: {
        create: vi.fn().mockResolvedValue({ id: 1 }),
      },
      stockMovement: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      stockBalance: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };

    mockPrisma = {
      main: {
        serialUnit: {
          findUnique: vi.fn().mockResolvedValue({ ...baseUnit }),
          findFirst: vi.fn().mockResolvedValue(null),
          count: vi.fn().mockResolvedValue(0),
        },
        stockReservation: { count: vi.fn().mockResolvedValue(0) },
        damageReport: { count: vi.fn().mockResolvedValue(0) },
        stockMovement: { count: vi.fn().mockResolvedValue(0) },
        $transaction: vi.fn(async (fn: any) => fn(txClient)),
      },
    };

    service = new SerialsService(mockPrisma, {} as any);
  });

  it("mengizinkan edit SN yang berstatus DI_GUDANG dan mencatat history", async () => {
    const res = await service.updateSn(101, { sn: "  SN-NEW-001  " }, gudangUser);
    expect(res.sn).toBe("SN-NEW-001");
    expect(txClient.serialUnitHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          serialUnitId: 101,
          note: "Koreksi SN dari SN-OLD-001 menjadi SN-NEW-001",
        }),
      }),
    );
  });

  it("menolak edit SN jika duplikat atau status bukan DI_GUDANG", async () => {
    mockPrisma.main.serialUnit.findFirst.mockResolvedValueOnce({ id: 999, sn: "SN-DUP" });
    await expect(service.updateSn(101, { sn: "SN-DUP" }, gudangUser)).rejects.toThrow(
      BadRequestException,
    );

    mockPrisma.main.serialUnit.findUnique.mockResolvedValueOnce({ ...baseUnit, status: "DIKIRIM" });
    await expect(service.updateSn(101, { sn: "SN-NEW" }, gudangUser)).rejects.toThrow(
      BadRequestException,
    );
  });

  it("menolak hapus SN jika role bukan SUPER_ADMIN / ADMIN / BOS", async () => {
    await expect(service.remove(101, gudangUser)).rejects.toThrow(ForbiddenException);
  });

  it("mengizinkan SUPER_ADMIN hapus SN DI_GUDANG tanpa riwayat dan mengurangi StockBalance", async () => {
    const res = await service.remove(101, superAdmin);
    expect(res).toEqual({ deleted: true, id: 101, sn: "SN-OLD-001" });
    expect(txClient.stockMovement.updateMany).toHaveBeenCalledTimes(1);
    expect(txClient.serialUnit.delete).toHaveBeenCalledWith({ where: { id: 101 } });
    expect(txClient.stockBalance.updateMany).toHaveBeenCalledWith({
      where: { productId: 5, warehouseId: 2, qty: { gt: 0 } },
      data: { qty: { decrement: 1 } },
    });
  });

  it("menolak hapus SN jika sudah punya riwayat reservasi/transfer/kerusakan", async () => {
    mockPrisma.main.stockMovement.count.mockResolvedValueOnce(1);
    await expect(service.remove(101, superAdmin)).rejects.toThrow(BadRequestException);
  });
});
