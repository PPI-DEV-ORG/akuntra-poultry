import { describe, it, expect, vi, beforeEach } from "vitest";
import { BadRequestException } from "@nestjs/common";
import { RequestsService } from "./requests.service.js";

vi.mock("../accounting/purchase-payment.js", () => ({
  findActiveSupplierInvoices: vi.fn().mockResolvedValue([]),
  hasSupplierInvoiceCashPayment: vi.fn().mockResolvedValue(false),
}));

describe("RequestsService.updatePayment (Toko Online / RETAIL)", () => {
  let service: RequestsService;
  let mockPrisma: any;
  let txClient: any;
  let mockPosting: any;
  let mockMapping: any;
  let mockAudit: any;
  let mockNotifications: any;

  const financeUser = { id: 6, role: "FINANCE", name: "Finance" } as any;

  const baseRetailPr = {
    id: 42,
    number: "PR/2026/12/042",
    procurementSource: "RETAIL",
    paymentStatus: "DIBAYAR",
    status: "DIBAYAR",
    paymentAccountCode: "1000.01",
    paymentProofFileId: 10,
    estimatedCost: 250000,
    otherNote: "Beli di Tokopedia",
    ppnMode: "none",
    projectId: null,
    isProjectConsumable: false,
    items: [{ id: 1, qty: 1, unitCost: 250000, isConsumable: false }],
    receivings: [],
    supplierPOs: [],
  };

  beforeEach(() => {
    txClient = {
      purchaseRequest: {
        update: vi.fn().mockResolvedValue(baseRetailPr),
      },
      file: {
        update: vi.fn().mockResolvedValue({ id: 20 }),
      },
    };

    mockPrisma = {
      main: {
        purchaseRequest: {
          findUnique: vi.fn().mockResolvedValue({ ...baseRetailPr }),
        },
        journalEntry: {
          count: vi.fn().mockResolvedValue(0),
        },
        $transaction: vi.fn(async (fn: any) => fn(txClient)),
      },
    };

    mockPosting = {
      repost: vi.fn().mockResolvedValue({ id: 701 }),
    };

    mockMapping = {
      getAll: vi.fn().mockResolvedValue({
        GRNI: "2108",
        VAT_IN: "1600",
        COGS_PROJECT: "5101",
        CASH_DEFAULT: "1000.02",
      }),
    };

    mockAudit = { log: vi.fn().mockResolvedValue(undefined) };
    mockNotifications = { dataChange: vi.fn() };
    const mockApprovals = { onChange: vi.fn() } as any;

    service = new RequestsService(
      mockPrisma,
      mockAudit,
      mockNotifications,
      {} as any,
      mockApprovals,
      {} as any,
      mockPosting,
      mockMapping,
    );
    vi.spyOn(service, "get").mockResolvedValue({ id: 42, paymentAccountCode: "1000.06" } as any);
  });

  it("menolak edit pembayaran jika sumber bukan RETAIL atau belum dibayar", async () => {
    mockPrisma.main.purchaseRequest.findUnique.mockResolvedValueOnce({
      ...baseRetailPr,
      procurementSource: "SUPPLIER",
    });
    await expect(
      service.updatePayment(42, { paymentAccountCode: "1000.06" }, financeUser),
    ).rejects.toThrow(BadRequestException);

    mockPrisma.main.purchaseRequest.findUnique.mockResolvedValueOnce({
      ...baseRetailPr,
      paymentStatus: "BELUM_DIBAYAR",
      status: "DISETUJUI",
    });
    await expect(
      service.updatePayment(42, { paymentAccountCode: "1000.06" }, financeUser),
    ).rejects.toThrow(BadRequestException);
  });

  it("mengganti foto bukti bayar saja tanpa memicu repost jurnal COA", async () => {
    await service.updatePayment(42, { paymentProofFileId: 99 }, financeUser);

    expect(txClient.purchaseRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 42 },
        data: expect.objectContaining({ paymentProofFileId: 99 }),
      }),
    );
    expect(mockPosting.repost).not.toHaveBeenCalled();
  });

  it("mengubah akun kas/bank dan nominal serta otomatis repost jurnal COA", async () => {
    await service.updatePayment(
      42,
      {
        paymentAccountCode: "1000.06",
        amount: 300000,
        paymentDate: "2026-12-21",
        note: "Transfer BCA ke Shopee",
      },
      financeUser,
    );

    expect(txClient.purchaseRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          paymentAccountCode: "1000.06",
          estimatedCost: 300000,
          otherNote: "Transfer BCA ke Shopee",
        }),
      }),
    );
    expect(mockPosting.repost).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceType: "PurchaseRequest",
        sourceId: 42,
        event: "paid",
        lines: [
          expect.objectContaining({ accountCode: "2108", debit: 300000, credit: 0 }),
          expect.objectContaining({ accountCode: "1000.06", debit: 0, credit: 300000 }),
        ],
      }),
      txClient,
    );
  });

  it("menolak ubah nominal jika barang sudah diterima gudang (BPB terbit), tapi tetap izinkan ganti akun/foto", async () => {
    mockPrisma.main.purchaseRequest.findUnique.mockResolvedValueOnce({
      ...baseRetailPr,
      receivings: [{ id: 88 }],
    });
    await expect(
      service.updatePayment(42, { amount: 300000 }, financeUser),
    ).rejects.toThrow(BadRequestException);

    mockPrisma.main.purchaseRequest.findUnique.mockResolvedValueOnce({
      ...baseRetailPr,
      receivings: [{ id: 88 }],
    });
    await service.updatePayment(
      42,
      { paymentAccountCode: "1000.06", paymentProofFileId: 77 },
      financeUser,
    );
    expect(mockPosting.repost).toHaveBeenCalledTimes(1);
  });
});
