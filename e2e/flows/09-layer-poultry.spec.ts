import { expect, test } from "@playwright/test";
import { ApiAssertClient, testApiUrl } from "../helpers/api-assert";
import { openRolePage } from "../helpers/role-context";

function addDaysIso(iso: string, days: number): string {
  const t = new Date(`${iso}T00:00:00.000Z`).getTime();
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

test.describe("09 — Layer Poultry (PSAK 69) End-to-End Multi-Role & UAT-01..06", () => {
  test.describe.configure({ mode: "serial" });

  const runSuffix = String(Date.now()).slice(-6);
  const batchCode = `E2E-LP-${runSuffix}`;
  const intakeDate = "2026-01-05"; // W13 (>= default cutoff 2026-01-01)
  const w20Date = addDaysIso(intakeDate, 49); // +7 minggu => W20 (Adaptasi, amort = Rp 0)
  const w30Date = addDaysIso(intakeDate, 119); // +17 minggu => W30 (Puncak, amort = Rp 423.588,04)
  const poDate = addDaysIso(w30Date, 1);
  const validSjDate = addDaysIso(poDate, 5);
  const expiredSjDate = addDaysIso(poDate, 12);
  const depletionDate = addDaysIso(w30Date, 10);
  const afkirDate = addDaysIso(w30Date, 15);

  let warehouseId = 0;
  let feedProductId = 0;
  let customerId = 0;
  let batchId = 0;
  let poId = 0;
  let linkedInvoiceOutId = 0;

  test("Tahap 1 — Setup Batch Pullet W13 (EVT-01) & verifikasi privasi harga peran KANDANG", async ({
    request,
  }) => {
    const adminApi = new ApiAssertClient(request, "admin");
    const kandangApi = new ApiAssertClient(request, "kandang");

    // Pastikan paket layer_poultry aktif di server test
    const ent = await adminApi.get<any>("/entitlements").catch(() => ({ allEnabled: true }));
    const poultryActive =
      ent?.allEnabled === true ||
      (Array.isArray(ent?.enabledPackages) && ent.enabledPackages.includes("layer_poultry"));
    test.skip(!poultryActive, "Paket layer_poultry tidak aktif pada server test.");

    // Siapkan master gudang, produk pakan FEED (50 Kg/Sak), dan customer off-taker
    const warehouses = await adminApi.getWarehouses();
    expect(warehouses.length).toBeGreaterThan(0);
    warehouseId = warehouses[0]!.id;

    const products = await adminApi.getProducts();
    const existingFeed = products.find(
      (p: any) => String(p.poultryItemType || "").toUpperCase() === "FEED",
    );
    if (existingFeed) {
      feedProductId = existingFeed.id;
    } else {
      const createdProd = await adminApi.post<any>("/master/products", {
        sku: `FEED-E2E-${runSuffix}`,
        name: `Pakan Layer E2E ${runSuffix}`,
        unit: "sak",
        purchasePrice: 375_000,
        poultryItemType: "FEED",
        weightPerUnitKg: 50,
      });
      feedProductId = createdProd.id;
    }

    const custRes = await adminApi.get<any>("/master/customers?limit=50");
    const custList = Array.isArray(custRes) ? custRes : custRes?.items ?? [];
    if (custList.length > 0) {
      customerId = custList[0].id;
    } else {
      const createdCust = await adminApi.post<any>("/master/customers", {
        name: `PT Samba E2E ${runSuffix}`,
        pic: "Budi E2E",
      });
      customerId = createdCust.id;
    }

    // Buat Batch Pullet W13 + saldo awal pakan 2.000 Kg @ Rp 7.500/Kg
    const batch = await adminApi.post<any>("/poultry/batches", {
      batchCode,
      strainType: "ISA Brown",
      coopName: "Kandang E2E A",
      warehouseId,
      feedProductId,
      intakeDate,
      initPopulation: 5000,
      pulletUnitCost: 83_000,
      estSalvageBirds: 4571,
      estSalvagePrice: 35_000,
      weekIntake: 13,
      weekAdaptStart: 17,
      weekAdaptEnd: 24,
      weekPeakStart: 25,
      weekPeakEnd: 110,
      acquisitionMode: "PAYABLE",
      openingFeedKg: 2000,
      openingFeedCostPerKg: 7500,
    });
    batchId = batch.id;
    expect(batch.productiveDays).toBe(602);
    expect(Number(batch.dailyAmortAmount)).toBeCloseTo(423_588.04, 2);

    // Verifikasi jurnal EVT-01 seimbang
    await adminApi.expectBalancedJournals("LpBatch", batchId, 1);

    // RBAC & Price Privacy: KANDANG tidak boleh melihat field harga/amortisasi
    const kandangBatches = await kandangApi.get<any[]>("/poultry/batches");
    const kb = kandangBatches.find((b) => b.id === batchId);
    expect(kb).toBeDefined();
    expect(kb.pulletUnitCost).toBeUndefined();
    expect(kb.totalPulletCost).toBeUndefined();
    expect(kb.dailyAmortAmount).toBeUndefined();

    // RBAC: KANDANG ditolak mengakses sortir & sales (HTTP 403)
    const forbiddenSort = await request.get(`${testApiUrl()}/poultry/warehouse-sortings`, {
      headers: { Authorization: `Bearer ${(kandangApi as any).token}` },
    });
    expect(forbiddenSort.status()).toBe(403);
  });

  test("Tahap 2 & 3 (UAT-01) — Offline Idempotency, W20 Amort Rp 0 vs W30 Amort Rp 423.588,04 & EVT-02/03", async ({
    request,
  }) => {
    const adminApi = new ApiAssertClient(request, "admin");
    const kandangApi = new ApiAssertClient(request, "kandang");
    const gudangApi = new ApiAssertClient(request, "gudang");

    // 1. W20 (Adaptasi) — KANDANG input log dengan syncIdempotencyKey + multi-pakan Sak + careChecklist
    const idempKeyW20 = `e2e-sync-${runSuffix}-w20`;
    const logW20 = await kandangApi.post<any>("/poultry/daily-logs", {
      batchId,
      logDate: w20Date,
      mortalityCount: 1,
      sickCount: 2,
      mortalityReason: "Heat stress ringan",
      s1GoodEggs: 1200,
      s1BrokenEggs: 5,
      s2GoodEggs: 800,
      s2BrokenEggs: 3,
      submittedSession: "BOTH",
      feedItems: [
        { session: "PAGI", fedAtTime: "08:00", productId: feedProductId, inputUnit: "SAK", inputQty: 5 },
        { session: "SORE", fedAtTime: "16:00", productId: feedProductId, inputUnit: "SAK", inputQty: 5 },
      ],
      careChecklist: [
        { key: "clean_coop", label: "Bersihkan kandang", done: true, time: "07:30" },
      ],
      ovkCost: 50_000,
      syncIdempotencyKey: idempKeyW20,
    });
    expect(logW20.ageWeeks).toBe(20);
    expect(Number(logW20.totalFeedKg)).toBe(500);

    // Offline-First Idempotency: kirim ulang syncIdempotencyKey yang sama -> idempotentHit = true
    const dupW20 = await kandangApi.post<any>("/poultry/daily-logs", {
      batchId,
      logDate: w20Date,
      s1GoodEggs: 1200,
      syncIdempotencyKey: idempKeyW20,
    });
    expect(dupW20.id).toBe(logW20.id);
    expect(dupW20.idempotentHit).toBe(true);

    // Gudang timbang W20 -> UAT-01: amortisasi W20 harus tepat Rp 0
    const sortW20 = await gudangApi.post<any>("/poultry/warehouse-sortings", {
      dailyLogId: logW20.id,
      gradeAIkat: 7.5,
      gradeBIkat: 0.5,
      kgPerIkat: 15,
    });
    const sortingsAdmin = await adminApi.get<any[]>(`/poultry/warehouse-sortings?batchId=${batchId}`);
    const s20 = sortingsAdmin.find((s) => s.id === sortW20.id);
    expect(Number(s20.amortCostApplied)).toBe(0);
    await adminApi.expectBalancedJournals("LpWarehouseSorting", sortW20.id, 2);

    // 2. W30 (Puncak) — angka acuan Excel: 4.520 butir, 560 Kg pakan, 17.6 A + 1.0 B = 279 Kg
    const logW30 = await kandangApi.post<any>("/poultry/daily-logs", {
      batchId,
      logDate: w30Date,
      mortalityCount: 1,
      s1GoodEggs: 2850,
      s1BrokenEggs: 12,
      s1FeedKg: 280,
      s2GoodEggs: 1670,
      s2BrokenEggs: 8,
      s2FeedKg: 280,
      submittedSession: "BOTH",
      ovkCost: 150_000,
      syncIdempotencyKey: `e2e-sync-${runSuffix}-w30`,
    });
    expect(logW30.ageWeeks).toBe(30);
    expect(logW30.totalGoodEggs).toBe(4520);
    expect(logW30.totalTrays).toBe(150);
    expect(logW30.remainderEggs).toBe(20);

    const sortW30 = await gudangApi.post<any>("/poultry/warehouse-sortings", {
      dailyLogId: logW30.id,
      gradeAIkat: 17.6,
      gradeBIkat: 1.0,
      kgPerIkat: 15,
    });
    const sortingsAdminAfter = await adminApi.get<any[]>(`/poultry/warehouse-sortings?batchId=${batchId}`);
    const s30 = sortingsAdminAfter.find((s) => s.id === sortW30.id);
    expect(Number(s30.amortCostApplied)).toBeCloseTo(423_588.04, 2);
    expect(Number(s30.totalWeightKg)).toBe(279);
    expect(Number(s30.dailyFcr)).toBeCloseTo(2.01, 2);
    expect(Number(s30.avgGramPerEgg)).toBeCloseTo(61.73, 2);
    await adminApi.expectBalancedJournals("LpWarehouseSorting", sortW30.id, 2);
  });

  test("Tahap 4 (UAT-02, UAT-03, UAT-04) — PO Nota Induk, Validasi 10 Hr & 7 Hr, SJ Parsial, InvoiceOut PPN 0% & Pelunasan AR", async ({
    request,
  }) => {
    const adminApi = new ApiAssertClient(request, "admin");
    const salesApi = new ApiAssertClient(request, "sales");
    const gudangApi = new ApiAssertClient(request, "gudang");
    const financeApi = new ApiAssertClient(request, "finance");

    // UAT-03: PO tempo > 7 hari WAJIB ditolak
    const badPoRes = await request.post(`${testApiUrl()}/poultry/sales-orders`, {
      headers: {
        Authorization: `Bearer ${(salesApi as any).token}`,
        "Content-Type": "application/json",
      },
      data: {
        customerId,
        poDate,
        pickupWindowDays: 10,
        paymentTermDays: 14,
        contractedGradeAIkat: 15,
        priceGradeAPerKg: 28_000,
      },
    });
    expect(badPoRes.status()).toBe(400);

    // Buat PO valid (window 10 hr, tempo 7 hr, multi-grade A & B)
    const po = await salesApi.post<any>("/poultry/sales-orders", {
      poNumber: `PO-E2E-${runSuffix}`,
      customerId,
      poDate,
      pickupWindowDays: 10,
      paymentTermDays: 7,
      contractedGradeAIkat: 15,
      priceGradeAPerKg: 28_000,
      contractedGradeBIkat: 1,
      priceGradeBPerKg: 24_000,
    });
    poId = po.id;

    // UAT-02: SJ lewat window > 10 hari WAJIB ditolak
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

    // Terbit SJ Parsial valid: 10 Ikat Grade A = 150 Kg -> Tagihan Rp 4.200.000, PPN 0%, dueDate = sjDate + 7 hr
    const invBefore = await adminApi.get<any>(`/poultry/inventory?warehouseId=${warehouseId}`);
    const eggABeforeKg = Number(
      invBefore.eggs.find((e: any) => e.gradeType === "GRADE_A")?.qtyKg ?? 0,
    );

    const dn = await gudangApi.post<any>("/poultry/delivery-notes", {
      sjNumber: `SJ-E2E-${runSuffix}`,
      salesOrderId: poId,
      warehouseId,
      sjDate: validSjDate,
      gradeType: "GRADE_A",
      qtyIkat: 10,
      kgPerIkat: 15,
    });

    expect(String(dn.dueDate).slice(0, 10)).toBe(addDaysIso(validSjDate, 7));
    expect(dn.invoiceOutId).toBeTruthy();
    linkedInvoiceOutId = dn.invoiceOutId;

    // UAT-04: Stok telur berkurang tepat 150 Kg & jurnal EVT-04 seimbang
    const invAfter = await adminApi.get<any>(`/poultry/inventory?warehouseId=${warehouseId}`);
    const eggAAfterKg = Number(
      invAfter.eggs.find((e: any) => e.gradeType === "GRADE_A")?.qtyKg ?? 0,
    );
    expect(eggABeforeKg - eggAAfterKg).toBeCloseTo(150, 2);
    await adminApi.expectBalancedJournals("LpDeliveryNote", dn.id, 1);

    // Verifikasi InvoiceOut terhubung PPN = 0%
    const invOut = await financeApi.getInvoiceOut(linkedInvoiceOutId);
    expect(Number(invOut.ppn ?? 0)).toBe(0);
    expect(Number(invOut.total)).toBe(4_200_000);

    // Pelunasan AR oleh Finance -> status LpDeliveryNote.arStatus sinkron jadi PAID
    const cashAccounts = await financeApi.getCashAccounts();
    await financeApi.post(`/invoices/${linkedInvoiceOutId}/payments`, {
      amount: 4_200_000,
      date: validSjDate,
      method: "TRANSFER",
      coaAccount: cashAccounts[0]?.code ?? "1000.02",
      reference: `PELUNASAN-E2E-${runSuffix}`,
    });
    const dnList = await financeApi.get<any[]>(`/poultry/delivery-notes?salesOrderId=${poId}`);
    const updatedDn = dnList.find((d) => d.id === dn.id);
    expect(updatedDn.arStatus).toBe("PAID");
  });

  test("Tahap 5 (UAT-05 & UAT-06) — Write-Off Wabah EVT-06, Afkir Final W110 EVT-05 & Neraca Seimbang 100%", async ({
    request,
  }) => {
    const financeApi = new ApiAssertClient(request, "finance");

    // UAT-06: Write-Off Mortalitas Abnormal 200 ekor (EVT-06)
    const dep = await financeApi.post<any>(`/poultry/batches/${batchId}/depletion-events`, {
      eventDate: depletionDate,
      eventType: "ABNORMAL_MORTALITY",
      affectedBirds: 200,
      reason: "Wabah ND simulasi E2E",
    });
    expect(Number(dep.newDailyAmort)).toBeLessThan(Number(dep.oldDailyAmort));
    await financeApi.expectBalancedJournals("LpBatchDepletionEvent", dep.id, 1);

    // UAT-05: Eksekusi Afkir Final W110 (EVT-05)
    const disposal = await financeApi.post<any>(`/poultry/batches/${batchId}/close-afkir`, {
      disposalDate: afkirDate,
      buyerName: "Pengepul Afkir E2E",
      actualBirdsSold: 4500,
      actualPricePerBird: 36_500,
      settlementMode: "CASH",
    });
    await financeApi.expectBalancedJournals("LpBatchDisposal", disposal.id, 1);

    // Verifikasi analitik batch CLOSED & nilai buku sisa = Rp 0
    const analytics = await financeApi.get<any>(`/poultry/batches/${batchId}/analytics`);
    expect(analytics.batch.status).toBe("CLOSED");
    expect(Number(analytics.kpi.remainingBookValue)).toBe(0);

    // Verifikasi Neraca 100% seimbang (termasuk Aset Biologis & Kontra-Aset 1511)
    const bs = await financeApi.get<any>(`/accounting/reports/balance-sheet?asOfDate=${afkirDate}`);
    expect(bs.isBalanced).toBe(true);
    expect(bs.difference).toBe(0);
  });

  test("UI Smoke — 5 Halaman Layer Poultry & isolasi peran KANDANG merender tanpa runtime error", async ({
    browser,
  }) => {
    const adminCtx = await openRolePage(browser, "admin");
    const errors: string[] = [];
    adminCtx.page.on("pageerror", (e) => errors.push(e.message));

    try {
      for (const route of [
        "/poultry",
        "/poultry/daily-logs",
        "/poultry/sorting",
        "/poultry/sales",
        "/poultry/analytics",
      ]) {
        await adminCtx.page.goto(route, { waitUntil: "domcontentloaded" });
        await expect(adminCtx.page.locator("body")).toBeVisible();
      }
      expect(errors, `Uncaught page errors: ${errors.join("; ")}`).toEqual([]);
    } finally {
      await adminCtx.close();
    }

    const kandangCtx = await openRolePage(browser, "kandang");
    const kandangErrors: string[] = [];
    kandangCtx.page.on("pageerror", (e) => kandangErrors.push(e.message));
    try {
      await kandangCtx.page.goto("/poultry/daily-logs", { waitUntil: "domcontentloaded" });
      await expect(kandangCtx.page.getByText(/Pencatatan Harian Kandang/i)).toBeVisible({
        timeout: 15_000,
      });
      expect(kandangErrors).toEqual([]);
    } finally {
      await kandangCtx.close();
    }
  });
});
