import { test, expect } from "@playwright/test";
import { ApiAssertClient } from "./helpers/api-assert";

test.describe("Modul Produk, Serial Number & Stok", () => {
  const timestamp = Date.now();
  const snProductName = `[TEST] Kamera CCTV SN ${timestamp}`;
  const snProductSku = `CAM-SN-${timestamp.toString().slice(-6)}`;

  const nonSnProductName = `[TEST] Kabel UTP Cat6 ${timestamp}`;
  const nonSnProductSku = `KBL-${timestamp.toString().slice(-6)}`;

  test("Menambahkan Barang Ber-SN, Barang Non-SN, Tambah SN, dan Cek Stok", async ({ page }) => {
    // 1. Buka halaman Stok & Produk
    await page.goto("/stock");
    await expect(page).toHaveURL(/.*stock/);

    // 2. Tambah Barang Ber-SN
    const tambahBtn = page.getByRole("button", { name: "Tambah Barang / Jasa" });
    await expect(tambahBtn).toBeVisible({ timeout: 10000 });
    await tambahBtn.click();

    const addDialog = page.getByRole("dialog");
    await expect(addDialog).toBeVisible();

    // Default adalah "Barang Ber-SN"
    await addDialog.getByPlaceholder(/Contoh: Kamera IP|Nama Barang/i).fill(snProductName);
    await addDialog.getByPlaceholder(/Contoh: UNV-IPC2124|Kode SKU/i).fill(snProductSku);
    await addDialog.getByPlaceholder(/Uniview|Merk/i).fill("Uniview Test");
    await addDialog.getByRole("button", { name: "Simpan ke Katalog" }).click();

    // Verifikasi barang ber-SN muncul di katalog
    const snProductRow = page.getByText(snProductName).first();
    await expect(snProductRow).toBeVisible({ timeout: 10000 });

    // 3. Tambah Barang Non-SN
    await tambahBtn.click();
    await expect(addDialog).toBeVisible();

    // Pilih jenis Barang Non-SN
    await addDialog.getByRole("button", { name: "Barang Non-SN" }).click();
    await addDialog.getByPlaceholder(/Contoh: Kamera IP|Nama Barang/i).fill(nonSnProductName);
    await addDialog.getByPlaceholder(/Contoh: UNV-IPC2124|Kode SKU/i).fill(nonSnProductSku);
    await addDialog.getByPlaceholder(/Uniview|Merk/i).fill("Belden Test");
    await addDialog.getByRole("button", { name: "Simpan ke Katalog" }).click();

    // Verifikasi barang Non-SN muncul di katalog
    const nonSnProductRow = page.getByText(nonSnProductName).first();
    await expect(nonSnProductRow).toBeVisible({ timeout: 10000 });

    // 4. Tambah Unit Serial Number (SN) untuk Barang Ber-SN
    const tambahSnBtn = page.getByRole("button", { name: "Tambah Barang per SN" });
    await expect(tambahSnBtn).toBeVisible();
    await tambahSnBtn.click();

    const batchSnDialog = page.getByRole("dialog").last();
    await expect(batchSnDialog).toBeVisible();

    // Pilih produk ber-SN yang baru dibuat
    const prodSelectTrigger = batchSnDialog.getByText(/Pilih produk kamera|Pilih produk ber-SN/i).first();
    await expect(prodSelectTrigger).toBeVisible();
    await prodSelectTrigger.click();
    await page.getByRole("dialog").last().getByText(snProductName).first().click();
    await page.waitForTimeout(300);

    // Klik Generate SN Otomatis (misal default 10 SN)
    const generateBtn = batchSnDialog.getByRole("button", { name: /Buat \d+ SN/i });
    if (await generateBtn.isVisible()) {
      await generateBtn.click();
    } else {
      const snTextArea = batchSnDialog.locator("textarea").first();
      await snTextArea.fill(`${snProductSku}-001\n${snProductSku}-002`);
    }

    // Simpan unit SN
    const simpanSnBtn = batchSnDialog.getByRole("button", { name: /Simpan.*Unit SN/i });
    await expect(simpanSnBtn).toBeVisible();
    await simpanSnBtn.click();

    // Tunggu modal Batch SN selesai dan tertutup
    await expect(batchSnDialog).not.toBeVisible({ timeout: 10000 });

    // 5. Cek Stok di Tab "Per Serial Number"
    await page.getByText("Per Serial Number").click();
    await page.waitForTimeout(500);

    // Verifikasi SN dari produk kita muncul di tab serial number
    await expect(page.getByText(snProductSku).first()).toBeVisible({ timeout: 10000 });

    // 6. Cek Stok di Tab "List Barang & Jasa"
    await page.getByText("List Barang & Jasa").click();
    await page.waitForTimeout(500);

    // Cari produk ber-SN dengan filter pencarian
    const searchInput = page.getByPlaceholder("Cari");
    if (await searchInput.isVisible()) {
      await searchInput.fill(snProductSku);
      await expect(page.getByText(snProductName).first()).toBeVisible({ timeout: 5000 });
    }
  });

  test("Edit Satuan Barang, Konversi Ber-SN -> Non-SN (1 roll = 100 meter), Bulk Hapus SN, & Batalkan Reservasi SN", async ({
    page,
    request,
  }) => {
    const api = new ApiAssertClient(request, "admin");
    const ts = Date.now();

    const whRes = await api.get<{ items?: { id: number; name: string }[] }>("/warehouses?limit=5");
    const warehouseId = whRes.items?.[0]?.id;
    expect(warehouseId).toBeTruthy();

    // 1. Buat barang kabel ber-SN per roll (2 SN @ Rp500.000)
    const cableSku = `KBL-CNV-${ts.toString().slice(-6)}`;
    const cableName = `[TEST] Kabel Coaxial ${ts}`;
    const cableProd = await api.post<{ id: number; hasSerial: boolean }>("/products", {
      sku: cableSku,
      name: cableName,
      brand: "Belden",
      unit: "roll",
      hasSerial: true,
      purchasePrice: 500000,
      minStock: 1,
      initialStock: 2,
      warehouseId,
      serialNumbers: [`${cableSku}-R1`, `${cableSku}-R2`],
    });
    expect(cableProd.hasSerial).toBe(true);

    // Buka Master Data -> Master Barang -> Edit Barang -> Ubah ke Non-SN (x100)
    await page.goto("/master-data");
    await expect(page).toHaveURL(/.*master-data/);
    await page.getByText("Master Barang").first().click();
    await page.getByPlaceholder(/Cari nama barang/i).fill(cableSku);
    await expect(page.getByText(cableName).first()).toBeVisible({ timeout: 10000 });

    const row = page.locator("tr, [role='row']").filter({ hasText: cableName }).first();
    await row.getByRole("button").first().click();
    const editDialog = page.getByRole("dialog").last();
    await expect(editDialog.getByText("Satuan Barang")).toBeVisible({ timeout: 5000 });
    await editDialog.getByRole("button", { name: /Ubah ke Non-SN/i }).click();

    const convertDialog = page.getByRole("dialog").last();
    await expect(convertDialog.getByText("Ubah Barang Ber-SN ke Non-SN")).toBeVisible();
    await convertDialog.getByPlaceholder("Contoh: 100").fill("100");
    await convertDialog.getByRole("button", { name: /Ubah ke Non-SN/i }).click();
    await expect(convertDialog).not.toBeVisible({ timeout: 10000 });

    const converted = await api.get<any>(`/products/${cableProd.id}`);
    expect(converted.hasSerial).toBe(false);
    expect(Number(converted.purchasePrice)).toBe(5000);

    // Edit satuan barang menjadi "meter"
    const unitUpdated = await api.patch<any>(`/products/${cableProd.id}`, { unit: "meter" });
    expect(unitUpdated.unit).toBe("meter");

    // 2. Uji Bulk Hapus SN pada barang ber-SN baru
    const bulkSku = `BLK-SN-${ts.toString().slice(-6)}`;
    await api.post("/products", {
      sku: bulkSku,
      name: `[TEST] Bulk Hapus SN ${ts}`,
      unit: "unit",
      hasSerial: true,
      initialStock: 2,
      warehouseId,
      serialNumbers: [`${bulkSku}-01`, `${bulkSku}-02`],
    });

    const snListRes = await api.get<{ items: { id: number; sn: string }[] }>(
      `/serials?q=${encodeURIComponent(bulkSku)}&limit=10`,
    );
    const bulkIds = snListRes.items.map((s) => s.id);
    expect(bulkIds).toHaveLength(2);
    const bulkDel = await api.post<{ deletedCount: number; failed: any[] }>("/serials/bulk-delete", {
      ids: bulkIds,
    });
    expect(bulkDel.deletedCount).toBe(2);
    expect(bulkDel.failed).toHaveLength(0);

    // 3. Uji Detail Sumber Reservasi SN & Tombol Batalkan Reservasi SN
    const resSku = `RES-SN-${ts.toString().slice(-6)}`;
    const resSn = `${resSku}-001`;
    await api.post("/products", {
      sku: resSku,
      name: `[TEST] Reservasi SN ${ts}`,
      unit: "unit",
      hasSerial: true,
      initialStock: 1,
      warehouseId,
      serialNumbers: [resSn],
    });

    const resList = await api.get<{ items: { id: number; sn: string }[] }>(
      `/serials?q=${encodeURIComponent(resSn)}&limit=5`,
    );
    const resUnit = resList.items.find((s) => s.sn === resSn);
    expect(resUnit).toBeTruthy();

    await api.patch(`/serials/${resUnit!.id}/status`, {
      status: "RESERVED",
      note: "Simulasi E2E reservasi orphan",
    });

    const detail = await api.get<any>(`/serials/${resUnit!.id}`);
    expect(detail.status).toBe("RESERVED");
    expect(Array.isArray(detail.reservationSources)).toBe(true);
    expect(detail.reservationSources.length).toBeGreaterThan(0);

    await page.goto("/stock");
    await page.getByText("Per Serial Number").click();
    await page.getByPlaceholder(/Cari nama barang|Serial Number/i).first().fill(resSn);
    await expect(page.getByText(resSn).first()).toBeVisible({ timeout: 10000 });
    await page.getByText(resSn).first().click();

    const detailDialog = page.getByRole("dialog").last();
    await expect(detailDialog.getByText(/Di-reserve \/ Dialokasikan Di/i)).toBeVisible({ timeout: 5000 });
    await detailDialog.getByRole("button", { name: /Batalkan Reservasi SN/i }).click();

    const confirmDialog = page.getByRole("dialog").last();
    await confirmDialog.getByRole("button", { name: /Ya, Batalkan Reservasi/i }).click();

    await expect
      .poll(async () => (await api.get<any>(`/serials/${resUnit!.id}`)).status)
      .toBe("DI_GUDANG");
  });
});

