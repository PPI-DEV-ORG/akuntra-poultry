import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { ModuleKey } from "../rbac/permissions.js";
import {
  BRIDGE_DEFINITIONS,
  MODULE_TO_PACKAGE,
  PACKAGE_DEFINITIONS,
  parseEnabledPackages,
  type BridgeKey,
  type PackageKey,
} from "./packages.registry.js";

export type EntitlementsSnapshot = {
  allEnabled: boolean;
  enabledPackages: PackageKey[];
  enabledModules: ModuleKey[];
  bridges: Record<BridgeKey, boolean>;
};

const MODULE_KEY_ALIASES: Record<string, ModuleKey> = {
  "delivery-notes": "delivery",
  "supplier-pos": "procurement",
  "fixed-assets": "fixedAssets",
  "purchase-requests": "requests",
  "damage-reports": "damageReports",
  "po-client": "poClient",
  "maintenance-reports": "maintenanceReports",
  "poc-reports": "pocReports",
  "visit-reports": "visitReports",
  "file-management": "fileManagement",
  "general-files": "generalFiles",
  "cash-advances": "expenses",
  "supplier-bills": "supplierBills",
  hr: "attendance",
  poultry: "poultryBatches",
  "poultry-batches": "poultryBatches",
  "poultry-daily-logs": "poultryDailyLogs",
  "poultry-sorting": "poultrySorting",
  "poultry-sales": "poultrySales",
  "poultry-analytics": "poultryAnalytics",
};

@Injectable()
export class EntitlementsService {
  private readonly logger = new Logger(EntitlementsService.name);
  private readonly allEnabled: boolean;
  private readonly enabledSet: ReadonlySet<PackageKey>;
  private readonly snapshot: EntitlementsSnapshot;

  constructor(config: ConfigService) {
    const raw = config.get<string>("ENABLED_PACKAGES");
    const parsed = parseEnabledPackages(raw);
    this.allEnabled = parsed.allEnabled;
    this.enabledSet = new Set(parsed.enabledPackages);

    if (parsed.unknownKeys.length > 0) {
      this.logger.warn(
        `ENABLED_PACKAGES mengandung nama paket tidak dikenal dan diabaikan: ${parsed.unknownKeys.join(", ")}`,
      );
    }

    const enabledModules: ModuleKey[] = [];
    for (const pkgKey of parsed.enabledPackages) {
      enabledModules.push(...PACKAGE_DEFINITIONS[pkgKey].modules);
    }

    const bridges = {} as Record<BridgeKey, boolean>;
    for (const [bridgeKey, requiredPkgs] of Object.entries(BRIDGE_DEFINITIONS) as [
      BridgeKey,
      readonly PackageKey[],
    ][]) {
      bridges[bridgeKey] = requiredPkgs.every((p) => this.enabledSet.has(p));
    }

    this.snapshot = {
      allEnabled: this.allEnabled,
      enabledPackages: parsed.enabledPackages,
      enabledModules,
      bridges,
    };

    if (this.allEnabled) {
      this.logger.log("Paket modul aktif: ALL (seluruh modul aktif)");
    } else {
      this.logger.log(`Paket modul aktif: ${parsed.enabledPackages.join(", ")}`);
    }
  }

  isAllEnabled(): boolean {
    return this.allEnabled;
  }

  isEnabled(pkg: PackageKey): boolean {
    if (pkg === "core" || this.allEnabled) return true;
    return this.enabledSet.has(pkg);
  }

  isModuleEnabled(moduleKey: ModuleKey | string): boolean {
    if (this.allEnabled) return true;
    const normalized = (MODULE_KEY_ALIASES[moduleKey] ?? moduleKey) as ModuleKey;
    const pkg = MODULE_TO_PACKAGE[normalized];
    if (!pkg || pkg === "core") return true;
    return this.enabledSet.has(pkg);
  }

  isBridgeEnabled(bridge: BridgeKey): boolean {
    return this.snapshot.bridges[bridge];
  }

  getSnapshot(): EntitlementsSnapshot {
    return this.snapshot;
  }
}
