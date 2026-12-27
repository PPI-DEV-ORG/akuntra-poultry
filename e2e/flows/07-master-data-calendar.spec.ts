import { test, expect } from "@playwright/test";
import { openRolePage, pickSearchableSelect } from "../helpers/role-context";

test.describe("Flow 07: Master Data (Customer, Supplier, Produk) & Kalender Kerja", () => {
  test("Admin membuat Customer, Supplier, Produk baru lewat UI & memverifikasi Kalender Kerja", async ({
    browser,
  }) => {
    test.setTimeout(120_000);

    const runId = Date.now();
    const custName = `[E2E-MASTER] PT Pelanggan ${runId}`;
    const supName = `[E2E-MASTER] PT Pemasok ${runId}`;
    const prodName = `[E2E-MASTER] Switch PoE 8-Port ${runId}`;
    const prodSku = `SW-E2E-${String(runId).slice(-6)}`;

    const admin = await openRolePage(browser, "admin");

    try {
      // ── 1. Buat Customer baru via UI /customers (QuickAddCustomerDialog) ──
      await admin.page.goto("/customers");
      await expect(admin.page).toHaveURL(/.*customers/);

      await admin.page.getByRole("button", { name: /Tambah pelanggan/i }).first().click();
      const custDialog = admin.page.getByRole("dialog").last();
      await expect(custDialog).toBeVisible({ timeout: 10_000 });

      await custDialog.locator("input").first().fill(custName);
      await custDialog.getByPlaceholder("Contoh: Jakarta").first().fill("Jakarta");

      const saveCustBtn = custDialog.getByRole("button", { name: /Simpan Pelanggan|Simpan/i }).first();
      await saveCustBtn.scrollIntoViewIfNeeded();
      const [custRes] = await Promise.all([
        admin.page.waitForResponse(
          (r) => r.url().includes("/customers") && r.request().method() === "POST",
          { timeout: 15_000 },
        ),
        saveCustBtn.click(),
      ]);
      expect(custRes.ok(), `POST /customers gagal: ${custRes.status()}`).toBeTruthy();

      // ── 2. Buat Supplier baru via UI /suppliers (QuickAddSupplierDialog) ──
      await admin.page.goto("/suppliers");
      await expect(admin.page).toHaveURL(/.*suppliers/);

      await admin.page.getByRole("button", { name: /Tambah pemasok/i }).first().click();
      const supDialog = admin.page.getByRole("dialog").last();
      await expect(supDialog).toBeVisible({ timeout: 10_000 });

      // Form /suppliers menggunakan ModuleList modal (modules.ts: nama [0], tagInput [1], kota [2], jenisUsaha required)
      const quickSupInput = supDialog.getByPlaceholder(/CV Elektronika Jaya|Toko Makmur/i).first();
      if (await quickSupInput.isVisible().catch(() => false)) {
        await quickSupInput.fill(supName);
        await supDialog.getByPlaceholder("Jakarta Barat").first().fill("Jakarta");
      } else {
        await supDialog.locator("input").nth(0).fill(supName);
        const jenisUsahaTrigger = supDialog.getByText(/Pilih jenis usaha/i).first();
        if (await jenisUsahaTrigger.isVisible().catch(() => false)) {
          await pickSearchableSelect(admin.page, jenisUsahaTrigger, "Non-PKP");
        }
        await supDialog.locator("input").nth(2).fill("Jakarta");
      }

      const saveSupBtn = supDialog.getByRole("button", { name: /Simpan Pemasok|Simpan/i }).first();
      await saveSupBtn.scrollIntoViewIfNeeded();
      const [supRes] = await Promise.all([
        admin.page.waitForResponse(
          (r) => r.url().includes("/suppliers") && r.request().method() === "POST",
          { timeout: 15_000 },
        ),
        saveSupBtn.click(),
      ]);
      expect(supRes.ok(), `POST /suppliers gagal: ${supRes.status()}`).toBeTruthy();

      // ── 3. Buat Produk Non-SN baru via UI /stock (Barang, Jasa & SN) ──
      await admin.page.goto("/stock");
      await expect(admin.page).toHaveURL(/.*stock/);

      const addProdBtn = admin.page.getByRole("button", { name: /Tambah Barang \/ Jasa/i }).first();
      await expect(addProdBtn).toBeVisible({ timeout: 10_000 });
      await addProdBtn.click();

      const prodDialog = admin.page.getByRole("dialog").last();
      await expect(prodDialog).toBeVisible({ timeout: 10_000 });

      await prodDialog.getByRole("button", { name: /Barang Non-SN/i }).first().click();
      await prodDialog.getByPlaceholder(/Contoh: Kamera IP|Nama Barang/i).first().fill(prodName);
      await prodDialog.getByPlaceholder(/Contoh: UNV-IPC2124|Kode SKU/i).first().fill(prodSku);
      await prodDialog.getByPlaceholder(/Uniview|Merk/i).first().fill("Mikrotik Test");

      const [prodRes] = await Promise.all([
        admin.page.waitForResponse(
          (r) => r.url().includes("/products") && r.request().method() === "POST",
          { timeout: 15_000 },
        ),
        prodDialog.getByRole("button", { name: /Simpan ke Katalog/i }).click(),
      ]);
      expect(prodRes.ok(), `POST /products gagal: ${prodRes.status()}`).toBeTruthy();

      // ── 4. Verifikasi halaman Kalender Kerja (/calendar) & Laporan (/reports) terbuka tanpa crash ──
      await admin.page.goto("/calendar");
      await expect(admin.page).toHaveURL(/.*calendar/);
      await expect(admin.page.getByText(/Kalender/i).first()).toBeVisible({ timeout: 10_000 });

      await admin.page.goto("/reports");
      await expect(admin.page).toHaveURL(/.*reports/);
      await expect(admin.page.getByText(/Laporan/i).first()).toBeVisible({ timeout: 10_000 });

      // Verifikasi Neraca seimbang (Aset = Kewajiban + Ekuitas) & akun kontra (Prive) mengurangi Ekuitas
      const bs = await adminApi.get<any>("/accounting/reports/balance-sheet");
      expect(typeof bs.totalAssets).toBe("number");
      expect(typeof bs.totalLiabilities).toBe("number");
      expect(typeof bs.totalEquity).toBe("number");
      expect(Math.abs(bs.totalAssets - (bs.totalLiabilities + bs.totalEquity))).toBeLessThanOrEqual(1);
      const prive = (bs.equity ?? []).find((e: any) => String(e.code).startsWith("3000.05"));
      if (prive && Number(prive.balance) !== 0) {
        expect(Number(prive.balance)).toBeLessThan(0);
      }
    } finally {
      await admin.close();
    }
  });
});
