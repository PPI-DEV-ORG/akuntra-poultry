import * as React from "react";
import { View, Pressable, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { Plus, RefreshCw, ChevronDown, ChevronUp, FileDown, Pencil, Trash2, Unlock, Check } from "lucide-react-native";
import { DocumentGeneratorModal } from "@/modules/shared/document-generator-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/akuntra/dialogs";
import { ConvertNonSerialDialog } from "./convert-non-serial-dialog";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { useApp } from "@/store/app-store";
import { api } from "@/services/api";
import { adaptRows } from "@/services/adapters";
import { rupiah } from "@/lib/format";
import { colors } from "@/tokens";
import type { DetailTarget } from "../types";

interface StockDetailDialogProps {
  selectedDetail: DetailTarget | null;
  onClose: () => void;
  stockSummary: any[];
  serials: any[];
  warehouses?: any[];
  onOpenBatchSn: (productId: string) => void;
  onOpenReplacement: (sn: string) => void;
  onRefresh?: () => Promise<void> | void;
}

export function StockDetailDialog({
  selectedDetail,
  onClose,
  stockSummary,
  serials,
  warehouses: propWarehouses,
  onOpenBatchSn,
  onOpenReplacement,
  onRefresh,
}: StockDetailDialogProps) {
  const router = useRouter();
  const { data, user, can, toast, companyProfile } = useApp();
  const [transferDocOpen, setTransferDocOpen] = React.useState(false);
  // Berbasis izin RBAC "P" (Lihat harga & laba) pada modul products — berlaku juga untuk custom role
  const canPrice = can("products", "P");
  const canEditSn = user?.role === "super_admin" || can("stock", "U");
  const canDeleteSn = ["super_admin", "admin", "bos"].includes(String(user?.role ?? "").toLowerCase());
  const warehouses = propWarehouses ?? data.warehouses ?? [];
  const [showShipped, setShowShipped] = React.useState(false);
  const [showInstalled, setShowInstalled] = React.useState(false);
  const [showDamaged, setShowDamaged] = React.useState(false);
  const [productSerials, setProductSerials] = React.useState<{ productId: string; rows: any[] } | null>(null);
  const [editingSn, setEditingSn] = React.useState(false);
  const [editSnValue, setEditSnValue] = React.useState("");
  const [savingSn, setSavingSn] = React.useState(false);
  const [deleteSnConfirmOpen, setDeleteSnConfirmOpen] = React.useState(false);
  const [convertNonSerialOpen, setConvertNonSerialOpen] = React.useState(false);
  const [selectedProductSnIds, setSelectedProductSnIds] = React.useState<string[]>([]);
  const [bulkDeleteSnConfirmOpen, setBulkDeleteSnConfirmOpen] = React.useState(false);
  const [bulkDeletingSn, setBulkDeletingSn] = React.useState(false);
  const [cancelResConfirmOpen, setCancelResConfirmOpen] = React.useState(false);
  const [cancelingRes, setCancelingRes] = React.useState(false);
  const [serialDetailRemote, setSerialDetailRemote] = React.useState<{ id: string; raw: any } | null>(null);
  const [displayedSn, setDisplayedSn] = React.useState<string | null>(null);
  const [snVisibleLimit, setSnVisibleLimit] = React.useState(30);
  const [snDetailQuery, setSnDetailQuery] = React.useState("");

  const detailSyncKey = `${selectedDetail?.type ?? ""}:${selectedDetail?.data?.id ?? ""}:${selectedDetail?.data?.sn ?? ""}:${selectedDetail?.data?.warehouseId ?? ""}`;
  const [prevDetailSyncKey, setPrevDetailSyncKey] = React.useState(detailSyncKey);
  if (detailSyncKey !== prevDetailSyncKey) {
    setPrevDetailSyncKey(detailSyncKey);
    setEditingSn(false);
    setEditSnValue(selectedDetail?.type === "serial" ? String(selectedDetail.data?.sn ?? "") : "");
    setSavingSn(false);
    setDeleteSnConfirmOpen(false);
    setConvertNonSerialOpen(false);
    setSelectedProductSnIds([]);
    setBulkDeleteSnConfirmOpen(false);
    setBulkDeletingSn(false);
    setCancelResConfirmOpen(false);
    setCancelingRes(false);
    setSerialDetailRemote(null);
    setDisplayedSn(null);
    setSnVisibleLimit(30);
    setSnDetailQuery("");
  }

  React.useEffect(() => {
    let alive = true;
    if (selectedDetail?.type === "product" && selectedDetail.data?.id) {
      const pid = String(selectedDetail.data.id);
      api<any>("GET", `/serials?productId=${pid}&limit=5000`)
        .then((res) => {
          if (!alive) return;
          const items = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
          setProductSerials({ productId: pid, rows: adaptRows("serials", items) });
        })
        .catch(() => {});
    } else if (selectedDetail?.type === "serial" && selectedDetail.data?.id) {
      const sid = String(selectedDetail.data.id);
      api<any>("GET", `/serials/${sid}`)
        .then((res) => {
          if (!alive || !res) return;
          setSerialDetailRemote({ id: sid, raw: res });
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [selectedDetail]);

  const selectedProductForConvert = selectedDetail?.type === "product" ? selectedDetail.data : null;
  const selectedProductStockQty = React.useMemo(() => {
    if (!selectedProductForConvert) return 0;
    const whSum = stockSummary
      .filter((s) => String(s.productId) === String(selectedProductForConvert.id))
      .reduce((sum, wh) => sum + Number(wh.saldo ?? 0), 0);
    if (whSum > 0) return whSum;
    const pSerials = (
      productSerials?.productId === String(selectedProductForConvert.id) ? productSerials.rows : serials
    ).filter((s) => String(s.productId) === String(selectedProductForConvert.id));
    return pSerials.filter((s) => s.rawStatus === "DI_GUDANG" || s.status === "Di gudang").length;
  }, [selectedProductForConvert, stockSummary, productSerials, serials]);

  async function handleBulkDeleteProductSns() {
    if (selectedProductSnIds.length === 0) return;
    setBulkDeletingSn(true);
    try {
      const ids = selectedProductSnIds.map((id) => Number(id)).filter((n) => Number.isInteger(n) && n > 0);
      const res = await api<{
        deletedCount: number;
        failed?: { id: number; sn: string; reason: string }[];
      }>("POST", "/serials/bulk-delete", { ids });
      const deletedCount = Number(res?.deletedCount ?? 0);
      const failedCount = Array.isArray(res?.failed) ? res.failed.length : 0;
      if (deletedCount > 0 && failedCount === 0) {
        toast(`${deletedCount} Serial Number berhasil dihapus.`, "success");
      } else if (deletedCount > 0 && failedCount > 0) {
        toast(`${deletedCount} SN dihapus, ${failedCount} SN dilewati (memiliki riwayat transaksi).`, "warning");
      } else {
        toast(res?.failed?.[0]?.reason || "Tidak ada SN yang dapat dihapus.", "warning");
      }
      setSelectedProductSnIds([]);
      setBulkDeleteSnConfirmOpen(false);
      if (selectedDetail?.type === "product" && selectedDetail.data?.id) {
        const pid = String(selectedDetail.data.id);
        const refreshed = await api<any>("GET", `/serials?productId=${pid}&limit=5000`).catch(() => null);
        if (refreshed) {
          const items = Array.isArray(refreshed) ? refreshed : Array.isArray(refreshed?.items) ? refreshed.items : [];
          setProductSerials({ productId: pid, rows: adaptRows("serials", items) });
        }
      }
      await onRefresh?.();
    } catch (err: any) {
      toast(err?.message || "Gagal menghapus Serial Number secara massal", "danger");
    } finally {
      setBulkDeletingSn(false);
    }
  }

  return (
    <>
    <Dialog open={!!selectedDetail} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        scrollable
        className="w-[96vw] max-w-xl md:max-w-2xl max-h-[85vh] p-4 sm:p-6 overflow-y-auto"
      >
        <DialogHeader className="pr-8">
          <DialogTitle>
            {selectedDetail?.type === "product" && "Detail Barang & Stok"}
            {selectedDetail?.type === "warehouse_product" && "Detail Stok Gudang"}
            {selectedDetail?.type === "serial" && "Detail Unit Serial Number"}
            {selectedDetail?.type === "movement" && "Detail Pergerakan Stok"}
            {selectedDetail?.type === "reservation" && "Detail Reservasi Proyek"}
          </DialogTitle>
        </DialogHeader>

        {selectedDetail?.type === "product" && (() => {
          const p = selectedDetail.data;
          const whBreakdown = stockSummary.filter((s) => String(s.productId) === String(p.id));
          const breakdownTotal = whBreakdown.reduce((sum, wh) => sum + Number(wh.saldo ?? 0), 0);
          const totalDisplayText =
            whBreakdown.length > 0
              ? `${breakdownTotal} ${p.satuan ?? ""}`.trim()
              : (p.totalDisplay ?? "0");
          const currentProductSerials = productSerials?.productId === String(p.id) ? productSerials.rows : null;
          const pSerials = (currentProductSerials ?? serials).filter((s) => String(s.productId) === String(p.id));

          const isInstalled = (s: any) =>
            s.rawStatus === "TERPASANG" ||
            String(s.status || "").toLowerCase().includes("pasang");

          const isShipped = (s: any) =>
            s.rawStatus === "DIKIRIM" ||
            String(s.status || "").toLowerCase().includes("kirim");

          const isDamaged = (s: any) =>
            s.rawStatus === "RUSAK" ||
            s.rawStatus === "RETUR" ||
            s.rawStatus === "DIGANTI" ||
            String(s.status || "").toLowerCase().includes("rusak") ||
            String(s.status || "").toLowerCase().includes("retur");

          const inWarehouseSerials = pSerials.filter(
            (s) => !isInstalled(s) && !isShipped(s) && !isDamaged(s),
          );
          const freeSerials = inWarehouseSerials.filter(
            (s) => s.rawStatus !== "RESERVED" && (!s.project || s.project === "-"),
          );
          const reservedSerials = inWarehouseSerials.filter(
            (s) => s.rawStatus === "RESERVED" || (s.project && s.project !== "-"),
          );

          const installedSerials = pSerials.filter(isInstalled);
          const shippedSerials = pSerials.filter(isShipped);
          const damagedSerials = pSerials.filter(isDamaged);

          return (
            <View className="gap-4 py-2">
              <View className="flex-row items-start justify-between border-b border-border pb-3 gap-2">
                <View className="flex-1 min-w-0 gap-1.5">
                  <Text className="text-base font-bold text-foreground">{p.nama}</Text>
                  {(() => {
                    const rawBrand = String(p.merk ?? p.brand ?? "").trim();
                    const hasBrand = Boolean(rawBrand && rawBrand !== "-");
                    return (
                      <View className="flex-row flex-wrap items-center gap-2">
                        <View
                          className={`rounded-md border px-2 py-0.5 ${
                            hasBrand
                              ? "bg-primary/15 border-primary/40"
                              : "bg-muted/50 border-border"
                          }`}
                        >
                          <Text
                            className={`text-xs font-bold ${
                              hasBrand ? "text-primary" : "text-muted-foreground"
                            }`}
                          >
                            Brand: {hasBrand ? rawBrand : "Tanpa Brand"}
                          </Text>
                        </View>
                      </View>
                    );
                  })()}
                  <Text className="text-xs text-muted-foreground">
                    SKU: {p.sku} • Kategori: {p.kategori}
                  </Text>
                </View>
                <StatusBadge status={p.statusStok ?? "Tersedia"} />
              </View>

              <View className="flex-row flex-wrap gap-2.5">
                <View className="bg-card border-border min-w-[46%] flex-1 rounded-lg border p-3 sm:min-w-[22%]">
                  <Text className="text-[11px] text-muted-foreground">Total Stok Gudang</Text>
                  <Text className="text-base font-bold text-foreground">{totalDisplayText}</Text>
                  {p.berSN && (
                    <Text className="text-[10px] text-muted-foreground mt-0.5">
                      {freeSerials.length} bebas • {reservedSerials.length} di-reserve
                    </Text>
                  )}
                </View>
                <View className="bg-card border-border min-w-[46%] flex-1 rounded-lg border p-3 sm:min-w-[22%]">
                  <Text className="text-[11px] text-muted-foreground">Batas Minimal</Text>
                  <Text className="text-base font-bold text-foreground">{p.minDisplay ?? "0"}</Text>
                </View>
                <View className="bg-card border-border min-w-[46%] flex-1 rounded-lg border p-3 sm:min-w-[22%]">
                  <Text className="text-[11px] text-muted-foreground">Wajib SN</Text>
                  <Text className="text-base font-bold text-foreground">{p.berSN ? "Ya" : "Tidak"}</Text>
                </View>
                <View className="bg-card border-border min-w-[46%] flex-1 rounded-lg border p-3 sm:min-w-[22%]">
                  <Text className="text-[11px] text-muted-foreground">Garansi</Text>
                  <Text className="text-base font-bold text-foreground">
                    {!p.garansi || String(p.garansi).trim() === "-"
                      ? "-"
                      : /bln|bulan/i.test(String(p.garansi))
                        ? String(p.garansi)
                        : `${p.garansi} Bln`}
                  </Text>
                </View>
                {p.weightPerUnitKg ? (
                  <View className="bg-card border-border min-w-[46%] flex-1 rounded-lg border p-3 sm:min-w-[22%]">
                    <Text className="text-[11px] text-muted-foreground">Berat / Isi per Satuan</Text>
                    <Text className="text-base font-bold text-foreground">
                      {Number(p.weightPerUnitKg)} Kg / {p.satuan || "unit"}
                    </Text>
                  </View>
                ) : null}
              </View>

              {canPrice ? (
              <View className="flex-col sm:flex-row gap-3">
                {p.hargaBeli ? (
                  <View className="w-full sm:flex-1 bg-card border-border rounded-lg border p-3">
                    <Text className="text-[11px] text-muted-foreground">Estimasi Harga Beli / Modal</Text>
                    <Text className="text-sm font-semibold text-foreground">{rupiah(p.hargaBeli)}</Text>
                  </View>
                ) : null}
                <View className="w-full sm:flex-1 bg-card border-border rounded-lg border p-3">
                  <Text className="text-[11px] text-muted-foreground">Harga Jual Acuan (Katalog)</Text>
                  <Text className={`text-sm font-bold ${p.hargaJual || p.price ? "text-primary" : "text-muted-foreground"}`}>
                    {p.hargaJual || p.price ? rupiah(p.hargaJual || p.price) : "Belum ditentukan"}
                  </Text>
                </View>
              </View>
              ) : null}

              {/* Sebaran Stok per Gudang */}
              <View className="gap-2">
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <View className="flex-1 min-w-[160px]">
                    <Text className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Sebaran Stok per Gudang
                    </Text>
                    <Text className="text-[10px] text-muted-foreground">
                      *Opname dihitung per masing-masing gudang
                    </Text>
                  </View>
                  {!p.berSN && p.type !== "JASA" && p.jenisItem !== "Jasa" && can("stock", "C") ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => onOpenBatchSn(String(p.id))}
                    >
                      <Plus size={14} color={colors.text} />
                      <Text className="text-xs">Tambah Stok</Text>
                    </Button>
                  ) : null}
                </View>
                {whBreakdown.length > 0 ? (
                  <View className="bg-card border-border divide-y divide-border rounded-lg border">
                    {whBreakdown.map((wh) => {
                      const whObj = warehouses.find((w: any) => String(w.id) === String(wh.warehouseId));
                      const whName = wh.warehouseName || whObj?.nama || whObj?.name || `Gudang #${wh.warehouseId}`;
                      return (
                        <View key={wh.warehouseId} className="flex-row items-center justify-between gap-2 p-3">
                          <View className="flex-1 gap-0.5">
                            <Text className="text-sm font-semibold text-foreground">{whName}</Text>
                            <Text className="text-[11px] text-muted-foreground">
                              {whObj?.kota ? `Lokasi: ${whObj.kota}` : `ID Gudang: ${wh.warehouseId}`}
                            </Text>
                          </View>
                          <View className="items-end shrink-0">
                            <Text className="text-sm font-bold text-primary">{wh.saldo} {p.satuan ?? ""}</Text>
                            <Text className="text-[10px] text-muted-foreground">Saldo Fisik</Text>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                ) : (
                  <Text className="text-xs italic text-muted-foreground">Belum ada rincian gudang.</Text>
                )}
              </View>

              {/* Unit Serial Number */}
              {p.berSN && (
                <View className="gap-2">
                  <View className="flex-row flex-wrap items-center justify-between gap-2">
                    <View className="flex-1 min-w-[180px]">
                      <Text className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        Daftar Unit Fisik di Gudang ({inWarehouseSerials.length} Unit)
                      </Text>
                      <Text className="text-[10px] text-muted-foreground">
                        {freeSerials.length} unit bebas • {reservedSerials.length} unit di-reserve untuk proyek
                      </Text>
                    </View>
                    <View className="flex-row flex-wrap items-center gap-1.5">
                      {canDeleteSn ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onPress={() => setConvertNonSerialOpen(true)}
                        >
                          <RefreshCw size={13} color={colors.primary} />
                          <Text className="text-xs text-primary">Ubah ke Non-SN</Text>
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        onPress={() => onOpenBatchSn(String(p.id))}
                      >
                        <Plus size={14} color={colors.text} />
                        <Text className="text-xs">Tambah Unit SN</Text>
                      </Button>
                    </View>
                  </View>
                  {inWarehouseSerials.length > 0 ? (() => {
                    const q = snDetailQuery.trim().toLowerCase();
                    const matched = q
                      ? inWarehouseSerials.filter(
                          (s: any) =>
                            String(s.sn ?? "").toLowerCase().includes(q) ||
                            String(s.gudang ?? "").toLowerCase().includes(q),
                        )
                      : inWarehouseSerials;
                    const visibleRows = matched.slice(0, snVisibleLimit);
                    const remaining = matched.length - visibleRows.length;
                    const selectableVisibleIds = visibleRows
                      .filter((s: any) => !(s.rawStatus === "RESERVED" || (s.project && s.project !== "-")))
                      .map((s: any) => String(s.id));
                    const allVisibleSelected =
                      selectableVisibleIds.length > 0 &&
                      selectableVisibleIds.every((id) => selectedProductSnIds.includes(id));

                    const toggleSnSelection = (id: string) => {
                      setSelectedProductSnIds((prev) =>
                        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                      );
                    };

                    const toggleSelectAllVisible = () => {
                      if (allVisibleSelected) {
                        const removeSet = new Set(selectableVisibleIds);
                        setSelectedProductSnIds((prev) => prev.filter((id) => !removeSet.has(id)));
                      } else {
                        setSelectedProductSnIds((prev) => Array.from(new Set([...prev, ...selectableVisibleIds])));
                      }
                    };

                    return (
                      <View className="gap-2">
                        {inWarehouseSerials.length > 10 ? (
                          <Input
                            value={snDetailQuery}
                            onChangeText={(v) => {
                              setSnDetailQuery(v);
                              setSnVisibleLimit(30);
                            }}
                            placeholder="Cari SN atau nama gudang..."
                            className="h-8 text-xs"
                          />
                        ) : null}

                        {canDeleteSn && selectableVisibleIds.length > 0 ? (
                          <View className="bg-muted/40 border-border/70 flex-row flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2">
                            <Pressable
                              onPress={toggleSelectAllVisible}
                              className="flex-row items-center gap-2"
                            >
                              <View
                                className={`size-4 items-center justify-center rounded border ${
                                  allVisibleSelected ? "bg-primary border-primary" : "bg-card border-border"
                                }`}
                              >
                                {allVisibleSelected ? <Check size={11} color="#ffffff" /> : null}
                              </View>
                              <Text className="text-[11px] font-semibold text-foreground">
                                {allVisibleSelected
                                  ? `Batal Pilih (${selectableVisibleIds.length})`
                                  : `Pilih Semua Tampil (${selectableVisibleIds.length})`}
                              </Text>
                            </Pressable>

                            {selectedProductSnIds.length > 0 ? (
                              <View className="flex-row items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="destructive"
                                  className="h-7 px-2.5 bg-danger"
                                  onPress={() => setBulkDeleteSnConfirmOpen(true)}
                                >
                                  <Trash2 size={12} color="#ffffff" />
                                  <Text className="text-[11px] font-semibold text-white">
                                    Hapus ({selectedProductSnIds.length})
                                  </Text>
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2"
                                  onPress={() => setSelectedProductSnIds([])}
                                >
                                  <Text className="text-[11px] text-muted-foreground">Batal</Text>
                                </Button>
                              </View>
                            ) : (
                              <Text className="text-[10px] text-muted-foreground">
                                Centang SN untuk hapus bulk
                              </Text>
                            )}
                          </View>
                        ) : null}

                        <ScrollView
                          nestedScrollEnabled
                          style={{ maxHeight: 280 }}
                          className="bg-card border-border rounded-lg border"
                        >
                          {visibleRows.length === 0 ? (
                            <Text className="p-3 text-center text-xs text-muted-foreground">
                              SN tidak ditemukan.
                            </Text>
                          ) : (
                            visibleRows.map((s: any, idx: number) => {
                              const isRes = s.rawStatus === "RESERVED" || (s.project && s.project !== "-");
                              const sid = String(s.id);
                              const isChecked = selectedProductSnIds.includes(sid);
                              const canCheck = canDeleteSn && !isRes;
                              return (
                                <Pressable
                                  key={s.id}
                                  disabled={!canCheck}
                                  onPress={() => canCheck && toggleSnSelection(sid)}
                                  className={`flex-row items-center justify-between gap-2 p-2.5 ${
                                    idx > 0 ? "border-t border-border/60" : ""
                                  } ${isChecked ? "bg-primary/5" : ""}`}
                                >
                                  {canDeleteSn ? (
                                    <View
                                      className={`size-4 items-center justify-center rounded border shrink-0 ${
                                        !canCheck
                                          ? "bg-muted border-border/50 opacity-40"
                                          : isChecked
                                            ? "bg-primary border-primary"
                                            : "bg-card border-border"
                                      }`}
                                    >
                                      {isChecked ? <Check size={11} color="#ffffff" /> : null}
                                    </View>
                                  ) : null}
                                  <View className="flex-1 min-w-0 pr-1">
                                    <Text className="font-mono text-xs font-semibold text-foreground">
                                      #{idx + 1} • {s.sn}
                                    </Text>
                                    <Text className="text-[10px] text-muted-foreground mt-0.5">
                                      Lokasi: {s.gudang || "-"} • {isRes ? `Di-reserve: ${s.project}` : "Stok Bebas (Tersedia)"}
                                    </Text>
                                  </View>
                                  <View className="shrink-0">
                                    <StatusBadge status={isRes ? "Reserved" : (s.status ?? "Tersedia")} />
                                  </View>
                                </Pressable>
                              );
                            })
                          )}
                        </ScrollView>
                        {remaining > 0 ? (
                          <View className="flex-row items-center justify-between gap-2">
                            <Text className="text-[11px] text-muted-foreground">
                              Menampilkan {visibleRows.length} dari {matched.length} SN
                            </Text>
                            <View className="flex-row items-center gap-1.5">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 px-2.5"
                                onPress={() => setSnVisibleLimit((n) => n + 50)}
                              >
                                <Text className="text-[11px]">+{Math.min(50, remaining)} lagi</Text>
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 px-2"
                                onPress={() => setSnVisibleLimit(matched.length)}
                              >
                                <Text className="text-[11px] text-primary font-semibold">Semua</Text>
                              </Button>
                            </View>
                          </View>
                        ) : null}
                      </View>
                    );
                  })() : (
                    <Text className="text-xs italic text-muted-foreground">
                      Tidak ada unit SN yang sedang berada di gudang saat ini.
                    </Text>
                  )}

                  {/* Section Unit Terpasang di Proyek (Dipisah tersendiri) */}
                  {installedSerials.length > 0 && (
                    <View className="mt-2 pt-2 border-t border-border">
                      <Pressable
                        onPress={() => setShowInstalled((prev) => !prev)}
                        className="flex-row items-center justify-between gap-2 py-2 px-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 hover:bg-emerald-500/15"
                      >
                        <View className="flex-1">
                          <Text className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            Unit Terpasang di Proyek ({installedSerials.length} Unit)
                          </Text>
                          <Text className="text-[10px] text-muted-foreground">
                            Sudah diserahkan & terpasang di lokasi proyek customer
                          </Text>
                        </View>
                        <View className="flex-row items-center gap-1">
                          <Text className="text-[11px] text-muted-foreground">
                            {showInstalled ? "Sembunyikan" : "Tampilkan"}
                          </Text>
                          {showInstalled ? (
                            <ChevronUp size={14} color={colors.mutedForeground} />
                          ) : (
                            <ChevronDown size={14} color={colors.mutedForeground} />
                          )}
                        </View>
                      </Pressable>

                      {showInstalled && (
                        <View className="bg-card/70 border-border rounded-lg border mt-2 overflow-hidden">
                          {installedSerials.map((s: any, idx: number) => (
                            <View key={s.id} className={`flex-row items-center justify-between gap-2 p-2.5 bg-muted/15 ${idx > 0 ? "border-t border-border/60" : ""}`}>
                              <View className="flex-1 pr-2">
                                <Text className="font-mono text-xs font-semibold text-foreground">
                                  #{idx + 1} • {s.sn}
                                </Text>
                                <Text className="text-[10px] text-muted-foreground">
                                  Proyek: {s.project && s.project !== "-" ? s.project : "Proyek Klien"}
                                </Text>
                              </View>
                              <StatusBadge status="Terpasang" />
                            </View>
                          ))}
                        </View>
                      )}
                    </View>
                  )}

                  {/* Dropdown Unit SN yang Telah Terkirim */}
                  {shippedSerials.length > 0 && (
                    <View className="mt-2 pt-2 border-t border-border">
                      <Pressable
                        onPress={() => setShowShipped((prev) => !prev)}
                        className="flex-row items-center justify-between py-2 px-3 rounded-lg bg-muted/40 hover:bg-muted/70 active:bg-muted"
                      >
                        <Text className="text-xs font-semibold text-muted-foreground">
                          Unit Telah Terkirim ({shippedSerials.length} Unit)
                        </Text>
                        <View className="flex-row items-center gap-1">
                          <Text className="text-[11px] text-muted-foreground">
                            {showShipped ? "Sembunyikan" : "Tampilkan"}
                          </Text>
                          {showShipped ? (
                            <ChevronUp size={14} color={colors.mutedForeground} />
                          ) : (
                            <ChevronDown size={14} color={colors.mutedForeground} />
                          )}
                        </View>
                      </Pressable>

                      {showShipped && (
                        <View className="bg-card/70 border-border rounded-lg border mt-2 overflow-hidden">
                          {shippedSerials.map((s: any, idx: number) => (
                            <View key={s.id} className={`flex-row items-center justify-between gap-2 p-2.5 bg-muted/15 ${idx > 0 ? "border-t border-border/60" : ""}`}>
                              <View className="flex-1 pr-2">
                                <Text className="font-mono text-xs font-semibold text-foreground">
                                  #{idx + 1} • {s.sn}
                                </Text>
                                <Text className="text-[10px] text-muted-foreground">
                                  {s.project && s.project !== "-" ? `Tujuan / Project: ${s.project}` : "Status: Dikirim"}
                                </Text>
                              </View>
                              <StatusBadge status={s.status ?? "Dikirim"} />
                            </View>
                          ))}
                        </View>
                      )}
                    </View>
                  )}

                  {/* Dropdown Unit SN Rusak / Retur */}
                  {damagedSerials.length > 0 && (
                    <View className="mt-2 pt-2 border-t border-border">
                      <Pressable
                        onPress={() => setShowDamaged((prev) => !prev)}
                        className="flex-row items-center justify-between py-2 px-3 rounded-lg bg-destructive/10 border border-destructive/20 hover:bg-destructive/15"
                      >
                        <Text className="text-xs font-semibold text-destructive">
                          Unit Rusak / Retur / RMA ({damagedSerials.length} Unit)
                        </Text>
                        <View className="flex-row items-center gap-1">
                          <Text className="text-[11px] text-muted-foreground">
                            {showDamaged ? "Sembunyikan" : "Tampilkan"}
                          </Text>
                          {showDamaged ? (
                            <ChevronUp size={14} color={colors.mutedForeground} />
                          ) : (
                            <ChevronDown size={14} color={colors.mutedForeground} />
                          )}
                        </View>
                      </Pressable>

                      {showDamaged && (
                        <View className="bg-card/70 border-border max-h-56 divide-y divide-border overflow-y-auto rounded-lg border mt-2">
                          {damagedSerials.map((s: any, idx: number) => (
                            <View key={s.id} className="flex-row items-center justify-between p-2.5 bg-muted/15">
                              <View className="flex-1 pr-2">
                                <Text className="font-mono text-xs font-semibold text-foreground">
                                  #{idx + 1} • {s.sn}
                                </Text>
                                <Text className="text-[10px] text-muted-foreground">
                                  Status: {s.status}
                                </Text>
                              </View>
                              <StatusBadge status={s.status ?? "Rusak"} />
                            </View>
                          ))}
                        </View>
                      )}
                    </View>
                  )}
                </View>
              )}

              <View className="flex-row flex-wrap gap-2 pt-3 border-t border-border mt-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="flex-1 min-w-[140px]"
                  onPress={() => {
                    onClose();
                    router.push("/opname");
                  }}
                >
                  <Text className="text-xs">Sesuaikan Stok (Opname)</Text>
                </Button>
                <Button
                  size="sm"
                  className="flex-1 min-w-[140px]"
                  onPress={() => {
                    onClose();
                    router.push("/receiving/new" as any);
                  }}
                >
                  <Text className="text-xs">Terima Barang (PO)</Text>
                </Button>
              </View>
            </View>
          );
        })()}

        {selectedDetail?.type === "warehouse_product" && (() => {
          const wp = selectedDetail.data;
          const wpSerials = serials.filter(
            (s) =>
              String(s.productId) === String(wp.id) &&
              s.gudang === wp.gudang &&
              s.rawStatus !== "TERPASANG" &&
              s.rawStatus !== "DIKIRIM" &&
              !String(s.status || "").toLowerCase().includes("pasang") &&
              !String(s.status || "").toLowerCase().includes("kirim")
          );
          return (
            <View className="gap-4 py-2">
              <View className="flex-row items-center justify-between border-b border-border pb-3">
                <View className="flex-1 pr-2">
                  <Text className="text-base font-bold text-foreground">{wp.nama}</Text>
                  <Text className="text-xs text-muted-foreground">Lokasi: {wp.gudang} • SKU: {wp.sku}</Text>
                </View>
                <StatusBadge status={wp.statusStok ?? "Tersedia"} />
              </View>

              <View className="flex-row flex-wrap gap-2.5">
                <View className="bg-card border-border min-w-[46%] flex-1 rounded-lg border p-3 sm:min-w-[22%]">
                  <Text className="text-[11px] text-muted-foreground">Saldo Akhir</Text>
                  <Text className="text-base font-bold text-primary">{wp.saldo}</Text>
                </View>
                <View className="bg-card border-border min-w-[46%] flex-1 rounded-lg border p-3 sm:min-w-[22%]">
                  <Text className="text-[11px] text-muted-foreground">Barang Masuk</Text>
                  <Text className="text-base font-bold text-emerald-500">{wp.masukDisplay}</Text>
                </View>
                <View className="bg-card border-border min-w-[46%] flex-1 rounded-lg border p-3 sm:min-w-[22%]">
                  <Text className="text-[11px] text-muted-foreground">Barang Keluar</Text>
                  <Text className="text-base font-bold text-amber-500">{wp.keluarDisplay}</Text>
                </View>
                <View className="bg-card border-border min-w-[46%] flex-1 rounded-lg border p-3 sm:min-w-[22%]">
                  <Text className="text-[11px] text-muted-foreground">Transfer (In / Out)</Text>
                  <Text className="text-base font-bold text-foreground">{wp.transferInDisplay} / {wp.transferOutDisplay}</Text>
                </View>
              </View>

              {wpSerials.length > 0 && (() => {
                const visibleWpRows = wpSerials.slice(0, snVisibleLimit);
                const remainingWp = wpSerials.length - visibleWpRows.length;
                return (
                  <View className="gap-2">
                    <Text className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Serial Number di Gudang Ini ({wpSerials.length})
                    </Text>
                    <ScrollView
                      style={{ maxHeight: 200 }}
                      nestedScrollEnabled
                      className="bg-card border-border rounded-lg border"
                    >
                      {visibleWpRows.map((s, idx) => (
                        <View
                          key={s.id}
                          className={`flex-row items-center justify-between p-2.5 ${
                            idx > 0 ? "border-t border-border/60" : ""
                          }`}
                        >
                          <Text className="font-mono text-xs font-semibold text-foreground">{s.sn}</Text>
                          <StatusBadge status={s.status ?? "Tersedia"} />
                        </View>
                      ))}
                    </ScrollView>
                    {remainingWp > 0 ? (
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="text-[11px] text-muted-foreground">
                          Menampilkan {visibleWpRows.length} dari {wpSerials.length} SN
                        </Text>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5"
                          onPress={() => setSnVisibleLimit((n) => n + 50)}
                        >
                          <Text className="text-[11px]">+{Math.min(50, remainingWp)} lagi</Text>
                        </Button>
                      </View>
                    ) : null}
                  </View>
                );
              })()}
            </View>
          );
        })()}

        {selectedDetail?.type === "serial" && (() => {
          const s = selectedDetail.data;
          const remote =
            serialDetailRemote && serialDetailRemote.id === String(s.id)
              ? serialDetailRemote.raw
              : null;
          const activeSn = displayedSn ?? String(remote?.sn ?? s.sn ?? "");
          const effectiveRawStatus = String(remote?.status ?? s.rawStatus ?? "").toUpperCase();
          const effectiveStatusLabel =
            effectiveRawStatus === "DI_GUDANG"
              ? "Di gudang"
              : effectiveRawStatus === "RESERVED"
                ? "Reserved"
                : (s.status ?? "Tersedia");
          const isInWarehouse =
            effectiveRawStatus === "DI_GUDANG" ||
            (!effectiveRawStatus && (s.status === "Di gudang" || s.status === "Tersedia"));
          const isReserved = effectiveRawStatus === "RESERVED" || s.status === "Reserved";
          const reservationSources: Array<{ type: string; label: string; status?: string }> =
            Array.isArray(remote?.reservationSources) ? remote.reservationSources : [];
          const fallbackReservedText =
            s.reservedFor && s.reservedFor !== "-"
              ? String(s.reservedFor)
              : s.project && s.project !== "-"
                ? String(s.project)
                : "";

          const handleCancelReservation = async () => {
            setCancelingRes(true);
            try {
              await api("POST", `/serials/${s.id}/cancel-reservation`, {});
              setCancelResConfirmOpen(false);
              const refreshed = await api<any>("GET", `/serials/${s.id}`).catch(() => null);
              if (refreshed) {
                setSerialDetailRemote({ id: String(s.id), raw: refreshed });
              }
              await onRefresh?.();
              toast(`Reservasi SN ${activeSn} dibatalkan — status kembali Di Gudang.`, "success");
            } catch (err: any) {
              toast(err?.message || "Gagal membatalkan reservasi SN.", "danger");
            } finally {
              setCancelingRes(false);
            }
          };

          const handleSaveSnEdit = async () => {
            const trimmed = editSnValue.trim();
            if (!trimmed) {
              toast("Serial Number wajib diisi.", "danger");
              return;
            }
            if (trimmed === activeSn) {
              setEditingSn(false);
              return;
            }
            setSavingSn(true);
            try {
              await api("PATCH", `/serials/${s.id}`, { sn: trimmed });
              setDisplayedSn(trimmed);
              setEditingSn(false);
              await onRefresh?.();
              toast(`Serial Number berhasil diubah menjadi ${trimmed}.`, "success");
            } catch (err: any) {
              toast(err?.message || "Gagal memperbarui Serial Number.", "danger");
            } finally {
              setSavingSn(false);
            }
          };

          const handleDeleteSn = async () => {
            setSavingSn(true);
            try {
              await api("DELETE", `/serials/${s.id}`);
              setDeleteSnConfirmOpen(false);
              await onRefresh?.();
              onClose();
              toast(`Serial Number ${activeSn} berhasil dihapus.`, "success");
            } catch (err: any) {
              toast(err?.message || "Gagal menghapus Serial Number.", "danger");
            } finally {
              setSavingSn(false);
            }
          };

          return (
            <View className="gap-4 py-2">
              <View className="flex-row items-center justify-between border-b border-border pb-3">
                <View className="flex-1 pr-2">
                  <Text className="font-mono text-lg font-bold text-foreground">{activeSn}</Text>
                  <Text className="text-xs text-muted-foreground">{s.produk} ({s.sku})</Text>
                </View>
                <StatusBadge status={effectiveStatusLabel} />
              </View>

              {editingSn && isInWarehouse && canEditSn ? (
                <View className="bg-panel/60 border-border gap-2 rounded-lg border p-3">
                  <Text className="text-xs font-semibold text-foreground">Edit Serial Number</Text>
                  <Input
                    value={editSnValue}
                    onChangeText={setEditSnValue}
                    placeholder="Masukkan Serial Number baru..."
                    autoCapitalize="characters"
                  />
                  <View className="flex-row justify-end gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={savingSn}
                      onPress={() => {
                        setEditSnValue(activeSn);
                        setEditingSn(false);
                      }}
                    >
                      <Text className="text-xs">Batal</Text>
                    </Button>
                    <Button size="sm" disabled={savingSn} onPress={() => void handleSaveSnEdit()}>
                      <Text className="text-xs text-white font-semibold">
                        {savingSn ? "Menyimpan..." : "Simpan SN"}
                      </Text>
                    </Button>
                  </View>
                </View>
              ) : null}

              <View className="bg-card border-border space-y-2 rounded-lg border p-3">
                <View className="flex-row justify-between py-1 border-b border-border">
                  <Text className="text-xs text-muted-foreground">Lokasi Gudang</Text>
                  <Text className="text-xs font-semibold text-foreground">{s.gudang || "-"}</Text>
                </View>
                <View className="flex-row justify-between py-1 border-b border-border gap-3">
                  <Text className="text-xs text-muted-foreground">Di-reserve / Dialokasikan Di</Text>
                  <View className="flex-1 items-end gap-1">
                    {reservationSources.length > 0 ? (
                      reservationSources.map((src, i) => (
                        <Text key={`${src.type}-${i}`} className="text-xs font-semibold text-foreground text-right">
                          {src.label}
                          {src.status ? ` (${src.status})` : ""}
                        </Text>
                      ))
                    ) : fallbackReservedText ? (
                      <Text className="text-xs font-semibold text-foreground text-right">
                        {fallbackReservedText}
                      </Text>
                    ) : isReserved ? (
                      <Text className="text-xs font-semibold text-amber-600 dark:text-amber-400 text-right">
                        Tidak ada dokumen reservasi aktif (Orphan)
                      </Text>
                    ) : (
                      <Text className="text-xs font-semibold text-foreground text-right">
                        Bebas / Tidak dialokasikan
                      </Text>
                    )}
                  </View>
                </View>
                <View className="flex-row justify-between py-1 border-b border-border">
                  <Text className="text-xs text-muted-foreground">Mulai Garansi</Text>
                  <Text className="text-xs font-semibold text-foreground">{s.garansiMulai || "-"}</Text>
                </View>
                <View className="flex-row justify-between py-1 border-b border-border">
                  <Text className="text-xs text-muted-foreground">Garansi Berakhir</Text>
                  <Text className="text-xs font-semibold text-foreground">{s.garansiBerakhir || "-"}</Text>
                </View>
                {s.digantiDengan ? (
                  <View className="flex-row justify-between py-1">
                    <Text className="text-xs text-rose-500 font-semibold">Diganti Oleh SN</Text>
                    <Text className="font-mono text-xs font-bold text-rose-500">{s.digantiDengan}</Text>
                  </View>
                ) : null}
              </View>

              {isReserved && canEditSn ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full gap-1.5 border-amber-500/50 bg-amber-500/10"
                  disabled={cancelingRes}
                  onPress={() => setCancelResConfirmOpen(true)}
                >
                  <Unlock size={14} color={colors.warning} />
                  <Text className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                    {cancelingRes ? "Membatalkan Reservasi..." : "Batalkan Reservasi SN"}
                  </Text>
                </Button>
              ) : null}

              {isInWarehouse && (canEditSn || canDeleteSn) && !editingSn ? (
                <View className="flex-row flex-wrap gap-2">
                  {canEditSn ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 gap-1.5"
                      disabled={savingSn}
                      onPress={() => {
                        setEditSnValue(activeSn);
                        setEditingSn(true);
                      }}
                    >
                      <Pencil size={13} color={colors.text} />
                      <Text className="text-xs font-semibold">Edit SN</Text>
                    </Button>
                  ) : null}
                  {canDeleteSn ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 gap-1.5 border-danger/40"
                      disabled={savingSn}
                      onPress={() => setDeleteSnConfirmOpen(true)}
                    >
                      <Trash2 size={13} color={colors.danger} />
                      <Text className="text-xs font-semibold text-danger">Hapus SN</Text>
                    </Button>
                  ) : null}
                </View>
              ) : null}

              {(s.status === "Rusak" || s.status === "Retur" || s.rawStatus === "RUSAK" || s.rawStatus === "RETUR") && (
                <Button
                  className="w-full gap-2"
                  onPress={() => {
                    onClose();
                    onOpenReplacement(activeSn);
                  }}
                >
                  <RefreshCw size={14} color="#000" />
                  <Text>Proses Penggantian Unit Ini (Input SN Baru)</Text>
                </Button>
              )}

              <ConfirmDialog
                open={cancelResConfirmOpen}
                onOpenChange={setCancelResConfirmOpen}
                title="Batalkan Reservasi SN?"
                description={`Lepas reservasi untuk SN ${activeSn} dan kembalikan statusnya ke Di Gudang (Tersedia)? Hanya bisa dilakukan selama unit belum dikirim / dipakai proyek.`}
                confirmLabel={cancelingRes ? "Memproses..." : "Ya, Batalkan Reservasi"}
                destructive
                onConfirm={() => void handleCancelReservation()}
              />

              <ConfirmDialog
                open={deleteSnConfirmOpen}
                onOpenChange={setDeleteSnConfirmOpen}
                title="Hapus Serial Number?"
                description={`Yakin ingin menghapus SN ${activeSn}? Stok fisik produk di gudang ${s.gudang || "-"} akan berkurang 1 unit. Aksi ini hanya untuk koreksi SN salah input.`}
                confirmLabel={savingSn ? "Menghapus..." : "Ya, Hapus SN"}
                destructive
                onConfirm={() => void handleDeleteSn()}
              />
            </View>
          );
        })()}

        {selectedDetail?.type === "movement" && (() => {
          const m = selectedDetail.data;
          return (
            <View className="gap-4 py-2">
              <View className="flex-row items-center justify-between border-b border-border pb-3">
                <View className="flex-1 pr-2">
                  <Text className="text-base font-bold text-foreground">{m.produk}</Text>
                  <Text className="text-xs text-muted-foreground">Waktu: {m.waktu}</Text>
                </View>
                <StatusBadge status={m.jenis ?? "Mutasi"} />
              </View>

              <View className="bg-card border-border space-y-2 rounded-lg border p-3">
                <View className="flex-row justify-between py-1 border-b border-border">
                  <Text className="text-xs text-muted-foreground">Kategori Mutasi</Text>
                  <Text className="text-xs font-semibold text-foreground">{m.kategori || "-"}</Text>
                </View>
                <View className="flex-row justify-between py-1 border-b border-border">
                  <Text className="text-xs text-muted-foreground">Jumlah Barang</Text>
                  <Text className="text-xs font-bold text-primary">{m.qtyDisplay ?? `${m.qty} unit`}</Text>
                </View>
                <View className="flex-row justify-between py-1 border-b border-border">
                  <Text className="text-xs text-muted-foreground">Gudang</Text>
                  <Text className="text-xs font-semibold text-foreground">{m.gudang || "-"}</Text>
                </View>
                <View className="flex-row justify-between py-1 border-b border-border">
                  <Text className="text-xs text-muted-foreground">Proyek Terkait</Text>
                  <Text className="text-xs font-semibold text-foreground">{m.project || "-"}</Text>
                </View>
                <View className="flex-row justify-between py-1 border-b border-border">
                  <Text className="text-xs text-muted-foreground">Petugas / PIC</Text>
                  <Text className="text-xs font-semibold text-foreground">{m.oleh || "-"}</Text>
                </View>
                {m.sn ? (
                  <View className="flex-row justify-between py-1 border-b border-border">
                    <Text className="text-xs text-muted-foreground">Serial Number</Text>
                    <Text className="font-mono text-xs font-semibold text-foreground">{m.sn}</Text>
                  </View>
                ) : null}
                {m.catatan ? (
                  <View className="pt-1">
                    <Text className="text-[11px] text-muted-foreground">Catatan / Referensi:</Text>
                    <Text className="text-xs italic text-foreground mt-0.5">{m.catatan}</Text>
                  </View>
                ) : null}
              </View>
              <View className="flex-row flex-wrap gap-2">
                <Button size="sm" onPress={() => setTransferDocOpen(true)} className="flex-row items-center gap-1.5">
                  <FileDown size={14} color="#fff" />
                  <Text className="text-xs text-white font-semibold">Generate Dokumen Transfer Gudang</Text>
                </Button>
              </View>
              <DocumentGeneratorModal
                open={transferDocOpen}
                onOpenChange={setTransferDocOpen}
                initialPayload={{
                  docType: "transfer",
                  docNumber: `TG/${m.id ?? "001"}`,
                  dateText: m.waktu ? String(m.waktu).slice(0, 10) : undefined,
                  city: companyProfile?.city || "Bekasi",
                  showSerialColumn: true,
                  transferReason: m.catatan || m.kategori || "Transfer antar gudang",
                  partyLeft: {
                    company: m.gudangAsal || m.gudang || "",
                    address: m.alamatAsal || "",
                    pic: m.picAsal || (m.oleh && m.oleh !== "-" ? m.oleh : ""),
                  },
                  partyRight: {
                    company: m.gudangTujuan || "",
                    address: m.alamatTujuan || "",
                    pic: m.picTujuan || "",
                  },
                  items: [
                    {
                      sku: m.sku || "",
                      description: m.produk || "Barang",
                      serialNumber: m.sn && m.sn !== "-" ? String(m.sn) : "",
                      qty: Math.abs(Number(m.qty) || 1),
                      unit: m.satuan || "Unit",
                      condition: "Baik",
                    },
                  ],
                  noteText: m.catatan || "",
                }}
              />
            </View>
          );
        })()}

        {selectedDetail?.type === "reservation" && (() => {
          const r = selectedDetail.data;
          return (
            <View className="gap-4 py-2">
              <View className="flex-row items-center justify-between border-b border-border pb-3">
                <View className="flex-1 pr-2">
                  <Text className="text-base font-bold text-foreground">{r.produk}</Text>
                  <Text className="text-xs text-muted-foreground">SKU: {r.sku || "-"}</Text>
                </View>
                <StatusBadge status={r.status ?? "Reserved"} />
              </View>

              <View className="bg-card border-border space-y-2 rounded-lg border p-3">
                <View className="flex-row justify-between py-1 border-b border-border">
                  <Text className="text-xs text-muted-foreground">Proyek Pemesan</Text>
                  <Text className="text-xs font-bold text-foreground">{r.project}</Text>
                </View>
                <View className="flex-row justify-between py-1 border-b border-border">
                  <Text className="text-xs text-muted-foreground">Jumlah Ditahan</Text>
                  <Text className="text-xs font-bold text-primary">{r.qtyDisplay ?? `${r.qty} unit`}</Text>
                </View>
                {r.sn ? (
                  <View className="flex-row justify-between py-1 border-b border-border">
                    <Text className="text-xs text-muted-foreground">Serial Number Alokasi</Text>
                    <Text className="font-mono text-xs font-semibold text-foreground">{r.sn}</Text>
                  </View>
                ) : null}
                <View className="flex-row justify-between py-1">
                  <Text className="text-xs text-muted-foreground">Tanggal Reservasi</Text>
                  <Text className="text-xs font-semibold text-foreground">{r.tanggal || "-"}</Text>
                </View>
              </View>
            </View>
          );
        })()}

        <DialogFooter>
          <Button variant="outline" onPress={onClose}>
            <Text>Tutup</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <ConvertNonSerialDialog
      open={convertNonSerialOpen}
      onOpenChange={setConvertNonSerialOpen}
      product={selectedProductForConvert}
      currentStockQty={selectedProductStockQty}
      toast={toast}
      onSuccess={async () => {
        setConvertNonSerialOpen(false);
        onClose();
        await onRefresh?.();
      }}
    />
    <ConfirmDialog
      open={bulkDeleteSnConfirmOpen}
      onOpenChange={(v) => !bulkDeletingSn && setBulkDeleteSnConfirmOpen(v)}
      title={`Hapus ${selectedProductSnIds.length} Serial Number terpilih?`}
      description="Hanya unit berstatus DI_GUDANG yang belum memiliki riwayat reservasi, pengiriman, transfer, atau kerusakan yang akan dihapus. Unit lainnya otomatis dilewati."
      confirmLabel={bulkDeletingSn ? "Menghapus..." : `Ya, Hapus (${selectedProductSnIds.length})`}
      destructive
      onConfirm={() => void handleBulkDeleteProductSns()}
    />
    </>
  );
}

