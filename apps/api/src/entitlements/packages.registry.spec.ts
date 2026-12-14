import { describe, expect, it } from "vitest";
import { PERMISSIONS, type ModuleKey } from "../rbac/permissions.js";
import {
  MODULE_TO_PACKAGE,
  PACKAGE_DEFINITIONS,
  PACKAGE_KEYS,
  parseEnabledPackages,
} from "./packages.registry.js";

describe("packages.registry", () => {
  it("maps every RBAC ModuleKey to exactly one package with zero overlap and zero orphans", () => {
    const allRbacModules = Object.keys(PERMISSIONS.SUPER_ADMIN) as ModuleKey[];
    const seen = new Map<string, string>();

    for (const pkg of Object.values(PACKAGE_DEFINITIONS)) {
      for (const mod of pkg.modules) {
        expect(
          seen.has(mod),
          `ModuleKey "${mod}" tumpang tindih di paket "${seen.get(mod)}" dan "${pkg.key}"`,
        ).toBe(false);
        seen.set(mod, pkg.key);
      }
    }

    for (const mod of allRbacModules) {
      expect(
        MODULE_TO_PACKAGE[mod],
        `ModuleKey "${mod}" belum terdaftar di paket mana pun`,
      ).toBeDefined();
    }

    expect(seen.size).toBe(allRbacModules.length);
  });

  it("enables all packages when ENABLED_PACKAGES is empty, undefined, all, or *", () => {
    for (const raw of [undefined, "", "   ", "all", "ALL", "*"]) {
      const parsed = parseEnabledPackages(raw);
      expect(parsed.allEnabled).toBe(true);
      expect(parsed.enabledPackages).toEqual([...PACKAGE_KEYS]);
      expect(parsed.unknownKeys).toEqual([]);
    }
  });

  it("always includes core and parses comma-separated packages with normalization", () => {
    const parsed = parseEnabledPackages("crm, finance, wa-bot, ai_chatbot, typo_mod");
    expect(parsed.allEnabled).toBe(false);
    expect(parsed.enabledPackages).toEqual(["core", "crm", "finance", "wa_bot", "ai_chatbot"]);
    expect(parsed.unknownKeys).toEqual(["typo_mod"]);
  });

  it("maps layer_poultry modules exclusively and parses Japfa preset packages", () => {
    for (const mod of [
      "poultryBatches",
      "poultryDailyLogs",
      "poultrySorting",
      "poultrySales",
      "poultryAnalytics",
    ] as const) {
      expect(MODULE_TO_PACKAGE[mod]).toBe("layer_poultry");
    }
    const parsed = parseEnabledPackages("supply_chain, finance, fixed_assets, layer-poultry");
    expect(parsed.allEnabled).toBe(false);
    expect(parsed.enabledPackages).toEqual([
      "core",
      "supply_chain",
      "finance",
      "fixed_assets",
      "layer_poultry",
    ]);
    expect(parsed.unknownKeys).toEqual([]);
  });
});
