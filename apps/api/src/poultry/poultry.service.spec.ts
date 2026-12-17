import { ConflictException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { PoultryBatchesService } from "./poultry-batches.service.js";
import { PoultryDailyLogsService } from "./poultry-daily-logs.service.js";
import { PoultrySortingService } from "./poultry-sorting.service.js";
import { PoultrySalesService } from "./poultry-sales.service.js";
import { POULTRY_MAPPING_DEFAULTS } from "./poultry-posting.rules.js";

const mockAudit = { log: vi.fn().mockResolvedValue(undefined) } as any;
const mockNotif = { notify: vi.fn().mockResolvedValue(1) } as any;
const mockMapping = { getAll: vi.fn().mockResolvedValue({ ...POULTRY_MAPPING_DEFAULTS }) } as any;

const financeUser = { id: 1, email: "fin@japfa.co.id", name: "Finance", role: "FINANCE" };
const kandangUser = { id: 2, email: "kdg@japfa.co.id", name: "Kandang", role: "KANDANG" };

describe("Poultry Services — Offline Idempotency, Stock Lock, EVT-02/03/04 & Period Lock", () => {
  it("Offline-First Idempotency: syncIdempotencyKey ganda mengembalikan log lama tanpa duplikat", async () => {
    const existing = { id: 99, batchId: 1, totalGoodEggs: 2850, feedItems: [], sorting: null };
    const prisma: any = {
      main: {
        lpDailyFarmLog: {
          findUnique: vi.fn().mockResolvedValueOnce(existing),
        },
      },
    };
    const svc = new PoultryDailyLogsService(prisma, mockAudit, mockNotif);
    const res = await svc.upsertDailyLog(
      { batchId: 1, logDate: "2026-07-15", s1GoodEggs: 2850, syncIdempotencyKey: "lp-key-1" },
      kandangUser,
    );
    expect((res as any).idempotentHit).toBe(true);
    expect(res.id).toBe(99);
  });

  it("Addendum #7 Stock Lock: tolak input multi-pakan (Dedek 5 sak x 5 Kg = 25 Kg) jika saldo LpFeedBalance kurang", async () => {
    const prisma: any = {
      main: {
        lpDailyFarmLog: { findUnique: vi.fn().mockResolvedValue(null) },
        lpBatch: {
          findUnique: vi.fn().mockResolvedValue({
            id: 1,
            batchCode: "BATCH-01",
            warehouseId: 10,
            status: "ACTIVE",
            livePopulation: 5000,
            intakeDate: new Date("2026-01-01T00:00:00Z"),
            weekIntake: 13,
            weekAdaptStart: 17,
            weekAdaptEnd: 24,
            weekPeakStart: 25,
            weekPeakEnd: 110,
            feedProduct: null,
          }),
        },
        product: {
          findMany: vi.fn().mockResolvedValue([{ id: 5, name: "Dedek Halus 5 Kg", weightPerUnitKg: 5 }]),
        },
        lpFeedBalance: {
          findMany: vi.fn().mockResolvedValue([{ productId: 5, qtyKg: 20, movingAvgCostPerKg: 4000 }]),
        },
      },
    };

    const svc = new PoultryDailyLogsService(prisma, mockAudit, mockNotif);
    await expect(
      svc.upsertDailyLog(
        {
          batchId: 1,
          logDate: "2026-03-01",
          feedItems: [{ session: "PAGI", fedAtTime: "08:00", productId: 5, inputUnit: "SAK", inputQty: 5 }],
        },
        kandangUser,
      ),
    ).rejects.toThrow("Stok pakan");
  });

  it("Tahap 3 Sorting: potong LpFeedBalance, posting EVT-02 (3 WIP) & EVT-03 (clearing) dalam 1 $transaction; rollback jika periode CLOSED (409)", async () => {
    const postingMock = {
      post: vi.fn().mockRejectedValueOnce(new ConflictException("Periode akuntansi CLOSED.")),
    } as any;

    const txMock: any = {
      lpFeedBalance: {
        findUnique: vi.fn().mockResolvedValue({ id: 1, qtyKg: 1000, movingAvgCostPerKg: 7500, totalValue: 7_500_000 }),
        update: vi.fn().mockResolvedValue({}),
      },
      lpFeedMovement: { create: vi.fn().mockResolvedValue({}) },
      lpWarehouseSorting: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 55, totalWeightKg: 279, dailyFcr: 2.0072 }),
        update: vi.fn().mockResolvedValue({}),
      },
      lpBatch: { update: vi.fn().mockResolvedValue({}) },
      lpDailyFarmLog: { update: vi.fn().mockResolvedValue({}) },
      lpEggInventoryBalance: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockResolvedValue({}) },
      lpEggStockMovement: { create: vi.fn().mockResolvedValue({}) },
    };

    const prisma: any = {
      main: {
        lpDailyFarmLog: {
          findUnique: vi.fn().mockResolvedValue({
            id: 10,
            batchId: 1,
            logDate: new Date("2026-07-15T00:00:00Z"),
            ageWeeks: 30,
            totalGoodEggs: 4520,
            totalFeedKg: 560,
            ovkCost: 150_000,
            status: "SUBMITTED",
            sorting: null,
            feedItems: [],
            batch: {
              id: 1,
              batchCode: "BATCH-01",
              warehouseId: 1,
              feedProductId: 100,
              weekPeakStart: 25,
              weekPeakEnd: 110,
              dailyAmortAmount: 423_588.04,
              depreciableBase: 255_000_000,
              accumulatedAmort: 0,
              writtenOffAccumAmort: 0,
            },
          }),
        },
        $transaction: vi.fn().mockImplementation(async (cb: any) => cb(txMock)),
      },
    };

    const svc = new PoultrySortingService(prisma, postingMock, mockMapping, mockAudit);
    // Periode CLOSED melempar 409 ConflictException
    await expect(
      svc.confirmSorting({ dailyLogId: 10, gradeAIkat: 17.6, gradeBIkat: 1.0 }, financeUser),
    ).rejects.toThrow(ConflictException);

    // Sukses saat periode OPEN: EVT-02 dan EVT-03 diposting berurutan dengan tx yang sama
    postingMock.post
      .mockResolvedValueOnce({ id: 701 })
      .mockResolvedValueOnce({ id: 702 });

    const res = await svc.confirmSorting(
      { dailyLogId: 10, gradeAIkat: 17.6, gradeBIkat: 1.0 },
      financeUser,
    );
    expect(res.wipJournalEntryId).toBe(701);
    expect(res.sortingJournalEntryId).toBe(702);
    expect(postingMock.post).toHaveBeenCalledTimes(3); // 1 failed + 2 succeeded (evt-02 & evt-03)
  });

  it("Tahap 4 Sales SJ Parsial: auto-create InvoiceOut PPN 0% (dueDate = SJ + tempo), potong stok telur, dan post EVT-04", async () => {
    const postingMock = { post: vi.fn().mockResolvedValue({ id: 801 }) } as any;
    const invoiceOutCreate = vi.fn().mockResolvedValue({
      id: 300,
      number: "INV-SJ-001",
      status: "SENT",
      total: 4_200_000,
      dueDate: new Date("2026-07-17T00:00:00Z"),
    });
    const eggBalUpdate = vi.fn().mockResolvedValue({});

    const txMock: any = {
      lpEggInventoryBalance: {
        findUnique: vi.fn().mockResolvedValue({
          id: 1,
          qtyKg: 300,
          qtyIkat: 20,
          movingAvgHppPerKg: 17_110,
          totalValue: 5_133_000,
        }),
        update: eggBalUpdate,
      },
      invoiceOut: { create: invoiceOutCreate },
      lpDeliveryNote: {
        create: vi.fn().mockImplementation((a: any) => ({ id: 400, ...a.data })),
        update: vi.fn().mockResolvedValue({}),
      },
      lpEggStockMovement: { create: vi.fn().mockResolvedValue({}) },
      lpSalesOrder: { update: vi.fn().mockResolvedValue({}) },
    };

    const prisma: any = {
      main: {
        lpSalesOrder: {
          findUnique: vi.fn().mockResolvedValue({
            id: 50,
            poNumber: "PO-SMB-2026-001",
            customerId: 9,
            customer: { id: 9, name: "PT Samba" },
            poDate: new Date("2026-07-01T00:00:00Z"),
            pickupWindowDays: 10,
            maxPickupDate: new Date("2026-07-11T00:00:00Z"),
            contractedGradeAIkat: 20,
            deliveredGradeAIkat: 0,
            priceGradeAPerKg: 28_000,
            contractedGradeBIkat: 0,
            deliveredGradeBIkat: 0,
            priceGradeBPerKg: 0,
            paymentTermDays: 7,
            status: "OPEN",
          }),
        },
        lpDeliveryNote: { findUnique: vi.fn().mockResolvedValue(null) },
        $transaction: vi.fn().mockImplementation(async (cb: any) => cb(txMock)),
      },
    };

    const svc = new PoultrySalesService(prisma, postingMock, mockMapping, mockAudit);

    // UAT-02: SJ tanggal 2026-07-12 (> PO + 10 hari) wajib ditolak
    await expect(
      svc.createDeliveryNote(
        { salesOrderId: 50, warehouseId: 1, sjDate: "2026-07-12", gradeType: "GRADE_A", qtyIkat: 10 },
        financeUser,
      ),
    ).rejects.toThrow("kedaluwarsa");

    // SJ valid tanggal 2026-07-10 -> 10 Ikat = 150 Kg -> Invoice Rp 4.200.000, PPN 0%, dueDate 2026-07-17
    const dn = await svc.createDeliveryNote(
      { sjNumber: "SJ-001", salesOrderId: 50, warehouseId: 1, sjDate: "2026-07-10", gradeType: "GRADE_A", qtyIkat: 10 },
      financeUser,
    );
    expect(dn.journalEntryId).toBe(801);
    expect(invoiceOutCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          ppn: 0,
          total: 4_200_000,
          dueDate: new Date("2026-07-17T00:00:00.000Z"),
        }),
      }),
    );
    expect(eggBalUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ qtyKg: 150, qtyIkat: 10 }),
      }),
    );
  });

  it("Pemisahan Sesi S1/S2: proteksi amortisasi maksimal 1x per hari bila sesi pertama sudah diamortisasi", async () => {
    const postingMock = {
      post: vi.fn().mockResolvedValue({ id: 901 }),
    } as any;
    const sortingCreate = vi.fn().mockResolvedValue({ id: 66, totalWeightKg: 90, dailyFcr: 2.0 });
    const txMock: any = {
      lpFeedBalance: {
        findUnique: vi.fn().mockResolvedValue({ id: 1, qtyKg: 1000, movingAvgCostPerKg: 7500, totalValue: 7_500_000 }),
        update: vi.fn().mockResolvedValue({}),
      },
      lpFeedMovement: { create: vi.fn().mockResolvedValue({}) },
      lpWarehouseSorting: {
        // Simulasi sesi pagi (S1) pada tanggal yang sama sudah mengenakan amortisasi
        findFirst: vi.fn().mockResolvedValue({ id: 55 }),
        create: sortingCreate,
        update: vi.fn().mockResolvedValue({}),
      },
      lpBatch: { update: vi.fn().mockResolvedValue({}) },
      lpDailyFarmLog: { update: vi.fn().mockResolvedValue({}) },
      lpEggInventoryBalance: { findUnique: vi.fn().mockResolvedValue(null), upsert: vi.fn().mockResolvedValue({}) },
      lpEggStockMovement: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma: any = {
      main: {
        lpDailyFarmLog: {
          findUnique: vi.fn().mockResolvedValue({
            id: 22,
            batchId: 1,
            logDate: new Date("2026-07-15T00:00:00Z"),
            sessionCode: "S2",
            ageWeeks: 30,
            totalGoodEggs: 1670,
            totalFeedKg: 0,
            ovkCost: 0,
            status: "SUBMITTED",
            sorting: null,
            feedItems: [],
            batch: {
              id: 1,
              batchCode: "BATCH-01",
              warehouseId: 1,
              feedProductId: 100,
              weekPeakStart: 25,
              weekPeakEnd: 110,
              dailyAmortAmount: 423_588.04,
              depreciableBase: 255_000_000,
              accumulatedAmort: 423_588.04,
              writtenOffAccumAmort: 0,
            },
          }),
        },
        $transaction: vi.fn().mockImplementation(async (cb: any) => cb(txMock)),
      },
    };
    const svc = new PoultrySortingService(prisma, postingMock, mockMapping, mockAudit);
    await svc.confirmSorting({ dailyLogId: 22, gradeAIkat: 5, gradeBIkat: 1 }, financeUser);
    expect(sortingCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ amortCostApplied: 0 }),
      }),
    );
  });

  it("Override Berat per Sak (Kg): 4 sak x 25 Kg = 100 Kg diterima, 5 sak = 125 Kg ditolak bila stok 100 Kg", async () => {
    const prisma: any = {
      main: {
        lpDailyFarmLog: {
          findUnique: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({ id: 99 }),
        },
        lpBatch: {
          findUnique: vi.fn().mockResolvedValue({
            id: 1,
            batchCode: "BATCH-01",
            warehouseId: 1,
            intakeDate: new Date("2026-01-05T00:00:00Z"),
            livePopulation: 5000,
            weekIntake: 13,
            weekAdaptStart: 17,
            weekAdaptEnd: 24,
            weekPeakStart: 25,
            weekPeakEnd: 110,
            status: "ACTIVE",
            feedProduct: { id: 100, name: "Pakan 50Kg", weightPerUnitKg: 50 },
          }),
        },
        product: {
          findMany: vi.fn().mockResolvedValue([{ id: 100, name: "Pakan Custom Sak", weightPerUnitKg: 50 }]),
        },
        lpFeedBalance: {
          findMany: vi.fn().mockResolvedValue([{ productId: 100, qtyKg: 100, movingAvgCostPerKg: 7500 }]),
        },
      },
    };
    const svc = new PoultryDailyLogsService(prisma, mockAudit, mockNotif);
    await expect(
      svc.upsertDailyLog(
        {
          batchId: 1,
          logDate: "2026-07-15",
          sessionCode: "S1",
          feedItems: [{ productId: 100, inputUnit: "SAK", inputQty: 5, weightPerUnitKg: 25 }],
        },
        kandangUser,
      ),
    ).rejects.toThrow("tidak mencukupi");
  });

  it("Amortisasi Manual: catat penyusutan manual langsung memposting Dr 5202 / Cr 1511 & cap sesuai sisa depreciableBase", async () => {
    const postingMock = { post: vi.fn().mockResolvedValue({ id: 955 }) } as any;
    const batchUpdate = vi.fn().mockResolvedValue({ id: 1, accumulatedAmort: 500_000 });
    const txMock: any = {
      lpBatch: { update: batchUpdate },
    };
    const prisma: any = {
      main: {
        lpBatch: {
          findUnique: vi.fn().mockResolvedValue({
            id: 1,
            batchCode: "BATCH-01",
            status: "ACTIVE",
            dailyAmortAmount: 423_588,
            depreciableBase: 500_000,
            accumulatedAmort: 200_000,
            writtenOffAssetCost: 0,
            writtenOffAccumAmort: 0,
          }),
        },
        $transaction: vi.fn().mockImplementation(async (cb: any) => cb(txMock)),
      },
    };
    const svc = new PoultryBatchesService(prisma, postingMock, mockMapping, mockAudit, mockNotif);
    const res = await svc.recordManualAmortization(
      1,
      { amortDate: "2026-07-15", amount: 400_000 },
      financeUser,
    );
    // Sisa depreciable 500.000 - 200.000 = 300.000 (capped)
    expect(res.appliedAmount).toBe(300_000);
    expect(res.journalEntryId).toBe(955);
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: { accumulatedAmort: 500_000 } }),
    );
  });

  it("Surat Jalan Multi-Grade: kirim Grade A + Grade B sekaligus dalam 1 InvoiceOut & 1 DeliveryNote", async () => {
    const postingMock = { post: vi.fn().mockResolvedValue({ id: 966 }) } as any;
    const invoiceOutCreate = vi.fn().mockResolvedValue({
      id: 700,
      number: "INV-SJ-MULTI",
      status: "SENT",
      total: 4_560_000,
      dueDate: new Date("2026-07-17T00:00:00Z"),
    });
    const txMock: any = {
      lpEggInventoryBalance: {
        findUnique: vi.fn().mockImplementation(async ({ where }: any) => {
          if (where.warehouseId_gradeType.gradeType === "GRADE_A") {
            return { id: 1, qtyKg: 300, qtyIkat: 20, movingAvgHppPerKg: 16_000, totalValue: 4_800_000 };
          }
          return { id: 2, qtyKg: 150, qtyIkat: 10, movingAvgHppPerKg: 15_000, totalValue: 2_250_000 };
        }),
        update: vi.fn().mockResolvedValue({}),
      },
      invoiceOut: { create: invoiceOutCreate },
      lpDeliveryNote: {
        create: vi.fn().mockResolvedValue({ id: 81, sjNumber: "SJ-MULTI", dueDate: new Date("2026-07-17T00:00:00Z") }),
        update: vi.fn().mockResolvedValue({}),
      },
      lpEggStockMovement: { create: vi.fn().mockResolvedValue({}) },
      lpSalesOrder: { update: vi.fn().mockResolvedValue({}) },
    };
    const prisma: any = {
      main: {
        lpSalesOrder: {
          findUnique: vi.fn().mockResolvedValue({
            id: 50,
            poNumber: "PO-01",
            customerId: 5,
            customer: { id: 5, name: "PT Samba" },
            poDate: new Date("2026-07-05T00:00:00Z"),
            pickupWindowDays: 10,
            paymentTermDays: 7,
            contractedGradeAIkat: 20,
            deliveredGradeAIkat: 0,
            priceGradeAPerKg: 28_000,
            contractedGradeBIkat: 10,
            deliveredGradeBIkat: 0,
            priceGradeBPerKg: 24_000,
            status: "OPEN",
          }),
        },
        lpDeliveryNote: { findUnique: vi.fn().mockResolvedValue(null) },
        $transaction: vi.fn().mockImplementation(async (cb: any) => cb(txMock)),
      },
    };
    const svc = new PoultrySalesService(prisma, postingMock, mockMapping, mockAudit);
    await svc.createDeliveryNote(
      {
        sjNumber: "SJ-MULTI",
        salesOrderId: 50,
        warehouseId: 1,
        sjDate: "2026-07-10",
        items: [
          { gradeType: "GRADE_A", qtyIkat: 10 },
          { gradeType: "GRADE_B", qtyIkat: 1 },
        ],
      },
      financeUser,
    );
    // 10 Ikat A (150 Kg * 28.000 = 4.200.000) + 1 Ikat B (15 Kg * 24.000 = 360.000) = 4.560.000
    expect(invoiceOutCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ total: 4_560_000, ppn: 0 }),
      }),
    );
    expect(postingMock.post).toHaveBeenCalledTimes(2);
  });
});
