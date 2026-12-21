import { describe, it, expect, vi, beforeEach } from "vitest";
import { BadRequestException } from "@nestjs/common";
import { DeliveryService } from "./delivery.service.js";

describe("DeliveryService.prepareGoods (Per-Warehouse Non-SN)", () => {
  let service: DeliveryService;
  let mockPrisma: any;
  let mockStock: any;

  const user = { id: 1, role: "GUDANG", name: "Gudang" } as any;

  beforeEach(() => {
    mockStock = {
      applyMovement: vi.fn().mockResolvedValue({ id: 1 }),
    };

    mockPrisma = {
      main: {
        deliveryNote: {
          findUnique: vi.fn(),
          update: vi.fn().mockResolvedValue({ id: 10, status: "DIKIRIM" }),
        },
        stockBalance: {
          aggregate: vi.fn().mockResolvedValue({ _sum: { qty: 150 } }),
          findFirst: vi.fn(),
        },
        product: {
          findUnique: vi.fn().mockResolvedValue({
            id: 50,
            name: "Kabel Coaxial RG59",
            hasSerial: false,
            unit: "meter",
          }),
        },
        warehouse: {
          findFirst: vi.fn().mockResolvedValue({ id: 1, name: "Gudang Jakarta" }),
          findUnique: vi.fn().mockImplementation(async ({ where }: any) =>
            where.id === 2
              ? { id: 2, name: "Gudang Purwakarta" }
              : { id: 1, name: "Gudang Jakarta" },
          ),
        },
        stockMovement: {
          count: vi.fn().mockResolvedValue(0),
          findFirst: vi.fn().mockResolvedValue({ fromWarehouseId: 1 }),
        },
      },
    };

    const mockApprovals = {
      getFor: vi.fn().mockResolvedValue(null),
      onChange: vi.fn(),
    } as any;
    const mockNotifications = {
      dataChange: vi.fn(),
      notify: vi.fn().mockResolvedValue(undefined),
    } as any;
    const mockAudit = { log: vi.fn().mockResolvedValue(undefined) } as any;
    const mockDocNumbers = {} as any;
    const mockSettings = {} as any;
    const mockPosting = {} as any;
    const mockMapping = {} as any;

    service = new DeliveryService(
      mockPrisma,
      mockApprovals,
      mockNotifications,
      mockAudit,
      mockStock,
      mockDocNumbers,
      mockSettings,
      mockPosting,
      mockMapping,
    );
    vi.spyOn(service as any, "postDeliveryJournalIfEligible").mockResolvedValue(undefined);
    vi.spyOn(service, "get").mockResolvedValue({ id: 10, status: "DIKIRIM" } as any);
  });

  it("menolak pengiriman jika saldo di gudang terpilih kurang meski total lintas gudang cukup", async () => {
    mockPrisma.main.deliveryNote.findUnique.mockResolvedValue({
      id: 10,
      number: "SJ/2026/12/001",
      date: new Date("2026-12-21"),
      warehouseId: null,
      locations: [{ destination: "Proyek A", reason: "Kirim", projectId: 5 }],
      items: [{ productId: 50, warehouseId: 2, qty: 100, serials: null }],
      clientPo: null,
      invoice: null,
    });
    // Total semua gudang = 150m, tapi Purwakarta (id=2) cuma 50m
    mockPrisma.main.stockBalance.findFirst.mockResolvedValueOnce({ qty: 50, warehouseId: 2 });

    await expect(service.prepareGoods(10, {}, user)).rejects.toThrow(BadRequestException);
    expect(mockStock.applyMovement).not.toHaveBeenCalled();
  });

  it("memotong stok Non-SN tepat dari warehouseId yang dipilih pada item", async () => {
    mockPrisma.main.deliveryNote.findUnique
      .mockResolvedValueOnce({
        id: 10,
        number: "SJ/2026/12/001",
        date: new Date("2026-12-21"),
        warehouseId: null,
        locations: [{ destination: "Proyek A", reason: "Kirim", projectId: 5 }],
        items: [{ productId: 50, warehouseId: 1, qty: 100, serials: null }],
        clientPo: null,
        invoice: null,
      })
      .mockResolvedValueOnce({ warehouseStaffId: null, warehouseId: null });

    // Jakarta (id=1) punya 100m
    mockPrisma.main.stockBalance.findFirst.mockResolvedValueOnce({ qty: 100, warehouseId: 1 });

    await service.prepareGoods(10, {}, user);

    expect(mockStock.applyMovement).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "OUT",
        productId: 50,
        fromWarehouseId: 1,
        qty: 100,
      }),
    );
  });
});
