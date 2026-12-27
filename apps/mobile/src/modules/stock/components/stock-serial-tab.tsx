import * as React from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { Chip } from "@/components/akuntra/basics";
import { ConfirmDialog, SearchableSelect } from "@/components/akuntra/dialogs";
import { DataTable } from "@/components/akuntra/data-table";
import { api } from "@/services/api";
import { adaptRow } from "@/services/adapters";
import { useApp } from "@/store/app-store";
import { colors } from "@/tokens";
import { cn } from "@/lib/utils";
import type { Row } from "@/constants/modules";
import type { DetailTarget } from "../types";

const PAGE_SIZES = [10, 25, 50, 100] as const;

const STATUS_FILTERS = [
  { id: "", label: "Semua Status" },
  { id: "DI_GUDANG", label: "Di Gudang" },
  { id: "RESERVED", label: "Direservasi" },
  { id: "DIKIRIM", label: "Dikirim" },
  { id: "TERPASANG", label: "Terpasang" },
  { id: "RETUR", label: "Retur" },
  { id: "RUSAK", label: "Rusak" },
] as const;

interface StockSerialTabProps {
  searchQuery: string;
  warehouses: Row[];
  refreshKey?: number;
  onSelectDetail: (target: DetailTarget) => void;
}

export function StockSerialTab({
  searchQuery,
  warehouses,
  refreshKey = 0,
  onSelectDetail,
}: StockSerialTabProps) {
  const { user, toast, refreshModule } = useApp();
  const canBulkDelete = ["super_admin", "admin", "bos"].includes(String(user?.role ?? "").toLowerCase());
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState<number>(25);
  const [statusFilter, setStatusFilter] = React.useState<string>("");
  const [warehouseName, setWarehouseName] = React.useState<string>("Semua Gudang");
  const [manualReload, setManualReload] = React.useState(0);
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false);
  const [bulkDeleting, setBulkDeleting] = React.useState(false);

  const [rows, setRows] = React.useState<Row[]>([]);
  const [total, setTotal] = React.useState(0);
  const [loading, setLoading] = React.useState(false);

  // Reset ke halaman 1 saat keyword pencarian berubah (pola React 19 tanpa setState di dalam effect)
  const [prevSearch, setPrevSearch] = React.useState(searchQuery);
  if (prevSearch !== searchQuery) {
    setPrevSearch(searchQuery);
    setPage(1);
  }

  const warehouseOptions = React.useMemo(
    () => [
      "Semua Gudang",
      ...warehouses.map((w) => String(w.nama ?? w.name ?? `Gudang #${w.id}`)),
    ],
    [warehouses],
  );

  const selectedWarehouseId = React.useMemo(() => {
    if (warehouseName === "Semua Gudang") return "";
    const found = warehouses.find(
      (w) => String(w.nama ?? w.name ?? `Gudang #${w.id}`) === warehouseName,
    );
    return found?.id ? String(found.id) : "";
  }, [warehouseName, warehouses]);

  React.useEffect(() => {
    let alive = true;
    const trimmed = searchQuery.trim();
    const delay = trimmed ? 250 : 0;

    const timer = setTimeout(() => {
      if (!alive) return;
      setLoading(true);
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (trimmed) params.set("q", trimmed);
      if (statusFilter) params.set("status", statusFilter);
      if (selectedWarehouseId) params.set("warehouseId", selectedWarehouseId);

      void api<{ items?: any[]; total?: number }>("GET", `/serials?${params.toString()}`)
        .then((res) => {
          if (!alive) return;
          const items = Array.isArray(res?.items) ? res.items : [];
          setRows(items.map((r) => adaptRow("serials", r)));
          setTotal(Number(res?.total ?? items.length));
        })
        .catch(() => {
          if (!alive) return;
          setRows([]);
          setTotal(0);
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, delay);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [page, limit, searchQuery, statusFilter, selectedWarehouseId, refreshKey, manualReload]);

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const startIdx = total === 0 ? 0 : (safePage - 1) * limit + 1;
  const endIdx = Math.min(total, safePage * limit);

  const displayRows = React.useMemo(
    () =>
      rows.map((s) => ({
        ...s,
        garansiDisplay: s.garansiBerakhir || s.garansiMulai || "-",
      })),
    [rows],
  );

  async function handleBulkDeleteConfirm() {
    if (selectedIds.length === 0) return;
    setBulkDeleting(true);
    try {
      const ids = selectedIds.map((id) => Number(id)).filter((n) => Number.isInteger(n) && n > 0);
      const res = await api<{
        deletedCount: number;
        failed?: { id: number; sn: string; reason: string }[];
      }>("POST", "/serials/bulk-delete", { ids });
      const deletedCount = Number(res?.deletedCount ?? 0);
      const failedCount = Array.isArray(res?.failed) ? res.failed.length : 0;
      if (deletedCount > 0 && failedCount === 0) {
        toast(`${deletedCount} Serial Number berhasil dihapus.`, "success");
      } else if (deletedCount > 0 && failedCount > 0) {
        toast(
          `${deletedCount} SN dihapus, ${failedCount} SN dilewati (bukan DI_GUDANG atau sudah memiliki riwayat transaksi).`,
          "warning",
        );
      } else {
        const firstReason = res?.failed?.[0]?.reason;
        toast(firstReason || "Tidak ada SN yang dapat dihapus.", "warning");
      }
      setSelectedIds([]);
      setBulkDeleteOpen(false);
      setManualReload((n) => n + 1);
      if (refreshModule) {
        void Promise.all([refreshModule("serials"), refreshModule("products"), refreshModule("stockSummary")]);
      }
    } catch (err: any) {
      toast(err?.message || "Gagal menghapus Serial Number secara massal", "danger");
    } finally {
      setBulkDeleting(false);
    }
  }

  return (
    <View className="gap-3 w-full">
      {/* Bar Filter Status & Gudang (Server-Side) */}
      <View className="bg-card border-border/80 rounded-xl border p-3 gap-2.5">
        <View className="flex-col sm:flex-row sm:items-center justify-between gap-2">
          <View className="flex-row items-center gap-2">
            <Text className="text-xs font-semibold text-foreground">
              Total di Database: {total.toLocaleString("id-ID")} SN
            </Text>
            {loading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
          </View>
          <View className="flex-row items-center gap-2 w-full sm:w-auto">
            <View className="flex-1 sm:w-56">
              <SearchableSelect
                value={warehouseName}
                onChange={(v) => {
                  setWarehouseName(v);
                  setPage(1);
                }}
                options={warehouseOptions}
                placeholder="Semua Gudang"
              />
            </View>
            <Button
              variant="outline"
              size="sm"
              className="h-9 px-2.5"
              onPress={() => setManualReload((n) => n + 1)}
              disabled={loading}
            >
              <RefreshCw size={14} color={colors.text} />
            </Button>
          </View>
        </View>

        <View className="flex-row flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((st) => (
            <Chip
              key={st.id || "all"}
              label={st.label}
              active={statusFilter === st.id}
              onPress={() => {
                setStatusFilter(st.id);
                setPage(1);
              }}
            />
          ))}
        </View>
      </View>

      <DataTable
        columns={[
          { key: "sn", label: "Serial Number", primary: true, flex: 1.5 },
          { key: "produk", label: "Produk", flex: 1.6 },
          { key: "gudang", label: "Lokasi Gudang", flex: 1.2 },
          { key: "project", label: "Alokasi Proyek", flex: 1.4 },
          { key: "garansiDisplay", label: "Masa Garansi", flex: 1.2 },
          { key: "status", label: "Status Unit", fmt: "status", flex: 1 },
        ]}
        rows={displayRows}
        selectable={canBulkDelete}
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onBulkDelete={canBulkDelete ? () => setBulkDeleteOpen(true) : undefined}
        hidePagination
        onRowPress={(s) => onSelectDetail({ type: "serial", data: s })}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onOpenChange={(v) => !bulkDeleting && setBulkDeleteOpen(v)}
        title={`Hapus ${selectedIds.length} Serial Number terpilih?`}
        description="Hanya unit berstatus DI_GUDANG yang belum memiliki riwayat reservasi, pengiriman, transfer, atau kerusakan yang akan dihapus. Unit lainnya otomatis dilewati."
        confirmLabel={bulkDeleting ? "Menghapus..." : `Ya, Hapus (${selectedIds.length})`}
        destructive
        onConfirm={() => void handleBulkDeleteConfirm()}
      />

      {/* Server-Side Pagination Footer */}
      <View className="bg-card border-border/80 flex-row flex-wrap items-center justify-between rounded-xl border px-4 py-3 gap-3">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="text-xs text-muted-foreground">Tampilkan:</Text>
          <View className="flex-row items-center gap-1">
            {PAGE_SIZES.map((opt) => {
              const active = limit === opt;
              return (
                <Pressable
                  key={opt}
                  onPress={() => {
                    setLimit(opt);
                    setPage(1);
                  }}
                  className={cn(
                    "h-7 px-2 items-center justify-center rounded-md border",
                    active
                      ? "bg-primary/15 border-primary"
                      : "bg-panel border-border/80 hover:bg-panel/80",
                  )}
                >
                  <Text
                    className={cn(
                      "text-xs font-semibold",
                      active ? "text-primary" : "text-muted-foreground",
                    )}
                  >
                    {opt}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text className="text-xs text-muted-foreground">
            ({startIdx.toLocaleString("id-ID")}–{endIdx.toLocaleString("id-ID")} dari {total.toLocaleString("id-ID")} SN)
          </Text>
        </View>

        <View className="flex-row items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={safePage <= 1 || loading}
            onPress={() => setPage(Math.max(1, safePage - 1))}
            className={cn("h-9 rounded-xl px-3 border-border/80 flex-row items-center gap-1", safePage <= 1 && "opacity-40")}
          >
            <ChevronLeft size={15} color={colors.text} />
            <Text className="text-xs font-semibold">Prev</Text>
          </Button>

          <Text className="text-xs font-semibold text-foreground px-1">
            Hal {safePage.toLocaleString("id-ID")} / {totalPages.toLocaleString("id-ID")}
          </Text>

          <Button
            variant="outline"
            size="sm"
            disabled={safePage >= totalPages || loading}
            onPress={() => setPage(Math.min(totalPages, safePage + 1))}
            className={cn("h-9 rounded-xl px-3 border-border/80 flex-row items-center gap-1", safePage >= totalPages && "opacity-40")}
          >
            <Text className="text-xs font-semibold">Next</Text>
            <ChevronRight size={15} color={colors.text} />
          </Button>
        </View>
      </View>
    </View>
  );
}
