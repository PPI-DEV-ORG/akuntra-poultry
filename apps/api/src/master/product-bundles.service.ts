import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { paginate, type PageQuery } from "../common/dto/page-query.js";
import { orderBy, pageSkip, searchWhere } from "../common/utils/query.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import { can } from "../rbac/permissions.js";
import { canSeeProductSellPrice } from "../common/utils/price-privacy.js";
import { ProductBundleDto, type ProductBundleItemDto } from "./dto.js";

const canSeeCost = (user: RequestUser) => can(user.role, "products", "P");

const BUNDLE_INCLUDE = {
  items: {
    orderBy: [{ sortOrder: "asc" as const }, { id: "asc" as const }],
    include: {
      product: {
        select: {
          id: true,
          sku: true,
          name: true,
          brand: true,
          unit: true,
          hasSerial: true,
          type: true,
          purchasePrice: true,
          avgCost: true,
          status: true,
        },
      },
    },
  },
};

type BundleRow = NonNullable<
  Awaited<
    ReturnType<
      PrismaService["main"]["productBundle"]["findFirst"]
    >
  >
> & {
  items: Array<{
    id: number;
    bundleId: number;
    productId: number;
    qty: unknown;
    unitPrice: unknown;
    notes: string | null;
    sortOrder: number;
    product: {
      id: number;
      sku: string;
      name: string;
      brand: string | null;
      unit: string;
      hasSerial: boolean;
      type: string | null;
      purchasePrice: unknown;
      avgCost: unknown;
      status: string;
    };
  }>;
};

@Injectable()
export class ProductBundlesService {
  constructor(private readonly prisma: PrismaService) {}

  private shape(row: BundleRow, user: RequestUser) {
    const showSellPrice = canSeeProductSellPrice(user.role);
    const showCost = canSeeCost(user);

    let totalPrice = 0;
    const items = (row.items ?? []).map((it) => {
      const qtyNum = Number(it.qty ?? 0);
      const overridePrice = it.unitPrice != null ? Number(it.unitPrice) : null;
      const fallbackPrice = Number(it.product?.purchasePrice ?? 0);
      const effectivePrice = overridePrice != null ? overridePrice : fallbackPrice;
      if (showSellPrice) {
        totalPrice += qtyNum * effectivePrice;
      }

      const productBase = {
        id: it.product.id,
        sku: it.product.sku,
        name: it.product.name,
        brand: it.product.brand,
        unit: it.product.unit,
        hasSerial: it.product.hasSerial,
        type: it.product.type,
        status: it.product.status,
        ...(showCost
          ? {
              purchasePrice: Number(it.product.purchasePrice ?? 0),
              avgCost: Number(it.product.avgCost ?? 0),
            }
          : {}),
      };

      return {
        id: it.id,
        productId: it.productId,
        qty: qtyNum,
        unitPrice: showSellPrice ? overridePrice : null,
        notes: it.notes,
        sortOrder: it.sortOrder,
        product: productBase,
      };
    });

    return {
      id: row.id,
      code: row.code,
      name: row.name,
      description: row.description,
      status: row.status,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      itemCount: items.length,
      totalPrice: showSellPrice ? Math.round(totalPrice) : null,
      items,
    };
  }

  private async generateCode(): Promise<string> {
    const count = await this.prisma.main.productBundle.count();
    for (let i = 1; i <= 50; i++) {
      const candidate = `PKT-${String(count + i).padStart(4, "0")}`;
      const exists = await this.prisma.main.productBundle.findUnique({
        where: { code: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    return `PKT-${Date.now().toString().slice(-6)}`;
  }

  private async validateItems(items?: ProductBundleItemDto[]) {
    if (!items || items.length === 0) {
      throw new BadRequestException("Paket produk wajib memiliki minimal 1 barang/jasa.");
    }
    for (const it of items) {
      if (!Number.isFinite(Number(it.qty)) || Number(it.qty) <= 0) {
        throw new BadRequestException("Jumlah (qty) setiap komponen paket harus lebih dari 0.");
      }
      if (it.unitPrice != null && (!Number.isFinite(Number(it.unitPrice)) || Number(it.unitPrice) < 0)) {
        throw new BadRequestException("Harga satuan komponen paket tidak boleh negatif.");
      }
    }
    const productIds = Array.from(new Set(items.map((it) => Number(it.productId))));
    const found = await this.prisma.main.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true },
    });
    const foundSet = new Set(found.map((p) => p.id));
    const missing = productIds.filter((id) => !foundSet.has(id));
    if (missing.length > 0) {
      throw new BadRequestException(`Produk dengan ID ${missing.join(", ")} tidak ditemukan di Master Barang.`);
    }
  }

  async list(q: PageQuery & { status?: string }, user: RequestUser) {
    const where = searchWhere(
      q,
      [
        ["code", "contains"],
        ["name", "contains"],
        ["description", "contains"],
      ],
      q.status && q.status !== "ALL" ? { status: q.status as "AKTIF" | "NONAKTIF" } : {},
    );
    const [rows, total] = await Promise.all([
      this.prisma.main.productBundle.findMany({
        where,
        include: BUNDLE_INCLUDE,
        orderBy: orderBy(q.sort, q.dir ?? "asc", ["name", "code", "createdAt", "updatedAt"], "name"),
        ...pageSkip(q),
      }),
      this.prisma.main.productBundle.count({ where }),
    ]);
    return paginate(
      rows.map((r) => this.shape(r as unknown as BundleRow, user)),
      total,
      q,
    );
  }

  async options(user: RequestUser) {
    const rows = await this.prisma.main.productBundle.findMany({
      where: { status: "AKTIF" },
      include: BUNDLE_INCLUDE,
      orderBy: { name: "asc" },
    });
    return rows.map((r) => this.shape(r as unknown as BundleRow, user));
  }

  async get(id: number, user: RequestUser) {
    const row = await this.prisma.main.productBundle.findUnique({
      where: { id },
      include: BUNDLE_INCLUDE,
    });
    if (!row) throw new NotFoundException("Paket produk tidak ditemukan.");
    return this.shape(row as unknown as BundleRow, user);
  }

  async create(dto: ProductBundleDto, user: RequestUser) {
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException("Nama paket produk wajib diisi.");
    await this.validateItems(dto.items);

    const code = dto.code?.trim() ? dto.code.trim().toUpperCase() : await this.generateCode();
    const dup = await this.prisma.main.productBundle.findUnique({
      where: { code },
      select: { id: true },
    });
    if (dup) throw new ConflictException(`Kode paket "${code}" sudah digunakan.`);

    const created = await this.prisma.main.$transaction(async (tx) => {
      return tx.productBundle.create({
        data: {
          code,
          name,
          description: dto.description?.trim() || null,
          status: dto.status ?? "AKTIF",
          items: {
            create: (dto.items ?? []).map((it, idx) => ({
              productId: Number(it.productId),
              qty: Number(it.qty),
              unitPrice: it.unitPrice != null ? Number(it.unitPrice) : null,
              notes: it.notes?.trim() || null,
              sortOrder: it.sortOrder ?? idx,
            })),
          },
        },
        include: BUNDLE_INCLUDE,
      });
    });

    return this.shape(created as unknown as BundleRow, user);
  }

  async update(id: number, dto: ProductBundleDto, user: RequestUser) {
    const existing = await this.prisma.main.productBundle.findUnique({
      where: { id },
      select: { id: true, code: true },
    });
    if (!existing) throw new NotFoundException("Paket produk tidak ditemukan.");

    const nextCode = dto.code?.trim() ? dto.code.trim().toUpperCase() : undefined;
    if (nextCode && nextCode !== existing.code) {
      const dup = await this.prisma.main.productBundle.findUnique({
        where: { code: nextCode },
        select: { id: true },
      });
      if (dup && dup.id !== id) {
        throw new ConflictException(`Kode paket "${nextCode}" sudah digunakan.`);
      }
    }

    if (dto.name !== undefined && !dto.name.trim()) {
      throw new BadRequestException("Nama paket produk tidak boleh kosong.");
    }

    if (dto.items !== undefined) {
      await this.validateItems(dto.items);
    }

    const updated = await this.prisma.main.$transaction(async (tx) => {
      if (dto.items !== undefined) {
        await tx.productBundleItem.deleteMany({ where: { bundleId: id } });
      }
      return tx.productBundle.update({
        where: { id },
        data: {
          ...(nextCode ? { code: nextCode } : {}),
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() || null } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.items !== undefined
            ? {
                items: {
                  create: dto.items.map((it, idx) => ({
                    productId: Number(it.productId),
                    qty: Number(it.qty),
                    unitPrice: it.unitPrice != null ? Number(it.unitPrice) : null,
                    notes: it.notes?.trim() || null,
                    sortOrder: it.sortOrder ?? idx,
                  })),
                },
              }
            : {}),
        },
        include: BUNDLE_INCLUDE,
      });
    });

    return this.shape(updated as unknown as BundleRow, user);
  }

  async remove(id: number) {
    const existing = await this.prisma.main.productBundle.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException("Paket produk tidak ditemukan.");
    await this.prisma.main.productBundle.delete({ where: { id } });
    return { ok: true, id };
  }
}
