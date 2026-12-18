import { describe, expect, it, vi } from "vitest";
import { AccountingReportService } from "./accounting-report.service.js";

describe("AccountingReportService — reversal net zero", () => {
  it("neraca & trial balance menyertakan jurnal REVERSED agar pasangan jurnal asli + reversal bernilai 0", async () => {
    const capturedWheres: any[] = [];
    const accounts = [
      { code: "1000.01", name: "Kas Kecil", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: true, parentCode: "1000", status: "AKTIF" },
      { code: "1000.02", name: "Bank Mandiri PT GMP", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: true, parentCode: "1000", status: "AKTIF" },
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
});
