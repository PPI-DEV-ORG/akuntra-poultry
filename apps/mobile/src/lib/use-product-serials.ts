import * as React from "react";
import { api } from "@/services/api";
import { adaptRow } from "@/services/adapters";
import type { Row } from "@/constants/modules";

interface UseProductSerialsOptions {
  productId?: string | number | null;
  warehouseId?: string | number | null;
  status?: "DI_GUDANG" | "RESERVED" | "DIKIRIM" | "TERPASANG" | "RETUR" | "DIGANTI" | "RUSAK" | "DIPINJAM" | "HILANG" | "";
  enabled?: boolean;
}

/**
 * Muat daftar SN milik satu produk langsung dari server (hingga 5.000 SN per produk)
 * agar picker SN tidak terpotong oleh batas cache global `data.serials`.
 */
export function useProductSerials({
  productId,
  warehouseId,
  status = "DI_GUDANG",
  enabled = true,
}: UseProductSerialsOptions) {
  const rawPid = productId != null ? String(productId).trim() : "";
  const pid = /^\d+$/.test(rawPid) ? rawPid : (rawPid.match(/(\d+)$/)?.[1] ?? "");
  const rawWid = warehouseId != null ? String(warehouseId).trim() : "";
  const wid = /^\d+$/.test(rawWid) ? rawWid : (rawWid.match(/(\d+)$/)?.[1] ?? "");
  const queryKey = enabled && pid ? `${pid}|${wid}|${status}` : "";

  const [result, setResult] = React.useState<{ key: string; items: Row[] } | null>(null);
  const [loadingKey, setLoadingKey] = React.useState<string>("");

  React.useEffect(() => {
    if (!queryKey || !pid) return;
    let alive = true;
    const params = new URLSearchParams({
      productId: pid,
      limit: "5000",
      fifo: "true",
    });
    if (status) params.set("status", status);
    if (wid) params.set("warehouseId", wid);

    void Promise.resolve()
      .then(() => {
        if (alive) setLoadingKey(queryKey);
        return api<{ items?: any[] }>("GET", `/serials?${params.toString()}`);
      })
      .then((res) => {
        if (!alive) return;
        const items = Array.isArray(res?.items) ? res.items : [];
        setResult({ key: queryKey, items: items.map((r) => adaptRow("serials", r)) });
      })
      .catch(() => {
        // Jangan menimpa fallback cache lokal dengan [] saat request gagal
        if (alive) setResult(null);
      })
      .finally(() => {
        if (alive) setLoadingKey((prev) => (prev === queryKey ? "" : prev));
      });

    return () => {
      alive = false;
    };
  }, [queryKey, pid, wid, status]);

  const serials = result?.key === queryKey ? result.items : null;
  const loading = Boolean(queryKey) && loadingKey === queryKey;
  return { serials, loading };
}

/** Cari satu unit SN langsung ke database (fallback bila tidak ada di cache lokal 1.000 SN). */
export async function findSerialOnServer(sn: string): Promise<Row | null> {
  const clean = sn.trim();
  if (!clean) return null;
  try {
    const res = await api<{ items?: any[] }>(
      "GET",
      `/serials?sn=${encodeURIComponent(clean)}&limit=20`,
    );
    const items = Array.isArray(res?.items) ? res.items : [];
    const exact = items.find((s) => String(s.sn || "").trim().toUpperCase() === clean.toUpperCase());
    return exact ? adaptRow("serials", exact) : null;
  } catch {
    return null;
  }
}
