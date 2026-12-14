import { describe, expect, it, vi } from "vitest";
import { AccountingReportService } from "./accounting-report.service.js";

describe("AccountingReportService.getBalanceSheet (Aset Tetap, Aset Biologis & Kontra-Aset)", () => {
  it("menyertakan Aset Tidak Lancar & Aset Biologis dan menegasikan Kontra-Aset agar Neraca 100% seimbang", async () => {
    const accounts = [
      { code: "1000.02", name: "Bank Operasional", category: "Aset Lancar", normalBalance: "DEBIT" },
      { code: "1502", name: "Bangunan & Kandang", category: "Aset Tidak Lancar", normalBalance: "DEBIT" },
      { code: "1591", name: "Akum. Penyusutan Kandang", category: "Aset Tidak Lancar", normalBalance: "KREDIT" },
      { code: "1510", name: "Aset Biologis — Pullet", category: "Aset Biologis", normalBalance: "DEBIT" },
      { code: "1511", name: "Akum. Amortisasi Aset Biologis", category: "Aset Biologis", normalBalance: "KREDIT" },
      { code: "210102", name: "Hutang Usaha", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT" },
      { code: "3101", name: "Modal Disetor", category: "Ekuitas", normalBalance: "KREDIT" },
    ];

    const journalLines = [
      // Modal awal tunai Rp 500.000.000
      { accountCode: "1000.02", debit: 500_000_000, credit: 0, account: accounts[0] },
      { accountCode: "3101", debit: 0, credit: 500_000_000, account: accounts[6] },
      // Beli kandang Rp 300.000.000 tunai
      { accountCode: "1502", debit: 300_000_000, credit: 0, account: accounts[1] },
      { accountCode: "1000.02", debit: 0, credit: 300_000_000, account: accounts[0] },
      // Penyusutan kandang Rp 5.000.000 (Beban Operasional vs Kontra-Aset 1591)
      { accountCode: "6101", debit: 5_000_000, credit: 0, account: { code: "6101", category: "Beban Operasional", normalBalance: "DEBIT" } },
      { accountCode: "1591", debit: 0, credit: 5_000_000, account: accounts[2] },
      // Setup Batch Pullet W13 Rp 415.000.000 hutang (EVT-01)
      { accountCode: "1510", debit: 415_000_000, credit: 0, account: accounts[3] },
      { accountCode: "210102", debit: 0, credit: 415_000_000, account: accounts[5] },
      // Amortisasi Aset Biologis Rp 25.000.000 (Beban Pokok vs Kontra-Aset 1511)
      { accountCode: "5201", debit: 25_000_000, credit: 0, account: { code: "5201", category: "Beban Pokok (HPP)", normalBalance: "DEBIT" } },
      { accountCode: "1511", debit: 0, credit: 25_000_000, account: accounts[4] },
    ];

    const mockPrisma: any = {
      main: {
        coaAccount: { findMany: vi.fn().mockResolvedValue(accounts) },
        journalLine: { findMany: vi.fn().mockResolvedValue(journalLines) },
      },
    };

    const service = new AccountingReportService(mockPrisma);
    const bs = await service.getBalanceSheet({ asOfDate: "2026-12-31" });

    // Pastikan query menyertakan "Aset Tidak Lancar" dan "Aset Biologis"
    const whereArg = mockPrisma.main.coaAccount.findMany.mock.calls[0][0].where;
    expect(whereArg.category.in).toContain("Aset Tidak Lancar");
    expect(whereArg.category.in).toContain("Aset Biologis");

    // Kontra-Aset harus negatif
    const accumDep = bs.assets.items.find((i: any) => i.code === "1591");
    const accumAmort = bs.assets.items.find((i: any) => i.code === "1511");
    expect(accumDep?.amount).toBe(-5_000_000);
    expect(accumAmort?.amount).toBe(-25_000_000);

    // Total Aset = 200jt (Kas) + 300jt (Kandang) - 5jt (Akum Kandang) + 415jt (Pullet) - 25jt (Akum Pullet) = 885jt
    expect(bs.assets.total).toBe(885_000_000);
    // Total Kewajiban = 415jt; Total Ekuitas = 500jt - 30jt rugi berjalan = 470jt; L+E = 885jt
    expect(bs.liabilities.total).toBe(415_000_000);
    expect(bs.equity.total).toBe(470_000_000);
    expect(bs.totalLiabilitiesAndEquity).toBe(885_000_000);
    expect(bs.isBalanced).toBe(true);
    expect(bs.difference).toBe(0);
  });
});
