import { expect, test, type Locator, type Page } from "@playwright/test";
import { ApiAssertClient, testApiUrl } from "../helpers/api-assert";
import { openRolePage } from "../helpers/role-context";

function addDaysIso(iso: string, days: number): string {
  const t = new Date(`${iso}T00:00:00.000Z`).getTime();
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Mengisi input berdasarkan aria-label (accessibilityLabel) di React Native Web.
 */
async function fillByAriaLabel(
  root: Page | Locator,
  label: string | RegExp,
  value: string,
): Promise<void> {
  const input = root.getByLabel(label).first();
  await expect(input).toBeVisible({ timeout: 10_000 });
  await input.fill(value);
}

const MONTHS_ID_E2E = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

async function pickDatePicker(page: Page, trigger: Locator, targetIso: string): Promise<void> {
  const [yStr, mStr, dStr] = targetIso.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const day = Number(dStr);
  await trigger.click();
  const dpDialog = page.getByRole("dialog").last();
  await expect(dpDialog).toBeVisible({ timeout: 10_000 });
  await dpDialog
    .getByText(/Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember/i)
    .first()
    .click();
  await dpDialog.getByText(String(year), { exact: true }).first().click();
  await dpDialog.getByText(MONTHS_ID_E2E[monthIdx]!.slice(0, 3), { exact: true }).first().click();
  await dpDialog.getByText(String(day), { exact: true }).last().click();
  await expect(dpDialog).toBeHidden({ timeout: 10_000 });
}

async function pickBatchTableSelect(page: Page, trigger: Locator, batchCode: string): Promise<void> {
  await expect(trigger).toBeVisible({ timeout: 15_000 });
  await trigger.click();
  const batchModal = page.getByRole("dialog").last();
  await expect(batchModal).toBeVisible({ timeout: 10_000 });
  await batchModal.getByPlaceholder(/Cari kode batch/i).fill(batchCode);
  await batchModal.getByText(batchCode, { exact: false }).first().click();
}

test.describe("09 — Layer Poultry (PSAK 69) End-to-End UI + API Multi-Role", () => {
  test.describe.configure({ mode: "serial" });

  const runSuffix = String(Date.now()).slice(-6);
  const coopCode = `KDG-E2E-${runSuffix}`;
  const coopName = `Kandang E2E ${runSuffix}`;
  const batchCode = `E2E-LP-${runSuffix}`;
  const intakeDate = "2026-01-05"; // W13 (>= default cutoff 2026-01-01)
  const w20Date = addDaysIso(intakeDate, 49); // +7 minggu => W20 (Adaptasi, amort = Rp 0)
  const w30Date = addDaysIso(intakeDate, 119); // +17 minggu => W30 (Puncak, amort = Rp 423.588,04)
  const todayIso = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const expiredSjDate = addDaysIso(todayIso, 12);
  const depletionDate = addDaysIso(w30Date, 10);

  let warehouseId = 0;
  let warehouseName = "";
  let feedProductId = 0;
  let customerName = "";
  let batchId = 0;
  let poId = 0;
  let poNumber = "";

  test("Tahap 1 — UI Buat Kandang & Setup Batch Pullet W13 (EVT-01) + Privasi KANDANG", async ({
    browser,
    request,
  }) => {
    test.setTimeout(120_000);
    const adminApi = new ApiAssertClient(request, "admin");
    const kandangApi = new ApiAssertClient(request, "kandang");

    // Pastikan paket layer_poultry aktif di server test
    const ent = await adminApi.get<any>("/entitlements").catch(() => ({ allEnabled: true }));
    const poultryActive =
      ent?.allEnabled === true ||
      (Array.isArray(ent?.enabledPackages) && ent.enabledPackages.includes("layer_poultry"));
    test.skip(!poultryActive, "Paket layer_poultry tidak aktif pada server test.");

    // Pastikan master gudang, produk FEED, dan customer tersedia
    const warehouses = await adminApi.getWarehouses();
    expect(warehouses.length).toBeGreaterThan(0);
    warehouseId = warehouses[0]!.id;
    warehouseName = warehouses[0]!.name;

    const products = await adminApi.getProducts();
    const existingFeed = products.find(
      (p: any) => String(p.poultryItemType || "").toUpperCase() === "FEED",
    );
    if (existingFeed) {
      feedProductId = existingFeed.id;
    } else {
      const createdProd = await adminApi.post<any>("/products", {
        sku: `FEED-E2E-${runSuffix}`,
        name: `Pakan Layer E2E ${runSuffix}`,
        unit: "sak",
        purchasePrice: 375_000,
        poultryItemType: "FEED",
        weightPerUnitKg: 50,
      });
      feedProductId = createdProd.id;
    }

    const custRes = await adminApi.get<any>("/customers?limit=50");
    const custList = Array.isArray(custRes) ? custRes : custRes?.items ?? [];
    if (custList.length > 0) {
      customerName = custList[0].name;
    } else {
      const createdCust = await adminApi.post<any>("/customers", {
        name: `PT Samba E2E ${runSuffix}`,
        type: "PERUSAHAAN",
        status: "AKTIF",
      });
      customerName = createdCust.name;
    }

    const admin = await openRolePage(browser, "admin");
    try {
      await admin.page.goto("/poultry", { waitUntil: "domcontentloaded" });
      await expect(admin.page.getByText(/Peternakan Ayam Petelur/i)).toBeVisible({
        timeout: 15_000,
      });

      // 1. Tambah Kandang Baru lewat UI
      await admin.page.getByRole("button", { name: /Tambah Kandang/i }).click();
      const coopDialog = admin.page.getByRole("dialog").last();
      await expect(coopDialog).toBeVisible({ timeout: 10_000 });
      await coopDialog.getByPlaceholder(/Contoh: KDG-A/i).fill(coopCode);
      await coopDialog.getByPlaceholder(/Contoh: Kandang Layer A/i).fill(coopName);
      await fillByAriaLabel(coopDialog, "Kapasitas Maksimal Kandang (Ekor)", "5000");
      await coopDialog.getByRole("button", { name: /Simpan Kandang/i }).click();
      await expect(coopDialog).toBeHidden({ timeout: 15_000 });

      // 2. Setup Batch Pullet W13 lewat Wizard 3 Langkah
      await admin.page.getByRole("button", { name: /Tambah Ayam Baru/i }).click();
      const setupDialog = admin.page.getByRole("dialog").last();
      await expect(setupDialog).toBeVisible({ timeout: 10_000 });

      // Langkah 1: Kandang & Tanggal
      await setupDialog.getByPlaceholder(/Contoh: BATCH-2026-01/i).fill(batchCode);
      await setupDialog.getByText(/Pilih kandang/i).first().click();
      const coopPickerModal = admin.page.getByRole("dialog").last();
      await expect(coopPickerModal).toBeVisible({ timeout: 10_000 });
      await coopPickerModal.getByPlaceholder(/Cari kode atau nama kandang/i).fill(coopCode);
      await coopPickerModal.getByText(coopName, { exact: false }).first().click();
      await setupDialog.getByText(warehouseName, { exact: false }).first().click();
      const intakeTrigger = setupDialog
        .getByText(/\d{1,2}\s+(Jan|Feb|Mar|Apr|Mei|Jun|Jul|Agt|Agu|Sep|Okt|Nov|Des)\s+\d{4}/i)
        .first();
      await pickDatePicker(admin.page, intakeTrigger, intakeDate);
      await setupDialog.getByRole("button", { name: /Lanjut/i }).click();

      // Langkah 2: Jumlah & Harga + Saldo Awal Pakan (opsional)
      await fillByAriaLabel(setupDialog, "Jumlah Ayam Masuk (Ekor)", "5000");
      await fillByAriaLabel(setupDialog, "Harga Beli per Ekor (Rp)", "83000");
      await fillByAriaLabel(setupDialog, "Perkiraan Ayam Tersisa saat Afkir (Ekor)", "4571");
      await fillByAriaLabel(setupDialog, "Perkiraan Harga Jual Ayam Afkir (Rp/Ekor)", "35000");
      await setupDialog.getByText(/Tambah Saldo Awal Pakan/i).click();
      await fillByAriaLabel(setupDialog, "Stok Pakan Awal di Gudang (Kg)", "2000");
      await fillByAriaLabel(setupDialog, "Harga Pakan Awal (Rp/Kg)", "7500");
      await setupDialog.getByRole("button", { name: /Lanjut/i }).click();

      // Langkah 3: Cek & Simpan
      await expect(setupDialog.getByText(/Cek Dulu Sebelum Simpan/i)).toBeVisible({
        timeout: 10_000,
      });
      await setupDialog.getByRole("button", { name: /Simpan & Masukkan Ayam/i }).click();
      await expect(setupDialog).toBeHidden({ timeout: 15_000 });
      await expect(admin.page.getByText(batchCode, { exact: true }).first()).toBeVisible({
        timeout: 15_000,
      });
    } finally {
      await admin.close();
    }

    // Verifikasi hasil Setup Batch di API + Jurnal EVT-01 + Privasi KANDANG
    const batches = await adminApi.get<any[]>("/poultry/batches");
    const created = batches.find((b) => b.batchCode === batchCode);
    expect(created).toBeDefined();
    batchId = created.id;
    expect(created.initPopulation).toBe(5000);
    expect(Number(created.pulletUnitCost)).toBe(83_000);
    expect(created.productiveDays).toBe(602);
    expect(Number(created.dailyAmortAmount)).toBeCloseTo(423_588.04, 2);
    await adminApi.expectBalancedJournals("LpBatch", batchId, 1);

    const kandangBatches = await kandangApi.get<any[]>("/poultry/batches");
    const kb = kandangBatches.find((b) => b.id === batchId);
    expect(kb).toBeDefined();
    expect(kb.pulletUnitCost).toBeUndefined();
    expect(kb.dailyAmortAmount).toBeUndefined();

    const forbiddenSort = await request.get(`${testApiUrl()}/poultry/warehouse-sortings`, {
      headers: { Authorization: `Bearer ${(kandangApi as any).token}` },
    });
    expect(forbiddenSort.status()).toBe(403);
  });

  test("Tahap 2 & 3 — UI Panen & Perawatan Kandang (KANDANG) + UI Timbang & Sortir Grade A/B (GUDANG)", async ({
    browser,
    request,
  }) => {
    test.setTimeout(150_000);
    const adminApi = new ApiAssertClient(request, "admin");
    const kandangApi = new ApiAssertClient(request, "kandang");
    const gudangApi = new ApiAssertClient(request, "gudang");

    // Verifikasi cepat UAT-01 (W20 amortisasi Rp 0) & Offline Idempotency via API
    const idempKeyW20 = `e2e-sync-${runSuffix}-w20`;
    const logW20 = await kandangApi.post<any>("/poultry/daily-logs", {
      batchId,
      logDate: w20Date,
      mortalityCount: 1,
      s1GoodEggs: 1200,
      s2GoodEggs: 800,
      submittedSession: "BOTH",
      feedItems: [
        { session: "PAGI", fedAtTime: "08:00", productId: feedProductId, inputUnit: "SAK", inputQty: 5 },
      ],
      ovkCost: 50_000,
      syncIdempotencyKey: idempKeyW20,
    });
    const dupW20 = await kandangApi.post<any>("/poultry/daily-logs", {
      batchId,
      logDate: w20Date,
      s1GoodEggs: 1200,
      syncIdempotencyKey: idempKeyW20,
    });
    expect(dupW20.id).toBe(logW20.id);
    expect(dupW20.idempotentHit).toBe(true);

    const sortW20 = await gudangApi.post<any>("/poultry/warehouse-sortings", {
      dailyLogId: logW20.id,
      gradeAIkat: 7.5,
      gradeBIkat: 0.5,
      kgPerIkat: 15,
    });
    const sortList20 = await adminApi.get<any[]>(`/poultry/warehouse-sortings?batchId=${batchId}`);
    expect(Number(sortList20.find((s) => s.id === sortW20.id)?.amortCostApplied)).toBe(0);

    // 1. KANDANG catat panen & perawatan kandang W30 lewat UI Wizard 4 Langkah
    const kandang = await openRolePage(browser, "kandang");
    try {
      await kandang.page.goto("/poultry/daily-logs", { waitUntil: "domcontentloaded" });
      await expect(kandang.page.getByText(/Catat Panen, Pakan & Perawatan Kandang/i)).toBeVisible({
        timeout: 15_000,
      });

      // Langkah 1: Pilih Kandang, Tanggal W30 & Sesi Pagi
      const batchPicker = kandang.page.getByText(/Umur \d+ Mgg|Pilih kandang \/ batch\.\.\./i).first();
      await pickBatchTableSelect(kandang.page, batchPicker, batchCode);
      const logDateTrigger = kandang.page
        .getByText(/\d{1,2}\s+(Jan|Feb|Mar|Apr|Mei|Jun|Jul|Agt|Agu|Sep|Okt|Nov|Des)\s+\d{4}/i)
        .first();
      await pickDatePicker(kandang.page, logDateTrigger, w30Date);
      await kandang.page.getByText(/Sesi Pagi \(10:00\)/i).first().click();
      await kandang.page.getByRole("button", { name: /Lanjut/i }).click();

      // Langkah 2: Panen Telur Pagi (2.850 utuh, 12 retak)
      await fillByAriaLabel(kandang.page, "Telur Utuh Pagi (Butir)", "2850");
      await fillByAriaLabel(kandang.page, "Telur Retak Pagi (Butir)", "12");
      await expect(kandang.page.getByText(/2\.850 Butir \(95 Tray \+ 0 Butir\)/i)).toBeVisible();
      await kandang.page.getByRole("button", { name: /Lanjut/i }).click();

      // Langkah 3: Kasih Makan Ayam (560 Kg)
      await kandang.page.getByRole("button", { name: /Tambah Pakan Pagi/i }).click();
      await kandang.page.getByText("KG", { exact: true }).first().click();
      await fillByAriaLabel(kandang.page, "Jumlah Pakan KG", "560");
      await kandang.page.getByRole("button", { name: /Lanjut/i }).click();

      // Langkah 4: Kesehatan, Centang Perawatan Kandang & Simpan Sesi Pagi
      await kandang.page.getByText(/Bersihkan kandang & kotoran/i).first().click();
      await kandang.page.getByRole("button", { name: /Simpan Laporan Hari Ini/i }).click();
      await expect(kandang.page.getByText(/SUBMITTED/i).first()).toBeVisible({ timeout: 15_000 });

      // Input Sesi Sore (1.670 utuh, 8 retak) untuk tanggal W30 yang sama -> menjadi 2 data terpisah!
      await kandang.page.getByText(/Sesi Sore \(16:00\)/i).first().click();
      await kandang.page.getByRole("button", { name: /Lanjut/i }).click();
      await fillByAriaLabel(kandang.page, "Telur Utuh Sore (Butir)", "1670");
      await fillByAriaLabel(kandang.page, "Telur Retak Sore (Butir)", "8");
      await expect(kandang.page.getByText(/1\.670 Butir \(55 Tray \+ 20 Butir\)/i)).toBeVisible();
      await kandang.page.getByRole("button", { name: /Lanjut/i }).click();
      await kandang.page.getByRole("button", { name: /Lanjut/i }).click();
      await kandang.page.getByRole("button", { name: /Simpan Laporan Hari Ini/i }).click();
      await expect(kandang.page.getByText(/Sore \(16:00\)/i).first()).toBeVisible({ timeout: 15_000 });
    } finally {
      await kandang.close();
    }

    // 2. GUDANG timbang & sortir Grade A (17.6 Ikat) & Grade B (1.0 Ikat) lewat UI Wizard 3 Langkah
    const gudang = await openRolePage(browser, "gudang");
    try {
      await gudang.page.goto("/poultry/sorting", { waitUntil: "domcontentloaded" });
      await expect(gudang.page.getByText(/Timbang & Sortir Telur Gudang/i)).toBeVisible({
        timeout: 15_000,
      });

      // Langkah 1: Pilih laporan W30 (4.520 butir)
      await gudang.page.getByText(/4\.520 butir/i).first().click();
      await gudang.page.getByRole("button", { name: /Lanjut/i }).click();

      // Langkah 2: Timbang Grade A & Grade B (Ikat)
      await gudang.page.getByText(/Ada Telur — Timbang Grade A & B/i).click();
      await fillByAriaLabel(gudang.page, "Telur Grade A (Ikat)", "17.6");
      await fillByAriaLabel(gudang.page, "Telur Grade B (Ikat)", "1");
      await gudang.page.getByRole("button", { name: /Lanjut/i }).click();

      // Langkah 3: Cek & Kunci
      await expect(gudang.page.getByText(/Cek Dulu Sebelum Simpan ke Stok Gudang/i)).toBeVisible();
      await gudang.page.getByRole("button", { name: /Simpan & Masuk Stok/i }).click();
      await expect(gudang.page.getByText(/279\.0 Kg/i).first()).toBeVisible({ timeout: 15_000 });
    } finally {
      await gudang.close();
    }

    // Verifikasi hasil sorting W30 & jurnal EVT-02 + EVT-03 seimbang di API
    const sortingsAdmin = await adminApi.get<any[]>(`/poultry/warehouse-sortings?batchId=${batchId}`);
    const s30 = sortingsAdmin.find((s) => Number(s.totalWeightKg) === 279);
    expect(s30).toBeDefined();
    expect(Number(s30.amortCostApplied)).toBeCloseTo(423_588.04, 2);
    expect(Number(s30.dailyFcr)).toBeCloseTo(2.01, 2);
    expect(Number(s30.avgGramPerEgg)).toBeCloseTo(61.73, 2);
    await adminApi.expectBalancedJournals("LpWarehouseSorting", s30.id, 2);
  });

  test("Tahap 4 — UI Buat PO Pelanggan (SALES), Validasi Tempo/Window, SJ Parsial (GUDANG) & Pelunasan AR (FINANCE)", async ({
    browser,
    request,
  }) => {
    test.setTimeout(150_000);
    const adminApi = new ApiAssertClient(request, "admin");
    const salesApi = new ApiAssertClient(request, "sales");
    const gudangApi = new ApiAssertClient(request, "gudang");
    const financeApi = new ApiAssertClient(request, "finance");

    // UAT-03: PO tempo > 7 hari WAJIB ditolak API
    const badPoRes = await request.post(`${testApiUrl()}/poultry/sales-orders`, {
      headers: {
        Authorization: `Bearer ${(salesApi as any).token}`,
        "Content-Type": "application/json",
      },
      data: {
        customerId: (await adminApi.get<any>("/customers?limit=1"))?.items?.[0]?.id ?? 1,
        poDate: todayIso,
        pickupWindowDays: 10,
        paymentTermDays: 14,
        contractedGradeAIkat: 15,
        priceGradeAPerKg: 28_000,
      },
    });
    expect(badPoRes.status()).toBe(400);

    // 1. SALES buat Pesanan Pembeli (PO) lewat UI Wizard 2 Langkah
    const sales = await openRolePage(browser, "sales");
    try {
      await sales.page.goto("/poultry/sales", { waitUntil: "domcontentloaded" });
      await expect(sales.page.getByText(/Penjualan & Pengiriman Telur/i)).toBeVisible({
        timeout: 15_000,
      });

      await sales.page.getByRole("button", { name: /^Buat SO$/i }).click();
      const poDialog = sales.page.getByRole("dialog").last();
      await expect(poDialog).toBeVisible({ timeout: 10_000 });

      // Langkah 1: Pembeli (SearchableSelect) & Batas Waktu
      const custTrigger = poDialog.getByText(new RegExp(`${customerName}|Pilih pelanggan`, "i")).first();
      await custTrigger.click();
      const custPopover = sales.page.getByRole("dialog").last();
      const custOpt = custPopover.getByText(customerName, { exact: false }).first();
      if (await custOpt.isVisible().catch(() => false)) {
        await custOpt.click();
      }
      await fillByAriaLabel(poDialog, "Batas Ambil (Maks 10 Hr)", "10");
      await fillByAriaLabel(poDialog, "Batas Bayar (0-7 Hr)", "7");
      await poDialog.getByRole("button", { name: /Lanjut/i }).click();

      // Langkah 2: Jumlah Ikat & Harga
      await fillByAriaLabel(poDialog, "Jumlah Grade A (Ikat)", "15");
      await fillByAriaLabel(poDialog, "Harga Grade A / Kg (Rp)", "28000");
      await fillByAriaLabel(poDialog, "Jumlah Grade B (Ikat)", "1");
      await fillByAriaLabel(poDialog, "Harga Grade B / Kg (Rp)", "24000");
      await poDialog.getByRole("button", { name: /Simpan SO/i }).click();
      await expect(poDialog).toBeHidden({ timeout: 15_000 });
    } finally {
      await sales.close();
    }

    const orders = await adminApi.get<any[]>("/poultry/sales-orders");
    const createdPo = orders[0];
    expect(createdPo).toBeDefined();
    expect(createdPo.clientPoId).toBeTruthy();
    poId = createdPo.id;
    poNumber = createdPo.poNumber;

    // UAT-02: SJ lewat window > 10 hari WAJIB ditolak API
    const expiredSjRes = await request.post(`${testApiUrl()}/poultry/delivery-notes`, {
      headers: {
        Authorization: `Bearer ${(gudangApi as any).token}`,
        "Content-Type": "application/json",
      },
      data: {
        salesOrderId: poId,
        warehouseId,
        sjDate: expiredSjDate,
        gradeType: "GRADE_A",
        qtyIkat: 5,
      },
    });
    expect(expiredSjRes.status()).toBe(400);

    const invBefore = await adminApi.get<any>(`/poultry/inventory?warehouseId=${warehouseId}`);
    const eggABeforeKg = Number(
      invBefore.eggs.find((e: any) => e.gradeType === "GRADE_A")?.qtyKg ?? 0,
    );

    // 2. GUDANG terbitkan Surat Jalan Parsial lewat UI Wizard 2 Langkah
    const gudang = await openRolePage(browser, "gudang");
    try {
      await gudang.page.goto("/poultry/sales", { waitUntil: "domcontentloaded" });
      await expect(gudang.page.getByText(poNumber).first()).toBeVisible({ timeout: 15_000 });

      await gudang.page.getByRole("button", { name: /Kirim Telur \(Surat Jalan\)/i }).first().click();
      const sjDialog = gudang.page.getByRole("dialog").last();
      await expect(sjDialog).toBeVisible({ timeout: 10_000 });

      await sjDialog.getByText(warehouseName, { exact: false }).first().click();
      await fillByAriaLabel(sjDialog, "Jumlah Dikirim Grade A", "10");
      await fillByAriaLabel(sjDialog, "Jumlah Dikirim Grade B", "0");
      await sjDialog.getByRole("button", { name: /Lanjut/i }).click();

      await expect(sjDialog.getByText(/Cek Dulu Sebelum Terbitkan Surat Jalan/i)).toBeVisible();
      await sjDialog.getByRole("button", { name: /Terbitkan Surat Jalan & Faktur/i }).click();
      await expect(sjDialog).toBeHidden({ timeout: 15_000 });
    } finally {
      await gudang.close();
    }

    // Verifikasi stok telur berkurang 150 Kg, InvoiceOut PPN 0%, EVT-04 seimbang & pelunasan AR
    const invAfter = await adminApi.get<any>(`/poultry/inventory?warehouseId=${warehouseId}`);
    const eggAAfterKg = Number(
      invAfter.eggs.find((e: any) => e.gradeType === "GRADE_A")?.qtyKg ?? 0,
    );
    expect(eggABeforeKg - eggAAfterKg).toBeCloseTo(150, 2);

    const dnList = await financeApi.get<any[]>(`/poultry/delivery-notes?salesOrderId=${poId}`);
    const dn = dnList[0];
    expect(dn).toBeDefined();
    expect(dn.invoiceOutId).toBeTruthy();
    expect(dn.deliveryNoteId).toBeTruthy();
    await adminApi.expectBalancedJournals("LpDeliveryNote", dn.id, 1);

    const invOut = await financeApi.getInvoiceOut(dn.invoiceOutId);
    expect(Number(invOut.ppn ?? 0)).toBe(0);
    expect(Number(invOut.total)).toBe(4_200_000);

    const cashAccounts = await financeApi.getCashAccounts();
    await financeApi.post(`/invoices/${dn.invoiceOutId}/payments`, {
      amount: 4_200_000,
      date: todayIso,
      method: "TRANSFER",
      coaAccount: cashAccounts[0]?.code ?? "1000.02",
      reference: `PELUNASAN-E2E-${runSuffix}`,
    });

    const dnAfterPay = await financeApi.get<any[]>(`/poultry/delivery-notes?salesOrderId=${poId}`);
    expect(dnAfterPay.find((d) => d.id === dn.id)?.arStatus).toBe("PAID");
  });

  test("Tahap 5 — Deplesi EVT-06, UI Laporan Analitik & Penutupan Afkir W110 EVT-05 + Neraca Seimbang", async ({
    browser,
    request,
  }) => {
    test.setTimeout(150_000);
    const financeApi = new ApiAssertClient(request, "finance");

    // UAT-06: Write-Off Mortalitas Abnormal 200 ekor (EVT-06)
    const dep = await financeApi.post<any>(`/poultry/batches/${batchId}/depletion-events`, {
      eventDate: depletionDate,
      eventType: "ABNORMAL_MORTALITY",
      affectedBirds: 200,
      reason: "Wabah ND simulasi E2E",
    });
    expect(Number(dep.grossAssetReduction)).toBeGreaterThan(0);
    expect(Number(dep.bookValueWrittenOff)).toBeGreaterThan(0);
    expect(Number(dep.newDailyAmort)).toBeGreaterThan(0);
    expect(Number(dep.newDailyAmort)).not.toBe(Number(dep.oldDailyAmort));
    await financeApi.expectBalancedJournals("LpBatchDepletionEvent", dep.id, 1);

    // FINANCE buka UI Laporan & Analitik Siklus Batch -> verifikasi KPI & eksekusi Afkir W110
    const finance = await openRolePage(browser, "finance");
    try {
      await finance.page.goto("/poultry/analytics", { waitUntil: "domcontentloaded" });
      await expect(finance.page.getByText(/Laporan & Analitik Siklus Batch/i)).toBeVisible({
        timeout: 15_000,
      });

      const batchPicker = finance.page
        .getByText(/\(W\d+\)|\(CLOSED\)|Pilih batch ayam\.\.\./i)
        .first();
      await pickBatchTableSelect(finance.page, batchPicker, batchCode);

      await expect(finance.page.getByText(/Rapor Performa Teknis Batch/i)).toBeVisible({
        timeout: 15_000,
      });
      await expect(finance.page.getByText(/Laporan Laba Rugi 1 Siklus Batch/i)).toBeVisible();

      // Isi form penutupan siklus Afkir W110 di UI
      await fillByAriaLabel(finance.page, "Sisa Ayam Hidup Afkir (Ekor)", "4500");
      await fillByAriaLabel(finance.page, "Harga Jual Afkir / Ekor (Rp)", "36500");
      await fillByAriaLabel(finance.page, "Pembeli / Pengepul Afkir", "Pengepul Afkir E2E");
      await finance.page.getByRole("button", { name: /Eksekusi Afkir & Tutup Siklus/i }).click();

      const confirmDialog = finance.page.getByRole("dialog").last();
      await expect(confirmDialog).toBeVisible({ timeout: 10_000 });
      await confirmDialog.getByRole("button", { name: /Ya, Tutup Siklus Sekarang/i }).click();
      await expect(confirmDialog).toBeHidden({ timeout: 15_000 });

      await expect(finance.page.getByText(/Status Batch: CLOSED/i).first()).toBeVisible({
        timeout: 15_000,
      });
    } finally {
      await finance.close();
    }

    // Verifikasi analitik nilai buku sisa Rp 0 & Neraca 100% seimbang
    const analytics = await financeApi.get<any>(`/poultry/batches/${batchId}/analytics`);
    expect(analytics.batch.status).toBe("CLOSED");
    expect(Number(analytics.kpi.remainingBookValue)).toBe(0);

    const bs = await financeApi.get<any>(`/accounting/balance-sheet?asOfDate=${todayIso}`);
    expect(bs.isBalanced).toBe(true);
    expect(bs.difference).toBe(0);
  });
});
