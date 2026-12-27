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
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      serialUnitHistory: {
        create: vi.fn().mockResolvedValue({ id: 1 }),
      },
      stockReservation: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      stockMovement: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      stockBalance: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirst: vi.fn().mockResolvedValue({ id: 10, productId: 5, warehouseId: 2, qty: 5 }),
        update: vi.fn().mockResolvedValue({ id: 10, qty: 4 }),
      },
    };

    mockPrisma = {
      main: {
        serialUnit: {
          findUnique: vi.fn().mockResolvedValue({ ...baseUnit }),
          findFirst: vi.fn().mockResolvedValue(null),
          findMany: vi.fn().mockResolvedValue([]),
          count: vi.fn().mockResolvedValue(0),
        },
        stockReservation: {
          count: vi.fn().mockResolvedValue(0),
          findMany: vi.fn().mockResolvedValue([]),
        },
        damageReport: {
          count: vi.fn().mockResolvedValue(0),
          findMany: vi.fn().mockResolvedValue([]),
        },
        stockMovement: {
          count: vi.fn().mockResolvedValue(0),
          findMany: vi.fn().mockResolvedValue([]),
        },
        deliveryNoteItem: { findMany: vi.fn().mockResolvedValue([]) },
        lendingItem: { findFirst: vi.fn().mockResolvedValue(null) },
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

  it("membatalkan reservasi SN berstatus RESERVED (termasuk orphan) dan mengembalikan ke DI_GUDANG", async () => {
    mockPrisma.main.serialUnit.findUnique.mockResolvedValueOnce({
      ...baseUnit,
      status: "RESERVED",
      reservations: [],
    });
    const res = await service.cancelReservation(101, gudangUser);
    expect(res.released).toBe(true);
    expect(txClient.stockReservation.updateMany).toHaveBeenCalledWith({
      where: { serialUnitId: 101, releasedAt: null },
      data: { releasedAt: expect.any(Date) },
    });
    expect(txClient.serialUnit.update).toHaveBeenCalledWith({
      where: { id: 101 },
      data: { status: "DI_GUDANG", projectId: null },
    });
  });

  it("menolak batalkan reservasi jika SN sudah DIKIRIM, TERPASANG, atau ada Surat Jalan terkirim", async () => {
    mockPrisma.main.serialUnit.findUnique.mockResolvedValueOnce({
      ...baseUnit,
      status: "DIKIRIM",
      reservations: [],
    });
    await expect(service.cancelReservation(101, gudangUser)).rejects.toThrow(BadRequestException);

    mockPrisma.main.serialUnit.findUnique.mockResolvedValueOnce({
      ...baseUnit,
      status: "TERPASANG",
      reservations: [],
    });
    await expect(service.cancelReservation(101, gudangUser)).rejects.toThrow(BadRequestException);

    mockPrisma.main.serialUnit.findUnique.mockResolvedValueOnce({
      ...baseUnit,
      status: "RESERVED",
      reservations: [],
    });
    mockPrisma.main.deliveryNoteItem.findMany.mockResolvedValueOnce([
      {
        id: 1,
        serials: "SN-OLD-001",
        deliveryNote: { number: "SJ/2026/12/001", status: "DIKIRIM" },
      },
    ]);
    await expect(service.cancelReservation(101, gudangUser)).rejects.toThrow(BadRequestException);
  });

  it("bulkRemove menolak role non-admin (GUDANG)", async () => {
    await expect(service.bulkRemove([101, 102], gudangUser)).rejects.toThrow(ForbiddenException);
  });

  it("bulkRemove menghapus SN DI_GUDANG tanpa riwayat dan melewati SN RESERVED atau ber-riwayat", async () => {
    mockPrisma.main.serialUnit.findMany
      .mockResolvedValueOnce([
        { id: 101, sn: "SN-OK-1", productId: 5, status: "DI_GUDANG", warehouseId: 2 },
        { id: 102, sn: "SN-OK-2", productId: 5, status: "DI_GUDANG", warehouseId: 2 },
        { id: 103, sn: "SN-RES", productId: 5, status: "RESERVED", warehouseId: 2 },
        { id: 104, sn: "SN-HIST", productId: 5, status: "DI_GUDANG", warehouseId: 2 },
      ])
      .mockResolvedValueOnce([]); // replacedFromId check
    mockPrisma.main.stockMovement.findMany.mockResolvedValueOnce([{ serialUnitId: 104 }]);

    const res = await service.bulkRemove([101, 102, 103, 104, 999], superAdmin);

    expect(res.deletedCount).toBe(2);
    expect(res.deletedIds).toEqual([101, 102]);
    expect(res.failed).toHaveLength(3);
    expect(txClient.serialUnit.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: [101, 102] } },
    });
    expect(txClient.stockBalance.update).toHaveBeenCalledWith({
      where: { id: 10 },
      data: { qty: 3 },
    });
  });
});
