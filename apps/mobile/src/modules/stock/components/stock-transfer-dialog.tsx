import * as React from "react";
import { View, ScrollView, Pressable } from "react-native";
import { Check, FileDown, ScanBarcode, Search, Send, X } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { FormField } from "@/components/akuntra/basics";
import { SearchableSelect } from "@/components/akuntra/dialogs";
import { api, type DocumentGeneratePayload } from "@/services/api";
import { useProductSerials } from "@/lib/use-product-serials";
import { colors } from "@/tokens";

interface StockTransferDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: any[];
  warehouses: any[];
  stockSummary?: any[];
  serials?: any[];
  companyCity?: string;
  onSuccess: () => Promise<void>;
  onOpenDocument?: (payload: DocumentGeneratePayload) => void;
  toast: (msg: string, type?: "success" | "danger" | "info" | "warning") => void;
}

type SelectedEntry = {
  qty: number;
  serials: string[];
};

export function StockTransferDialog({
  open,
  onOpenChange,
  products,
  warehouses,
  stockSummary = [],
  serials = [],
  companyCity = "Bekasi",
  onSuccess,
  onOpenDocument,
  toast,
}: StockTransferDialogProps) {
  const [transferFrom, setTransferFrom] = React.useState("");
  const [transferTo, setTransferTo] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [selected, setSelected] = React.useState<Record<string, SelectedEntry>>({});
  const [submitting, setSubmitting] = React.useState<"save" | "generate" | null>(null);
  const [snModalProductId, setSnModalProductId] = React.useState<string | null>(null);
  const [snSearch, setSnSearch] = React.useState("");
  const [snScanFeedback, setSnScanFeedback] = React.useState<string>("");
  const [snQuickCount, setSnQuickCount] = React.useState("10");

  const activeTransferFrom = transferFrom || String(warehouses[0]?.nama ?? "");
  const activeTransferTo =
    transferTo ||
    String(warehouses.find((w) => String(w.nama) !== activeTransferFrom)?.nama ?? warehouses[0]?.nama ?? "");

  const fromWh = warehouses.find((w) => String(w.nama) === activeTransferFrom);
  const toWh = warehouses.find((w) => String(w.nama) === activeTransferTo);

  // Reset pilihan saat modal ditutup
  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setSelected({});
      setSearch("");
      setReason("");
      setSnModalProductId(null);
      setSnSearch("");
      setSnScanFeedback("");
    }
    onOpenChange(nextOpen);
  };

  const handleChangeFrom = (val: string) => {
    setTransferFrom(val);
    setSelected({});
  };

  const availableSerialsFor = React.useCallback(
    (productId: string) => {
      if (!fromWh) return [];
      return serials.filter(
        (s) =>
          String(s.productId) === productId &&
          (String(s.warehouseId) === String(fromWh.id) || String(s.gudang) === String(fromWh.nama)) &&
          (s.rawStatus === "DI_GUDANG" || s.status === "Di gudang" || s.status === "Tersedia"),
      );
    },
    [serials, fromWh],
  );

  const availableQtyFor = React.useCallback(
    (prod: any): number => {
      if (!fromWh) return 0;
      const pid = String(prod.id);
      const sumRow = stockSummary.find(
        (s) => String(s.productId) === pid && String(s.warehouseId) === String(fromWh.id),
      );
      const fromSummary = Number(sumRow?.saldo ?? 0);
      if (fromSummary > 0 || !prod.berSN) return fromSummary;
      return availableSerialsFor(pid).length;
    },
    [fromWh, stockSummary, availableSerialsFor],
  );

  const catalogRows = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => p.type !== "JASA" && p.jenisItem !== "Jasa" && p.type !== "NON_MASTER")
      .map((p) => ({
        prod: p,
        avail: availableQtyFor(p),
        snList: p.berSN ? availableSerialsFor(String(p.id)) : [],
      }))
      .filter((r) => {
        if (!q) return true;
        return (
          String(r.prod.nama ?? "").toLowerCase().includes(q) ||
          String(r.prod.sku ?? "").toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.avail - a.avail);
  }, [products, search, availableQtyFor, availableSerialsFor]);

  const selectedEntries = Object.entries(selected).filter(([, v]) => v.qty > 0);
  const totalSelectedUnits = selectedEntries.reduce((sum, [, v]) => sum + v.qty, 0);

  function toggleProduct(prod: any, avail: number, _snList: any[]) {
    const pid = String(prod.id);
    if (prod.berSN) {
      if (avail <= 0) {
        toast(`Stok ${prod.nama} di ${activeTransferFrom} kosong (0)`, "warning");
        return;
      }
      // Barang ber-SN: buka modal scan/cari SN agar rapi untuk ratusan SN
      setSnSearch("");
      setSnScanFeedback("");
      setSnModalProductId(pid);
      return;
    }
    setSelected((prev) => {
      if (prev[pid]) {
        const next = { ...prev };
        delete next[pid];
        return next;
      }
      if (avail <= 0) {
        toast(`Stok ${prod.nama} di ${activeTransferFrom} kosong (0)`, "warning");
        return prev;
      }
      return { ...prev, [pid]: { qty: 1, serials: [] } };
    });
  }

  /** Scan langsung dari kolom pencarian utama: bila SN cocok di gudang asal, langsung pilih barang & SN-nya. */
  function handleMainSearchSubmit() {
    const code = search.trim();
    if (!code || !fromWh) return;
    const hit = serials.find(
      (s) =>
        String(s.sn ?? "").toLowerCase() === code.toLowerCase() &&
        (String(s.warehouseId) === String(fromWh.id) || String(s.gudang) === String(fromWh.nama)) &&
        (s.rawStatus === "DI_GUDANG" || s.status === "Di gudang" || s.status === "Tersedia"),
    );
    if (!hit) return;
    const pid = String(hit.productId);
    const snStr = String(hit.sn);
    setSelected((prev) => {
      const cur = prev[pid] ?? { qty: 0, serials: [] };
      if (cur.serials.includes(snStr)) return prev;
      const nextSerials = [...cur.serials, snStr];
      return { ...prev, [pid]: { qty: nextSerials.length, serials: nextSerials } };
    });
    toast(`SN ${snStr} (${hit.produk || "Barang"}) terpilih`);
    setSearch("");
  }

  const snModalProduct = snModalProductId
    ? products.find((p) => String(p.id) === snModalProductId)
    : null;
  const { serials: remoteSnModalSerials } = useProductSerials({
    productId: snModalProductId,
    warehouseId: fromWh?.id,
    status: "DI_GUDANG",
    enabled: open && Boolean(snModalProductId && fromWh?.id),
  });
  const snModalAvailable = React.useMemo(
    () =>
      snModalProductId
        ? (remoteSnModalSerials ?? availableSerialsFor(snModalProductId))
        : [],
    [snModalProductId, remoteSnModalSerials, availableSerialsFor],
  );
  const snModalFiltered = React.useMemo(() => {
    const q = snSearch.trim().toLowerCase();
    if (!q) return snModalAvailable;
    return snModalAvailable.filter((u: any) => String(u.sn ?? "").toLowerCase().includes(q));
  }, [snModalAvailable, snSearch]);

  function handleSelectAllFiltered() {
    if (!snModalProductId || snModalFiltered.length === 0) return;
    const allFilteredSns = snModalFiltered.map((u: any) => String(u.sn));
    setSelected((prev) => {
      const existing = prev[snModalProductId]?.serials ?? [];
      const merged = Array.from(new Set([...existing, ...allFilteredSns]));
      return {
        ...prev,
        [snModalProductId]: { qty: merged.length, serials: merged },
      };
    });
    setSnScanFeedback(`✓ ${allFilteredSns.length} SN terpilih.`);
  }

  function handleSelectQuickCount() {
    if (!snModalProductId || snModalFiltered.length === 0) return;
    const parsed = parseInt(snQuickCount.replace(/\D/g, ""), 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setSnScanFeedback("Masukkan jumlah SN yang ingin dipilih (minimal 1).");
      return;
    }
    const targetCount = Math.min(parsed, snModalFiltered.length);
    const picked = snModalFiltered.slice(0, targetCount).map((u: any) => String(u.sn));
    setSelected((prev) => ({
      ...prev,
      [snModalProductId]: { qty: picked.length, serials: picked },
    }));
    setSnScanFeedback(
      parsed > snModalFiltered.length
        ? `✓ ${picked.length} SN dipilih (maksimal tersedia).`
        : `✓ ${picked.length} SN teratas dipilih.`,
    );
  }

  function handleSnScanSubmit() {
    if (!snModalProductId) return;
    const q = snSearch.trim().toLowerCase();
    if (!q) return;
    const exact =
      snModalAvailable.find((u: any) => String(u.sn ?? "").toLowerCase() === q) ??
      (snModalFiltered.length === 1 ? snModalFiltered[0] : null);
    if (!exact) {
      setSnScanFeedback(`SN "${snSearch.trim()}" tidak ditemukan di ${activeTransferFrom}`);
      return;
    }
    const snStr = String(exact.sn);
    const cur = selected[snModalProductId]?.serials ?? [];
    if (cur.includes(snStr)) {
      setSnScanFeedback(`SN ${snStr} sudah terpilih`);
    } else {
      toggleSerial(snModalProductId, snStr);
      setSnScanFeedback(`✓ SN ${snStr} berhasil dipilih`);
    }
    setSnSearch("");
  }

  function setProductQty(pid: string, rawQty: string, maxAvail: number) {
    const num = Math.max(0, Math.min(maxAvail, Number(rawQty.replace(/[^\d]/g, "")) || 0));
    setSelected((prev) => ({
      ...prev,
      [pid]: { ...(prev[pid] ?? { serials: [] }), qty: num },
    }));
  }

  function toggleSerial(pid: string, sn: string) {
    setSelected((prev) => {
      const cur = prev[pid] ?? { qty: 0, serials: [] };
      const exists = cur.serials.includes(sn);
      const nextSerials = exists ? cur.serials.filter((x) => x !== sn) : [...cur.serials, sn];
      if (nextSerials.length === 0) {
        const next = { ...prev };
        delete next[pid];
        return next;
      }
      return { ...prev, [pid]: { qty: nextSerials.length, serials: nextSerials } };
    });
  }

  function validateTransferInput(): boolean {
    if (!fromWh || !toWh) {
      toast("Pilih gudang asal dan gudang tujuan", "danger");
      return false;
    }
    if (String(fromWh.id) === String(toWh.id)) {
      toast("Gudang asal dan gudang tujuan tidak boleh sama", "danger");
      return false;
    }
    if (selectedEntries.length === 0) {
      toast("Pilih minimal 1 barang dari tabel di bawah", "danger");
      return false;
    }
    return true;
  }

  function handleGenerateFileOnly() {
    if (!validateTransferInput() || !fromWh || !toWh || !onOpenDocument) return;
    const docItems = selectedEntries.map(([pid, entry]) => {
      const p = products.find((x) => String(x.id) === pid);
      return {
        sku: p?.sku || "",
        description: p?.nama || "Barang",
        serialNumber: entry.serials.join(", "),
        qty: entry.qty,
        unit: p?.satuan || "Unit",
        condition: "Baik",
      };
    });

    const now = new Date();
    const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    onOpenDocument({
      docType: "transfer",
      docNumber: `TG-DRAFT-${ymd}`,
      city: companyCity,
      showSerialColumn: true,
      transferReason: reason.trim() || "Transfer antar gudang",
      partyLeft: {
        company: String(fromWh.nama),
        address: String(fromWh.alamat || ""),
      },
      partyRight: {
        company: String(toWh.nama),
        address: String(toWh.alamat || ""),
      },
      items: docItems,
      noteText: reason.trim(),
    });
  }

  async function handleSubmit() {
    if (!validateTransferInput() || !fromWh || !toWh) return;

    const itemsPayload = selectedEntries.map(([pid, entry]) => ({
      productId: Number(pid),
      qty: entry.qty,
      ...(entry.serials.length > 0 ? { serials: entry.serials } : {}),
    }));

    setSubmitting("save");
    try {
      const res = await api<any>("POST", "/movements/transfer-batch", {
        fromWarehouseId: Number(fromWh.id),
        toWarehouseId: Number(toWh.id),
        reason: reason.trim() || undefined,
        items: itemsPayload,
      });
      handleDialogOpenChange(false);
      toast(
        `Transfer ${res?.transferNumber || ""} (${selectedEntries.length} barang · ${totalSelectedUnits} unit) berhasil dicatat`,
      );
      await onSuccess();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Gagal memproses transfer", "danger");
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <>
    <Dialog open={open} onOpenChange={handleDialogOpenChange}>
      <DialogContent className="w-[96vw] max-w-3xl max-h-[92vh] p-4 sm:p-5">
        <DialogHeader className="pr-8">
          <DialogTitle>Transfer Antar Gudang</DialogTitle>
          <Text className="text-xs text-muted-foreground mt-0.5">
            Pilih gudang asal & tujuan, centang barang dari tabel di bawah, tentukan jumlah kirim, lalu generate dokumen atau kirim transfer secara terpisah.
          </Text>
        </DialogHeader>

        <ScrollView style={{ maxHeight: 520 }} contentContainerClassName="gap-3 pr-1 py-1">
          {/* Gudang Asal, Tujuan & Alasan */}
          <View className="flex-row flex-wrap gap-3">
            <View className="flex-1 min-w-[200px]">
              <FormField label="Gudang Asal" required>
                <SearchableSelect
                  value={activeTransferFrom}
                  onChange={handleChangeFrom}
                  options={warehouses.map((w) => String(w.nama))}
                />
              </FormField>
            </View>
            <View className="flex-1 min-w-[200px]">
              <FormField label="Gudang Tujuan" required>
                <SearchableSelect
                  value={activeTransferTo}
                  onChange={setTransferTo}
                  options={warehouses.map((w) => String(w.nama))}
                />
              </FormField>
            </View>
          </View>

          <FormField label="Alasan / Catatan Transfer (opsional)">
            <Input
              value={reason}
              onChangeText={setReason}
              placeholder="Contoh: Kebutuhan proyek Bekasi / Restock gudang cabang"
            />
          </FormField>

          {/* Select Table Barang */}
          <View className="border border-border rounded-xl overflow-hidden bg-card">
            <View className="px-3 py-2.5 bg-panel/70 border-b border-border flex-row flex-wrap items-center justify-between gap-2">
              <Text className="text-xs font-bold text-foreground">
                Pilih Barang di {activeTransferFrom || "Gudang Asal"} ({selectedEntries.length} dipilih · {totalSelectedUnits} unit)
              </Text>
              <View className="flex-row items-center bg-input border border-border rounded-lg px-2.5 h-8 min-w-[180px] flex-1 max-w-[280px]">
                <Search size={13} color={colors.muted} />
                <Input
                  value={search}
                  onChangeText={setSearch}
                  onSubmitEditing={handleMainSearchSubmit}
                  returnKeyType="search"
                  placeholder="Cari barang / SKU / scan SN..."
                  className="h-7 flex-1 border-0 bg-transparent px-1.5 text-xs shadow-none"
                />
                {search ? (
                  <Pressable onPress={() => setSearch("")}>
                    <X size={13} color={colors.muted} />
                  </Pressable>
                ) : null}
              </View>
            </View>

            {/* Header Tabel */}
            <View className="flex-row items-center px-3 py-2 bg-panel/40 border-b border-border">
              <View className="w-7" />
              <Text className="flex-1 text-[11px] font-bold text-muted-foreground">Barang / SKU</Text>
              <Text className="w-20 text-right text-[11px] font-bold text-muted-foreground">Stok Asal</Text>
              <Text className="w-24 text-center text-[11px] font-bold text-muted-foreground">Qty Kirim</Text>
            </View>

            <ScrollView style={{ maxHeight: 260 }} nestedScrollEnabled>
              {catalogRows.length === 0 ? (
                <View className="p-4 items-center">
                  <Text className="text-xs text-muted-foreground">Tidak ada barang yang cocok.</Text>
                </View>
              ) : (
                catalogRows.map(({ prod, avail, snList }) => {
                  const pid = String(prod.id);
                  const sel = selected[pid];
                  const checked = Boolean(sel);
                  return (
                    <View
                      key={pid}
                      className={`border-b border-border/60 ${checked ? "bg-primary/5" : ""}`}
                    >
                      <View className="flex-row items-center px-3 py-2 gap-2">
                        <Pressable
                          onPress={() => toggleProduct(prod, avail, snList)}
                          className="w-5 h-5 rounded border items-center justify-center"
                          style={{
                            backgroundColor: checked ? colors.primary : "transparent",
                            borderColor: checked ? colors.primary : avail > 0 ? colors.textSecondary : colors.border,
                            opacity: avail > 0 ? 1 : 0.4,
                          }}
                        >
                          {checked ? <Check size={12} color="#fff" /> : null}
                        </Pressable>

                        <Pressable
                          className="flex-1 min-w-0"
                          onPress={() => toggleProduct(prod, avail, snList)}
                        >
                          <Text className="text-xs font-semibold text-foreground" numberOfLines={1}>
                            {prod.nama}
                          </Text>
                          <Text className="text-[11px] text-muted-foreground" numberOfLines={1}>
                            {prod.sku || "-"} {prod.berSN ? "· Ber-SN" : "· Non-SN"}
                          </Text>
                        </Pressable>

                        <Text
                          className={`w-20 text-right text-xs font-semibold ${avail > 0 ? "text-foreground" : "text-muted-foreground"}`}
                        >
                          {avail} {prod.satuan || "unit"}
                        </Text>

                        <View className="w-24 items-center">
                          {prod.berSN ? (
                            <Button
                              size="sm"
                              variant={sel ? "default" : "outline"}
                              className="h-7 px-2"
                              disabled={avail <= 0}
                              onPress={() => {
                                setSnSearch("");
                                setSnScanFeedback("");
                                setSnModalProductId(pid);
                              }}
                            >
                              <ScanBarcode size={12} color={sel ? "#fff" : colors.primary} />
                              <Text className={`text-[11px] font-semibold ${sel ? "text-white" : "text-primary"}`}>
                                {sel ? `${sel.serials.length} SN` : "Pilih SN"}
                              </Text>
                            </Button>
                          ) : sel ? (
                            <Input
                              value={String(sel.qty)}
                              onChangeText={(v) => setProductQty(pid, v, avail)}
                              keyboardType="numeric"
                              className="h-8 w-20 text-center text-xs px-1"
                            />
                          ) : (
                            <Text className="text-[11px] text-muted-foreground">-</Text>
                          )}
                        </View>
                      </View>

                      {/* Ringkasan SN terpilih (ringkas, edit lewat modal scan/cari SN) */}
                      {sel && prod.berSN && sel.serials.length > 0 ? (
                        <View className="px-3 pb-2 pl-10 flex-row items-center justify-between gap-2">
                          <Text className="font-mono text-[11px] text-muted-foreground flex-1" numberOfLines={1}>
                            SN: {sel.serials.slice(0, 3).join(", ")}
                            {sel.serials.length > 3 ? ` +${sel.serials.length - 3} lainnya` : ""}
                          </Text>
                          <Pressable
                            onPress={() => {
                              setSelected((prev) => {
                                const next = { ...prev };
                                delete next[pid];
                                return next;
                              });
                            }}
                          >
                            <Text className="text-[11px] text-destructive font-medium">Hapus</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </ScrollView>

        <DialogFooter className="flex-row flex-wrap justify-end gap-2 pt-2 border-t border-border">
          <Button variant="outline" onPress={() => handleDialogOpenChange(false)} disabled={submitting !== null}>
            <Text>Batal</Text>
          </Button>
          {onOpenDocument ? (
            <Button
              variant="outline"
              onPress={handleGenerateFileOnly}
              disabled={submitting !== null || selectedEntries.length === 0}
            >
              <FileDown size={14} color={colors.text} />
              <Text>Generate File</Text>
            </Button>
          ) : null}
          <Button
            onPress={() => void handleSubmit()}
            disabled={submitting !== null || selectedEntries.length === 0}
          >
            <Send size={14} color="#fff" />
            <Text className="text-white font-semibold">
              {submitting === "save" ? "Memproses..." : "Kirim Transfer"}
            </Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Modal Pilih & Scan Serial Number (mendukung ratusan SN + barcode scanner) */}
    <Dialog
      open={Boolean(snModalProductId)}
      onOpenChange={(v) => {
        if (!v) setSnModalProductId(null);
      }}
    >
      <DialogContent className="w-[94vw] max-w-lg max-h-[85vh] p-4 sm:p-5">
        <DialogHeader className="pr-8">
          <DialogTitle>Pilih / Scan Serial Number</DialogTitle>
          <Text className="text-xs text-muted-foreground mt-0.5">
            {snModalProduct?.nama || "Barang"} · Gudang {activeTransferFrom} (
            {snModalProductId ? (selected[snModalProductId]?.serials.length ?? 0) : 0}/{snModalAvailable.length} dipilih)
          </Text>
        </DialogHeader>

        <View className="gap-2.5">
          <View className="flex-row items-center bg-input border border-primary/50 rounded-xl px-3 h-10 gap-2">
            <ScanBarcode size={16} color={colors.primary} />
            <Input
              autoFocus
              value={snSearch}
              onChangeText={(v) => {
                setSnSearch(v);
                setSnScanFeedback("");
              }}
              onSubmitEditing={handleSnScanSubmit}
              returnKeyType="done"
              placeholder="Scan barcode atau ketik SN lalu tekan Enter..."
              className="h-9 flex-1 border-0 bg-transparent px-0 text-xs shadow-none"
            />
            {snSearch ? (
              <Pressable onPress={() => setSnSearch("")}>
                <X size={14} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>

          {snScanFeedback ? (
            <Text
              className={`text-xs font-medium ${
                snScanFeedback.startsWith("✓") ? "text-emerald-600" : "text-amber-600"
              }`}
            >
              {snScanFeedback}
            </Text>
          ) : null}

          <View className="flex-row flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-panel/60 px-2.5 py-2">
            <View className="flex-row items-center gap-1.5">
              <Text className="text-[11px] font-medium text-muted-foreground">Pilih cepat:</Text>
              <Input
                value={snQuickCount}
                onChangeText={(v) => setSnQuickCount(v.replace(/\D/g, ""))}
                onSubmitEditing={handleSelectQuickCount}
                keyboardType="number-pad"
                placeholder="10"
                className="h-7 w-16 px-2 text-center text-xs"
              />
              <Button
                size="sm"
                variant="outline"
                onPress={handleSelectQuickCount}
                disabled={snModalFiltered.length === 0}
                className="h-7 px-2.5"
              >
                <Text className="text-[11px] font-semibold">Pilih</Text>
              </Button>
            </View>
            <View className="flex-row items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                onPress={handleSelectAllFiltered}
                disabled={snModalFiltered.length === 0}
                className="h-7 px-2.5"
              >
                <Text className="text-[11px] font-semibold text-primary">
                  Pilih Semua ({snModalFiltered.length})
                </Text>
              </Button>
              {snModalProductId && (selected[snModalProductId]?.serials.length ?? 0) > 0 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onPress={() => {
                    if (!snModalProductId) return;
                    setSelected((prev) => {
                      const next = { ...prev };
                      delete next[snModalProductId];
                      return next;
                    });
                    setSnScanFeedback("");
                  }}
                  className="h-7 px-2"
                >
                  <Text className="text-[11px] font-semibold text-destructive">Kosongkan</Text>
                </Button>
              ) : null}
            </View>
          </View>

          <View className="flex-row items-center justify-between">
            <Text className="text-[11px] text-muted-foreground">
              Menampilkan {snModalFiltered.length} dari {snModalAvailable.length} SN tersedia
            </Text>
          </View>

          <ScrollView
            style={{ maxHeight: 320 }}
            className="border border-border rounded-xl bg-card"
            nestedScrollEnabled
          >
            {snModalFiltered.length === 0 ? (
              <View className="p-4 items-center">
                <Text className="text-xs text-muted-foreground">SN tidak ditemukan di {activeTransferFrom}.</Text>
              </View>
            ) : (
              snModalFiltered.map((u: any, idx: number) => {
                const snStr = String(u.sn);
                const active = Boolean(
                  snModalProductId && selected[snModalProductId]?.serials.includes(snStr),
                );
                return (
                  <Pressable
                    key={snStr}
                    onPress={() => {
                      if (snModalProductId) toggleSerial(snModalProductId, snStr);
                    }}
                    className={`flex-row items-center justify-between px-3 py-2.5 ${
                      idx > 0 ? "border-t border-border/60" : ""
                    } ${active ? "bg-primary/10" : ""}`}
                  >
                    <View className="flex-row items-center gap-2.5 flex-1">
                      <View
                        className="w-4 h-4 rounded border items-center justify-center"
                        style={{
                          backgroundColor: active ? colors.primary : "transparent",
                          borderColor: active ? colors.primary : colors.textSecondary,
                        }}
                      >
                        {active ? <Check size={11} color="#fff" /> : null}
                      </View>
                      <Text className={`font-mono text-xs ${active ? "font-bold text-primary" : "text-foreground"}`}>
                        {snStr}
                      </Text>
                    </View>
                    <Text className="text-[11px] text-muted-foreground">
                      {active ? "Terpilih" : "Tersedia"}
                    </Text>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </View>

        <DialogFooter className="pt-2 border-t border-border">
          <Button onPress={() => setSnModalProductId(null)}>
            <Text className="text-white font-semibold">
              Selesai ({snModalProductId ? (selected[snModalProductId]?.serials.length ?? 0) : 0} SN)
            </Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
