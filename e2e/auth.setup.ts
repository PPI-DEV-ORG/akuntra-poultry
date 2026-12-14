import { test as setup, expect, type APIRequestContext } from "@playwright/test";
import path from "path";
import fs from "fs";
import {
  AUTH_DIR,
  TEST_ROLE_USERS,
  authFileFor,
  type TestRole,
} from "./helpers/role-context";
import { testApiUrl } from "./helpers/api-assert";

const LEGACY_AUTH_FILE = path.resolve(__dirname, ".auth/user.json");

function assertSafeTestTarget(apiUrl: string) {
  if (process.env.TEST_ALLOW_MUTATION !== "true") {
    throw new Error(
      "Safety guard: set TEST_ALLOW_MUTATION=\"true\" di .env.test agar tes hanya dijalankan pada database test.",
    );
  }
  const parsed = new URL(apiUrl);
  const isLocal = ["localhost", "127.0.0.1"].includes(parsed.hostname);
  if (!isLocal && process.env.TEST_ALLOW_REMOTE !== "true") {
    throw new Error(
      `Safety guard: TEST_API_URL (${apiUrl}) bukan localhost. Set TEST_ALLOW_REMOTE="true" jika memang sengaja menarget server test terisolasi.`,
    );
  }
}

async function isStoredSessionValid(
  request: APIRequestContext,
  apiUrl: string,
  filePath: string,
  expectedEmail: string,
): Promise<boolean> {
  if (!fs.existsSync(filePath)) return false;
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
      origins?: Array<{ localStorage?: Array<{ name: string; value: string }> }>;
    };
    let token = "";
    for (const o of raw.origins ?? []) {
      const kv = (o.localStorage ?? []).find((x) => x.name === "akuntra_access");
      if (kv?.value) {
        token = kv.value;
        break;
      }
    }
    if (!token) return false;
    const res = await request.get(`${apiUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok()) return false;
    const me = (await res.json()) as { email?: string };
    return me.email?.toLowerCase() === expectedEmail.toLowerCase();
  } catch {
    return false;
  }
}

async function bootstrapTestUsersAndMaster(
  request: APIRequestContext,
  apiUrl: string,
  adminEmail: string,
  adminPassword: string,
  testUserPassword: string,
): Promise<void> {
  const loginRes = await request.post(`${apiUrl}/auth/login`, {
    data: { email: adminEmail, password: adminPassword },
  });
  if (!loginRes.ok()) {
    throw new Error(
      `Login SUPER_ADMIN (${adminEmail}) ke ${apiUrl}/auth/login gagal (${loginRes.status()}): ${await loginRes.text()}`,
    );
  }
  const loginBody = (await loginRes.json()) as { accessToken?: string; token?: string };
  const token = loginBody.accessToken || loginBody.token;
  if (!token) throw new Error("Response login API tidak mengembalikan accessToken.");

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };

  // 1. Idempotent bootstrap user multi-role
  const usersRes = await request.get(`${apiUrl}/users?limit=200`, { headers });
  if (!usersRes.ok()) {
    throw new Error(`Gagal membaca daftar user (${usersRes.status()}): ${await usersRes.text()}`);
  }
  const usersBody = (await usersRes.json()) as any;
  const existingUsers: Array<{ email: string }> = Array.isArray(usersBody)
    ? usersBody
    : (usersBody?.items ?? usersBody?.data ?? []);
  const existingEmails = new Set(existingUsers.map((u) => u.email.toLowerCase()));

  for (const cfg of Object.values(TEST_ROLE_USERS)) {
    if (existingEmails.has(cfg.email.toLowerCase())) continue;
    const createRes = await request.post(`${apiUrl}/users`, {
      headers,
      data: {
        email: cfg.email,
        password: testUserPassword,
        name: cfg.name,
        role: cfg.role,
        status: "AKTIF",
      },
    });
    if (!createRes.ok()) {
      throw new Error(
        `Gagal membuat user test ${cfg.email} (${createRes.status()}): ${await createRes.text()}`,
      );
    }
  }

  // 2. Idempotent bootstrap Customer uji (agar DB kosong hasil seeder tetap punya pilihan pelanggan)
  const custRes = await request.get(`${apiUrl}/customers?limit=50`, { headers });
  if (custRes.ok()) {
    const custBody = (await custRes.json()) as any;
    const existingCustomers: Array<{ name?: string }> = Array.isArray(custBody)
      ? custBody
      : (custBody?.items ?? custBody?.data ?? []);
    const hasE2eCustomer = existingCustomers.some((c) =>
      String(c.name || "").includes("[E2E] PT Klien Uji"),
    );
    if (!hasE2eCustomer) {
      await request.post(`${apiUrl}/customers`, {
        headers,
        data: {
          name: "[E2E] PT Klien Uji",
          type: "PERUSAHAAN",
          status: "AKTIF",
          address: "Jl. Pengujian Otomatis No. 1, Jakarta",
        },
      });
    }
  }

  // 3. Idempotent bootstrap Supplier uji
  const supRes = await request.get(`${apiUrl}/suppliers?limit=50`, { headers });
  if (supRes.ok()) {
    const supBody = (await supRes.json()) as any;
    const existingSuppliers: Array<{ name?: string }> = Array.isArray(supBody)
      ? supBody
      : (supBody?.items ?? supBody?.data ?? []);
    if (!existingSuppliers.some((s) => String(s.name || "").includes("[E2E] PT Supplier Uji"))) {
      await request.post(`${apiUrl}/suppliers`, {
        headers,
        data: {
          name: "[E2E] PT Supplier Uji",
          status: "AKTIF",
          taxStatus: "NON_PKP",
        },
      });
    }
  }

  // 4. Idempotent bootstrap Gudang aktif minimal 1
  const whRes = await request.get(`${apiUrl}/warehouses?limit=50`, { headers });
  if (whRes.ok()) {
    const whBody = (await whRes.json()) as any;
    const existingWh: Array<{ id?: number }> = Array.isArray(whBody)
      ? whBody
      : (whBody?.items ?? whBody?.data ?? []);
    if (existingWh.length === 0) {
      await request.post(`${apiUrl}/warehouses`, {
        headers,
        data: {
          name: "[E2E] Gudang Utama Uji",
          status: "AKTIF",
        },
      });
    }
  }

  // 5. Idempotent bootstrap Produk uji non-serial (SKU-E2E-001)
  const prodRes = await request.get(`${apiUrl}/products?limit=100`, { headers });
  if (prodRes.ok()) {
    const prodBody = (await prodRes.json()) as any;
    const existingProducts: Array<{ sku?: string; name?: string }> = Array.isArray(prodBody)
      ? prodBody
      : (prodBody?.items ?? prodBody?.data ?? []);
    if (
      !existingProducts.some(
        (p) =>
          String(p.sku || "").toUpperCase() === "SKU-E2E-001" ||
          String(p.name || "").includes("[E2E] Kamera CCTV Uji"),
      )
    ) {
      const createProdRes = await request.post(`${apiUrl}/products`, {
        headers,
        data: {
          sku: "SKU-E2E-001",
          name: "[E2E] Kamera CCTV Uji",
          unit: "unit",
          hasSerial: false,
          purchasePrice: 500_000,
          status: "AKTIF",
        },
      });
      if (!createProdRes.ok()) {
        throw new Error(
          `Gagal membuat produk uji SKU-E2E-001 (${createProdRes.status()}): ${await createProdRes.text()}`,
        );
      }
    }
  }
}

async function writeStorageStateFromApiLogin(
  request: APIRequestContext,
  apiUrl: string,
  baseUrl: string,
  email: string,
  password: string,
  targetFile: string,
): Promise<void> {
  const res = await request.post(`${apiUrl}/auth/login`, {
    data: { email, password },
  });
  if (!res.ok()) {
    throw new Error(`API login untuk ${email} gagal (${res.status()}): ${await res.text()}`);
  }
  const body = (await res.json()) as {
    accessToken?: string;
    refreshToken?: string;
    token?: string;
  };
  const accessToken = body.accessToken || body.token;
  if (!accessToken) {
    throw new Error(`API login untuk ${email} tidak mengembalikan accessToken.`);
  }
  const origin = new URL(baseUrl).origin;
  const localStorage: Array<{ name: string; value: string }> = [
    { name: "akuntra_access", value: accessToken },
  ];
  if (body.refreshToken) {
    localStorage.push({ name: "akuntra_refresh", value: body.refreshToken });
  }
  const state = {
    cookies: [],
    origins: [{ origin, localStorage }],
  };
  fs.writeFileSync(targetFile, JSON.stringify(state, null, 2), "utf8");
}

setup("bootstrap & authenticate multi-role test sessions", async ({ browser, request }) => {
  // Cold compile Expo Web Metro pada run pertama bisa memakan waktu 30-60 detik
  setup.setTimeout(180_000);

  const apiUrl = testApiUrl();
  const baseUrl = process.env.TEST_BASE_URL || "http://localhost:8081";
  assertSafeTestTarget(apiUrl);

  const adminEmail = process.env.TEST_ADMIN_EMAIL;
  const adminPassword = process.env.TEST_ADMIN_PASSWORD;
  const testUserPassword = process.env.TEST_USER_PASSWORD || "TestUser123!";

  if (!adminEmail || !adminPassword) {
    throw new Error(
      "TEST_ADMIN_EMAIL dan TEST_ADMIN_PASSWORD harus didefinisikan di .env.test",
    );
  }

  if (!fs.existsSync(AUTH_DIR)) {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
  }

  await bootstrapTestUsersAndMaster(request, apiUrl, adminEmail, adminPassword, testUserPassword);

  const rolesToLogin: Array<{ role: TestRole; email: string; password: string }> = [
    { role: "admin", email: adminEmail, password: adminPassword },
    { role: "finance", email: TEST_ROLE_USERS.finance.email, password: testUserPassword },
    { role: "teknisi", email: TEST_ROLE_USERS.teknisi.email, password: testUserPassword },
    { role: "sales", email: TEST_ROLE_USERS.sales.email, password: testUserPassword },
    { role: "pm", email: TEST_ROLE_USERS.pm.email, password: testUserPassword },
    { role: "procurement", email: TEST_ROLE_USERS.procurement.email, password: testUserPassword },
    { role: "gudang", email: TEST_ROLE_USERS.gudang.email, password: testUserPassword },
    { role: "kandang", email: TEST_ROLE_USERS.kandang.email, password: testUserPassword },
  ];

  for (const account of rolesToLogin) {
    const targetFile = authFileFor(account.role);
    const stillValid = await isStoredSessionValid(request, apiUrl, targetFile, account.email);
    if (stillValid) {
      if (account.role === "admin" && !fs.existsSync(LEGACY_AUTH_FILE)) {
        fs.copyFileSync(targetFile, LEGACY_AUTH_FILE);
      }
      continue;
    }

    if (account.role === "admin") {
      // Uji alur login UI asli sekali (sekaligus warm-up bundle Metro Web)
      const context = await browser.newContext();
      const page = await context.newPage();
      try {
        await page.goto("/login", { timeout: 90_000 });
        const emailInput = page.getByPlaceholder("nama@akuntra.co.id");
        const passInput = page.getByPlaceholder("Masukkan kata sandi");
        await emailInput.waitFor({ state: "visible", timeout: 90_000 });

        await emailInput.fill(account.email);
        await passInput.fill(account.password);
        await page.getByRole("button", { name: "Masuk" }).click();

        await expect(page).toHaveURL(/.*dashboard.*/, { timeout: 30_000 });
        await context.storageState({ path: targetFile });
        fs.copyFileSync(targetFile, LEGACY_AUTH_FILE);
      } finally {
        await context.close();
      }
    } else {
      await writeStorageStateFromApiLogin(
        request,
        apiUrl,
        baseUrl,
        account.email,
        account.password,
        targetFile,
      );
    }
  }
});
