import { describe, expect, it, vi } from "vitest";
import { ExpensesService } from "./expenses.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";

const financeUser: RequestUser = {
  id: 1,
  email: "finance@akuntra.test",
  name: "Finance Test",
  role: "FINANCE",
};

function makeHarness(initialExpense: Record<string, any>) {
  let stored = { ...initialExpense };
  const tx = {
    expense: {
      update: vi.fn(async ({ data }: any) => {
        stored = { ...stored, ...data };
        return { ...stored, reporter: { id: stored.reporterId, name: "PM Iqbal" } };
      }),
    },
    expenseCategory: {
      findUnique: vi.fn(async () => ({ id: 10, name: "Bensin", coaAccount: "6202.01" })),
    },
    user: {
      findUnique: vi.fn(async () => ({ name: "PM Iqbal" })),
    },
    survey: { findUnique: vi.fn(async () => null) },
    project: { findUnique: vi.fn(async () => null) },
    deliveryNote: { findUnique: vi.fn(async () => null) },
  };

  const prisma = {
    main: {
      expense: {
        findUnique: vi.fn(async () => ({ ...stored })),
        update: tx.expense.update,
      },
      coaAccount: {
        findUnique: vi.fn(async ({ where }: any) => {
          if (where.code === "1000.01") return { code: "1000.01", name: "Kas Kecil", isCash: true, isPostable: true, status: "AKTIF" };
          if (where.code === "1000.02") return { code: "1000.02", name: "Bank Utama", isCash: true, isPostable: true, status: "AKTIF" };
          if (where.code === "2101") return { code: "2101", name: "Hutang Usaha", isCash: false, isPostable: true, status: "AKTIF" };
          return null;
        }),
      },
      file: { findUnique: vi.fn(async () => null), update: vi.fn(async () => null) },
      $transaction: vi.fn(async (fn: any) => fn(tx)),
    },
  };

  const postingService = {
    post: vi.fn(async (_req?: any, _tx?: any) => ({ id: 1 })),
    repost: vi.fn(async (_req?: any, _tx?: any) => ({ id: 2 })),
    reverse: vi.fn(async () => ({ id: 3 })),
    reverseAllForSource: vi.fn(async () => 0),
  };

  const mappingService = {
    getAll: vi.fn(async () => ({
      CASH_DEFAULT: "1000.02",
      CASH_PETTY: "1000.01",
      EXPENSE_DEFAULT: "6202.07",
      EXPENSE_PAYABLE: "2103",
    })),
  };

  const approvals = {
    onChange: vi.fn(),
    getFor: vi.fn(async () => null),
    decide: vi.fn(async () => null),
    request: vi.fn(async () => null),
  };

  const audit = { log: vi.fn(async () => null) };
  const notifications = { notify: vi.fn(async () => null), dataChange: vi.fn() };

  const service = new ExpensesService(
    prisma as any,
    audit as any,
    notifications as any,
    approvals as any,
    postingService as any,
    mappingService as any,
  );

  return { service, postingService, prisma, tx };
}

describe("ExpensesService — Jurnal Kas Kecil & Ubah Sumber Kas", () => {
  it("memposting jurnal approved & paid (Kredit Kas Kecil 1000.01) di dalam $transaction saat dibayar pakai Kas Kecil", async () => {
    const { service, postingService } = makeHarness({
      id: 42,
      date: new Date("2026-12-02T00:00:00+07:00"),
      reporterId: 5,
      categoryId: 10,
      amount: 150_000,
      description: "Bensin mobil kalya",
      fundingSource: "TALANGAN_PRIBADI",
      paymentMethod: null,
      paidAccountCode: null,
      status: "DILAPORKAN",
      projectId: null,
      surveyId: null,
      pocReportId: null,
      cashAdvanceId: null,
      receiptFileId: null,
      paidFileId: null,
    });

    await service.setStatus(
      42,
      { status: "DIBAYAR", paymentMethod: "Kas Kecil", paidAccountCode: "1000.01" },
      financeUser,
    );

    expect(postingService.post).toHaveBeenCalledTimes(2);
    const paidCall = postingService.post.mock.calls[1]![0] as any;
    expect(paidCall.event).toBe("paid");
    expect(paidCall.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ accountCode: "2103", debit: 150_000 }),
        expect.objectContaining({ accountCode: "1000.01", credit: 150_000 }),
      ]),
    );
  });

  it("tidak menelan error posting jurnal saat setStatus (atomik dalam $transaction)", async () => {
    const { service, postingService } = makeHarness({
      id: 43,
      date: new Date("2026-12-02T00:00:00+07:00"),
      reporterId: 5,
      categoryId: 10,
      amount: 150_000,
      description: "Bensin",
      fundingSource: "TALANGAN_PRIBADI",
      status: "DILAPORKAN",
      cashAdvanceId: null,
    });
    postingService.post.mockRejectedValueOnce(new Error("Periode akuntansi CLOSED"));

    await expect(
      service.setStatus(43, { status: "DIBAYAR", paymentMethod: "Kas Kecil", paidAccountCode: "1000.01" }, financeUser),
    ).rejects.toThrow("Periode akuntansi CLOSED");
  });

  it("mengubah sumber kas (paidAccountCode) pada pengeluaran DIBAYAR memanggil repost ke COA baru", async () => {
    const { service, postingService } = makeHarness({
      id: 44,
      date: new Date("2026-12-02T00:00:00+07:00"),
      paidAt: new Date("2026-12-02T09:00:00+07:00"),
      reporterId: 5,
      categoryId: 10,
      amount: 150_000,
      description: "Bensin mobil kalya",
      fundingSource: "TALANGAN_PRIBADI",
      paymentMethod: "Kas Kecil",
      paidAccountCode: "1000.01",
      status: "DIBAYAR",
      projectId: null,
      surveyId: null,
      pocReportId: null,
      cashAdvanceId: null,
      receiptFileId: null,
      paidFileId: null,
    });

    const updated = await service.update(44, { paidAccountCode: "1000.02" }, financeUser);

    expect(updated.paidAccountCode).toBe("1000.02");
    expect(updated.paymentMethod).toBe("Transfer Bank");
    expect(postingService.repost).toHaveBeenCalledTimes(2);
    const paidRepost = postingService.repost.mock.calls[1]![0] as any;
    expect(paidRepost.event).toBe("paid");
    expect(paidRepost.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ accountCode: "1000.02", credit: 150_000 }),
      ]),
    );
  });

  it("memundurkan status pengeluaran DIBAYAR ke DILAPORKAN membalik semua jurnal & mereset pembayaran", async () => {
    const { service, postingService, tx } = makeHarness({
      id: 45,
      date: new Date("2026-12-10T00:00:00+07:00"),
      paidAt: new Date("2026-12-10T09:00:00+07:00"),
      paidById: 1,
      paidAmount: 107_000,
      reporterId: 5,
      categoryId: 10,
      amount: 107_000,
      description: "Makan Siang Kantor",
      fundingSource: "PETTY_CASH",
      status: "DIBAYAR",
      projectId: null,
      surveyId: null,
      pocReportId: null,
      cashAdvanceId: null,
      receiptFileId: null,
      paidFileId: null,
    });

    await service.setStatus(45, { status: "DILAPORKAN" }, financeUser);

    expect(postingService.reverseAllForSource).toHaveBeenCalledWith(
      "Expense",
      45,
      expect.stringContaining("dikembalikan"),
      financeUser.id,
      tx,
    );
    expect(postingService.post).not.toHaveBeenCalled();
    expect(tx.expense.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "DILAPORKAN", paidAt: null, paidById: null, paidAmount: null }),
      }),
    );
  });

  it("memundurkan pengeluaran biasa DIBAYAR ke DISETUJUI membalik jurnal paid saja", async () => {
    const { service, postingService, tx } = makeHarness({
      id: 46,
      date: new Date("2026-12-10T00:00:00+07:00"),
      paidAt: new Date("2026-12-10T09:00:00+07:00"),
      paidById: 1,
      paidAmount: 150_000,
      reporterId: 5,
      categoryId: 10,
      amount: 150_000,
      description: "Bensin",
      fundingSource: "TALANGAN_PRIBADI",
      status: "DIBAYAR",
      projectId: null,
      surveyId: null,
      pocReportId: null,
      cashAdvanceId: null,
      receiptFileId: null,
      paidFileId: null,
    });

    await service.setStatus(46, { status: "DISETUJUI" }, financeUser);

    expect(postingService.reverse).toHaveBeenCalledWith(
      "Expense",
      46,
      "paid",
      expect.any(String),
      financeUser.id,
      tx,
    );
    expect(postingService.reverseAllForSource).not.toHaveBeenCalled();
    expect(tx.expense.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "DISETUJUI", paidAt: null, reimbursementStatus: "APPROVED" }),
      }),
    );
  });

  it("bulkPayReimbursement menerima akun COA non-kas aktif (mis. Hutang 2101)", async () => {
    const { service, prisma, tx, postingService } = makeHarness({
      id: 90,
      date: new Date("2026-12-23T00:00:00+07:00"),
      reporterId: 5,
      categoryId: 10,
      amount: 250_000,
      description: "Reimbursement Tol",
      fundingSource: "TALANGAN_PRIBADI",
      status: "DISETUJUI",
      cashAdvanceId: null,
    });
    (prisma.main.expense as any).findMany = vi.fn(async () => [
      {
        id: 90,
        date: new Date("2026-12-23T00:00:00+07:00"),
        reporterId: 5,
        reporter: { id: 5, name: "Ilham" },
        categoryId: 10,
        category: { id: 10, name: "Transport", coaAccount: "6202.01" },
        amount: 250_000,
        description: "Reimbursement Tol",
        fundingSource: "TALANGAN_PRIBADI",
        status: "DISETUJUI",
        projectId: null,
      },
    ]);
    (tx as any).approval = {
      findMany: vi.fn(async () => []),
      updateMany: vi.fn(async () => ({ count: 0 })),
    };

    const res = await service.bulkPayReimbursement(
      {
        expenseIds: [90],
        paidAccountCode: "2101",
        paymentMethod: "Hutang Usaha",
      } as any,
      financeUser,
    );

    expect(res.count).toBe(1);
    expect(res.paidAccountCode).toBe("2101");
    expect(postingService.post).toHaveBeenCalledWith(
      expect.objectContaining({
        event: "paid",
        lines: expect.arrayContaining([
          expect.objectContaining({ accountCode: "2101", credit: 250_000 }),
        ]),
      }),
      tx,
    );
  });
});
