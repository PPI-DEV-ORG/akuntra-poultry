import { Platform } from "react-native";
import * as SecureStore from "expo-secure-store";

const FALLBACK_BASE = "http://localhost:3030/api";

export function apiBase(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL || "";
  let base = (fromEnv || FALLBACK_BASE).replace(/\/+$/, "");
  if (typeof window !== "undefined" && window.location?.hostname) {
    const host = window.location.hostname;
    if (host !== "localhost" && host !== "127.0.0.1") {
      base = base.replace("://localhost", `://${host}`).replace("://127.0.0.1", `://${host}`);
    }
  }
  if (!base.endsWith("/api")) {
    base = `${base}/api`;
  }
  return base;
}

/** Origin (tanpa /api) untuk static assets /uploads dan socket.io. */
export function apiOrigin(): string {
  const b = apiBase();
  return b.endsWith("/api") ? b.slice(0, -4) : b;
}

const KEY_ACCESS = "akuntra_access";
const KEY_REFRESH = "akuntra_refresh";
const LEGACY_ROLE = "akuntra_role";

const OLD_KEY_ACCESS = "taska_access";
const OLD_KEY_REFRESH = "taska_refresh";
const OLD_LEGACY_ROLE = "taska_role";

// ─── token storage ───
// native: expo-secure-store (persisten, aman). web: localStorage.
// akses sinkron dibaca dari memori yang sudah di-hydrate sekali di startup.

function isWeb(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

const memory = new Map<string, string>();
let hydrated = false;
let hydratePromise: Promise<void> | null = null;

export function hydrateTokens(): Promise<void> {
  if (hydrated) return Promise.resolve();
  if (!hydratePromise) {
    hydratePromise = (async () => {
      const keyPairs: [string, string][] = [
        [KEY_ACCESS, OLD_KEY_ACCESS],
        [KEY_REFRESH, OLD_KEY_REFRESH],
      ];
      if (isWeb()) {
        for (const [newK, oldK] of keyPairs) {
          let v = window.localStorage.getItem(newK);
          if (v == null) {
            v = window.localStorage.getItem(oldK);
            if (v != null) {
              window.localStorage.setItem(newK, v);
              window.localStorage.removeItem(oldK);
            }
          }
          if (v != null) memory.set(newK, v);
        }
        // Migrasi legacy role jika ada
        const oldRole = window.localStorage.getItem(OLD_LEGACY_ROLE);
        if (oldRole != null) {
          window.localStorage.setItem(LEGACY_ROLE, oldRole);
          window.localStorage.removeItem(OLD_LEGACY_ROLE);
        }
      } else {
        for (const [newK, oldK] of keyPairs) {
          let v = await SecureStore.getItemAsync(newK);
          if (v == null) {
            v = await SecureStore.getItemAsync(oldK);
            if (v != null) {
              await SecureStore.setItemAsync(newK, v);
              await SecureStore.deleteItemAsync(oldK).catch(() => {});
            }
          }
          if (v != null) memory.set(newK, v);
        }
      }
      hydrated = true;
    })();
  }
  return hydratePromise;
}

export function getAccess(): string | null {
  return memory.get(KEY_ACCESS) ?? null;
}
export function getRefresh(): string | null {
  return memory.get(KEY_REFRESH) ?? null;
}

/** Tambahkan query access_token pada URL unduhan/preview file agar tetap terautentikasi di <img>/window.open. */
export function appendAccessToken(url: string): string {
  if (!url) return "";
  const token = getAccess();
  if (!token || url.includes("access_token=")) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}access_token=${encodeURIComponent(token)}`;
}

/** Bangun URL terautentikasi untuk GET /api/files/:id. */
export function authFileUrl(fileId?: number | string | null): string {
  if (fileId === null || fileId === undefined || fileId === "") return "";
  return appendAccessToken(`${apiBase()}/files/${fileId}`);
}

export async function setTokens(access?: string | null, refresh?: string | null): Promise<void> {
  await hydrateTokens();
  const next: [string, string | null][] = [
    [KEY_ACCESS, access ?? null],
    [KEY_REFRESH, refresh ?? null],
    // legacy key dipakai app-store untuk deteksi "sudah login" di web
    [LEGACY_ROLE, access ? "1" : null],
  ];
  for (const [k, v] of next) {
    if (v != null) memory.set(k, v);
    else memory.delete(k);
    if (isWeb()) {
      if (v != null) window.localStorage.setItem(k, v);
      else window.localStorage.removeItem(k);
    } else if (k !== LEGACY_ROLE) {
      if (v != null) await SecureStore.setItemAsync(k, v);
      else await SecureStore.deleteItemAsync(k);
    }
  }
}

export async function clearTokens(): Promise<void> {
  await setTokens(null, null);
}

export type ApiError = Error & { status?: number; body?: any; isNetworkError?: boolean };

export function isNetworkError(err: any): boolean {
  if (!err) return false;
  if (err.isNetworkError === true) return true;
  if (typeof err.status === "number") return false;
  if (err instanceof TypeError) return true;
  const msg = String(err.message ?? "").toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("network request failed") ||
    msg.includes("networkerror") ||
    msg.includes("load failed") ||
    msg.includes("fetch failed")
  );
}

let refreshInFlight: Promise<boolean> | null = null;

async function doRefresh(): Promise<boolean> {
  await hydrateTokens();
  const r = getRefresh();
  if (!r) {
    await setTokens(null, null);
    return false;
  }
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 15_000) : null;
  try {
    const res = await fetch(`${apiBase()}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: r }),
      signal: controller?.signal,
    });
    if (!res.ok) {
      await setTokens(null, null);
      return false;
    }
    const data = await res.json();
    await setTokens(
      data?.accessToken ?? data?.access_token,
      data?.refreshToken ?? data?.refresh_token ?? r,
    );
    return true;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function tryRefresh(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = doRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

/**
 * Kirim FormData di Native (Android/iOS) lewat XMLHttpRequest karena expo/fetch di Expo 58
 * menolak objek { uri, name, type } dengan error "Unsupported FormDataPart implementation".
 */
function sendNativeFormData(
  method: string,
  url: string,
  headers: Record<string, string>,
  form: FormData,
  timeoutMs = 60_000,
): Promise<{ status: number; ok: boolean; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.timeout = timeoutMs;
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === "content-type") continue;
      xhr.setRequestHeader(k, v);
    }
    xhr.onload = () => {
      resolve({
        status: xhr.status,
        ok: xhr.status >= 200 && xhr.status < 300,
        text: typeof xhr.responseText === "string" ? xhr.responseText : "",
      });
    };
    xhr.onerror = () => {
      reject(new Error("Tidak dapat terhubung ke server (API Offline)"));
    };
    xhr.ontimeout = () => {
      reject(new Error("Koneksi upload ke server timeout"));
    };
    xhr.send(form as any);
  });
}

async function once<T>(
  method: string,
  path: string,
  body: unknown,
  form: FormData | undefined,
  auth: boolean,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (auth) {
    await hydrateTokens();
    const a = getAccess();
    if (a) headers.Authorization = `Bearer ${a}`;
  }

  let status = 0;
  let ok = false;
  let text = "";

  if (form && Platform.OS !== "web") {
    try {
      const xhrRes = await sendNativeFormData(method, `${apiBase()}${path}`, headers, form);
      status = xhrRes.status;
      ok = xhrRes.ok;
      text = xhrRes.text;
    } catch (e: any) {
      const netErr: ApiError = new Error(e?.message || "Tidak dapat terhubung ke server (API Offline)");
      netErr.isNetworkError = true;
      throw netErr;
    }
  } else {
    let payload: BodyInit | undefined;
    if (form) {
      payload = form;
    } else if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    let res: Response;
    const timeoutMs = form ? 60_000 : 30_000;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      res = await fetch(`${apiBase()}${path}`, {
        method,
        headers,
        body: payload,
        signal: controller?.signal,
        // Cegah browser menyajikan data GET lama dari HTTP cache (terutama stok/saldo)
        ...(method === "GET" ? { cache: "no-store" as RequestCache } : {}),
      });
    } catch (e: any) {
      const isAbort = e?.name === "AbortError";
      const netErr: ApiError = new Error(
        isAbort
          ? "Permintaan ke server timeout, silakan coba lagi"
          : e?.message || "Tidak dapat terhubung ke server (API Offline)",
      );
      netErr.isNetworkError = true;
      throw netErr;
    } finally {
      if (timer) clearTimeout(timer);
    }
    status = res.status;
    ok = res.ok;
    text = status === 204 ? "" : await res.text();
  }

  if (status === 204) return undefined as T;
  let data: any = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!ok) {
    const message =
      (typeof data === "object" && data && (data.message || data.error)) ||
      (Array.isArray(data?.message) ? data.message.join(", ") : null) ||
      `HTTP ${status}`;
    const err: ApiError = new Error(typeof message === "string" ? message : JSON.stringify(message));
    err.status = status;
    err.body = data;
    throw err;
  }
  return data as T;
}

async function apiFn<T = any>(
  method: string,
  path: string,
  body?: unknown,
  opts: { auth?: boolean; form?: FormData; retry?: boolean } = {},
): Promise<T> {
  let finalBody = body;
  let finalForm = opts.form;
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    finalForm = body;
    finalBody = undefined;
  }
  const auth = opts.auth !== false;
  try {
    return await once<T>(method, path, finalBody, finalForm, auth);
  } catch (e: any) {
    if (e?.status === 401 && auth && opts.retry !== false) {
      const ok = await tryRefresh();
      if (ok) return once<T>(method, path, finalBody, finalForm, auth);
    }
    throw e;
  }
}

apiFn.get = <T = any>(path: string, opts?: { auth?: boolean; retry?: boolean }) =>
  apiFn<T>("GET", path, undefined, opts);
apiFn.post = <T = any>(path: string, body?: unknown, opts?: { auth?: boolean; retry?: boolean; form?: FormData }) =>
  apiFn<T>("POST", path, body, opts);
apiFn.put = <T = any>(path: string, body?: unknown, opts?: { auth?: boolean; retry?: boolean; form?: FormData }) =>
  apiFn<T>("PUT", path, body, opts);
apiFn.patch = <T = any>(path: string, body?: unknown, opts?: { auth?: boolean; retry?: boolean; form?: FormData }) =>
  apiFn<T>("PATCH", path, body, opts);
apiFn.delete = <T = any>(path: string, opts?: { auth?: boolean; retry?: boolean }) =>
  apiFn<T>("DELETE", path, undefined, opts);

export const api = apiFn;

export function queryString(params?: Record<string, unknown>): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "") continue;
    sp.append(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export const MAX_FILE_SIZE_BYTES: Record<"foto" | "dokumen" | "video", number> = {
  foto: 5 * 1024 * 1024,      // 5 MB
  dokumen: 15 * 1024 * 1024,  // 15 MB
  video: 25 * 1024 * 1024,    // 25 MB
};

/** Upload file multipart ke /files, kembalikan file id. */
export async function uploadFile(
  file: { uri?: string; name?: string; type?: string; size?: number } | Blob | File | null | undefined,
  kind: "foto" | "dokumen" | "video" = "dokumen",
  category?: string,
  extra?: { refType?: string; refId?: string | number },
): Promise<number | null> {
  if (!file) return null;

  const maxBytes = MAX_FILE_SIZE_BYTES[kind] ?? 15 * 1024 * 1024;
  let byteSize: number | undefined;
  if (typeof File !== "undefined" && file instanceof File) {
    byteSize = file.size;
  } else if (typeof Blob !== "undefined" && file instanceof Blob) {
    byteSize = file.size;
  } else if ((file as any)?.blob && typeof Blob !== "undefined" && (file as any).blob instanceof Blob) {
    byteSize = (file as any).blob.size;
  } else if (typeof (file as any)?.size === "number") {
    byteSize = (file as any).size;
  }

  if (typeof byteSize === "number" && byteSize > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(0);
    const actualMb = (byteSize / (1024 * 1024)).toFixed(1);
    throw new Error(`Ukuran file (${actualMb} MB) melebihi batas maksimal ${maxMb} MB`);
  }

  const form = new FormData();
  if (typeof File !== "undefined" && file instanceof File) {
    form.append("file", file);
  } else if (typeof Blob !== "undefined" && file instanceof Blob) {
    form.append("file", file, (file as any).name || "upload");
  } else if ((file as any)?.blob && typeof Blob !== "undefined" && (file as any).blob instanceof Blob) {
    form.append("file", (file as any).blob, (file as any).name || "upload");
  } else {
    const f = file as { uri?: string; name?: string; type?: string };
    if (!f.uri) return null;
    form.append("file", {
      uri: f.uri,
      name: f.name || "upload",
      type: f.type || "application/octet-stream",
    } as any);
  }
  const query = new URLSearchParams({ kind });
  if (category) query.set("category", category);
  if (extra?.refType) query.set("refType", extra.refType);
  if (extra?.refId != null) query.set("refId", String(extra.refId));
  const res = await api<{ id: number }>("POST", `/files?${query.toString()}`, undefined, { form });
  return res?.id ?? null;
}

/** Upload file Excel/PDF penawaran ke /quotations/:id/upload-excel dan parse otomatis. */
export async function uploadQuotationExcel(
  quotationId: string | number,
  file: { uri?: string; name?: string; blob?: Blob },
): Promise<any> {
  if (file.blob && file.blob.size > 15 * 1024 * 1024) {
    throw new Error("Ukuran file melebihi batas maksimal 15 MB");
  }
  const form = new FormData();
  if (file.blob) {
    form.append("file", file.blob, file.name || "penawaran.xlsx");
  } else if (file.uri) {
    form.append("file", {
      uri: file.uri,
      name: file.name || "penawaran.xlsx",
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    } as any);
  } else {
    throw new Error("File tidak valid");
  }
  return api<any>("POST", `/quotations/${quotationId}/upload-excel`, undefined, { form });
}

export type MasterImportType = "customer" | "supplier" | "product" | "warehouse" | "stock" | "serial";

/** Upload file Excel/CSV ke /imports?type=... dan kembalikan hasil validasi per baris. */
export async function uploadMasterImport(
  type: MasterImportType,
  file: { uri?: string; name?: string; blob?: Blob },
): Promise<{
  type: MasterImportType;
  total: number;
  imported: number;
  failed: { row: number; error: string; data: Record<string, any> }[];
}> {
  if (file.blob && file.blob.size > 15 * 1024 * 1024) {
    throw new Error("Ukuran file melebihi batas maksimal 15 MB");
  }
  const form = new FormData();
  if (file.blob) {
    form.append("file", file.blob, file.name || `import-${type}.xlsx`);
  } else if (file.uri) {
    form.append("file", {
      uri: file.uri,
      name: file.name || `import-${type}.xlsx`,
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    } as any);
  } else {
    throw new Error("File tidak valid");
  }
  return api("POST", `/imports?type=${type}`, undefined, { form });
}

/** Unduh PDF kompilasi dokumentasi (survey, project, delivery-note, poc, visit, maintenance) dari server. */
export async function downloadDocumentationPdf(
  kind: "survey" | "project" | "delivery-note" | "poc" | "visit" | "maintenance",
  entityId: string | number,
): Promise<boolean> {
  await hydrateTokens();
  const token = getAccess();
  if (Platform.OS !== "web" || typeof window === "undefined" || typeof document === "undefined") {
    const { downloadAndShareUrl } = await import("@/lib/native-download");
    return downloadAndShareUrl(
      `${apiBase()}/documentation/${kind}/${entityId}/pdf`,
      `dokumentasi-${kind}-${entityId}.pdf`,
      token ? { Authorization: `Bearer ${token}` } : undefined,
      "application/pdf",
    );
  }
  const res = await fetch(`${apiBase()}/documentation/${kind}/${entityId}/pdf`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) return false;
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `dokumentasi-${kind}-${entityId}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return true;
}

/**
 * Surat jalan resmi (PDF dari server: kop, barang + SN, TTD gudang · pengirim · penerima).
 * mode "print" membuka PDF di tab baru siap dicetak; "download" menyimpan file.
 */
export async function openDeliveryNotePdf(id: string | number, number?: string, mode: "print" | "download" = "print"): Promise<boolean> {
  await hydrateTokens();
  const token = getAccess();
  const filename = `surat-jalan-${String(number || id).replace(/[^\w.-]+/g, "-")}.pdf`;
  if (Platform.OS !== "web" || typeof window === "undefined" || typeof document === "undefined") {
    const { downloadAndShareUrl } = await import("@/lib/native-download");
    return downloadAndShareUrl(
      `${apiBase()}/delivery-notes/${id}/pdf`,
      filename,
      token ? { Authorization: `Bearer ${token}` } : undefined,
      "application/pdf",
    );
  }
  const res = await fetch(`${apiBase()}/delivery-notes/${id}/pdf`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) return false;
  const blob = new Blob([await res.blob()], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  if (mode === "print") {
    const w = window.open(url, "_blank");
    if (w) {
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return true;
    }
  }
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return true;
}

// ─── Modul Akuntansi Backend (/accounting/*) ───

export async function fetchAccounts(params?: { cash?: boolean; postable?: boolean; category?: string; search?: string }) {
  const query = new URLSearchParams();
  if (params?.cash !== undefined) query.set("cash", String(params.cash));
  if (params?.postable !== undefined) query.set("postable", String(params.postable));
  if (params?.category) query.set("category", params.category);
  if (params?.search) query.set("search", params.search);
  const qStr = query.toString();
  return api<any[]>("GET", `/accounting/accounts${qStr ? `?${qStr}` : ""}`);
}

export async function createAccount(data: any) {
  return api<any>("POST", "/accounting/accounts", data);
}

export async function updateAccount(code: string, data: any) {
  return api<any>("PUT", `/accounting/accounts/${code}`, data);
}

export async function fetchJournals(params?: { page?: number; limit?: number; startDate?: string; endDate?: string; status?: string }) {
  const query = new URLSearchParams();
  if (params?.page) query.set("page", String(params.page));
  if (params?.limit) query.set("limit", String(params.limit));
  if (params?.startDate) query.set("startDate", params.startDate);
  if (params?.endDate) query.set("endDate", params.endDate);
  if (params?.status) query.set("status", params.status);
  const qStr = query.toString();
  return api<{ total: number; page: number; limit: number; items: any[] }>("GET", `/accounting/journals${qStr ? `?${qStr}` : ""}`);
}

export async function createManualJournal(data: { date?: string; memo: string; refNo?: string; projectId?: number; lines: any[] }) {
  return api<any>("POST", "/accounting/journals/manual", data);
}

export async function reverseJournal(id: number, reason: string) {
  return api<any>("POST", `/accounting/journals/${id}/reverse`, { reason });
}

export async function fetchGeneralLedger(params?: { accountCode?: string; startDate?: string; endDate?: string }) {
  const query = new URLSearchParams();
  if (params?.accountCode) query.set("accountCode", params.accountCode);
  if (params?.startDate) query.set("startDate", params.startDate);
  if (params?.endDate) query.set("endDate", params.endDate);
  const qStr = query.toString();
  return api<any[]>("GET", `/accounting/ledger${qStr ? `?${qStr}` : ""}`);
}

export async function fetchTrialBalance(asOfDate?: string) {
  const query = new URLSearchParams();
  if (asOfDate) query.set("asOfDate", asOfDate);
  const qStr = query.toString();
  return api<any>("GET", `/accounting/trial-balance${qStr ? `?${qStr}` : ""}`);
}

export async function fetchIncomeStatement(startDate?: string, endDate?: string) {
  const query = new URLSearchParams();
  if (startDate) query.set("startDate", startDate);
  if (endDate) query.set("endDate", endDate);
  const qStr = query.toString();
  return api<any>("GET", `/accounting/income-statement${qStr ? `?${qStr}` : ""}`);
}

export async function fetchBalanceSheet(asOfDate?: string) {
  const query = new URLSearchParams();
  if (asOfDate) query.set("asOfDate", asOfDate);
  const qStr = query.toString();
  return api<any>("GET", `/accounting/balance-sheet${qStr ? `?${qStr}` : ""}`);
}

export async function fetchCashFlow(startDate?: string, endDate?: string) {
  const query = new URLSearchParams();
  if (startDate) query.set("startDate", startDate);
  if (endDate) query.set("endDate", endDate);
  const qStr = query.toString();
  return api<any>("GET", `/accounting/cash-flow${qStr ? `?${qStr}` : ""}`);
}

export async function fetchTaxSummary(year?: number, month?: number) {
  const query = new URLSearchParams();
  if (year) query.set("year", String(year));
  if (month) query.set("month", String(month));
  const qStr = query.toString();
  return api<any>("GET", `/accounting/tax/summary${qStr ? `?${qStr}` : ""}`);
}

export async function settleVat(data: { year: number; month: number; date?: string; payAccountCode?: string }) {
  return api<any>("POST", "/accounting/tax/vat-settlement", data);
}

export async function remitWithholding(data: { taxType: string; amount: number; date?: string; payAccountCode: string; memo?: string }) {
  return api<any>("POST", "/accounting/tax/withholding-remittance", data);
}

export async function fetchAccountingPeriods(year?: number) {
  const query = new URLSearchParams();
  if (year) query.set("year", String(year));
  const qStr = query.toString();
  return api<any[]>("GET", `/accounting/periods${qStr ? `?${qStr}` : ""}`);
}

export async function requestClosePeriod(year: number, month: number) {
  return api<any>("POST", `/accounting/periods/${year}/${month}/request-close`);
}

export async function approveClosePeriod(year: number, month: number) {
  return api<any>("POST", `/accounting/periods/${year}/${month}/approve-close`);
}

export async function reopenPeriod(year: number, month: number, reopenReason: string) {
  return api<any>("POST", `/accounting/periods/${year}/${month}/reopen`, { reopenReason });
}

export async function closeFiscalYear(year: number, taxEstimated: number) {
  return api<any>("POST", `/accounting/fiscal-years/${year}/close`, { taxEstimated });
}

export async function reopenFiscalYear(year: number, reopenReason: string) {
  return api<any>("POST", `/accounting/fiscal-years/${year}/reopen`, { reopenReason });
}

// ─── AI Assistant (LLM Agent) ───

export type AiPageContext = {
  pathname?: string;
  module?: string;
  entityId?: string;
};

export type AiChatAttachment = {
  fileId: number;
  name: string;
  mimeType?: string;
};

export type AiPendingActionItem = {
  id: number;
  sessionId: number;
  entityType: string;
  entityLabel: string;
  title: string;
  summary: Record<string, string>;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "FAILED";
  resultEntityId: string | null;
  resultHref: string | null;
  errorMessage: string | null;
  expiresAt: string;
  createdAt: string;
};

export type AiCapabilities = {
  configured: boolean;
  model: string;
  providerLabel: string;
  mode: "READ_ONLY" | "READ_AND_DRAFT_CREATE";
  canManageSettings?: boolean;
  creatableEntities?: string[];
  allowedToolNames: string[];
  suggestedPrompts: string[];
};

export type AiLlmSettings = {
  baseUrl: string;
  model: string;
  fallbackModels: string[];
  timeoutMs: number;
  monthlyTokenQuota?: number | null;
  maxTurnsPerSession?: number;
  hasApiKey: boolean;
  source: "DB" | "ENV";
  providerLabel: string;
};

export type AiSessionStats = {
  activeTurns: number;
  maxTurns: number;
  sessionTokens: number;
  contextTokensEst: number;
  contextSoftCap: number;
  compacted: boolean;
  compactedAt: string | null;
  wasAutoCompacted?: boolean;
};

export type AiUsageBucket = {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
};

export type AiUsageSummary = {
  today: AiUsageBucket;
  month: AiUsageBucket;
  globalMonth: AiUsageBucket | null;
  monthlyTokenQuota: number | null;
  quotaUsagePct: number | null;
  maxTurnsPerSession: number;
};

export type AiTestConnectionResult = {
  ok: boolean;
  model: string;
  providerLabel: string;
  latencyMs: number;
  reply: string;
};

export type AiChatSessionSummary = {
  id: number;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
};

export type AiChatMessageItem = {
  id: number;
  role: "user" | "assistant";
  content: string;
  toolsUsed: string[];
  attachments?: AiChatAttachment[];
  totalTokens?: number | null;
  modelUsed?: string | null;
  createdAt: string;
};

export type AiChatSessionDetail = {
  id: number;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AiChatMessageItem[];
  pendingActions?: AiPendingActionItem[];
  sessionStats?: AiSessionStats;
};

export type AiChatReply = {
  sessionId: number;
  sessionTitle: string;
  userMessage: AiChatMessageItem;
  assistantMessage: AiChatMessageItem;
  toolsUsed: string[];
  pendingActions?: AiPendingActionItem[];
  sessionStats?: AiSessionStats;
};

export async function fetchAiCapabilities() {
  return api<AiCapabilities>("GET", "/ai-agent/capabilities");
}

export async function fetchAiUsage() {
  return api<AiUsageSummary>("GET", "/ai-agent/usage");
}

export async function compactAiSession(sessionId: number) {
  return api<{
    compacted: boolean;
    compactedMessagesCount?: number;
    summary: string | null;
    sessionStats: AiSessionStats;
  }>("POST", `/ai-agent/sessions/${sessionId}/compact`);
}

export async function fetchAiSettings() {
  return api<AiLlmSettings>("GET", "/ai-agent/settings");
}

export async function updateAiSettings(data: {
  baseUrl?: string;
  model?: string;
  fallbackModels?: string[];
  timeoutMs?: number;
  apiKey?: string;
  clearApiKey?: boolean;
  monthlyTokenQuota?: number;
  maxTurnsPerSession?: number;
}) {
  return api<AiLlmSettings>("PUT", "/ai-agent/settings", data);
}

export async function testAiSettingsConnection() {
  return api<AiTestConnectionResult>("POST", "/ai-agent/settings/test");
}

export async function fetchAiSessions() {
  return api<AiChatSessionSummary[]>("GET", "/ai-agent/sessions");
}

export async function fetchAiSession(id: number) {
  return api<AiChatSessionDetail>("GET", `/ai-agent/sessions/${id}`);
}

export async function deleteAiSession(id: number) {
  return api<{ deleted: boolean; id: number }>("DELETE", `/ai-agent/sessions/${id}`);
}

export async function undoAiLastTurn(sessionId: number, messageId?: number) {
  return api<{
    restoredText: string;
    deletedCount: number;
    messages: AiChatMessageItem[];
    pendingActions: AiPendingActionItem[];
  }>("POST", `/ai-agent/sessions/${sessionId}/undo`, messageId ? { messageId } : {});
}

export async function confirmAiAction(actionId: number) {
  return api<AiPendingActionItem>("POST", `/ai-agent/actions/${actionId}/confirm`);
}

export async function cancelAiAction(actionId: number) {
  return api<AiPendingActionItem>("POST", `/ai-agent/actions/${actionId}/cancel`);
}

export async function sendAiChat(
  message: string,
  sessionId?: number,
  extra?: { pageContext?: AiPageContext; attachments?: AiChatAttachment[] },
) {
  return api<AiChatReply>("POST", "/ai-agent/chat", {
    message,
    ...(sessionId ? { sessionId } : {}),
    ...(extra?.pageContext ? { pageContext: extra.pageContext } : {}),
    ...(extra?.attachments?.length ? { attachments: extra.attachments } : {}),
  });
}

export async function streamAiChat(
  message: string,
  sessionId: number | undefined,
  handlers: {
    onStatus?: (text: string) => void;
    onDelta?: (chunk: string) => void;
  },
  extra?: { pageContext?: AiPageContext; attachments?: AiChatAttachment[] },
): Promise<AiChatReply> {
  if (typeof window === "undefined" || typeof ReadableStream === "undefined") {
    return sendAiChat(message, sessionId, extra);
  }

  await hydrateTokens();
  const token = getAccess();
  const res = await fetch(`${apiBase()}/ai-agent/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      message,
      ...(sessionId ? { sessionId } : {}),
      ...(extra?.pageContext ? { pageContext: extra.pageContext } : {}),
      ...(extra?.attachments?.length ? { attachments: extra.attachments } : {}),
    }),
  });

  if (!res.ok || !res.body) {
    let msg = `HTTP ${res.status}`;
    try {
      const errJson = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(errJson.message)) msg = errJson.message.join(", ");
      else if (errJson.message) msg = errJson.message;
    } catch {}
    throw new Error(msg);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let donePayload: AiChatReply | null = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let nlIdx = buffer.indexOf("\n");
    while (nlIdx >= 0) {
      const rawLine = buffer.slice(0, nlIdx).trim();
      buffer = buffer.slice(nlIdx + 1);
      nlIdx = buffer.indexOf("\n");

      if (!rawLine.startsWith("data:")) continue;
      const dataStr = rawLine.slice(5).trim();
      if (!dataStr) continue;

      const ev = JSON.parse(dataStr) as
        | { type: "status"; text: string }
        | { type: "delta"; text: string }
        | { type: "done"; payload: AiChatReply }
        | { type: "error"; message: string };

      if (ev.type === "status") {
        handlers.onStatus?.(ev.text);
      } else if (ev.type === "delta") {
        handlers.onDelta?.(ev.text);
      } else if (ev.type === "done") {
        donePayload = ev.payload;
      } else if (ev.type === "error") {
        throw new Error(ev.message);
      }
    }
  }

  if (!donePayload) {
    throw new Error("Streaming selesai tanpa payload jawaban akhir.");
  }
  return donePayload;
}

export type GeneratedDocType =
  | "serah-terima"
  | "surat-jalan"
  | "penawaran"
  | "po"
  | "invoice"
  | "transfer"
  | "so";

export interface DocumentItemPayload {
  sku?: string;
  description: string;
  serialNumber?: string;
  qty: number;
  unit?: string;
  unitPrice?: number;
  discount?: number;
  condition?: string;
  remark?: string;
}

export interface DocumentPartyPayload {
  company?: string;
  pic?: string;
  title?: string;
  address?: string;
  phone?: string;
  npwp?: string;
}

export interface DocumentSignaturePayload {
  heading: string;
  subtitle?: string;
  name?: string;
  title?: string;
  company?: string;
}

export interface DocumentGeneratePayload {
  docType: GeneratedDocType;
  docNumber: string;
  dateText?: string;
  city?: string;
  showSerialColumn?: boolean;
  validUntil?: string;
  dueDate?: string;
  subject?: string;
  intro?: string;
  closing?: string;
  projectName?: string;
  refPoLabel?: string;
  refPoNumber?: string;
  refDeliveryNumber?: string;
  refVendorQuote?: string;
  transferReason?: string;
  vehicle?: string;
  driver?: string;
  deliveryDate?: string;
  paymentTerms?: string;
  noteText?: string;
  terbilangText?: string;
  partyLeft?: DocumentPartyPayload;
  partyRight?: DocumentPartyPayload;
  items: DocumentItemPayload[];
  discount?: number;
  ppnRate?: number;
  ppnIncluded?: boolean;
  pphAmount?: number;
  pphLabel?: string;
  dpLabel?: string;
  dpAmount?: number;
  bankName?: string;
  bankAccount?: string;
  bankHolder?: string;
  notes?: string[];
  signatures?: DocumentSignaturePayload[];
}

async function deliverDownloadedResponse(
  res: Response,
  fallbackFilename: string,
  mimeType: string,
): Promise<string> {
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let msg = `Gagal menghasilkan file (HTTP ${res.status})`;
    try {
      const parsed = JSON.parse(errText);
      if (parsed?.message) msg = Array.isArray(parsed.message) ? parsed.message.join(", ") : String(parsed.message);
    } catch {}
    throw new Error(msg);
  }
  const cd = res.headers.get("content-disposition") || "";
  const match = cd.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] ? decodeURIComponent(match[1]) : fallbackFilename;

  if (Platform.OS === "web" && typeof window !== "undefined" && typeof document !== "undefined") {
    const blob = await res.blob();
    const url = window.URL.createObjectURL(new Blob([blob], { type: mimeType }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => window.URL.revokeObjectURL(url), 10_000);
    return filename;
  }

  const ab = await res.arrayBuffer();
  const { saveBytesToDevice } = await import("@/lib/native-download");
  const saved = await saveBytesToDevice(new Uint8Array(ab), filename, mimeType);
  if (saved.cancelled) {
    throw new Error("Penyimpanan file dibatalkan");
  }
  return saved.filename;
}

/**
 * Generate dokumen resmi (PDF) untuk pratinjau terlebih dahulu tanpa langsung mengunduh.
 * Web mengembalikan blob: URL, Android/iOS menyimpan ke cache privat (file://...).
 */
export async function generateDocumentPreview(
  format: "pdf" | "excel",
  payload: DocumentGeneratePayload,
): Promise<{ url: string; filename: string; mimeType: string; revokeOnClose: boolean }> {
  await hydrateTokens();
  const token = getAccess();
  const mimeType =
    format === "pdf"
      ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const ext = format === "pdf" ? "pdf" : "xlsx";
  const fallbackFilename = `${payload.docType}-${(payload.docNumber || "dokumen").replace(/[^a-zA-Z0-9._-]+/g, "-")}.${ext}`;

  const res = await fetch(`${apiBase()}/documents/generate/${format}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let msg = `Gagal menghasilkan file (HTTP ${res.status})`;
    try {
      const parsed = JSON.parse(errText);
      if (parsed?.message) msg = Array.isArray(parsed.message) ? parsed.message.join(", ") : String(parsed.message);
    } catch {}
    throw new Error(msg);
  }
  const cd = res.headers.get("content-disposition") || "";
  const match = cd.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] ? decodeURIComponent(match[1]) : fallbackFilename;

  if (Platform.OS === "web" && typeof window !== "undefined") {
    const blob = await res.blob();
    const url = window.URL.createObjectURL(new Blob([blob], { type: mimeType }));
    return { url, filename, mimeType, revokeOnClose: true };
  }

  const ab = await res.arrayBuffer();
  const { saveBytesToCache } = await import("@/lib/native-download");
  const localUri = await saveBytesToCache(new Uint8Array(ab), filename);
  return { url: localUri, filename, mimeType, revokeOnClose: true };
}

/** Generate & unduh dokumen resmi (PDF atau Excel) dari payload modal editor. */
export async function generateDocumentFile(
  format: "pdf" | "excel",
  payload: DocumentGeneratePayload,
): Promise<string> {
  await hydrateTokens();
  const token = getAccess();
  const mimeType =
    format === "pdf"
      ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const ext = format === "pdf" ? "pdf" : "xlsx";
  const res = await fetch(`${apiBase()}/documents/generate/${format}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
  });
  return deliverDownloadedResponse(
    res,
    `${payload.docType}-${(payload.docNumber || "dokumen").replace(/[^a-zA-Z0-9._-]+/g, "-")}.${ext}`,
    mimeType,
  );
}

/** Unduh Template Excel (.xlsx) kosong siap isi manual dengan nomor suggest() & notes terpusat. */
export async function downloadDocumentTemplateExcel(docType: GeneratedDocType): Promise<string> {
  await hydrateTokens();
  const token = getAccess();
  const mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const res = await fetch(`${apiBase()}/documents/template-excel/${docType}`, {
    method: "GET",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return deliverDownloadedResponse(res, `Template-${docType}.xlsx`, mimeType);
}

/** Ambil catatan / footer bawaan template dokumen dari Pengaturan. */
export async function getTemplateNotes(): Promise<Record<string, string>> {
  return api<Record<string, string>>("GET", "/settings/template-notes");
}

/** Simpan catatan / footer bawaan template dokumen ke Pengaturan. */
export async function updateTemplateNotes(notes: Record<string, string>): Promise<Record<string, string>> {
  return api<Record<string, string>>("PUT", "/settings/template-notes", notes);
}

// ─── Layer Poultry (PSAK 69) ───

export const poultryApi = {
  // Master Kandang & Strain
  listCoops: () => api<any[]>("GET", "/poultry/coops"),
  createCoop: (body: { code: string; name: string; capacityBirds?: number; warehouseId?: number; notes?: string }) =>
    api<any>("POST", "/poultry/coops", body),
  updateCoop: (id: number, body: Record<string, any>) =>
    api<any>("PATCH", `/poultry/coops/${id}`, body),
  deleteCoop: (id: number) => api<any>("DELETE", `/poultry/coops/${id}`),
  listStrains: () => api<any[]>("GET", "/poultry/strains"),
  createStrain: (body: { code: string; name: string; standardHdpPct?: number; standardFeedGrPerBird?: number; notes?: string }) =>
    api<any>("POST", "/poultry/strains", body),
  updateStrain: (id: number, body: Record<string, any>) =>
    api<any>("PATCH", `/poultry/strains/${id}`, body),
  deleteStrain: (id: number) => api<any>("DELETE", `/poultry/strains/${id}`),
  getFlockNumberSettings: () =>
    api<{ prefix: string; digits: number; nextNumber: number }>("GET", "/poultry/flock-number-settings"),
  updateFlockNumberSettings: (body: { prefix?: string; digits?: number; nextNumber?: number }) =>
    api<{ prefix: string; digits: number; nextNumber: number }>("PATCH", "/poultry/flock-number-settings", body),
  suggestBatchCode: () => api<{ batchCode: string; nextNumber: number }>("GET", "/poultry/suggest-batch-code"),
  runAutoAmortization: (date?: string) =>
    api<any>("POST", "/poultry/batches/auto-amortize", date ? { date } : {}),

  // Tahap 1: Batch Pullet, Jadwal, Deplesi (EVT-06) & Afkir (EVT-05)
  listBatches: () => api<any[]>("GET", "/poultry/batches"),
  getBatch: (id: number) => api<any>("GET", `/poultry/batches/${id}`),
  createBatch: (body: Record<string, any>) => api<any>("POST", "/poultry/batches", body),
  updateSchedule: (id: number, body: Record<string, any>) =>
    api<any>("PATCH", `/poultry/batches/${id}/schedule`, body),
  recordDepletionEvent: (id: number, body: Record<string, any>) =>
    api<any>("POST", `/poultry/batches/${id}/depletion-events`, body),
  amortizeBatch: (id: number, body: { amortDate: string; amount?: number; notes?: string }) =>
    api<any>("POST", `/poultry/batches/${id}/amortize`, body),
  closeAfkir: (id: number, body: Record<string, any>) =>
    api<any>("POST", `/poultry/batches/${id}/close-afkir`, body),

  // Tahap 2: Pencatatan Harian Kandang 2x/Hari (Offline-First)
  listDailyLogs: (params?: { batchId?: number; status?: string; from?: string; to?: string }) => {
    const q = new URLSearchParams();
    if (params?.batchId) q.set("batchId", String(params.batchId));
    if (params?.status) q.set("status", params.status);
    if (params?.from) q.set("from", params.from);
    if (params?.to) q.set("to", params.to);
    const qs = q.toString();
    return api<any[]>("GET", `/poultry/daily-logs${qs ? `?${qs}` : ""}`);
  },
  upsertDailyLog: (body: Record<string, any>) => api<any>("POST", "/poultry/daily-logs", body),

  // Tahap 3: Sortir Gudang & Inventori
  listSortings: (params?: { batchId?: number; warehouseId?: number }) => {
    const q = new URLSearchParams();
    if (params?.batchId) q.set("batchId", String(params.batchId));
    if (params?.warehouseId) q.set("warehouseId", String(params.warehouseId));
    const qs = q.toString();
    return api<any[]>("GET", `/poultry/warehouse-sortings${qs ? `?${qs}` : ""}`);
  },
  confirmSorting: (body: Record<string, any>) => api<any>("POST", "/poultry/warehouse-sortings", body),
  getInventory: (warehouseId?: number) =>
    api<any>("GET", `/poultry/inventory${warehouseId ? `?warehouseId=${warehouseId}` : ""}`),

  // Tahap 4: Penjualan B2B (PO Nota Induk & SJ Parsial)
  listSalesOrders: (params?: { status?: string; customerId?: number }) => {
    const q = new URLSearchParams();
    if (params?.status) q.set("status", params.status);
    if (params?.customerId) q.set("customerId", String(params.customerId));
    const qs = q.toString();
    return api<any[]>("GET", `/poultry/sales-orders${qs ? `?${qs}` : ""}`);
  },
  createSalesOrder: (body: Record<string, any>) => api<any>("POST", "/poultry/sales-orders", body),
  listDeliveryNotes: (params?: { salesOrderId?: number; warehouseId?: number; arStatus?: string }) => {
    const q = new URLSearchParams();
    if (params?.salesOrderId) q.set("salesOrderId", String(params.salesOrderId));
    if (params?.warehouseId) q.set("warehouseId", String(params.warehouseId));
    if (params?.arStatus) q.set("arStatus", params.arStatus);
    const qs = q.toString();
    return api<any[]>("GET", `/poultry/delivery-notes${qs ? `?${qs}` : ""}`);
  },
  createDeliveryNote: (body: Record<string, any>) => api<any>("POST", "/poultry/delivery-notes", body),
  getCustomerReceivables: () => api<any[]>("GET", "/poultry/sales/customer-receivables"),
  getCustomerCreditSummary: (customerId: number) =>
    api<any>("GET", `/poultry/sales/customer-credit/${customerId}`),

  // Tahap 5: Analitik & Export Excel 1 Siklus
  getOverviewAnalytics: (status: "ACTIVE" | "ALL" = "ACTIVE") =>
    api<any>("GET", `/poultry/analytics/overview?status=${status}`),
  getBatchAnalytics: (id: number) => api<any>("GET", `/poultry/batches/${id}/analytics`),
  exportBatchExcel: async (id: number, batchCode: string): Promise<string> => {
    await hydrateTokens();
    const token = getAccess();
    const mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    const res = await fetch(`${apiBase()}/poultry/batches/${id}/export-excel`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const safeCode = (batchCode || `batch-${id}`).replace(/[^a-zA-Z0-9._-]+/g, "-");
    return deliverDownloadedResponse(res, `Laporan_1_Siklus_${safeCode}.xlsx`, mimeType);
  },

  exportBatchPdf: async (id: number, batchCode: string): Promise<string> => {
    await hydrateTokens();
    const token = getAccess();
    const mimeType = "application/pdf";
    const res = await fetch(`${apiBase()}/poultry/batches/${id}/export-pdf`, {
      method: "GET",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const safeCode = (batchCode || `batch-${id}`).replace(/[^a-zA-Z0-9._-]+/g, "-");
    return deliverDownloadedResponse(res, `Laporan_1_Siklus_${safeCode}.pdf`, mimeType);
  },

  // Account Mappings (Akuntansi COA Poultry)
  getAccountMappings: () => api<Record<string, string>>("GET", "/accounting/mappings"),
  setAccountMapping: (key: string, accountCode: string) =>
    api<any>("POST", "/accounting/mappings", { key, accountCode }),

  // Standar Konversi Satuan Telur (Butir / Tray / Ikat / Kg)
  getUnitSettings: () =>
    api<{ eggsPerTray: number; traysPerIkat: number; kgPerIkat: number; eggsPerIkat: number; kgPerTray: number }>(
      "GET",
      "/poultry/unit-settings",
    ),
  updateUnitSettings: (body: { eggsPerTray: number; traysPerIkat: number; kgPerIkat: number }) =>
    api<{ eggsPerTray: number; traysPerIkat: number; kgPerIkat: number; eggsPerIkat: number; kgPerTray: number }>(
      "PATCH",
      "/poultry/unit-settings",
      body,
    ),
};
export type DocumentTemplateType = "INVOICE" | "SURAT_JALAN" | "QUOTATION" | "SO" | "PO" | "LENDING";
export type NumberResetRule = "MONTHLY" | "YEARLY" | "NEVER";

export interface DocumentTemplateConfig {
  documentType: DocumentTemplateType;
  label: string;
  title: string;
  subtitle: string;
  logoFileId: string;
  letterheadFileId: string;
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  companyWebsite: string;
  companyNpwp: string;
  defaultNote: string;
  primaryColor: string;
  numberFormat: string;
  resetRule: NumberResetRule;
  currentSequence: number;
  sampleNumber: string;
  isCustomized: boolean;
  updatedAt: string | null;
}

export async function getDocumentTemplates(): Promise<DocumentTemplateConfig[]> {
  return api<DocumentTemplateConfig[]>("GET", "/settings/document-templates");
}

export async function getDocumentTemplate(docType: DocumentTemplateType): Promise<DocumentTemplateConfig> {
  return api<DocumentTemplateConfig>("GET", `/settings/document-templates/${docType}`);
}

export async function updateDocumentTemplate(
  docType: DocumentTemplateType,
  payload: Partial<DocumentTemplateConfig>,
): Promise<DocumentTemplateConfig> {
  return api<DocumentTemplateConfig>("PUT", `/settings/document-templates/${docType}`, payload);
}

export async function resetDocumentTemplate(docType: DocumentTemplateType): Promise<DocumentTemplateConfig> {
  return api<DocumentTemplateConfig>("POST", `/settings/document-templates/${docType}/reset`);
}

// ── Modul Manajemen Peminjaman Barang (Lending) ──

export async function downloadLendingReceiptPdf(id: number, loanNumber?: string) {
  await hydrateTokens();
  const token = getAccess();
  const res = await fetch(`${apiBase()}/lending/${id}/pdf`, {
    method: "GET",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return deliverDownloadedResponse(res, `Peminjaman-${loanNumber || id}.pdf`, "application/pdf");
}

export async function downloadLendingReport(format: "pdf" | "excel", queryString = "") {
  await hydrateTokens();
  const token = getAccess();
  const ext = format === "excel" ? "xlsx" : "pdf";
  const mime =
    format === "excel"
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : "application/pdf";
  const qs = queryString ? `?${queryString.replace(/^\?/, "")}` : "";
  const res = await fetch(`${apiBase()}/lending/export/${format}${qs}`, {
    method: "GET",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return deliverDownloadedResponse(res, `Laporan-Peminjaman.${ext}`, mime);
}




