import { describe, it, expect, vi, beforeEach } from "vitest";
import { BadRequestException } from "@nestjs/common";
import { AccountsService } from "./accounts.service.js";

describe("AccountsService (Edit COA Guard)", () => {
  let service: AccountsService;
  let mockPrisma: any;

  const baseAccount = {
    id: 10,
    code: "1000.09",
    name: "Bank Mandiri Operasional",
    category: "Aset Lancar",
    normalBalance: "DEBIT" as const,
    parentCode: "1000",
    isPostable: true,
    isCash: true,
    isSystem: false,
    status: "AKTIF",
  };

  beforeEach(() => {
    mockPrisma = {
      main: {
        coaAccount: {
          findUnique: vi.fn().mockImplementation(async ({ where }: any) => {
            if (where.code === baseAccount.code) return { ...baseAccount };
            if (where.code === "1000" || where.code === "6201") {
              return { code: where.code, name: "Parent" };
            }
            return null;
          }),
          count: vi.fn().mockResolvedValue(0),
          update: vi.fn().mockImplementation(async ({ where, data }: any) => ({
            ...baseAccount,
            code: where.code,
            ...data,
          })),
        },
        journalLine: {
          count: vi.fn().mockResolvedValue(0),
        },
        accountMapping: {
          count: vi.fn().mockResolvedValue(0),
        },
      },
    };
    service = new AccountsService(mockPrisma);
  });

  it("mengizinkan ubah nama, kategori, saldo normal, dan parent saat akun custom belum punya transaksi", async () => {
    const res = await service.update(baseAccount.code, {
      name: "  Beban Server Baru  ",
      category: "Beban Operasional",
      normalBalance: "DEBIT",
      parentCode: "6201",
    });

    expect(res.name).toBe("Beban Server Baru");
    expect(res.category).toBe("Beban Operasional");
    expect(res.parentCode).toBe("6201");
    expect(mockPrisma.main.coaAccount.update).toHaveBeenCalledTimes(1);
  });

  it("menolak ubah kategori/saldo normal/parent jika akun sudah punya transaksi jurnal, tetapi mengizinkan ubah nama", async () => {
    mockPrisma.main.journalLine.count.mockResolvedValue(3);

    await expect(
      service.update(baseAccount.code, {
        name: "Bank Mandiri Renamed",
        category: "Beban Operasional",
      }),
    ).rejects.toThrow(BadRequestException);

    const renamed = await service.update(baseAccount.code, {
      name: "Bank Mandiri Renamed",
      category: baseAccount.category,
      normalBalance: baseAccount.normalBalance,
      parentCode: baseAccount.parentCode,
    });
    expect(renamed.name).toBe("Bank Mandiri Renamed");
  });

  it("menolak ubah struktur jika akun adalah akun sistem, tetapi mengizinkan ubah nama", async () => {
    mockPrisma.main.coaAccount.findUnique.mockResolvedValueOnce({
      ...baseAccount,
      isSystem: true,
    });

    await expect(
      service.update(baseAccount.code, { normalBalance: "KREDIT" }),
    ).rejects.toThrow(BadRequestException);
  });

  it("menolak ubah struktur jika akun dipakai di AccountMapping atau punya sub-akun", async () => {
    mockPrisma.main.accountMapping.count.mockResolvedValueOnce(1);
    await expect(
      service.update(baseAccount.code, { parentCode: null }),
    ).rejects.toThrow(BadRequestException);

    mockPrisma.main.coaAccount.count.mockResolvedValueOnce(2);
    await expect(
      service.update(baseAccount.code, { category: "Ekuitas" }),
    ).rejects.toThrow(BadRequestException);
  });

  it("menolak jika parentCode sama dengan kode akun sendiri", async () => {
    await expect(
      service.update(baseAccount.code, { parentCode: baseAccount.code }),
    ).rejects.toThrow(BadRequestException);
  });
});
