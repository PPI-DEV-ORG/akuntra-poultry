/**
 * MATRIKS HAK AKSES STANDAR PER PERAN — satu-satunya sumber izin default.
 *
 * File ini HARUS identik di:
 *   apps/api/src/rbac/role-matrix.ts
 *   apps/mobile/src/constants/role-matrix.ts
 * (dicek otomatis oleh apps/api/src/rbac/role-matrix.spec.ts). Ubah keduanya bersamaan.
 *
 * Kode aksi:
 *   M = tampil di menu   L = lihat data      C = buat          U = ubah
 *   A = hapus / batal    P = harga & laba    V = setujui       E = ekspor / cetak
 *
 * "L" tanpa "M" = data boleh dipakai di pilihan form (dropdown), tapi menunya tidak tampil.
 * Pembatasan "hanya data milik sendiri" (mis. pengeluaran, absensi, slip gaji) tetap diatur di masing-masing modul.
 *
 * Prinsip v3 — tiap peran hanya memegang tugas pokoknya:
 *   - Laporan keuangan (laba rugi, neraca, arus kas, jurnal, pajak) = modul "accounting": hanya Finance, Bos & Super Admin.
 *   - Kelola absensi & gaji (modul "hr" selain absen sendiri) hanya HR & Finance.
 *   - Menu "Laporan" untuk peran lain hanya berisi laporan operasional bidangnya (prospek, proyek, stok, surat jalan).
 *   - v4: Gudang tidak memegang menu PO Keluar / Pengiriman Pemasok — barang yang dikirim muncul di Penerimaan Barang.
 *   - v5: Gudang tanpa Persetujuan, Pembelian, Keuangan & Proyek. Tetap: pengeluaran & petty cash miliknya sendiri.
 *
 *   - v12: modul "file-management" (File Management). M/L = jelajah file sesuai akses dokumen, C = upload, U = ubah/ganti/bagikan,
 *          A = hapus, E = unduh/ekspor, V = kelola provider storage & migrasi, P = lihat semua file termasuk file lepas (standalone).
 *   - v13: modul "supplier-bills" (Tagihan Supplier / Invoice In) dipisah dari "supplier-pos". Pemisahan tugas:
 *          membuat PO hanya Procurement (+ Admin/Bos); Finance tidak lagi bisa membuat PO, tapi tetap mencatat & membayar tagihan.
 *          Sales & Teknisi diberi approvals: "" eksplisit agar "V" Laporan Maintenance tidak bocor jadi hak Persetujuan.
 *   - v14: penambahan peran standar "AUDITOR" (pemeriksa independen, seluruh modul read-only, ekspor & audit log)
 *          dan "LEGAL" (kepatuhan hukum, draf & review kontrak, perizinan, dokumen legalitas).
 *
 *   - v19: semua peran (termasuk peran kustom) otomatis mendapat akses default Pengeluaran & Petty Cash pribadi (expenses: MLCU).
 *   - v20: paket vertikal Layer Poultry (PSAK 69) — tambah 5 modul poultry (`poultry-batches`, `poultry-daily-logs`,
 *          `poultry-sorting`, `poultry-sales`, `poultry-analytics`) dan peran standar `KANDANG` (input panen 2x/hari tanpa akses harga/HPP).
 *
 * Menaikkan versi ini membuat server menerapkan ulang matriks standar ke peran bawaan sekali saat start
 * (peran kustom hanya dilengkapi hak dasar karyawan yang belum terisi) — lihat SettingsService.upgradeRoleMatrix.
 */

export const ROLE_MATRIX_VERSION = 20;

export const ROLE_MODULE_KEYS = [
  "leads", "quotations", "surveys", "poc-reports", "visit-reports", "maintenance-reports", "maintenance", "fixed-assets", "subscriptions", "contracts", "file-management", "general-files", "lending", "customers", "po-client",
  "projects", "tasks", "delivery-notes",
  "purchase-requests", "supplier-pos", "supplier-bills", "shipments", "receiving", "stock", "opname", "damage-reports",
  "suppliers", "warehouses", "products",
  "invoices", "expenses", "accounting", "reports",
  "hr",
  "poultry-batches", "poultry-daily-logs", "poultry-sorting", "poultry-sales", "poultry-analytics",
  "dashboard", "calendar", "approvals", "master-data", "users", "archive", "audit-log",
] as const;

const FULL = "MLCUAPVE";

/** Hak dasar semua karyawan: dashboard, kalender, ajukan pengeluaran, absen & lihat slip sendiri, pilih rekan/produk/customer di form. */
const EMPLOYEE: Record<string, string> = {
  dashboard: "ML",
  calendar: "MLCUA",
  expenses: "MLCU",
  "fixed-assets": "L",
  maintenance: "MLC",
  hr: "MLC",
  users: "L",
  products: "L",
  customers: "L",
  "general-files": "MLCUAE",
  lending: "MLC",
};

const all = (actions: string) => Object.fromEntries(ROLE_MODULE_KEYS.map((k) => [k, actions]));

export const STANDARD_ROLES: Record<string, { name: string; description: string; permissions: Record<string, string> }> = {
  SUPER_ADMIN: {
    name: "Super Admin",
    description: "Akses penuh ke seluruh modul, pengaturan sistem, dan manajemen peran",
    permissions: all(FULL),
  },
  ADMIN: {
    name: "Admin",
    description: "Administrator operasional kantor: seluruh modul operasional, tanpa buku besar / laporan keuangan & penggajian",
    permissions: {
      ...all(FULL),
      accounting: "", // laporan keuangan & jurnal hanya Finance / Bos
      hr: "MLC", // absen sendiri; kelola absensi & gaji oleh HR / Finance
      reports: "MLE", // laporan operasional saja
    },
  },
  BOS: {
    name: "Direktur / Bos",
    description: "Pimpinan perusahaan: persetujuan akhir, laporan laba/rugi, dan seluruh modul",
    permissions: all(FULL),
  },

  SALES: {
    name: "Sales",
    description: "Leads, penawaran, permintaan survey, Sales Order, invoice penagihan, customer & kunjungan",
    permissions: {
      ...EMPLOYEE,
      leads: "MLCUAE",
      quotations: "MLCUAPE",
      surveys: "MLCU",
      "poc-reports": "MLCU",
      "visit-reports": "MLCUE",
      "maintenance-reports": FULL,
      customers: "MLCUA",
      "po-client": "MLCUE",
      invoices: "MLCUE", // buat & kirim tagihan; catat bayar / lunas / batal tetap Finance
      "delivery-notes": "MLP",
      "damage-reports": "MLC", // retur / klaim dari customer
      projects: "L",
      stock: "L",
      suppliers: "L",
      reports: "ML",
      "master-data": "ML", // sumber lead, alasan kalah
      "poultry-batches": "ML",
      "poultry-daily-logs": "L",
      "poultry-sorting": "ML",
      "poultry-sales": FULL,
      "poultry-analytics": "ML",
      // Eksplisit kosong: tanpa entri ini, "V" dari maintenance-reports (FULL) membuat Sales
      // ikut bisa menyetujui seluruh antrean Persetujuan (fallback di permissions.can).
      approvals: "",
    },
  },

  PM: {
    name: "Project Manager",
    description: "Kelola project, tugas tim, kebutuhan material & surat jalan project (tanpa harga jual / laba-rugi)",
    permissions: {
      ...EMPLOYEE,
      projects: "MLCUE", // tanpa P: harga jual, nilai kontrak & laba-rugi hanya Finance / pimpinan
      tasks: "MLCUA",
      surveys: "MLCUV", // menyetujui permintaan survey
      "poc-reports": "MLCU",
      "visit-reports": "MLCU",
      "maintenance-reports": FULL,
      maintenance: "MLCUE",
      "fixed-assets": "MLCU",
      "subscriptions": "MLU",
      "purchase-requests": "MLCUP",
      "delivery-notes": "MLCUP",
      "damage-reports": "MLC",
      approvals: "MLV",
      leads: "L",
      quotations: "L", // lihat penawaran yang terkait project
      "po-client": "L",
      invoices: "L", // status tagihan project (tanpa menu Faktur)
      customers: "L",
      stock: "ML",
      products: "L",
      warehouses: "L",
      suppliers: "L",
      receiving: "L",
      reports: "ML", // laporan proyek
    },
  },

  TEKNISI: {
    name: "Teknisi",
    description: "Kerjakan tugas & survey lapangan, minta material, konfirmasi barang terpasang, lapor kerusakan",
    permissions: {
      ...EMPLOYEE,
      tasks: "MLU",
      projects: "ML",
      surveys: "MLCU",
      "poc-reports": "MLCU",
      "visit-reports": "MLCU",
      "maintenance-reports": FULL,
      maintenance: "MLCU",
      "fixed-assets": "ML",
      "subscriptions": "ML",
      "purchase-requests": "MLC",
      "delivery-notes": "MLU",
      "damage-reports": "MLC",
      stock: "L",
      warehouses: "L",
      approvals: "", // eksplisit kosong — lihat catatan di SALES
    },
  },

  SE: {
    name: "System Engineer / Presales",
    description: "POC & demo, kunjungan teknis, survey, dukungan teknis penawaran & project",
    permissions: {
      ...EMPLOYEE,
      "poc-reports": "MLCUAE",
      "visit-reports": "MLCUE",
      "maintenance-reports": "MLCUAE",
      maintenance: "ML",
      "fixed-assets": "ML",
      "subscriptions": "MLU",
      surveys: "MLCU",
      leads: "ML",
      quotations: "ML",
      projects: "ML",
      tasks: "MLU",
      "purchase-requests": "MLC",
      "delivery-notes": "MLP",
      "damage-reports": "MLC",
      stock: "L",
    },
  },

  PROCUREMENT: {
    name: "Procurement / Purchasing",
    description: "Proses request barang, PO supplier & tagihannya, pengiriman PO, penerimaan, harga beli & vendor",
    permissions: {
      ...EMPLOYEE,
      "purchase-requests": "MLCUP",
      "supplier-pos": "MLCUAPE",
      "supplier-bills": "LCUAPE", // catat tagihan supplier; pembayaran tetap Finance
      shipments: "MLCU",
      receiving: "MLCUPV", // persetujuan penerimaan tahap 2
      stock: "MLCUP",
      opname: "MLCUV",
      "damage-reports": "MLCUV",
      lending: "MLCUVE",
      suppliers: "MLCUAE",
      products: "MLCUAP",
      warehouses: "MLCU",
      "delivery-notes": "MLP",
      "maintenance-reports": "ML",
      maintenance: "ML",
      "fixed-assets": "MLCU",
      "subscriptions": "MLCUE",
      approvals: "MLV",
      "master-data": "ML",
      projects: "L",
      quotations: "L",
      "po-client": "L",
      reports: "ML", // laporan stok & surat jalan
    },
  },

  FINANCE: {
    name: "Finance & Accounting",
    description: "Invoice & pembayaran, tagihan supplier, pengeluaran, akuntansi, payroll, persetujuan keuangan",
    permissions: {
      ...EMPLOYEE,
      invoices: FULL,
      maintenance: FULL,
      "fixed-assets": FULL,
      "subscriptions": FULL,
      "contracts": FULL,
      accounting: FULL,
      expenses: FULL,
      hr: FULL, // payroll & slip gaji
      "po-client": "MLCUAPE",
      quotations: "MLPVE",
      "purchase-requests": "MLUPV", // setujui & bayar request
      "supplier-pos": "MLUPVE", // setujui & lunasi PO — TANPA buat PO (pemisahan tugas, dibuat Procurement)
      "supplier-bills": "LCUAPVE", // catat, ubah & bayar tagihan supplier
      "delivery-notes": "MLPV",
      opname: "MLV",
      "damage-reports": "MLV",
      lending: "MLCUVE",
      surveys: "MLV",
      "maintenance-reports": "ML",
      receiving: "MLP",
      shipments: "L",
      stock: "MLP",
      products: "LP",
      projects: "MLP",
      customers: "MLCU",
      suppliers: "MLCU",
      leads: "L",
      approvals: "MLV",
      reports: "MLPE",
      archive: "ML",
      "master-data": "MLCU", // kategori biaya, cost center
      "poultry-batches": "MLP",
      "poultry-daily-logs": "L",
      "poultry-sorting": "MLP",
      "poultry-sales": FULL,
      "poultry-analytics": FULL,
    },
  },

  GUDANG: {
    name: "Admin Gudang",
    description: "Stok & serial number, penerimaan barang, surat jalan, opname, kerusakan, serah barang request",
    permissions: {
      ...EMPLOYEE,
      stock: "MLCU",
      opname: "MLCU",
      receiving: "MLCU", // konfirmasi fisik barang; persetujuan oleh Procurement
      "delivery-notes": "MLCU",
      "damage-reports": "MLCU",
      lending: "MLCUE",
      maintenance: "", // tanpa akses Manajemen Maintenance
      "maintenance-reports": "", // tanpa akses Laporan Maintenance
      "fixed-assets": "", // tanpa akses Aset Tetap
      // Tanpa menu Pembelian. Lihat & ubah tetap perlu untuk cek stok & serah barang stok ke proyek
      // (tugas Gudang — tampil di dashboard Gudang), bukan untuk membuat permintaan pembelian.
      "purchase-requests": "LU",
      "supplier-pos": "L", // data PO untuk penerimaan (tanpa menu PO Keluar)
      "supplier-bills": "", // tanpa akses tagihan supplier
      shipments: "L", // barang yang dikirim tampil di Penerimaan Barang
      warehouses: "L", // hanya baca untuk dropdown gudang (kelola Master Gudang di Procurement/Admin/Bos)
      products: "MLCU", // tanpa harga beli / laba
      approvals: "", // tanpa akses Persetujuan
      "master-data": "ML",
      projects: "L", // hanya untuk pilihan proyek tujuan surat jalan (tanpa menu / ringkasan proyek)
      "po-client": "L", // pilih SO saat membuat surat jalan
      invoices: "", // tanpa akses Keuangan
      suppliers: "L",
      reports: "ML", // laporan stok & surat jalan
      "poultry-batches": "L",
      "poultry-daily-logs": "ML",
      "poultry-sorting": "MLCU", // timbang Grade A/B (Ikat) & kunci HPP
      "poultry-sales": "MLC", // terbit SJ fisik keluar
      "poultry-analytics": "",
    },
  },

  HR: {
    name: "HR / Personalia",
    description: "Data karyawan & akun, absensi, lembur, dan payroll",
    permissions: {
      ...EMPLOYEE,
      hr: FULL,
      users: "MLCU",
      "fixed-assets": "MLCU",
      "purchase-requests": "MLC",
      "maintenance-reports": "ML",
      projects: "L",
    },
  },

  AUDITOR: {
    name: "Auditor",
    description: "Pemeriksa independen: akses baca (read-only), laporan finansial & operasional, histori audit, dan ekspor data tanpa hak transaksi",
    permissions: {
      ...EMPLOYEE,
      dashboard: "ML",
      calendar: "ML",
      expenses: "MLPE",
      leads: "MLE",
      quotations: "MLPE",
      surveys: "MLE",
      "poc-reports": "MLE",
      "visit-reports": "MLE",
      "maintenance-reports": "MLE",
      maintenance: "MLE",
      "fixed-assets": "MLPE",
      subscriptions: "MLPE",
      contracts: "MLPE",
      "file-management": "MLPE",
      customers: "MLE",
      "po-client": "MLPE",
      projects: "MLPE",
      tasks: "MLE",
      "delivery-notes": "MLPE",
      "purchase-requests": "MLPE",
      "supplier-pos": "MLPE",
      "supplier-bills": "MLPE",
      shipments: "MLE",
      receiving: "MLPE",
      stock: "MLPE",
      opname: "MLE",
      "damage-reports": "MLE",
      lending: "MLE",
      suppliers: "MLE",
      warehouses: "MLE",
      products: "MLPE",
      invoices: "MLPE",
      accounting: "MLPE",
      reports: "MLPE",
      hr: "MLE",
      "poultry-batches": "MLPE",
      "poultry-daily-logs": "MLE",
      "poultry-sorting": "MLPE",
      "poultry-sales": "MLPE",
      "poultry-analytics": "MLPE",
      approvals: "ML",
      "master-data": "ML",
      users: "MLE",
      archive: "MLE",
      "audit-log": "MLE",
    },
  },

  LEGAL: {
    name: "Legal",
    description: "Kepatuhan hukum & perjanjian: draf & review kontrak, SLA, addendum, verifikasi dokumen legalitas, dan arsip hukum",
    permissions: {
      ...EMPLOYEE,
      contracts: "MLCUE",
      "file-management": "MLCUE",
      customers: "ML",
      suppliers: "ML",
      projects: "ML",
      "po-client": "ML",
      quotations: "ML",
      leads: "L",
      subscriptions: "ML",
      "fixed-assets": "ML",
      maintenance: "ML",
      "maintenance-reports": "ML",
      "damage-reports": "ML",
      invoices: "L",
      reports: "ML",
      archive: "ML",
      approvals: "ML",
      "master-data": "ML",
      accounting: "",
    },
  },

  KANDANG: {
    name: "Admin / Anak Kandang",
    description: "Pencatatan harian kandang 2x sehari (telur, pakan, mortalitas, OVK) tanpa akses harga, HPP, atau keuangan",
    permissions: {
      ...EMPLOYEE,
      "poultry-batches": "ML", // lihat batch & populasi kandang tanpa harga/amortisasi
      "poultry-daily-logs": "MLCU", // input & update panen harian (Sesi 10:00 & 16:00)
      "poultry-sorting": "",
      "poultry-sales": "",
      "poultry-analytics": "",
      approvals: "",
      accounting: "",
      invoices: "",
    },
  },
};
