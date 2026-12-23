import { describe, expect, it, vi } from "vitest";
import { AccountingReportService } from "./accounting-report.service.js";

describe("AccountingReportService — reversal net zero", () => {
  it("neraca & trial balance menyertakan jurnal REVERSED agar pasangan jurnal asli + reversal bernilai 0", async () => {
    const capturedWheres: any[] = [];
    const accounts = [
      { code: "1000.01", name: "Kas Kecil", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: true, parentCode: "1000", status: "AKTIF" },
      { code: "1000.02", name: "Bank Utama", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: true, parentCode: "1000", status: "AKTIF" },
      { code: "2103", name: "Hutang Biaya", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, parentCode: null, status: "AKTIF" },
    ];
    // Simulasi: EXP-010/PAY awalnya Cr 1000.02 100rb (status REVERSED), dibalik Dr 1000.02 100rb (status POSTED), lalu diposting ulang Cr 1000.01 100rb (status POSTED)
    const allLines = [
      { accountCode: "2103", debit: 100_000, credit: 0, entryStatus: "REVERSED", account: accounts[2] },
      { accountCode: "1000.02", debit: 0, credit: 100_000, entryStatus: "REVERSED", account: accounts[1] },
      { accountCode: "2103", debit: 0, credit: 100_000, entryStatus: "POSTED", account: accounts[2] },
      { accountCode: "1000.02", debit: 100_000, credit: 0, entryStatus: "POSTED", account: accounts[1] },
      { accountCode: "2103", debit: 100_000, credit: 0, entryStatus: "POSTED", account: accounts[2] },
      { accountCode: "1000.01", debit: 0, credit: 100_000, entryStatus: "POSTED", account: accounts[0] },
    ];

    const prisma = {
      main: {
        coaAccount: { findMany: vi.fn(async () => accounts) },
        journalLine: {
          findMany: vi.fn(async ({ where }: any) => {
            capturedWheres.push(where);
            const allowed: string[] = Array.isArray(where?.entry?.status?.in)
              ? where.entry.status.in
              : typeof where?.entry?.status === "string"
                ? [where.entry.status]
                : ["POSTED", "REVERSED"];
            return allLines.filter((l) => allowed.includes(l.entryStatus));
          }),
        },
      },
    } as any;

    const svc = new AccountingReportService(prisma);
    const bs = await svc.getBalanceSheet({});
    const tb = await svc.getTrialBalance({});

    // Pastikan query menyertakan POSTED dan REVERSED
    expect(capturedWheres[0]?.entry?.status?.in).toEqual(["POSTED", "REVERSED"]);
    expect(capturedWheres[1]?.entry?.status?.in).toEqual(["POSTED", "REVERSED"]);

    // Bank Mandiri (1000.02) harus 0, bukan +100.000; Kas Kecil (1000.01) = -100.000
    const mandiriBs = bs.assets.items.find((a: any) => a.code === "1000.02");
    const kasKecilBs = bs.assets.items.find((a: any) => a.code === "1000.01");
    expect(mandiriBs?.amount ?? 0).toBe(0);
    expect(kasKecilBs?.amount).toBe(-100_000);

    const mandiriTb = tb.rows.find((r: any) => r.code === "1000.02");
    expect(mandiriTb?.balanceDebit).toBe(0);
    expect(mandiriTb?.balanceCredit).toBe(0);
  });

  it("neraca mengurangi Prive (normalBalance DEBIT di Ekuitas) dan Akumulasi Penyusutan (KREDIT di Aset) agar tetap balance", async () => {
    const accounts = [
      { code: "1000.02", name: "Bank Utama", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: true, parentCode: "1000", status: "AKTIF" },
      { code: "1505", name: "Kendaraan", category: "Aset Tetap", normalBalance: "DEBIT", isPostable: true, isCash: false, parentCode: "1500", status: "AKTIF" },
      { code: "1515", name: "Akumulasi Penyusutan Kendaraan", category: "Aset Tetap", normalBalance: "KREDIT", isPostable: true, isCash: false, parentCode: "1500", status: "AKTIF" },
      { code: "2101", name: "Hutang Usaha", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, parentCode: "2000", status: "AKTIF" },
      { code: "3000.05", name: "Prive / Penarikan Owner", category: "Ekuitas", normalBalance: "DEBIT", isPostable: true, isCash: false, parentCode: "3000", status: "AKTIF" },
      { code: "4000.01", name: "Pendapatan Penjualan", category: "Pendapatan", normalBalance: "KREDIT", isPostable: true, isCash: false, parentCode: "4000", status: "AKTIF" },
    ];
    // Jurnal seimbang:
    // 1. Pendapatan masuk bank: Dr Bank 208.621.851, Cr Pendapatan 208.621.851
    // 2. Beli kendaraan kredit: Dr Kendaraan 12.802.694, Cr Hutang Usaha 12.802.694
    // 3. Prive owner: Dr Prive 1.600.000, Cr Bank 1.600.000
    // Total Aktiva = (208.621.851 - 1.600.000) + 12.802.694 = 219.824.545
    // Total Kewajiban = 12.802.694; Ekuitas = 208.621.851 - 1.600.000 = 207.021.851
    // Total Pasiva = 219.824.545 -> BALANCE!
    const lines = [
      { accountCode: "1000.02", debit: 208_621_851, credit: 0, account: accounts[0] },
      { accountCode: "4000.01", debit: 0, credit: 208_621_851, account: accounts[5] },
      { accountCode: "1505", debit: 12_802_694, credit: 0, account: accounts[1] },
      { accountCode: "2101", debit: 0, credit: 12_802_694, account: accounts[3] },
      { accountCode: "3000.05", debit: 1_600_000, credit: 0, account: accounts[4] },
      { accountCode: "1000.02", debit: 0, credit: 1_600_000, account: accounts[0] },
    ];

    const prisma = {
      main: {
        coaAccount: { findMany: vi.fn(async () => accounts.filter((a) => a.category !== "Pendapatan")) },
        journalLine: { findMany: vi.fn(async () => lines) },
      },
    } as any;

    const svc = new AccountingReportService(prisma);
    const bs = await svc.getBalanceSheet({});

    const priveRow = bs.equity.items.find((e: any) => e.code === "3000.05");
    expect(priveRow?.amount).toBe(-1_600_000);
    expect(bs.equity.total).toBe(207_021_851);
    expect(bs.assets.total).toBe(219_824_545);
    expect(bs.totalLiabilitiesAndEquity).toBe(219_824_545);
    expect(bs.isBalanced).toBe(true);
    expect(bs.difference).toBe(0);
  });
});
