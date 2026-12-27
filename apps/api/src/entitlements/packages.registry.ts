import type { ModuleKey } from "../rbac/permissions.js";

export const PACKAGE_KEYS = [
  "core",
  "crm",
  "projects",
  "supply_chain",
  "finance",
  "hr",
  "fixed_assets",
  "maintenance",
  "subscriptions",
  "contracts",
  "file_management",
  "general_files",
  "layer_poultry",
  "wa_bot",
  "ai_chatbot",
] as const;

export type PackageKey = (typeof PACKAGE_KEYS)[number];

export const SELLABLE_PACKAGE_KEYS = PACKAGE_KEYS.filter(
  (k): k is Exclude<PackageKey, "core"> => k !== "core",
);

export type PackageDefinition = {
  key: PackageKey;
  label: string;
  description: string;
  isCore?: boolean;
  isAddon?: boolean;
  modules: readonly ModuleKey[];
};

/**
 * Peta kepemilikan eksklusif 1-ke-1: setiap ModuleKey hanya milik tepat 1 paket (0 tumpang tindih).
 * Perubahan di sini dikunci oleh packages.registry.spec.ts terhadap ModuleKey di rbac/permissions.ts.
 */
export const PACKAGE_DEFINITIONS: Record<PackageKey, PackageDefinition> = {
  core: {
    key: "core",
    label: "Core Platform",
    description:
      "Auth, Pengguna/RBAC, Pengaturan, Audit, Dashboard, Kalender, Approvals, dan Master Kontak (Customer & Supplier).",
    isCore: true,
    modules: [
      "dashboard",
      "calendar",
      "approvals",
      "users",
      "settings",
      "audit",
      "archive",
      "customers",
      "suppliers",
      "masterData",
    ],
  },
  crm: {
    key: "crm",
    label: "CRM & Sales",
    description: "Prospek (Leads), Follow-up, Survey, Penawaran (Quotation), POC, dan Visit Report.",
    modules: [
      "leads",
      "surveys",
      "quotations",
      "leadSources",
      "lostReasons",
      "pocReports",
      "visitReports",
    ],
  },
  projects: {
    key: "projects",
    label: "Project & Tasks",
    description: "Manajemen Proyek, Tugas, Tim Proyek, dan BAST.",
    modules: ["projects", "tasks"],
  },
  supply_chain: {
    key: "supply_chain",
    label: "Supply Chain (Produk, Stok, SN, Procurement & Delivery)",
    description:
      "Master Barang & Kategori Produk, Gudang, Stok Multi-Gudang, Serial Number (SN), Mutasi, Opname, Retur/Kerusakan, PR, PO Supplier, Shipment, Receiving, dan Surat Jalan.",
    modules: [
      "products",
      "productCategories",
      "warehouses",
      "stock",
      "opname",
      "damageReports",
      "requests",
      "procurement",
      "shipments",
      "receiving",
      "delivery",
      "lending",
    ],
  },
  finance: {
    key: "finance",
    label: "Finance & Accounting",
    description:
      "Sales Order (PO Client), Faktur Keluar/Masuk (AR/AP), Pembayaran, Pengeluaran, Petty Cash, E-Faktur, COA, Jurnal Otomatis, Buku Besar, Neraca, Laba Rugi, Arus Kas, dan Laporan Keuangan.",
    modules: [
      "poClient",
      "invoices",
      "financeOut",
      "supplierBills",
      "expenses",
      "expenseCategories",
      "costCenters",
      "accounting",
      "reports",
    ],
  },
  hr: {
    key: "hr",
    label: "HR & Payroll",
    description: "Karyawan, Absensi Kamera/GPS/Geofencing, dan Penggajian.",
    modules: ["attendance", "payroll"],
  },
  fixed_assets: {
    key: "fixed_assets",
    label: "Aset Tetap",
    description: "Registri Aset Tetap, Penyusutan, dan Penghapusan Aset.",
    modules: ["fixedAssets"],
  },
  maintenance: {
    key: "maintenance",
    label: "Maintenance & Perawatan",
    description: "Jadwal Maintenance Aset/Klien dan Laporan Maintenance Lapangan.",
    modules: ["maintenance", "maintenanceReports"],
  },
  subscriptions: {
    key: "subscriptions",
    label: "Langganan & Tagihan Berkala",
    description: "Manajemen Langganan dan Jadwal Penagihan Berulang.",
    modules: ["subscriptions"],
  },
  contracts: {
    key: "contracts",
    label: "Kontrak & SLA",
    description: "Manajemen Kontrak Vendor/Pelanggan, Versi Dokumen, dan Pengingat Masa Berlaku.",
    modules: ["contracts"],
  },
  file_management: {
    key: "file_management",
    label: "Manajemen File ERP",
    description: "Multi-Storage (NAS/WebDAV/S3), Audit Integritas, dan Migrasi File.",
    modules: ["fileManagement"],
  },
  general_files: {
    key: "general_files",
    label: "Dokumen Umum (Drive)",
    description: "Folder dan Penyimpanan Dokumen Umum Internal.",
    modules: ["generalFiles"],
  },
  layer_poultry: {
    key: "layer_poultry",
    label: "Layer Poultry (PSAK 69)",
    description:
      "Manajemen Peternakan Ayam Petelur 1 Siklus (W13-W110): Batch Pullet & Amortisasi Aset Biologis, Panen Kandang 2x/Hari, Sortir Gudang & Kunci HPP, PO & SJ Parsial B2B, serta Analitik & Penutupan Afkir.",
    modules: [
      "poultryBatches",
      "poultryDailyLogs",
      "poultrySorting",
      "poultrySales",
      "poultryAnalytics",
    ],
  },
  wa_bot: {
    key: "wa_bot",
    label: "Add-on WhatsApp Bot",
    description: "Koneksi WhatsApp Bot (Baileys), Notifikasi WA, dan Rekap Absensi WA.",
    isAddon: true,
    modules: [],
  },
  ai_chatbot: {
    key: "ai_chatbot",
    label: "Add-on AI Chat Bot",
    description: "Asisten AI Chat Bot terintegrasi data ERP sesuai modul aktif.",
    isAddon: true,
    modules: [],
  },
};

export const MODULE_TO_PACKAGE: Record<ModuleKey, PackageKey> = (() => {
  const map = {} as Record<ModuleKey, PackageKey>;
  for (const pkg of Object.values(PACKAGE_DEFINITIONS)) {
    for (const mod of pkg.modules) {
      map[mod] = pkg.key;
    }
  }
  return map;
})();

export const BRIDGE_DEFINITIONS = {
  crm_finance: ["crm", "finance"],
  crm_supply_chain: ["crm", "supply_chain"],
  crm_projects: ["crm", "projects"],
  projects_supply_chain: ["projects", "supply_chain"],
  projects_finance: ["projects", "finance"],
  supply_chain_finance: ["supply_chain", "finance"],
  hr_finance: ["hr", "finance"],
  fixed_assets_finance: ["fixed_assets", "finance"],
  subscriptions_finance: ["subscriptions", "finance"],
  poultry_supply_chain: ["layer_poultry", "supply_chain"],
  poultry_finance: ["layer_poultry", "finance"],
  wa_hr: ["wa_bot", "hr"],
} as const satisfies Record<string, readonly PackageKey[]>;

export type BridgeKey = keyof typeof BRIDGE_DEFINITIONS;

export type ParsedPackagesResult = {
  allEnabled: boolean;
  enabledPackages: PackageKey[];
  unknownKeys: string[];
};

const VALID_PACKAGE_SET = new Set<string>(PACKAGE_KEYS);

/**
 * Parse env `ENABLED_PACKAGES`.
 * - Kosong / undefined / "all" / "*" -> semua paket aktif (100% backward-compatible untuk server existing).
 * - Daftar dipisah koma (mis. "crm,finance,wa_bot") -> "core" selalu ditambahkan otomatis.
 */
export function parseEnabledPackages(raw?: string | null): ParsedPackagesResult {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed || trimmed.toLowerCase() === "all" || trimmed === "*") {
    return {
      allEnabled: true,
      enabledPackages: [...PACKAGE_KEYS],
      unknownKeys: [],
    };
  }

  const enabled = new Set<PackageKey>(["core"]);
  const unknownKeys: string[] = [];

  for (const part of trimmed.split(",")) {
    const key = part.trim().toLowerCase().replace(/-/g, "_");
    if (!key) continue;
    if (key === "all" || key === "*") {
      return {
        allEnabled: true,
        enabledPackages: [...PACKAGE_KEYS],
        unknownKeys,
      };
    }
    if (VALID_PACKAGE_SET.has(key)) {
      enabled.add(key as PackageKey);
    } else {
      unknownKeys.push(part.trim());
    }
  }

  const ordered = PACKAGE_KEYS.filter((k) => enabled.has(k));
  const allEnabled = ordered.length === PACKAGE_KEYS.length;

  return {
    allEnabled,
    enabledPackages: ordered,
    unknownKeys,
  };
}
