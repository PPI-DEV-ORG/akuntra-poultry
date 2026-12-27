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

export type BridgeKey =
  | "crm_finance"
  | "crm_supply_chain"
  | "crm_projects"
  | "projects_supply_chain"
  | "projects_finance"
  | "supply_chain_finance"
  | "hr_finance"
  | "fixed_assets_finance"
  | "subscriptions_finance"
  | "poultry_supply_chain"
  | "poultry_finance"
  | "wa_hr";

export type EntitlementsSnapshot = {
  allEnabled: boolean;
  enabledPackages: PackageKey[];
  enabledModules: string[];
  bridges: Partial<Record<BridgeKey, boolean>>;
};

export const PACKAGE_LABELS: Record<PackageKey, string> = {
  core: "Core Platform",
  crm: "CRM & Sales",
  projects: "Project & Tasks",
  supply_chain: "Supply Chain (Stok, SN, Procurement & Delivery)",
  finance: "Finance & Accounting",
  hr: "HR & Payroll",
  fixed_assets: "Aset Tetap",
  maintenance: "Maintenance & Perawatan",
  subscriptions: "Langganan & Tagihan Berkala",
  contracts: "Kontrak & SLA",
  file_management: "Manajemen File ERP",
  general_files: "Dokumen Umum (Drive)",
  layer_poultry: "Layer Poultry (PSAK 69)",
  wa_bot: "Add-on WhatsApp Bot",
  ai_chatbot: "Add-on AI Chat Bot",
};

export const CORE_ONLY_ENTITLEMENTS: EntitlementsSnapshot = {
  allEnabled: false,
  enabledPackages: ["core"],
  enabledModules: [],
  bridges: {},
};

export const DEFAULT_ENTITLEMENTS: EntitlementsSnapshot = {
  allEnabled: true,
  enabledPackages: [...PACKAGE_KEYS],
  enabledModules: [],
  bridges: {
    crm_finance: true,
    crm_supply_chain: true,
    crm_projects: true,
    projects_supply_chain: true,
    projects_finance: true,
    supply_chain_finance: true,
    hr_finance: true,
    fixed_assets_finance: true,
    subscriptions_finance: true,
    poultry_supply_chain: true,
    poultry_finance: true,
    wa_hr: true,
  },
};

const CLIENT_MODULE_TO_PACKAGE: Record<string, PackageKey> = {
  // Core
  dashboard: "core",
  calendar: "core",
  approvals: "core",
  users: "core",
  settings: "core",
  "audit-log": "core",
  audit: "core",
  archive: "core",
  customers: "core",
  suppliers: "core",
  "master-data": "core",
  masterData: "core",

  // CRM & Sales
  leads: "crm",
  surveys: "crm",
  quotations: "crm",
  leadSources: "crm",
  "lead-sources": "crm",
  lostReasons: "crm",
  "lost-reasons": "crm",
  "poc-reports": "crm",
  pocReports: "crm",
  "visit-reports": "crm",
  visitReports: "crm",

  // Projects & Tasks
  projects: "projects",
  tasks: "projects",

  // Supply Chain
  products: "supply_chain",
  productCategories: "supply_chain",
  "product-categories": "supply_chain",
  warehouses: "supply_chain",
  stock: "supply_chain",
  opname: "supply_chain",
  "damage-reports": "supply_chain",
  damageReports: "supply_chain",
  "purchase-requests": "supply_chain",
  requests: "supply_chain",
  "supplier-pos": "supply_chain",
  procurement: "supply_chain",
  shipments: "supply_chain",
  receiving: "supply_chain",
  "delivery-notes": "supply_chain",
  delivery: "supply_chain",
  lending: "supply_chain",

  // Finance & Accounting
  "po-client": "finance",
  poClient: "finance",
  invoices: "finance",
  financeOut: "finance",
  "supplier-bills": "finance",
  supplierBills: "finance",
  expenses: "finance",
  "cash-advances": "finance",
  expenseCategories: "finance",
  "expense-categories": "finance",
  costCenters: "finance",
  "cost-centers": "finance",
  accounting: "finance",
  reports: "finance",

  // HR & Payroll
  hr: "hr",
  attendance: "hr",
  payroll: "hr",

  // Granular Supporting Packages
  "fixed-assets": "fixed_assets",
  fixedAssets: "fixed_assets",
  maintenance: "maintenance",
  "maintenance-reports": "maintenance",
  maintenanceReports: "maintenance",
  subscriptions: "subscriptions",
  contracts: "contracts",
  "file-management": "file_management",
  fileManagement: "file_management",
  "general-files": "general_files",
  generalFiles: "general_files",

  // Layer Poultry (PSAK 69)
  poultry: "layer_poultry",
  "poultry-batches": "layer_poultry",
  poultryBatches: "layer_poultry",
  "poultry-daily-logs": "layer_poultry",
  poultryDailyLogs: "layer_poultry",
  "poultry-sorting": "layer_poultry",
  poultrySorting: "layer_poultry",
  "poultry-sales": "layer_poultry",
  poultrySales: "layer_poultry",
  "poultry-analytics": "layer_poultry",
  poultryAnalytics: "layer_poultry",

  // Add-ons
  whatsapp: "wa_bot",
  "ai-assistant": "ai_chatbot",
  aiAssistant: "ai_chatbot",
};

let currentEntitlements: EntitlementsSnapshot = DEFAULT_ENTITLEMENTS;
let enabledPackageSet = new Set<PackageKey>(PACKAGE_KEYS);

export function setClientEntitlements(snapshot: EntitlementsSnapshot | null | undefined): void {
  if (!snapshot || !Array.isArray(snapshot.enabledPackages)) {
    currentEntitlements = DEFAULT_ENTITLEMENTS;
    enabledPackageSet = new Set<PackageKey>(PACKAGE_KEYS);
    return;
  }
  currentEntitlements = snapshot;
  enabledPackageSet = new Set<PackageKey>(["core", ...snapshot.enabledPackages]);
}

export function getClientEntitlements(): EntitlementsSnapshot {
  return currentEntitlements;
}

export function isPackageEnabled(pkg: PackageKey): boolean {
  if (pkg === "core" || currentEntitlements.allEnabled) return true;
  return enabledPackageSet.has(pkg);
}

export function isBridgeEnabled(bridge: BridgeKey): boolean {
  if (currentEntitlements.allEnabled) return true;
  return Boolean(currentEntitlements.bridges?.[bridge]);
}

export function getPackageForModuleKey(moduleKey: string): PackageKey {
  return CLIENT_MODULE_TO_PACKAGE[moduleKey] ?? "core";
}

export function isClientModuleEnabled(moduleKey: string): boolean {
  if (currentEntitlements.allEnabled) return true;
  const pkg = getPackageForModuleKey(moduleKey);
  return isPackageEnabled(pkg);
}

/** Ekstrak segmen rute pertama (mis. "/projects/12" -> "projects") lalu petakan ke paketnya. */
export function getPackageForRoute(pathname: string): PackageKey {
  const seg = String(pathname || "")
    .replace(/^\/+/, "")
    .split("/")[0]
    ?.split("?")[0]
    ?.trim();
  if (!seg) return "core";
  return CLIENT_MODULE_TO_PACKAGE[seg] ?? "core";
}
