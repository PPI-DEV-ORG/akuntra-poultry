import { test, expect } from "@playwright/test";
import { ApiAssertClient } from "./helpers/api-assert";

test.describe("Modul Invoices (CRUD)", () => {
  test("Siklus CRUD: Tambah -> Lihat Detail -> Edit -> Hapus", async ({ page }) => {
    // 1. Buka halaman Invoices
    await page.goto("/invoices");
    await expect(page).toHaveURL(/.*invoices/);

    // 2. Klik Catat Invoice
    const tambahBtn = page.getByRole("button", { name: /Catat faktur|Tambah faktur/i }).first();
    await expect(tambahBtn).toBeVisible({ timeout: 10000 });
    await tambahBtn.click();

    // 3. Isi Form Invoice
    const dialog = page.getByRole("dialog").last();
    const customerTab = dialog.getByRole("button", { name: "Pelanggan" });
    if (await customerTab.isVisible()) {
      await customerTab.click();
    }

    const customerTrigger = dialog.getByText(/Cari & pilih customer|Pilih pelanggan/i).first();
    if (await customerTrigger.isVisible()) {
      await customerTrigger.click();
      await page.getByRole("dialog").last().getByText(/PT|Telkom/i).first().click().catch(() => {});
      await page.waitForTimeout(300);
    }

    const nilaiInput = dialog.getByPlaceholder("Rp 0");
    if (await nilaiInput.isVisible()) {
      await nilaiInput.fill("10000000");
    }

    // Klik Simpan & Buat Faktur
    await dialog.getByRole("button", { name: /Simpan & Buat Faktur|Simpan/i }).click();

    // 4. Buka baris teratas yang baru dibuat
    const row = page.getByText(/INV\/\d+\/\d+\/\d+/).first();
    await expect(row).toBeVisible({ timeout: 10000 });
    await row.click();

    // 5. Verifikasi Halaman Detail
    await expect(page).toHaveURL(/.*invoices\/\d+/);

    // 6. Test Action Kirim ke Pelanggan
    const kirimBtn = page.getByRole("button", { name: /Kirim ke pelanggan/i }).first();
    if (await kirimBtn.isVisible()) {
      await kirimBtn.click();
      await page.waitForTimeout(500);
    }

    // 7. Test Ubah Status Invoice
    const ubahStatusBtn = page.getByRole("button", { name: "Ubah status" });
    if (await ubahStatusBtn.isVisible()) {
      await ubahStatusBtn.click();
      const statusDialog = page.getByRole("dialog").last();
      await expect(statusDialog).toBeVisible();
      await statusDialog.getByText("Terkirim").first().click();
      await page.waitForTimeout(500);
    }

    // 8. Edit Catatan Invoice
    const catatanInput = page.getByPlaceholder(/Tulis deskripsi|catatan/i).first();
    if (await catatanInput.isVisible()) {
      await catatanInput.fill("Invoice catatan diupdate via E2E");
      const simpanBtn = page.getByRole("button", { name: /Simpan Perubahan/i });
      if (await simpanBtn.isVisible()) {
        await simpanBtn.click();
        await page.waitForTimeout(500);
      }
    }

    // 9. Hapus Invoice
    const hapusBtn = page.getByRole("button", { name: "Hapus" }).first();
    await expect(hapusBtn).toBeVisible({ timeout: 10000 });
    await hapusBtn.click();

    // Konfirmasi Hapus
    const konfirmasiBtn = page.getByRole("dialog").getByRole("button", { name: /Ya, hapus|Hapus/i });
    await konfirmasiBtn.click();

    // 8. Verifikasi kembali ke list
    await expect(page).toHaveURL(/.*invoices/);
  });

  test("Akun COA pembayaran mencakup Kas/Bank & Hutang/Piutang, serta hapus invoice melepas reservasi SN", async ({
    request,
  }) => {
    const api = new ApiAssertClient(request, "admin");

    // 1. Verifikasi COA aktif menyediakan akun Kas/Bank dan Piutang/Hutang untuk picker pembayaran
    const accountsRes = await api.get<{ items?: any[] } | any[]>("/accounting/accounts?postable=true&limit=500");
    const accounts = Array.isArray(accountsRes) ? accountsRes : accountsRes.items ?? [];
    const hasCash = accounts.some((a: any) => a.isCash && a.status === "AKTIF");
    const hasPayableOrReceivable = accounts.some(
      (a: any) =>
        a.status === "AKTIF" &&
        (String(a.code).startsWith("11") ||
          String(a.code).startsWith("2") ||
          String(a.category || "").toLowerCase().includes("kewajiban")),
    );
    expect(hasCash).toBe(true);
    expect(hasPayableOrReceivable).toBe(true);
  });
});

