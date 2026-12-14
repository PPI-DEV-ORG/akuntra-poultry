import { expect, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import path from "path";

export type TestRole =
  | "admin"
  | "finance"
  | "sales"
  | "pm"
  | "procurement"
  | "gudang"
  | "teknisi"
  | "kandang";

export const TEST_ROLE_USERS: Record<
  Exclude<TestRole, "admin">,
  { email: string; name: string; role: string }
> = {
  finance: { email: "finance.e2e@akuntra.co.id", name: "E2E Finance", role: "FINANCE" },
  sales: { email: "sales.e2e@akuntra.co.id", name: "E2E Sales", role: "SALES" },
  pm: { email: "pm.e2e@akuntra.co.id", name: "E2E Project Manager", role: "PM" },
  procurement: { email: "procurement.e2e@akuntra.co.id", name: "E2E Procurement", role: "PROCUREMENT" },
  gudang: { email: "gudang.e2e@akuntra.co.id", name: "E2E Gudang", role: "GUDANG" },
  teknisi: { email: "teknisi.e2e@akuntra.co.id", name: "E2E Teknisi", role: "TEKNISI" },
  kandang: { email: "kandang.e2e@akuntra.co.id", name: "E2E Anak Kandang", role: "KANDANG" },
};

export const AUTH_DIR = path.resolve(__dirname, "../.auth");
export const DUMMY_RECEIPT_PATH = path.resolve(__dirname, "../fixtures/dummy-receipt.png");

export function authFileFor(role: TestRole): string {
  return path.join(AUTH_DIR, `${role}.json`);
}

export async function openRolePage(
  browser: Browser,
  role: TestRole,
): Promise<{ context: BrowserContext; page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({
    storageState: authFileFor(role),
  });
  const page = await context.newPage();
  return {
    context,
    page,
    close: async () => {
      await context.close().catch(() => {});
    },
  };
}

/**
 * Pilih opsi dari komponen SearchableSelect (React Native Web dialog/popover).
 * Hanya memilih elemen clickable agar tidak pernah salah klik judul dialog.
 */
export async function pickSearchableSelect(
  page: Page,
  trigger: Locator,
  optionMatcher: string | RegExp,
): Promise<void> {
  await expect(trigger).toBeVisible({ timeout: 10_000 });
  const dialogsBefore = await page.getByRole("dialog").count();
  await trigger.click();

  const dialog = page.getByRole("dialog").last();
  await expect(dialog).toBeVisible({ timeout: 10_000 });

  if (typeof optionMatcher === "string") {
    const searchInput = dialog.getByPlaceholder(/cari/i).first();
    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.fill(optionMatcher);
    }
  }

  const clickableOption = dialog
    .locator('[tabindex="0"], [role="button"], button')
    .filter({ hasText: optionMatcher })
    .first();

  if (await clickableOption.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await clickableOption.click();
  } else {
    // Fallback: ambil kecocokan terakhir agar skip judul dialog di bagian atas
    const fallback =
      typeof optionMatcher === "string"
        ? dialog.getByText(optionMatcher, { exact: false }).last()
        : dialog.getByText(optionMatcher).last();
    await expect(fallback).toBeVisible({ timeout: 10_000 });
    await fallback.click();
  }

  // Pastikan dialog pilihan benar-benar tertutup sebelum lanjut ke aksi berikutnya
  await expect
    .poll(async () => page.getByRole("dialog").count(), { timeout: 5_000 })
    .toBeLessThanOrEqual(dialogsBefore);
}

/**
 * Upload file bukti ke komponen FileUploader di Web (merender <input type="file" class="hidden">).
 * Langsung memicu onChange={handleWebInput} sama seperti user memilih file dari perangkat.
 */
export async function uploadDummyFile(
  container: Page | Locator,
  filePath: string = DUMMY_RECEIPT_PATH,
): Promise<void> {
  const fileInput = container.locator('input[type="file"]').first();
  await fileInput.waitFor({ state: "attached", timeout: 10_000 });
  await fileInput.setInputFiles(filePath);
}
