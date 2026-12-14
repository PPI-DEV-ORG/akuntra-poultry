import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { can, hasMenu } from "./permissions.js";
import { ROLE_MODULE_KEYS, STANDARD_ROLES } from "./role-matrix.js";

describe("Matriks hak akses standar", () => {
  it("file matriks API & mobile identik (tidak boleh beda sendiri)", () => {
    const api = readFileSync(fileURLToPath(new URL("./role-matrix.ts", import.meta.url)), "utf8");
    const mobile = readFileSync(
      fileURLToPath(new URL("../../../mobile/src/constants/role-matrix.ts", import.meta.url)),
      "utf8",
    );
    expect(mobile.replace(/\r\n/g, "\n")).toBe(api.replace(/\r\n/g, "\n"));
  });

  it("hanya memakai kunci modul & kode aksi yang dikenal", () => {
    for (const [code, r] of Object.entries(STANDARD_ROLES)) {
      for (const [mod, acts] of Object.entries(r.permissions)) {
        expect(ROLE_MODULE_KEYS as readonly string[], `${code}.${mod}`).toContain(mod);
        expect(acts, `${code}.${mod}`).toMatch(/^[MLCUAPVE]*$/);
        if (/[CUAPVE]/.test(acts)) expect(acts, `${code}.${mod}: aksi tanpa Lihat`).toContain("L");
      }
    }
  });
});

/** [role, modul API (seperti di @Require), aksi, boleh?] */
const EXPECT: Array<[string, string, string, boolean]> = [
  // Semua karyawan: absen, ajukan pengeluaran, lihat dashboard, pilih rekan kerja di form
  ...["SALES", "PM", "TEKNISI", "SE", "PROCUREMENT", "FINANCE", "GUDANG", "HR"].flatMap((r) => [
    [r, "attendance", "C", true] as [string, string, string, boolean],
    [r, "expenses", "C", true] as [string, string, string, boolean],
    [r, "dashboard", "L", true] as [string, string, string, boolean],
    [r, "users", "L", true] as [string, string, string, boolean],
  ]),
  // Kelola gaji hanya HR & Finance (dulu karyawan biasa bisa generate slip gaji)
  ["SALES", "payroll", "V", false], ["TEKNISI", "payroll", "V", false], ["GUDANG", "payroll", "V", false],
  ["HR", "payroll", "V", true], ["FINANCE", "payroll", "V", true],
  ["SALES", "attendance", "U", false], ["HR", "attendance", "U", true],

  // Sales
  ["SALES", "leads", "C", true], ["SALES", "quotations", "C", true], ["SALES", "poClient", "C", true],
  ["SALES", "financeOut", "C", true], ["SALES", "customers", "C", true], ["SALES", "surveys", "C", true],
  ["SALES", "procurement", "C", false], ["SALES", "accounting", "C", false], ["SALES", "stock", "U", false],
  ["SALES", "approvals", "V", false], ["SALES", "settings", "U", false], ["SALES", "users", "C", false],

  // Project Manager
  ["PM", "projects", "U", true], ["PM", "tasks", "C", true], ["PM", "requests", "C", true],
  ["PM", "delivery", "C", true], ["PM", "approvals", "V", true], ["PM", "projects", "P", false],
  ["PM", "financeOut", "C", false], ["PM", "procurement", "C", false], ["PM", "accounting", "C", false],

  // Teknisi
  ["TEKNISI", "tasks", "U", true], ["TEKNISI", "tasks", "C", false], ["TEKNISI", "requests", "C", true],
  ["TEKNISI", "surveys", "U", true], ["TEKNISI", "delivery", "U", true], ["TEKNISI", "projects", "U", false],
  ["TEKNISI", "approvals", "V", false], ["TEKNISI", "financeOut", "L", false],

  // System Engineer / Presales
  ["SE", "pocReports", "C", true], ["SE", "visitReports", "C", true], ["SE", "projects", "U", false],

  // Procurement
  ["PROCUREMENT", "procurement", "C", true], ["PROCUREMENT", "procurement", "U", true],
  ["PROCUREMENT", "shipments", "U", true], ["PROCUREMENT", "receiving", "U", true],
  ["PROCUREMENT", "suppliers", "C", true], ["PROCUREMENT", "products", "C", true], ["PROCUREMENT", "approvals", "V", true],
  ["PROCUREMENT", "financeOut", "C", false], ["PROCUREMENT", "accounting", "C", false],

  // Finance
  ["FINANCE", "financeOut", "C", true], ["FINANCE", "financeOut", "U", true], ["FINANCE", "accounting", "C", true],
  ["FINANCE", "accounting", "V", true], ["FINANCE", "expenses", "V", true], ["FINANCE", "procurement", "U", true],
  ["FINANCE", "poClient", "C", true], ["FINANCE", "approvals", "V", true],
  ["FINANCE", "users", "C", false], ["FINANCE", "stock", "C", false],

  // Admin Gudang
  ["GUDANG", "stock", "C", true], ["GUDANG", "receiving", "C", true], ["GUDANG", "delivery", "C", true],
  ["GUDANG", "opname", "C", true], ["GUDANG", "warehouses", "L", true], ["GUDANG", "warehouses", "C", false], ["GUDANG", "approvals", "V", false],
  ["GUDANG", "fixedAssets", "L", false], ["GUDANG", "maintenance", "L", false], ["GUDANG", "maintenanceReports", "L", false],
  // v5: Gudang tanpa Persetujuan, Pembelian, Keuangan & Proyek; tetap pengeluaran / petty cash sendiri
  ["GUDANG", "receiving", "V", false], ["GUDANG", "requests", "C", false], ["GUDANG", "requests", "U", true],
  ["GUDANG", "invoices", "L", false], ["GUDANG", "expenses", "C", true], ["GUDANG", "expenses", "L", true],
  ["GUDANG", "procurement", "U", false], ["GUDANG", "financeOut", "C", false], ["GUDANG", "accounting", "L", false],

  // HR
  ["HR", "users", "C", true], ["HR", "financeOut", "L", false], ["HR", "procurement", "C", false],
  ["HR", "reports", "L", false],

  // v3: laporan keuangan / buku besar hanya Finance & pimpinan
  ...["ADMIN", "SALES", "PM", "TEKNISI", "SE", "PROCUREMENT", "GUDANG", "HR"].map(
    (r) => [r, "accounting", "L", false] as [string, string, string, boolean],
  ),
  ["FINANCE", "accounting", "L", true], ["BOS", "accounting", "L", true], ["SUPER_ADMIN", "accounting", "L", true],
  // Kelola gaji bukan tugas Admin; harga beli bukan tugas Gudang; PM tidak mengelola prospek
  ["ADMIN", "payroll", "V", false], ["ADMIN", "users", "C", true], ["ADMIN", "procurement", "U", true],
  ["GUDANG", "products", "P", false], ["PROCUREMENT", "products", "P", true],
  ["PM", "leads", "C", false],

  // v13: pemisahan tugas — PO dibuat Procurement, Finance hanya setujui/lunasi PO & catat/bayar tagihan supplier
  ["FINANCE", "procurement", "C", false], ["FINANCE", "procurement", "V", true],
  ["FINANCE", "supplierBills", "C", true], ["FINANCE", "supplierBills", "U", true], ["FINANCE", "supplierBills", "V", true],
  ["PROCUREMENT", "supplierBills", "C", true], ["PROCUREMENT", "supplierBills", "V", false],
  ["GUDANG", "supplierBills", "L", false], ["SALES", "supplierBills", "C", false],
  ["ADMIN", "procurement", "C", true], ["ADMIN", "supplierBills", "C", true], ["BOS", "procurement", "C", true],

  // v14: Auditor (read-only & ekspor seluruh modul, tanpa hak transaksi)
  ["AUDITOR", "accounting", "L", true], ["AUDITOR", "accounting", "P", true], ["AUDITOR", "accounting", "C", false],
  ["AUDITOR", "accounting", "V", false], ["AUDITOR", "contracts", "L", true], ["AUDITOR", "contracts", "C", false],
  ["AUDITOR", "audit", "L", true], ["AUDITOR", "fileManagement", "L", true], ["AUDITOR", "fileManagement", "C", false],
  ["AUDITOR", "financeOut", "C", false], ["AUDITOR", "procurement", "C", false], ["AUDITOR", "approvals", "V", false],

  // v14: Legal (draf & review kontrak serta dokumen legalitas, tanpa eksekusi akuntansi)
  ["LEGAL", "contracts", "C", true], ["LEGAL", "contracts", "U", true], ["LEGAL", "contracts", "V", false],
  ["LEGAL", "fileManagement", "C", true], ["LEGAL", "fileManagement", "U", true],
  ["LEGAL", "customers", "L", true], ["LEGAL", "suppliers", "L", true],
  ["LEGAL", "accounting", "L", false], ["LEGAL", "financeOut", "C", false], ["LEGAL", "procurement", "C", false],

  // v20: Layer Poultry (PSAK 69) & peran standar KANDANG
  ["KANDANG", "poultryBatches", "L", true], ["KANDANG", "poultryBatches", "P", false], ["KANDANG", "poultryBatches", "C", false],
  ["KANDANG", "poultryDailyLogs", "C", true], ["KANDANG", "poultryDailyLogs", "U", true],
  ["KANDANG", "poultrySorting", "L", false], ["KANDANG", "poultrySales", "L", false], ["KANDANG", "poultryAnalytics", "L", false],
  ["KANDANG", "accounting", "L", false], ["KANDANG", "invoices", "L", false], ["KANDANG", "approvals", "V", false],
  ["GUDANG", "poultryBatches", "L", true], ["GUDANG", "poultryDailyLogs", "L", true],
  ["GUDANG", "poultrySorting", "C", true], ["GUDANG", "poultrySorting", "U", true], ["GUDANG", "poultrySorting", "P", false],
  ["GUDANG", "poultrySales", "C", true], ["GUDANG", "poultryAnalytics", "L", false],
  ["SALES", "poultrySales", "C", true], ["SALES", "poultrySales", "P", true], ["SALES", "poultryAnalytics", "L", true],
  ["FINANCE", "poultryBatches", "P", true], ["FINANCE", "poultrySorting", "P", true],
  ["FINANCE", "poultrySales", "V", true], ["FINANCE", "poultryAnalytics", "V", true],
  ["BOS", "poultryBatches", "C", true], ["BOS", "poultryAnalytics", "V", true],
  ["SUPER_ADMIN", "poultryAnalytics", "V", true],
];

describe("Tagihan supplier terpisah dari PO (v13)", () => {
  it("peran kustom lama tanpa entri supplier-bills tetap memakai hak PO Supplier sebagai cadangan", async () => {
    const { setDynamicRoles, getDynamicRoles } = await import("./permissions.js");
    const before = getDynamicRoles();
    try {
      setDynamicRoles([
        ...before,
        { code: "PURCHASING_LAMA", name: "Purchasing Lama", description: "", isSystem: false, permissions: { "supplier-pos": "MLCU" } },
      ]);
      expect(can("PURCHASING_LAMA", "supplierBills", "C")).toBe(true);
      expect(can("PURCHASING_LAMA", "supplierBills", "V")).toBe(false);
    } finally {
      setDynamicRoles(before);
    }
  });
});

describe("Menu per peran (v4)", () => {
  it("Gudang tidak punya menu PO Keluar / Pengiriman, tapi tetap bisa membaca data PO untuk penerimaan", () => {
    expect(hasMenu("GUDANG", "supplier-pos")).toBe(false);
    expect(hasMenu("GUDANG", "shipments")).toBe(false);
    expect(hasMenu("GUDANG", "receiving")).toBe(true);
    expect(can("GUDANG", "procurement", "L")).toBe(true);
    expect(hasMenu("PROCUREMENT", "supplier-pos")).toBe(true);
  });

  it("v5: Gudang tanpa menu Persetujuan, Pembelian, Keuangan & Proyek; tetap Pengeluaran / Petty Cash", () => {
    for (const m of ["approvals", "purchase-requests", "supplier-pos", "invoices", "accounting", "projects"]) {
      expect(hasMenu("GUDANG", m), m).toBe(false);
    }
    for (const m of ["receiving", "stock", "delivery-notes", "expenses"]) expect(hasMenu("GUDANG", m), m).toBe(true);
  });
});

describe("Hak akses efektif per peran (sesuai alur bisnis)", () => {
  it.each(EXPECT)("%s · %s:%s -> %s", (role, mod, act, allowed) => {
    expect(can(role, mod, act as any)).toBe(allowed);
  });
});
