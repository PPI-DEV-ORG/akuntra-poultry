import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { isNetworkError, poultryApi } from "@/services/api";
import type { LpBatch, LpDailyFarmLog, LpInventorySnapshot } from "./types";

const STORAGE_KEY = "akuntra_poultry_daily_log_offline_queue_v1";
const CONTEXT_CACHE_KEY = "akuntra_poultry_daily_log_context_cache_v1";

export interface OfflineDailyLogContextCache {
  cachedAt: string;
  batches: LpBatch[];
  inventoriesByWarehouse: Record<string, LpInventorySnapshot>;
  logsByBatch: Record<string, LpDailyFarmLog[]>;
}

export interface OfflineDailyLogEntry {
  idempotencyKey: string;
  createdAt: string;
  batchLabel: string;
  logDate: string;
  payload: Record<string, any>;
  lastError?: string;
}

async function readKey(key: string): Promise<string | null> {
  if (Platform.OS === "web") {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  }
  return AsyncStorage.getItem(key);
}

async function writeKey(key: string, val: string): Promise<void> {
  if (Platform.OS === "web") {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(key, val);
    return;
  }
  await AsyncStorage.setItem(key, val);
}

async function readRaw(): Promise<string | null> {
  return readKey(STORAGE_KEY);
}

async function writeRaw(val: string): Promise<void> {
  await writeKey(STORAGE_KEY, val);
}

export async function getOfflineDailyLogContextCache(): Promise<OfflineDailyLogContextCache | null> {
  try {
    const raw = await readKey(CONTEXT_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.batches)) return null;
    return parsed as OfflineDailyLogContextCache;
  } catch {
    return null;
  }
}

export async function saveOfflineDailyLogContextCache(params: {
  batches: LpBatch[];
  warehouseId?: number | null;
  inventory?: LpInventorySnapshot | null;
  batchId?: number | null;
  logs?: LpDailyFarmLog[];
}): Promise<void> {
  try {
    const prev = await getOfflineDailyLogContextCache();
    const inventoriesByWarehouse = { ...(prev?.inventoriesByWarehouse ?? {}) };
    if (params.warehouseId && params.inventory) {
      inventoriesByWarehouse[String(params.warehouseId)] = params.inventory;
    }
    const logsByBatch = { ...(prev?.logsByBatch ?? {}) };
    if (params.batchId && Array.isArray(params.logs)) {
      logsByBatch[String(params.batchId)] = params.logs.slice(0, 15);
    }
    const next: OfflineDailyLogContextCache = {
      cachedAt: new Date().toISOString(),
      batches: params.batches,
      inventoriesByWarehouse,
      logsByBatch,
    };
    await writeKey(CONTEXT_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Abaikan error penyimpanan lokal agar tidak mengganggu alur utama
  }
}

export function generateSyncKey(
  batchId: number,
  logDate: string,
  sessionCode = "FULL",
): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `lp-${batchId}-${logDate}-${sessionCode}-${Date.now()}-${rand}`;
}

export async function getOfflineDailyLogQueue(): Promise<OfflineDailyLogEntry[]> {
  try {
    const raw = await readRaw();
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function enqueueOfflineDailyLog(entry: OfflineDailyLogEntry): Promise<OfflineDailyLogEntry[]> {
  const cur = await getOfflineDailyLogQueue();
  const next = [...cur.filter((i) => i.idempotencyKey !== entry.idempotencyKey), entry];
  await writeRaw(JSON.stringify(next));
  return next;
}

export async function removeOfflineDailyLog(idempotencyKey: string): Promise<OfflineDailyLogEntry[]> {
  const cur = await getOfflineDailyLogQueue();
  const next = cur.filter((i) => i.idempotencyKey !== idempotencyKey);
  await writeRaw(JSON.stringify(next));
  return next;
}

/**
 * Flush antrean offline secara FIFO.
 * - Jika sukses (atau idempotentHit), hapus dari antrean.
 * - Jika gagal karena network error, hentikan flush dan biarkan di antrean.
 * - Jika gagal karena validasi HTTP 4xx (mis. stok pakan kurang), simpan pesan error pada entry dan lanjut item berikutnya.
 */
export async function flushOfflineDailyLogQueue(): Promise<{
  syncedCount: number;
  remaining: OfflineDailyLogEntry[];
}> {
  const queue = await getOfflineDailyLogQueue();
  if (queue.length === 0) return { syncedCount: 0, remaining: [] };

  let syncedCount = 0;
  const remaining: OfflineDailyLogEntry[] = [];

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i]!;
    try {
      await poultryApi.upsertDailyLog({
        ...item.payload,
        syncIdempotencyKey: item.idempotencyKey,
      });
      syncedCount += 1;
    } catch (err: any) {
      if (isNetworkError(err)) {
        remaining.push(item, ...queue.slice(i + 1));
        break;
      }
      remaining.push({
        ...item,
        lastError: err?.message || "Gagal sinkronisasi",
      });
    }
  }

  await writeRaw(JSON.stringify(remaining));
  return { syncedCount, remaining };
}
