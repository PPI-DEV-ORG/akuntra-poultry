import { Injectable, BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";

@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(filters?: { isCash?: boolean; isPostable?: boolean; category?: string; search?: string }) {
    const where: any = {};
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
}
