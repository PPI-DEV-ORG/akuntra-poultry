import { BadRequestException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { AccountsService } from "./accounts.service.js";

describe("AccountsService.zeroOut & remove", () => {
  it("zeroOut membuat jurnal koreksi lewat PostingService untuk menolkan saldo kredit (negatif)", async () => {
    const post = vi.fn().mockResolvedValue({ id: 88, number: "JE-2026-0088" });
    const prisma = {
      main: {
        coaAccount: {
          findUnique: vi.fn().mockImplementation(({ where }: any) => {
            if (where.code === "1000.09") {
              return Promise.resolve({ code: "1000.09", name: "Bank Salah", isPostable: true, status: "AKTIF" });
            }
            if (where.code === "1000.02") {
              return Promise.resolve({ code: "1000.02", name: "Bank Utama", isPostable: true, status: "AKTIF" });
            }
            return Promise.resolve(null);
          }),
        },
        journalLine: {
          aggregate: vi.fn().mockResolvedValue({ _sum: { debit: 0, credit: 19000000 } }),
        },
      },
    };

    const service = new AccountsService(prisma as any, { post } as any);
    const res = await service.zeroOut("1000.09", { counterAccountCode: "1000.02" }, 1);

    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({
        source: "MANUAL",
        sourceType: "CoaZeroOut",
        lines: [
          expect.objectContaining({ accountCode: "1000.09", debit: 19000000, credit: 0 }),
          expect.objectContaining({ accountCode: "1000.02", debit: 0, credit: 19000000 }),
        ],
      }),
    );
    expect(res.clearedAmount).toBe(19000000);
    expect(res.journalNumber).toBe("JE-2026-0088");
  });

  it("remove menonaktifkan akun yang pernah dipakai transaksi jika saldonya sudah Rp 0", async () => {
    const update = vi.fn().mockResolvedValue({});
    const prisma = {
      main: {
        coaAccount: {
          findUnique: vi.fn().mockResolvedValue({
            code: "1000.09",
            name: "Bank Salah",
            isSystem: false,
            isPostable: true,
            status: "AKTIF",
          }),
          count: vi.fn().mockResolvedValue(0),
          update,
        },
        journalLine: {
          count: vi.fn().mockResolvedValue(4),
          aggregate: vi.fn().mockResolvedValue({ _sum: { debit: 19000000, credit: 19000000 } }),
        },
        accountMapping: { count: vi.fn().mockResolvedValue(0) },
      },
    };

    const service = new AccountsService(prisma as any);
    const res = await service.remove("1000.09");
    expect(update).toHaveBeenCalledWith({ where: { code: "1000.09" }, data: { status: "NONAKTIF" } });
    expect(res.action).toBe("DEACTIVATED");
  });

  it("remove menolak akun yang saldonya belum Rp 0", async () => {
    const prisma = {
      main: {
        coaAccount: {
          findUnique: vi.fn().mockResolvedValue({
            code: "1000.09",
            name: "Bank Salah",
            isSystem: false,
            isPostable: true,
            status: "AKTIF",
          }),
          count: vi.fn().mockResolvedValue(0),
        },
        journalLine: {
          count: vi.fn().mockResolvedValue(2),
          aggregate: vi.fn().mockResolvedValue({ _sum: { debit: 0, credit: 19000000 } }),
        },
        accountMapping: { count: vi.fn().mockResolvedValue(0) },
      },
    };

    const service = new AccountsService(prisma as any);
    await expect(service.remove("1000.09")).rejects.toThrow(BadRequestException);
  });
});
