import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { isNetworkError, poultryApi } from "@/services/api";

const STORAGE_KEY = "akuntra_poultry_daily_log_offline_queue_v1";

export interface OfflineDailyLogEntry {
  idempotencyKey: string;
  createdAt: string;
  batchLabel: string;
  logDate: string;
  payload: Record<string, any>;
  lastError?: string;
}

async function readRaw(): Promise<string | null> {
  if (Platform.OS === "web") {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage.getItem(STORAGE_KEY);
  }
  return AsyncStorage.getItem(STORAGE_KEY);
}

async function writeRaw(val: string): Promise<void> {
  if (Platform.OS === "web") {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, val);
    return;
  }
  await AsyncStorage.setItem(STORAGE_KEY, val);
}

export function generateSyncKey(batchId: number, logDate: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `lp-${batchId}-${logDate}-${Date.now()}-${rand}`;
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
