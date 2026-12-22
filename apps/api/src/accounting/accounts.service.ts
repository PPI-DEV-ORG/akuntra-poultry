import { Injectable, BadRequestException, NotFoundException, Optional } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { PostingService } from "./posting.service.js";
import { toWibDateIso } from "../common/utils/wib.js";

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly postingService?: PostingService,
  ) {}

  async list(filters?: {
    isCash?: boolean;
    isPostable?: boolean;
    category?: string;
    search?: string;
    includeInactive?: boolean;
  }) {
    const where: any = {};
    if (!filters?.includeInactive) where.status = "AKTIF";
    if (filters?.isCash !== undefined) where.isCash = filters.isCash;
    if (filters?.isPostable !== undefined) where.isPostable = filters.isPostable;
    if (filters?.category) where.category = filters.category;
    if (filters?.search) {
      where.OR = [
        { code: { contains: filters.search } },
        { name: { contains: filters.search } },
      ];
    }
    return (this.prisma.main as any).coaAccount.findMany({
      where,
      orderBy: { code: "asc" },
    });
  }

  async getByCode(code: string) {
    const acc = await (this.prisma.main as any).coaAccount.findUnique({
      where: { code },
    });
    if (!acc) throw new NotFoundException(`Akun dengan kode ${code} tidak ditemukan.`);
    return acc;
  }

  async create(data: {
    code: string;
    name: string;
    category: string;
    normalBalance: "DEBIT" | "KREDIT";
    parentCode?: string | null;
    isPostable?: boolean;
    isCash?: boolean;
  }) {
    const code = data.code.trim();
    const name = data.name.trim();
    const parentCode = data.parentCode?.trim() || null;

    const existing = await (this.prisma.main as any).coaAccount.findUnique({
      where: { code },
    });
    if (existing) throw new BadRequestException(`Kode akun ${code} sudah digunakan.`);

    if (parentCode) {
      const parentExists = await (this.prisma.main as any).coaAccount.findUnique({
        where: { code: parentCode },
      });
      if (!parentExists) {
        throw new BadRequestException(`Akun induk dengan kode ${parentCode} tidak ditemukan.`);
      }
    }

    return (this.prisma.main as any).coaAccount.create({
      data: {
        code,
        name,
        category: data.category,
        normalBalance: data.normalBalance,
        parentCode,
        isPostable: data.isPostable ?? true,
        isCash: data.isCash ?? false,
        isSystem: false,
        status: "AKTIF",
      },
    });
  }

  async getEditInfo(code: string) {
    const account = await this.getByCode(code);
    const main = this.prisma.main as any;
    const [journalLineCount, mappingCount, childCount] = await Promise.all([
      main.journalLine.count({ where: { accountCode: code } }),
      main.accountMapping.count({ where: { accountCode: code } }),
      main.coaAccount.count({ where: { parentCode: code } }),
    ]);

    const hasTransactions = journalLineCount > 0;
    const isSystem = Boolean(account.isSystem);
    const isMapped = mappingCount > 0;
    const hasChildren = childCount > 0;
    const canEditStructure = !hasTransactions && !isSystem && !isMapped && !hasChildren;

    const reasons: string[] = [];
    if (hasTransactions) reasons.push(`sudah memiliki ${journalLineCount} transaksi jurnal`);
    if (isSystem) reasons.push("merupakan akun sistem bawaan");
    if (isMapped) reasons.push("digunakan pada pemetaan akun otomatis");
    if (hasChildren) reasons.push(`memiliki ${childCount} sub-akun turunan`);

    return {
      ...account,
      hasTransactions,
      journalLineCount,
      isSystem,
      isMapped,
      hasChildren,
      childCount,
      canEditStructure,
      lockReason: reasons.length > 0 ? reasons.join(", ") : null,
    };
  }

  async update(
    code: string,
    data: Partial<{
      name: string;
      category: string;
      normalBalance: "DEBIT" | "KREDIT";
      parentCode: string | null;
      isPostable: boolean;
      isCash: boolean;
      status: string;
    }>,
  ) {
    const info = await this.getEditInfo(code);
    const main = this.prisma.main as any;

    if (data.name !== undefined && !data.name.trim()) {
      throw new BadRequestException("Nama akun tidak boleh kosong.");
    }

    const normalizedParent =
      data.parentCode === undefined
        ? undefined
        : data.parentCode && data.parentCode.trim()
          ? data.parentCode.trim()
          : null;

    const categoryChanged = data.category !== undefined && data.category !== info.category;
    const normalBalanceChanged =
      data.normalBalance !== undefined && data.normalBalance !== info.normalBalance;
    const parentChanged =
      normalizedParent !== undefined && normalizedParent !== (info.parentCode ?? null);

    if (!info.canEditStructure && (categoryChanged || normalBalanceChanged || parentChanged)) {
      throw new BadRequestException(
        `Hanya nama akun yang dapat diubah karena akun ini ${info.lockReason}.`,
      );
    }

    if (normalizedParent !== undefined && normalizedParent !== null) {
      if (normalizedParent === code) {
        throw new BadRequestException("Akun tidak dapat menjadi induk (parent) bagi dirinya sendiri.");
      }
      const parentExists = await main.coaAccount.findUnique({ where: { code: normalizedParent } });
      if (!parentExists) {
        throw new BadRequestException(`Akun induk dengan kode ${normalizedParent} tidak ditemukan.`);
      }
    }

    if (info.isSystem && data.isPostable === false && info.isPostable === true) {
      throw new BadRequestException("Akun sistem utama tidak dapat diubah menjadi non-postable.");
    }

    const updateData: Record<string, unknown> = {};
    if (data.name !== undefined) updateData.name = data.name.trim();
    if (data.category !== undefined) updateData.category = data.category;
    if (data.normalBalance !== undefined) updateData.normalBalance = data.normalBalance;
    if (normalizedParent !== undefined) updateData.parentCode = normalizedParent;
    if (data.isPostable !== undefined) updateData.isPostable = data.isPostable;
    if (data.isCash !== undefined) updateData.isCash = data.isCash;
    if (data.status !== undefined) updateData.status = data.status;

    return main.coaAccount.update({
      where: { code },
      data: updateData,
    });
  }

  /** Hitung saldo bersih debit (totalDebit - totalCredit) dari seluruh jurnal POSTED pada akun tertentu. */
  private async computePostedNetDebit(code: string): Promise<number> {
    const agg = await (this.prisma.main as any).journalLine.aggregate({
      where: {
        accountCode: code,
        entry: { status: "POSTED" },
      },
      _sum: { debit: true, credit: true },
    });
    const debit = Number(agg?._sum?.debit ?? 0);
    const credit = Number(agg?._sum?.credit ?? 0);
    return Math.round((debit - credit) * 100) / 100;
  }

  /**
   * Nol-kan saldo akhir suatu akun COA melalui Jurnal Koreksi resmi (PostingService)
   * dengan memindahkan saldonya ke akun lawan agar Neraca tetap balance.
   */
  async zeroOut(
    code: string,
    dto: { counterAccountCode: string; date?: string; memo?: string },
    userId?: number,
  ) {
    if (!this.postingService) {
      throw new BadRequestException("Layanan posting jurnal tidak tersedia.");
    }
    const sourceCode = code.trim();
    const counterCode = dto.counterAccountCode.trim();
    if (sourceCode === counterCode) {
      throw new BadRequestException("Akun lawan tidak boleh sama dengan akun yang akan dinolkan.");
    }

    const [sourceAcc, counterAcc] = await Promise.all([
      this.getByCode(sourceCode),
      this.getByCode(counterCode),
    ]);
    if (!sourceAcc.isPostable) {
      throw new BadRequestException(`Akun header [${sourceCode}] tidak dapat diposting langsung.`);
    }
    if (!counterAcc.isPostable || counterAcc.status !== "AKTIF") {
      throw new BadRequestException(
        `Akun lawan [${counterCode}] harus berstatus AKTIF dan postable.`,
      );
    }

    const netDebit = await this.computePostedNetDebit(sourceCode);
    const amount = Math.round(Math.abs(netDebit));
    if (amount <= 0) {
      throw new BadRequestException(`Saldo akun [${sourceCode}] ${sourceAcc.name} sudah Rp 0.`);
    }

    const entryDate = dto.date ? new Date(dto.date) : new Date(`${toWibDateIso()}T00:00:00.000Z`);
    const memoText =
      dto.memo?.trim() ||
      `Koreksi nol-kan saldo akun [${sourceCode}] ${sourceAcc.name} ke [${counterCode}] ${counterAcc.name}`;

    const lines =
      netDebit > 0
        ? [
            {
              accountCode: counterCode,
              debit: amount,
              credit: 0,
              memo: memoText,
            },
            {
              accountCode: sourceCode,
              debit: 0,
              credit: amount,
              memo: memoText,
            },
          ]
        : [
            {
              accountCode: sourceCode,
              debit: amount,
              credit: 0,
              memo: memoText,
            },
            {
              accountCode: counterCode,
              debit: 0,
              credit: amount,
              memo: memoText,
            },
          ];

    const journal = await this.postingService.post({
      date: entryDate,
      source: "MANUAL",
      sourceType: "CoaZeroOut",
      memo: memoText,
      refNo: `ZERO-${sourceCode}`,
      createdById: userId ?? null,
      lines,
    });

    return {
      success: true,
      code: sourceCode,
      counterAccountCode: counterCode,
      clearedAmount: amount,
      journalId: journal?.id ?? null,
      journalNumber: journal?.number ?? null,
    };
  }

  /**
   * Hapus permanen akun COA bila belum pernah dipakai transaksi (0 jurnal),
   * atau nonaktifkan (arsipkan) bila pernah dipakai transaksi dan saldo akhirnya sudah Rp 0.
   */
  async remove(code: string) {
    const info = await this.getEditInfo(code);
    const main = this.prisma.main as any;

    if (info.isSystem) {
      throw new BadRequestException(
        `Akun [${code}] ${info.name} merupakan akun sistem bawaan dan tidak dapat dihapus.`,
      );
    }
    if (info.isMapped) {
      throw new BadRequestException(
        `Akun [${code}] ${info.name} sedang digunakan pada pemetaan akun otomatis (AccountMapping). Ubah pemetaan terlebih dahulu.`,
      );
    }
    if (info.hasChildren) {
      throw new BadRequestException(
        `Akun [${code}] ${info.name} masih memiliki ${info.childCount} sub-akun turunan.`,
      );
    }

    if (info.journalLineCount === 0) {
      await main.coaAccount.delete({ where: { code } });
      return {
        action: "DELETED" as const,
        code,
        message: `Akun [${code}] ${info.name} berhasil dihapus permanen.`,
      };
    }

    const netDebit = await this.computePostedNetDebit(code);
    if (Math.round(Math.abs(netDebit)) > 0) {
      throw new BadRequestException(
        `Saldo akun [${code}] ${info.name} masih Rp ${Math.round(Math.abs(netDebit)).toLocaleString("id-ID")}. Nol-kan saldo terlebih dahulu lewat Jurnal Koreksi sebelum menonaktifkan akun.`,
      );
    }

    await main.coaAccount.update({
      where: { code },
      data: { status: "NONAKTIF" },
    });
    return {
      action: "DEACTIVATED" as const,
      code,
      message: `Akun [${code}] ${info.name} memiliki histori jurnal dengan saldo Rp 0, sehingga dinonaktifkan (diarsipkan dari daftar COA aktif).`,
    };
  }
}
