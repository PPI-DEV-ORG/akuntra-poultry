import { describe, expect, it, vi } from "vitest";
import { buildStockReportDocDefinition, StockPdfService } from "./stock-pdf.builder.js";
import type { ResolvedLetterhead } from "../common/letterhead/letterhead.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";

const mockLetterhead: ResolvedLetterhead = {
  companyName: "PT Ghina Multi Prima",
  tagline: "Perdagangan Umum & Jasa",
  address: "Bekasi",
  phone: "021-123456",
  email: "info@gmp.co.id",
  website: "",
  npwp: "",
  city: "Bekasi",
  bankName: "",
  bankAccount: "",
  bankHolder: "",
  signatoryName: "Direktur Utama",
  signatoryTitle: "Direktur",
  poTerms: "",
};

function makePrismaMock() {
  return {
    main: {
      warehouse: {
        findMany: vi.fn().mockResolvedValue([
          { id: 1, name: "Gudang Jakarta" },
          { id: 2, name: "Gudang Purwakarta" },
        ]),
      },
      product: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 10,
            sku: "CAM-001",
            name: "Kamera UNV 2MP",
            unit: "unit",
            hasSerial: true,
            minStock: 5,
            avgCost: 500000,
            purchasePrice: 480000,
            description: null,
            categoryId: 1,
            category: { id: 1, name: "Kamera CCTV" },
          },
          {
            id: 11,
            sku: "CBL-001",
            name: "Kabel RG59",
            unit: "meter",
            hasSerial: false,
            minStock: 100,
            avgCost: 5000,
            purchasePrice: 5000,
            description: null,
            categoryId: 2,
            category: { id: 2, name: "Kabel" },
          },
        ]),
      },
      stockBalance: {
        findMany: vi.fn().mockResolvedValue([
          { productId: 10, warehouseId: 1, qty: 12 },
          { productId: 11, warehouseId: 2, qty: 50 },
        ]),
      },
      stockMovement: {
        groupBy: vi.fn().mockResolvedValue([
          { productId: 10, type: "IN", fromWarehouseId: null, toWarehouseId: 1, _sum: { qty: 15 } },
          { productId: 10, type: "OUT", fromWarehouseId: 1, toWarehouseId: null, _sum: { qty: 3 } },
        ]),
      },
      serialUnit: {
        findMany: vi.fn().mockResolvedValue([
          { sn: "SN-001", productId: 10, warehouseId: 1 },
          { sn: "SN-002", productId: 10, warehouseId: 1 },
        ]),
      },
    },
  };
}

describe("StockPdfService & buildStockReportDocDefinition", () => {
  it("menyembunyikan kolom HPP/valuasi untuk role GUDANG meskipun includeValuation=true", async () => {
    const prisma = makePrismaMock();
    const lh = { resolve: vi.fn().mockResolvedValue(mockLetterhead) };
    const service = new StockPdfService(prisma as never, lh as never);
    const gudangUser: RequestUser = { id: 5, role: "GUDANG", name: "Staf Gudang", email: "g@test.id" };

    const res = await service.generateReportPdf({ includeValuation: true }, gudangUser);
    expect(res.filename).toMatch(/^laporan-data-gudang-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(res.buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    // Verifikasi struktur definisi dokumen saat showValuation=false tidak berisi HPP/Nilai Stok
    const doc = buildStockReportDocDefinition({
      letterhead: mockLetterhead,
      printedAtWib: "21 Desember 2026, 10:00 WIB",
      printedByName: "Staf Gudang",
      printedByRole: "GUDANG",
      preparedByName: "Budi Gudang",
      preparedByTitle: "Kepala Gudang",
      approvedByName: "Pak Direktur",
      approvedByTitle: "Direktur Utama",
      signCity: "Jakarta",
      filterSummary: "Gudang: Semua Gudang",
      showValuation: false,
      rows: [
        {
          sku: "CAM-001",
          name: "Kamera UNV 2MP",
          category: "Kamera CCTV",
          hasSerial: true,
          unit: "unit",
          warehouseName: "Gudang Jakarta",
          masuk: 15,
          keluar: 3,
          saldo: 12,
          minStock: 5,
          status: "AMAN",
          unitCost: 0,
          totalValue: 0,
        },
      ],
      warehouseSummaries: [
        { name: "Gudang Jakarta", skuCount: 1, totalQty: 12, lowStockCount: 0, totalValue: 0 },
      ],
      serialGroups: [],
    });
    const serialized = JSON.stringify(doc);
    expect(serialized).not.toContain("HPP / Unit");
    expect(serialized).not.toContain("TOTAL NILAI PERSEDIAAN");
  });

  it("menampilkan kolom valuasi dan lampiran SN saat diminta oleh role BOS", async () => {
    const prisma = makePrismaMock();
    const lh = { resolve: vi.fn().mockResolvedValue(mockLetterhead) };
    const service = new StockPdfService(prisma as never, lh as never);
    const bosUser: RequestUser = { id: 1, role: "BOS", name: "Bos", email: "bos@test.id" };

    const res = await service.generateReportPdf(
      { includeValuation: true, includeSerials: true },
      bosUser,
    );
    expect(prisma.main.serialUnit.findMany).toHaveBeenCalledTimes(1);
    expect(res.buffer.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const doc = buildStockReportDocDefinition({
      letterhead: mockLetterhead,
      printedAtWib: "21 Desember 2026, 10:00 WIB",
      printedByName: "Bos",
      printedByRole: "BOS",
      preparedByName: "Budi Gudang",
      preparedByTitle: "PIC Gudang",
      approvedByName: "Pak Bos",
      approvedByTitle: "Direktur",
      signCity: "Bekasi",
      filterSummary: "Gudang: Semua Gudang",
      showValuation: true,
      rows: [
        {
          sku: "CAM-001",
          name: "Kamera UNV 2MP",
          category: "Kamera CCTV",
          hasSerial: true,
          unit: "unit",
          warehouseName: "Gudang Jakarta",
          masuk: 15,
          keluar: 3,
          saldo: 12,
          minStock: 5,
          status: "AMAN",
          unitCost: 500000,
          totalValue: 6000000,
        },
      ],
      warehouseSummaries: [
        { name: "Gudang Jakarta", skuCount: 1, totalQty: 12, lowStockCount: 0, totalValue: 6000000 },
      ],
      serialGroups: [
        { sku: "CAM-001", productName: "Kamera UNV 2MP", warehouseName: "Gudang Jakarta", serials: ["SN-001", "SN-002"] },
      ],
    });
    const serialized = JSON.stringify(doc);
    expect(serialized).toContain("HPP / Unit");
    expect(serialized).toContain("TOTAL NILAI PERSEDIAAN");
    expect(serialized).toContain("SN-001, SN-002");
    expect(serialized).toContain("Budi Gudang");
    expect(serialized).toContain("Pak Bos");
  });

  it("menghasilkan workbook Excel (.xlsx) valid dengan lampiran SN bila diminta", async () => {
    const prisma = makePrismaMock();
    const lh = { resolve: vi.fn().mockResolvedValue(mockLetterhead) };
    const service = new StockPdfService(prisma as never, lh as never);
    const bosUser: RequestUser = { id: 1, role: "BOS", name: "Bos", email: "bos@test.id" };

    const res = await service.generateReportExcel(
      { includeValuation: true, includeSerials: true },
      bosUser,
    );
    expect(res.filename).toMatch(/^laporan-data-gudang-\d{4}-\d{2}-\d{2}\.xlsx$/);
    // File .xlsx adalah arsip ZIP yang diawali signature "PK"
    expect(res.buffer.subarray(0, 2).toString("ascii")).toBe("PK");
  });
});
