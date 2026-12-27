import { describe, expect, it, vi } from "vitest";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { ProductBundlesService } from "./product-bundles.service.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";

const adminUser = { id: 1, role: "ADMIN", name: "Admin", email: "admin@test.com" } as RequestUser;
const warehouseUser = { id: 2, role: "WAREHOUSE", name: "Gudang", email: "gudang@test.com" } as RequestUser;

function makeBundleRow() {
  return {
    id: 10,
    code: "PKT-0001",
    name: "Paket Kamera Outdoor 4 Channel",
    description: "4 Kamera + 4 Kabel + 1 NVR",
    status: "AKTIF",
    createdAt: new Date("2026-12-23T00:00:00Z"),
    updatedAt: new Date("2026-12-23T00:00:00Z"),
    items: [
      {
        id: 1,
        bundleId: 10,
        productId: 101,
        qty: 4,
        unitPrice: 750000,
        notes: null,
        sortOrder: 0,
        product: {
          id: 101,
          sku: "CAM-OUT-01",
          name: "Kamera Outdoor 2MP",
          brand: "Uniview",
          unit: "unit",
          hasSerial: true,
          type: "BARANG",
          purchasePrice: 500000,
          avgCost: 500000,
          status: "AKTIF",
        },
      },
      {
        id: 2,
        bundleId: 10,
        productId: 102,
        qty: 1,
        unitPrice: 1200000,
        notes: "Termasuk adaptor",
        sortOrder: 1,
        product: {
          id: 102,
          sku: "NVR-4CH",
          name: "NVR 4 Channel",
          brand: "Uniview",
          unit: "unit",
          hasSerial: true,
          type: "BARANG",
          purchasePrice: 900000,
          avgCost: 900000,
          status: "AKTIF",
        },
      },
    ],
  };
}

function makePrisma(overrides: Record<string, unknown> = {}) {
  const tx = {
    productBundle: {
      create: vi.fn().mockResolvedValue(makeBundleRow()),
      update: vi.fn().mockResolvedValue(makeBundleRow()),
    },
    productBundleItem: {
      deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    },
  };
  const main = {
    productBundle: {
      findMany: vi.fn().mockResolvedValue([makeBundleRow()]),
      findUnique: vi.fn().mockResolvedValue(null),
      count: vi.fn().mockResolvedValue(0),
      delete: vi.fn().mockResolvedValue({ id: 10 }),
    },
    product: {
      findMany: vi.fn().mockResolvedValue([{ id: 101 }, { id: 102 }]),
    },
    $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    ...overrides,
  };
  return { prisma: { main } as unknown as PrismaService, tx, main };
}

describe("ProductBundlesService", () => {
  it("membuat paket produk dengan kode otomatis dan menghitung total harga untuk admin", async () => {
    const { prisma, tx } = makePrisma();
    const svc = new ProductBundlesService(prisma);

    const res = await svc.create(
      {
        name: "Paket Kamera Outdoor 4 Channel",
        items: [
          { productId: 101, qty: 4, unitPrice: 750000 },
          { productId: 102, qty: 1, unitPrice: 1200000 },
        ],
      },
      adminUser,
    );

    expect(tx.productBundle.create).toHaveBeenCalledTimes(1);
    expect(res.code).toBe("PKT-0001");
    expect(res.itemCount).toBe(2);
    expect(res.totalPrice).toBe(4200000);
    expect(res.items[0].product).toHaveProperty("purchasePrice", 500000);
  });

  it("menyembunyikan harga jual & harga beli untuk role WAREHOUSE", async () => {
    const { prisma } = makePrisma();
    const svc = new ProductBundlesService(prisma);

    const rows = await svc.options(warehouseUser);
    expect(rows).toHaveLength(1);
    expect(rows[0].totalPrice).toBeNull();
    expect(rows[0].items[0].unitPrice).toBeNull();
    expect(rows[0].items[0].product).not.toHaveProperty("purchasePrice");
  });

  it("menolak paket tanpa komponen item", async () => {
    const { prisma } = makePrisma();
    const svc = new ProductBundlesService(prisma);

    await expect(
      svc.create({ name: "Paket Kosong", items: [] }, adminUser),
    ).rejects.toThrow(BadRequestException);
  });

  it("menolak bila ada productId yang tidak ditemukan di Master Barang", async () => {
    const { prisma } = makePrisma({
      product: { findMany: vi.fn().mockResolvedValue([{ id: 101 }]) },
    });
    const svc = new ProductBundlesService(prisma);

    await expect(
      svc.create(
        {
          name: "Paket Invalid",
          items: [
            { productId: 101, qty: 2 },
            { productId: 999, qty: 1 },
          ],
        },
        adminUser,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it("menolak kode paket duplikat", async () => {
    const { prisma } = makePrisma({
      productBundle: {
        findUnique: vi.fn().mockResolvedValue({ id: 99 }),
        count: vi.fn().mockResolvedValue(1),
      },
    });
    const svc = new ProductBundlesService(prisma);

    await expect(
      svc.create(
        {
          code: "PKT-0001",
          name: "Paket Duplikat",
          items: [{ productId: 101, qty: 1 }],
        },
        adminUser,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it("mengganti daftar item saat update dalam satu transaksi", async () => {
    const { prisma, tx } = makePrisma({
      productBundle: {
        findUnique: vi.fn().mockResolvedValue({ id: 10, code: "PKT-0001" }),
      },
    });
    const svc = new ProductBundlesService(prisma);

    await svc.update(
      10,
      {
        name: "Paket Kamera Outdoor 4CH (Rev 2)",
        items: [{ productId: 101, qty: 4, unitPrice: 700000 }],
      },
      adminUser,
    );

    expect(tx.productBundleItem.deleteMany).toHaveBeenCalledWith({ where: { bundleId: 10 } });
    expect(tx.productBundle.update).toHaveBeenCalledTimes(1);
  });
});
