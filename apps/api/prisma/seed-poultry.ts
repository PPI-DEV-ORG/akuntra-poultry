import dotenv from "dotenv";
dotenv.config({ path: new URL("../.env", import.meta.url) });
dotenv.config();
import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import bcrypt from "bcryptjs";
import { ROLE_MATRIX_VERSION, STANDARD_ROLES } from "../src/rbac/role-matrix.js";

function adapter(url: string | undefined) {
  if (!url) throw new Error("DATABASE_URL tidak di-set");
  const u = new URL(url);
  if (!u.searchParams.has("allowPublicKeyRetrieval")) {
    u.searchParams.set("allowPublicKeyRetrieval", "true");
  }
  return new PrismaMariaDb(u.toString());
}

/**
 * Seed Preset Layer Poultry (PSAK 69) — Japfa Edition.
 * Idempoten (aman dijalankan ulang tanpa menghapus data transaksi yang sudah ada).
 */
async function main() {
  const prisma = new PrismaClient({ adapter: adapter(process.env["DATABASE_URL"]) });
  const passwordHash = await bcrypt.hash("akuntra123", 10);

  // ─── 1. Pengguna Awal Multi-Role (termasuk KANDANG) ───
  const usersToSeed = [
    { email: "superadmin@akuntra.co.id", name: "Super Admin", position: "Super Administrator", role: "SUPER_ADMIN" },
    { email: "hendra@akuntra.co.id", name: "Owner Farm", position: "Direktur / Owner", role: "BOS" },
    { email: "admin@akuntra.co.id", name: "Admin Operasional", position: "Administrator", role: "ADMIN" },
    { email: "finance@japfa-farm.co.id", name: "Finance Farm", position: "Finance & Accounting", role: "FINANCE" },
    { email: "gudang@japfa-farm.co.id", name: "Admin Gudang Telur", position: "Kepala Gudang", role: "GUDANG" },
    { email: "sales@japfa-farm.co.id", name: "Sales B2B Telur", position: "Sales Off-Taker", role: "SALES" },
    { email: "kandang@japfa-farm.co.id", name: "Anak Kandang A", position: "Operator Kandang", role: "KANDANG" },
  ];

  for (const u of usersToSeed) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: {},
      create: {
        email: u.email,
        passwordHash,
        name: u.name,
        position: u.position,
        role: u.role,
        status: "AKTIF",
      },
    });
  }
  console.log(`Seed Poultry OK: ${usersToSeed.length} pengguna (termasuk peran KANDANG)`);

  // ─── 2. Preset COA Layer Poultry (PSAK 69) + COA ERP Standar ───
  // Catatan: 1510 = Aset Biologis (Pullet), 1511 = Akum. Amortisasi Aset Biologis,
  // sedangkan Aset Tidak Berwujud dipindah ke 1580 sesuai keputusan preset Japfa.
  const poultryCoaList: Array<{
    code: string;
    name: string;
    category: string;
    normalBalance: string;
    parentCode?: string | null;
    isPostable: boolean;
    isCash: boolean;
    isSystem: boolean;
  }> = [
    // Kas & Bank
    { code: "1000", name: "Kas & Bank (Header)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "1000.01", name: "Kas Kecil Farm", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: true, isSystem: true, parentCode: "1000" },
    { code: "1000.02", name: "Bank Operasional Farm", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: true, isSystem: true, parentCode: "1000" },

    // Piutang & Uang Muka
    { code: "1100", name: "Piutang & Uang Muka (Header)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "1100.02", name: "Uang Muka Pembelian", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "110302", name: "Piutang Usaha (AR)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1105", name: "Uang Muka PPh / Pajak Dibayar Dimuka", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1105.01", name: "Uang Muka PPh 23", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1105.02", name: "Uang Muka PPh 25", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1106", name: "Piutang Kelebihan Bayar Pajak", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1107", name: "Uang Muka Karyawan (Petty Cash)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1108", name: "Piutang Karyawan", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },

    // Persediaan Peternakan Layer Poultry (Kode persis dokumen spesifikasi)
    { code: "1140", name: "Persediaan Peternakan (Header)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "1141", name: "Persediaan Pakan Jadi", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1140" },
    { code: "1142", name: "Persediaan OVK & Vitamin", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1140" },
    { code: "1143", name: "Persediaan Telur — Grade A", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1140" },
    { code: "1144", name: "Persediaan Telur — Grade B", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1140" },
    { code: "1145", name: "Persediaan Telur — Retak", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1140" },

    // Persediaan Umum & Prepaid
    { code: "1200", name: "Persediaan Barang Umum", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: null },
    { code: "1300", name: "Perlengkapan Kandang & Kantor", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: false, parentCode: null },
    { code: "1400", name: "Biaya Dibayar di Muka (Header)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "1401", name: "Biaya Dibayar di Muka (Prepaid Expense)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1400" },
    { code: "1600", name: "PPN Masukan", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: null },

    // Aset Tidak Lancar & Aset Biologis (PSAK 69)
    { code: "1500", name: "ASET TETAP & BIOLOGIS (Header)", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "1501", name: "Tanah Farm", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1502", name: "Bangunan & Kandang", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1503", name: "Kendaraan Operasional", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1504", name: "Peralatan Kantor & Elektronik", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1505", name: "Mesin & Peralatan Kandang", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1506", name: "Perangkat IT & Komputer", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1507", name: "Furniture & Fixture", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1510", name: "Aset Biologis — Ayam Petelur (Pullet)", category: "Aset Biologis", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1511", name: "Akumulasi Amortisasi Aset Biologis", category: "Aset Biologis", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1580", name: "Aset Tidak Berwujud", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1590", name: "AKUMULASI PENYUSUTAN (Header)", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "1591", name: "Akum. Penyusutan Bangunan & Kandang", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },
    { code: "1592", name: "Akum. Penyusutan Kendaraan", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },
    { code: "1593", name: "Akum. Penyusutan Peralatan Kantor", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },
    { code: "1594", name: "Akum. Penyusutan Mesin & Alat Kandang", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },
    { code: "1595", name: "Akum. Penyusutan Perangkat IT", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },
    { code: "1596", name: "Akum. Penyusutan Furniture", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },

    // Kewajiban
    { code: "2000", name: "Hutang (Header)", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "2100", name: "PPN Keluaran", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "210102", name: "Hutang Usaha (AP)", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "210202", name: "Uang Muka Penjualan", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2103", name: "Hutang Biaya & Reimbursement", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2104", name: "Hutang PPh Potong / Pungut", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2105", name: "Hutang PPh Pasal 21", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2106", name: "Hutang PPh Pasal 23", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2107", name: "Hutang BPJS Karyawan", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2108", name: "Goods Received Not Invoiced (GRNI)", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2109", name: "Hutang Pajak Penghasilan (PPh 29)", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },

    // Ekuitas
    { code: "3000", name: "Modal (Header)", category: "Ekuitas", normalBalance: "KREDIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "310001", name: "Opening Balance Equity", category: "Ekuitas", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "3000" },
    { code: "3101", name: "Modal Disetor", category: "Ekuitas", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "3000" },
    { code: "3102", name: "Laba Ditahan", category: "Ekuitas", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "3000" },
    { code: "3200.02", name: "Dividend", category: "Ekuitas", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "3000" },

    // Pendapatan
    { code: "4000", name: "Pendapatan (Header)", category: "Pendapatan", normalBalance: "KREDIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "4000.01", name: "Penjualan Barang Dagang", category: "Pendapatan", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "4000" },
    { code: "4000.02", name: "Pendapatan Jasa", category: "Pendapatan", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "4000" },
    { code: "4000.04", name: "Retur Penjualan", category: "Pendapatan", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "4000" },
    { code: "4000.05", name: "Potongan Penjualan", category: "Pendapatan", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "4000" },
    { code: "4101", name: "Penjualan Telur (Grade A & B)", category: "Pendapatan", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "4000" },

    // Beban Pokok (HPP)
    { code: "5000", name: "Beban Pokok Penjualan (HPP - Header)", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "5101", name: "HPP Project", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5102", name: "HPP Retail", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5104", name: "Selisih Inventaris (Stock Opname Loss)", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5105", name: "Kerusakan Barang (Inventory Damage)", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5106", name: "Selisih Harga Pembelian (PPV)", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5110", name: "HPP Telur Terjual", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5201", name: "Beban Produksi Pakan Dalam Proses (WIP)", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5202", name: "Beban Amortisasi Aset Biologis Dalam Proses (WIP)", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5203", name: "Beban OVK & Vitamin Dalam Proses (WIP)", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },

    // Beban Operasional
    { code: "6000", name: "Beban Operasional (Header)", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "6101", name: "Beban Penyusutan Aset Tetap", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6102", name: "Beban Amortisasi Aset Tidak Berwujud", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6103", name: "Kerugian Pelepasan Aset Tetap", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: null },
    { code: "6200", name: "Biaya Umum & Administrasi (Header)", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6201", name: "Gaji & Tunjangan (Header)", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: "6200" },
    { code: "6201.01", name: "Biaya Gaji Karyawan & Anak Kandang", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6201" },
    { code: "6201.05", name: "Beban BPJS Perusahaan", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6201" },
    { code: "6202", name: "Beban Operasional Farm Lainnya", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: false, parentCode: "6200" },
    { code: "6202.01", name: "Biaya Listrik & Genset Kandang", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6202" },
    { code: "6202.02", name: "Biaya Air & Sanitasi", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6202" },
    { code: "6202.08", name: "Beban Reimburse", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6202" },
    { code: "6203", name: "Beban Perawatan & Maintenance Kandang", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6200" },

    // Pendapatan & Beban Diluar Usaha
    { code: "7100", name: "Pendapatan Lain-lain", category: "Pendapatan Diluar Usaha", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: false, parentCode: null },
    { code: "7101", name: "Laba Pelepasan Aset Biologis (Afkir)", category: "Pendapatan Diluar Usaha", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "7100" },
    { code: "7102", name: "Keuntungan Pelepasan Aset Tetap", category: "Pendapatan Diluar Usaha", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "7100" },
    { code: "7200", name: "Beban Lain-lain", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: false, parentCode: null },
    { code: "7200.01", name: "Biaya Adm Bank", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "7200" },
    { code: "7200.02", name: "Beban Lain-lain", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "7200" },
    { code: "7201", name: "Beban Pajak Penghasilan Badan", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: null },
    { code: "7202", name: "Selisih Pembulatan", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: null },
    { code: "7203", name: "Rugi Pelepasan Aset Biologis (Afkir)", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "7200" },
    { code: "7204", name: "Kerugian Mortalitas Abnormal / Wabah Aset Biologis", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "7200" },
  ];

  for (const c of poultryCoaList) {
    await prisma.coaAccount.upsert({
      where: { code: c.code },
      update: {
        name: c.name,
        category: c.category,
        normalBalance: c.normalBalance,
        parentCode: c.parentCode ?? null,
        isPostable: c.isPostable,
        isCash: c.isCash,
        isSystem: c.isSystem,
      },
      create: {
        code: c.code,
        name: c.name,
        category: c.category,
        normalBalance: c.normalBalance,
        parentCode: c.parentCode ?? null,
        isPostable: c.isPostable,
        isCash: c.isCash,
        isSystem: c.isSystem,
        status: "AKTIF",
      },
    });
  }
  console.log(`Seed Poultry OK: ${poultryCoaList.length} akun COA (Preset Japfa PSAK 69)`);

  // ─── 3. Account Mapping (ERP Umum + 12 Kunci Layer Poultry) ───
  const mappings: Record<string, string> = {
    // ERP Umum
    CASH_DEFAULT: "1000.02",
    AR: "110302",
    AP: "210102",
    GRNI: "2108",
    INVENTORY: "1200",
    VAT_OUT: "2100",
    VAT_IN: "1600",
    REVENUE_PRODUCT: "4000.01",
    REVENUE_SERVICE: "4000.02",
    SALES_RETURN: "4000.04",
    SALES_DISCOUNT: "4000.05",
    COGS_PROJECT: "5101",
    COGS_RETAIL: "5102",
    CUSTOMER_DP: "210202",
    SUPPLIER_DP: "1100.02",
    STOCK_OPNAME_DIFF: "5104",
    STOCK_DAMAGE: "5105",
    PURCHASE_PRICE_VARIANCE: "5106",
    EXPENSE_PAYABLE: "2103",
    EMPLOYEE_ADVANCE: "1107",
    EXPENSE_DEFAULT: "6202",
    WAGES_EXPENSE: "6201.01",
    BPJS_EXPENSE: "6201.05",
    PPH21_PAYABLE: "2105",
    BPJS_PAYABLE: "2107",
    EMPLOYEE_RECEIVABLE: "1108",
    PREPAID_PPH23: "1105.01",
    PREPAID_PPH25: "1105.02",
    TAX_REFUND_RECEIVABLE: "1106",
    PPH23_PAYABLE: "2106",
    PPH29_PAYABLE: "2109",
    CIT_EXPENSE: "7201",
    RETAINED_EARNINGS: "3102",
    EQUITY_INITIAL: "310001",
    ROUNDING: "7202",
    SUB_PREPAID: "1401",
    SUB_EXPENSE_DEFAULT: "6202",

    // Layer Poultry (PSAK 69 — 14 kunci termasuk Addendum #6 & #7)
    POULTRY_FEED_INVENTORY: "1141",
    POULTRY_OVK_INVENTORY: "1142",
    POULTRY_EGG_GRADE_A_INV: "1143",
    POULTRY_EGG_GRADE_B_INV: "1144",
    POULTRY_BIO_ASSET: "1510",
    POULTRY_BIO_ACCUM_AMORT: "1511",
    POULTRY_EGG_REVENUE: "4101",
    POULTRY_EGG_COGS: "5110",
    POULTRY_WIP_FEED: "5201",
    POULTRY_WIP_AMORT: "5202",
    POULTRY_WIP_OVK: "5203",
    POULTRY_AFKIR_GAIN: "7101",
    POULTRY_AFKIR_LOSS: "7203",
    POULTRY_MORTALITY_LOSS: "7204",
  };

  for (const [key, accountCode] of Object.entries(mappings)) {
    await prisma.accountMapping.upsert({
      where: { key },
      update: { accountCode },
      create: { key, accountCode },
    });
  }
  console.log(`Seed Poultry OK: ${Object.keys(mappings).length} Account Mappings`);

  // ─── 4. Gudang & Master Kandang ───
  let wh = await prisma.warehouse.findFirst({ where: { name: "Gudang Utama Farm" } });
  if (!wh) {
    wh = await prisma.warehouse.create({
      data: { name: "Gudang Utama Farm", city: "Jawa Barat", status: "AKTIF" },
    });
  }

  await prisma.lpCoop.upsert({
    where: { code: "KANDANG-A" },
    update: { warehouseId: wh.id },
    create: {
      code: "KANDANG-A",
      name: "Kandang Layer A (Closed House)",
      capacityBirds: 5000,
      warehouseId: wh.id,
      status: "AKTIF",
    },
  });

  const defaultStrains = [
    { code: "ISA-BROWN", name: "ISA Brown", standardHdpPct: 92, standardFeedGrPerBird: 115 },
    { code: "LOHMANN-BROWN", name: "Lohmann Brown", standardHdpPct: 91, standardFeedGrPerBird: 116 },
    { code: "HY-LINE-BROWN", name: "Hy-Line Brown", standardHdpPct: 93, standardFeedGrPerBird: 114 },
    { code: "NOVOGEN-BROWN", name: "Novogen Brown", standardHdpPct: 91, standardFeedGrPerBird: 115 },
  ];
  for (const st of defaultStrains) {
    await prisma.lpStrain.upsert({
      where: { code: st.code },
      update: {
        name: st.name,
        standardHdpPct: st.standardHdpPct,
        standardFeedGrPerBird: st.standardFeedGrPerBird,
      },
      create: {
        code: st.code,
        name: st.name,
        standardHdpPct: st.standardHdpPct,
        standardFeedGrPerBird: st.standardFeedGrPerBird,
        status: "AKTIF",
      },
    });
  }
  console.log("Seed Poultry OK: Gudang Utama Farm, KANDANG-A & 4 Strain Ayam");

  // ─── 5. Master Customer (Off-Taker) & Supplier ───
  let custSamba = await prisma.customer.findFirst({ where: { name: "PT Samba" } });
  if (!custSamba) {
    custSamba = await prisma.customer.create({
      data: {
        name: "PT Samba",
        company: "PT Samba Distribusi Pangan",
        pic: "Budi Santoso",
        phone: "081200001122",
        city: "Jakarta",
        creditLimit: 50000000,
        paymentTermDays: 7,
        notes: "Off-taker utama telur Grade A & B (kontrak 10 hari, tempo maks 7 hari)",
        status: "AKTIF",
      },
    });
  }

  await prisma.supplier.upsert({
    where: { name: "PT Japfa Comfeed Indonesia Tbk" },
    update: {},
    create: {
      name: "PT Japfa Comfeed Indonesia Tbk",
      pic: "Divisi Feed & Pullet",
      city: "Jakarta",
      paymentTerms: "Tempo 14 Hari",
      status: "AKTIF",
    },
  });
  console.log(`Seed Poultry OK: Customer PT Samba (id=${custSamba.id}) & Supplier Japfa`);

  // ─── 6. Master Kategori & Produk Poultry (dengan weightPerUnitKg untuk Bridge Receiving) ───
  const poultryCategories = [
    { name: "Pakan Ternak", prefix: "PKN", description: "Pakan ayam layer (starter, grower, layer) dalam Sak 50 Kg" },
    { name: "OVK & Vitamin", prefix: "OVK", description: "Obat, vaksin, desinfektan, dan vitamin unggas" },
    { name: "Telur Layer", prefix: "TLR", description: "Telur konsumsi hasil sortir Grade A & Grade B (1 Ikat = 15 Kg)" },
    { name: "Pullet & Afkir", prefix: "AYM", description: "Pullet masuk W13 dan ayam afkir akhir siklus W110" },
  ];
  const catMap = new Map<string, number>();
  for (const c of poultryCategories) {
    const saved = await prisma.productCategory.upsert({
      where: { name: c.name },
      update: { prefix: c.prefix, description: c.description },
      create: { name: c.name, prefix: c.prefix, description: c.description, status: "AKTIF" },
    });
    catMap.set(c.name, saved.id);
  }

  const poultryProducts: Array<{
    sku: string;
    name: string;
    brand: string;
    categoryName: string;
    unit: string;
    purchasePrice: number;
    poultryItemType: string;
    weightPerUnitKg: number;
    ovkCategory?: string | null;
    subUnit?: string | null;
    subUnitsPerUnit?: number | null;
  }> = [
    {
      sku: "PAKAN-LAYER-50KG",
      name: "Pakan Ayam Layer Komplit (50 Kg/Sak)",
      brand: "Japfa Comfeed",
      categoryName: "Pakan Ternak",
      unit: "sak",
      purchasePrice: 375000, // Rp 7.500/Kg x 50 Kg
      poultryItemType: "FEED",
      weightPerUnitKg: 50,
    },
    {
      sku: "OVK-VIT-LAYER",
      name: "Vitamin & Premix Layer OVK (1 Liter / Botol)",
      brand: "Vaksindo",
      categoryName: "OVK & Vitamin",
      unit: "botol",
      purchasePrice: 75000,
      poultryItemType: "OVK",
      weightPerUnitKg: 1,
      ovkCategory: "VITAMIN",
      subUnit: "ml",
      subUnitsPerUnit: 1000,
    },
    {
      sku: "OVK-VAKSIN-ND",
      name: "Vaksin ND-IB Layer (10 Vial / Box)",
      brand: "Vaksindo",
      categoryName: "OVK & Vitamin",
      unit: "box",
      purchasePrice: 150000,
      poultryItemType: "OVK",
      weightPerUnitKg: 0.5,
      ovkCategory: "VAKSIN",
      subUnit: "vial",
      subUnitsPerUnit: 10,
    },
    {
      sku: "OVK-DESINF-5L",
      name: "Desinfektan Kandang Layer (5 Liter / Jerigen)",
      brand: "Medion",
      categoryName: "OVK & Vitamin",
      unit: "jerigen",
      purchasePrice: 185000,
      poultryItemType: "OVK",
      weightPerUnitKg: 5,
      ovkCategory: "DESINFEKTAN",
      subUnit: "ml",
      subUnitsPerUnit: 5000,
    },
    {
      sku: "TELUR-GRADE-A",
      name: "Telur Ayam Layer Grade A (15 Kg/Ikat)",
      brand: "Farm Layer",
      categoryName: "Telur Layer",
      unit: "ikat",
      purchasePrice: 0,
      poultryItemType: "EGG_A",
      weightPerUnitKg: 15,
    },
    {
      sku: "TELUR-GRADE-B",
      name: "Telur Ayam Layer Grade B (15 Kg/Ikat)",
      brand: "Farm Layer",
      categoryName: "Telur Layer",
      unit: "ikat",
      purchasePrice: 0,
      poultryItemType: "EGG_B",
      weightPerUnitKg: 15,
    },
    {
      sku: "TELUR-RETAK",
      name: "Telur Ayam Layer Retak / Pecah (Butir)",
      brand: "Farm Layer",
      categoryName: "Telur Layer",
      unit: "butir",
      purchasePrice: 0,
      poultryItemType: "EGG_CRACKED",
      weightPerUnitKg: 0.06,
    },
  ];

  for (const p of poultryProducts) {
    const categoryId = catMap.get(p.categoryName);
    await prisma.product.upsert({
      where: { sku: p.sku },
      update: {
        name: p.name,
        brand: p.brand,
        categoryId,
        unit: p.unit,
        purchasePrice: p.purchasePrice,
        poultryItemType: p.poultryItemType,
        weightPerUnitKg: p.weightPerUnitKg,
        ovkCategory: p.ovkCategory ?? null,
        subUnit: p.subUnit ?? null,
        subUnitsPerUnit: p.subUnitsPerUnit ?? null,
      },
      create: {
        sku: p.sku,
        name: p.name,
        brand: p.brand,
        categoryId,
        unit: p.unit,
        hasSerial: false,
        minStock: 10,
        purchasePrice: p.purchasePrice,
        poultryItemType: p.poultryItemType,
        weightPerUnitKg: p.weightPerUnitKg,
        ovkCategory: p.ovkCategory ?? null,
        subUnit: p.subUnit ?? null,
        subUnitsPerUnit: p.subUnitsPerUnit ?? null,
        status: "AKTIF",
      },
    });
  }
  console.log(`Seed Poultry OK: ${poultryProducts.length} produk poultry`);

  // ─── 7. Kategori Pengeluaran & Cost Center Farm ───
  for (const name of ["Listrik & Genset", "BBM & Transport Telur", "Sanitasi & Sekam", "Perbaikan Kandang", "ATK & Operasional", "Lainnya"]) {
    await prisma.expenseCategory.upsert({
      where: { name },
      update: {},
      create: { name, status: "AKTIF" },
    });
  }
  for (const name of ["CC-FARM-01 - Operasional Kandang", "CC-FARM-02 - Gudang Sortir & Logistik", "CC-FARM-03 - Umum & Administrasi"]) {
    await prisma.costCenter.upsert({
      where: { name },
      update: {},
      create: { name, status: "AKTIF" },
    });
  }

  // ─── 8. Sinkronisasi Matriks RBAC v20 ───
  const rolesRow = await prisma.systemSetting.findUnique({ where: { key: "rbac.roles" } });
  let existingRoles: Array<{ code: string }> = [];
  try {
    existingRoles = rolesRow?.value ? JSON.parse(rolesRow.value) : [];
  } catch {
    existingRoles = [];
  }
  const customRoles = (Array.isArray(existingRoles) ? existingRoles : []).filter(
    (r) => r?.code && !STANDARD_ROLES[r.code],
  );
  const systemRoles = Object.entries(STANDARD_ROLES).map(([code, r]) => ({
    code,
    name: r.name,
    description: r.description,
    isSystem: true,
    permissions: { ...r.permissions },
  }));
  await prisma.systemSetting.upsert({
    where: { key: "rbac.roles" },
    update: { value: JSON.stringify([...systemRoles, ...customRoles]) },
    create: {
      key: "rbac.roles",
      value: JSON.stringify([...systemRoles, ...customRoles]),
      description: "Matriks Peran & Hak Akses (RBAC)",
    },
  });
  await prisma.systemSetting.upsert({
    where: { key: "rbac.matrixVersion" },
    update: { value: String(ROLE_MATRIX_VERSION) },
    create: {
      key: "rbac.matrixVersion",
      value: String(ROLE_MATRIX_VERSION),
      description: "Versi matriks hak akses standar yang sudah diterapkan",
    },
  });
  console.log(`Seed Poultry OK: RBAC v${ROLE_MATRIX_VERSION} (${systemRoles.length} peran bawaan)`);

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  process.exit(1);
});
