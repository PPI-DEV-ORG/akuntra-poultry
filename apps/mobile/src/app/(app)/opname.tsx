import * as React from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { AlertTriangle, Check, MapPin, Plus, RefreshCw } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { PageHeader, Panel, FormField, EmptyState } from "@/components/akuntra/basics";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormDialog, SearchableSelect } from "@/components/akuntra/dialogs";
import { useSerialDbCheck } from "@/components/akuntra/serial-checker";
import { Textarea } from "@/components/ui/textarea";
import { useApp } from "@/store/app-store";
import { api } from "@/services/api";
import { findSerialOnServer } from "@/lib/use-product-serials";
import { MODULES, hasUserPermission, type Row } from "@/constants/modules";
import { colors } from "@/tokens";
import { useBreakpoint } from "@/hooks/use-breakpoint";

export default function StockOpnameScreen() {
  const router = useRouter();
  const { data, user, toast, reload, refreshModule } = useApp();
  const { isMobile } = useBreakpoint();

  const isAllowed = hasUserPermission(user, "opname", "M");

  const products: Row[] = React.useMemo(() => data.products ?? [], [data.products]);
  const warehouses: Row[] = React.useMemo(() => data.warehouses ?? [], [data.warehouses]);
  const stockSummary: any[] = React.useMemo(() => data.stockSummary ?? [], [data.stockSummary]);
  const serials: Row[] = React.useMemo(() => data.serials ?? [], [data.serials]);
  const damageReports: Row[] = React.useMemo(() => data["damage-reports"] ?? [], [data]);

  const [reportDamageOpen, setReportDamageOpen] = React.useState(false);
  const [replacementOpen, setReplacementOpen] = React.useState(false);
  const [oldSn, setOldSn] = React.useState("");
  const [newSn, setNewSn] = React.useState("");
  const [replaceReason, setReplaceReason] = React.useState("");
  const [replaceBusy, setReplaceBusy] = React.useState(false);

  const trimmedNewSn = newSn.trim();
  const newSnList = React.useMemo(
    () => (trimmedNewSn ? [trimmedNewSn] : []),
    [trimmedNewSn],
  );
  const { dbMatches: newSnDbMatches, checkingDb: checkingNewSnDb } = useSerialDbCheck(
    newSnList,
    replacementOpen && Boolean(trimmedNewSn),
  );
  const newSnSameAsOld = Boolean(
    trimmedNewSn &&
      oldSn.trim() &&
      trimmedNewSn.toLowerCase() === (oldSn.split(" (")[0] ?? oldSn).trim().toLowerCase(),
  );
  const firstDbMatch = newSnDbMatches[0];
  const newSnDuplicateError = newSnSameAsOld
    ? "SN pengganti tidak boleh sama dengan SN lama."
    : firstDbMatch
      ? `SN "${firstDbMatch.sn}" sudah terdaftar di sistem${firstDbMatch.productName ? ` (${firstDbMatch.productName})` : ""}.`
      : undefined;

  async function handleReplacement() {
    if (!oldSn.trim() || !newSn.trim() || !replaceReason.trim()) {
      toast("SN lama, SN baru pengganti, dan alasan wajib diisi", "danger");
      return;
    }
    if (newSnDuplicateError) {
      toast(newSnDuplicateError, "danger");
      return;
    }
    const cleanOld = (oldSn.split(" (")[0] ?? oldSn).trim();
    let unit = serials.find((s) => String(s.sn).toLowerCase() === cleanOld.toLowerCase());
    if (!unit) {
      unit = (await findSerialOnServer(cleanOld)) ?? undefined;
    }
    if (!unit) {
      toast(`SN lama "${cleanOld}" tidak ditemukan di daftar serial`, "danger");
      return;
    }
    setReplaceBusy(true);
    try {
      await api("POST", `/serials/${unit.id}/replace`, {
        newSn: newSn.trim(),
        reason: replaceReason.trim(),
      });
      toast(`Unit SN ${cleanOld} berhasil diganti dengan SN ${newSn.trim()} & stok gudang diperbarui`);
      setReplacementOpen(false);
      setOldSn("");
      setNewSn("");
      setReplaceReason("");
      if (refreshModule) {
        await Promise.all([
          refreshModule("serials"),
          refreshModule("damage-reports"),
          refreshModule("movements"),
          refreshModule("products"),
        ]);
      }
      await reload();
    } catch (e: any) {
      toast(e?.message ?? "Gagal memproses penggantian unit", "danger");
    } finally {
      setReplaceBusy(false);
    }
  }

  const [selectedWarehouseIdOverride, setSelectedWarehouseId] = React.useState<string | null>(null);
  const selectedWarehouseId = selectedWarehouseIdOverride ?? String(warehouses[0]?.id ?? "");

  const [counts, setCounts] = React.useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("Semua");
  const [brandFilter, setBrandFilter] = React.useState("Semua");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const selectedWarehouse = warehouses.find((w) => String(w.id) === String(selectedWarehouseId));

  const warehouseSelectEntries = React.useMemo(() => {
    return warehouses.map((w) => {
      const wid = String(w.id);
      const rows = stockSummary.filter((s: any) => String(s.warehouseId) === wid && Number(s.saldo ?? 0) > 0);
      const totalUnits = rows.reduce((acc: number, s: any) => acc + Number(s.saldo ?? 0), 0);
      const nama = String(w.nama ?? w.name ?? `Gudang #${wid}`);
      const label = `${nama}  ·  ${rows.length} SKU (${totalUnits.toLocaleString("id-ID")} stok)`;
      return { id: wid, nama, label };
    });
  }, [warehouses, stockSummary]);

  const selectedWarehouseOptionLabel =
    warehouseSelectEntries.find((e) => e.id === String(selectedWarehouseId))?.label ??
    (selectedWarehouse ? String(selectedWarehouse.nama) : "");

  function handleSelectWarehouseByLabel(label: string) {
    const found = warehouseSelectEntries.find((e) => e.label === label || e.nama === label);
    if (!found) return;
    if (found.id !== String(selectedWarehouseId)) {
      setSelectedWarehouseId(found.id);
      setCounts({});
    }
  }

  function otherWarehousesOf(productId: string): { name: string; qty: number }[] {
    const out: { name: string; qty: number }[] = [];
    for (const s of stockSummary) {
      if (String(s.productId) !== productId) continue;
      const wid = String(s.warehouseId);
      if (wid === String(selectedWarehouseId)) continue;
      const qty = Number(s.saldo ?? 0);
      if (qty <= 0) continue;
      const wh = warehouses.find((w) => String(w.id) === wid);
      out.push({ name: String(wh?.nama ?? s.warehouseName ?? `Gudang #${wid}`), qty });
    }
    return out;
  }

  const availableCategories = React.useMemo(() => {
    return ["Semua", ...Array.from(new Set(products.map((p) => p.kategori).filter(Boolean)))];
  }, [products]);

  const availableBrands = React.useMemo(() => {
    return ["Semua", ...Array.from(new Set(products.map((p) => p.merk || p.brand).filter(Boolean)))];
  }, [products]);

  const filteredProducts = React.useMemo(() => {
    return products.filter((p) => {
      const pBrand = String(p.merk || p.brand || "");
      const pCat = String(p.kategori || "");
      const matchCat = categoryFilter === "Semua" || pCat === categoryFilter;
      const matchBrand = brandFilter === "Semua" || pBrand === brandFilter;
      const q = searchQuery.toLowerCase().trim();
      const matchQuery =
        !q ||
        String(p.nama).toLowerCase().includes(q) ||
        String(p.sku).toLowerCase().includes(q) ||
        pBrand.toLowerCase().includes(q);
      return matchCat && matchBrand && matchQuery;
    });
  }, [products, categoryFilter, brandFilter, searchQuery]);

  function systemQtyOf(productId: string): number {
    const row = stockSummary.find(
      (s: any) => String(s.productId) === productId && String(s.warehouseId) === selectedWarehouseId
    );
    return Number(row?.saldo ?? 0);
  }

  function handleCountChange(pid: string, val: string) {
    setCounts((prev) => ({ ...prev, [pid]: val }));
  }

  let itemsMatch = 0;
  let itemsDiff = 0;
  products.forEach((p) => {
    const systemQty = systemQtyOf(String(p.id));
    const physQtyStr = counts[String(p.id)];
    if (physQtyStr !== undefined) {
      const physQty = Number(physQtyStr) || 0;
      if (physQty === systemQty) itemsMatch++;
      else itemsDiff++;
    } else {
      itemsMatch++;
    }
  });

  async function submitOpname() {
    if (!selectedWarehouseId) {
      toast("Pilih gudang terlebih dahulu", "danger");
      return;
    }
    if (!reason.trim()) {
      toast("Alasan selisih wajib diisi", "danger");
      return;
    }
    const details = products
      .map((p) => {
        const pid = String(p.id);
        const physStr = counts[pid];
        if (physStr === undefined) return null;
        return { productId: Number(pid), countedQty: Number(physStr) || 0 };
      })
      .filter(Boolean) as { productId: number; countedQty: number }[];

    if (details.length === 0) {
      toast("Isi minimal satu hasil hitungan fisik", "danger");
      return;
    }

    setBusy(true);
    try {
      const created = await api<{ id: number }>("POST", "/opnames", {
        warehouseId: Number(selectedWarehouseId),
        date: new Date().toISOString().slice(0, 10),
        reason: reason.trim(),
        details,
      });
      if (created?.id) {
        await api("POST", `/opnames/${created.id}/submit`, {
          reason: reason.trim(),
        });
      }
      void Promise.all([refreshModule("opname"), refreshModule("stock")]).catch(() => {});
      toast("Opname diajukan — stok baru berubah setelah disetujui Procurement / Finance", "info");
      router.replace("/stock");
    } catch (e: any) {
      toast(e?.message ?? "Gagal mengajukan opname", "danger");
    } finally {
      setBusy(false);
    }
  }

  if (!isAllowed) {
    return <EmptyState title="Akses Ditolak" text="Akun kamu tidak memiliki akses untuk membuka halaman ini." />;
  }

  return (
    <View className="w-full gap-5">
      <PageHeader
        back
        title="Stok Opname"
        subtitle="Perhitungan fisik stok gudang, laporan barang rusak, pergantian unit SN, dan pengajuan penyesuaian selisih"
        action={
          <>
            <Button size="sm" variant="outline" className="h-8 px-2.5 sm:h-9 sm:px-3" onPress={() => setReportDamageOpen(true)}>
              <Plus size={14} color={colors.text} />
              <Text className="text-xs">{isMobile ? "Lapor Rusak" : "Lapor Barang Rusak / Retur"}</Text>
            </Button>
            <Button size="sm" variant="outline" className="h-8 px-2.5 sm:h-9 sm:px-3" onPress={() => setReplacementOpen(true)}>
              <RefreshCw size={14} color={colors.text} />
              <Text className="text-xs">{isMobile ? "Ganti Unit SN" : "Pergantian Unit (SN Lama → Baru)"}</Text>
            </Button>
          </>
        }
      />

      {/* Pemilih Gudang Aktif — lebar penuh di atas kartu ringkasan */}
      <View className="bg-primary/5 border-primary/30 w-full rounded-2xl border p-3.5 sm:p-4 shadow-sm">
        <View className="flex-col md:flex-row md:items-center gap-3 w-full">
          <View className="flex-row items-center gap-2.5 md:w-64 shrink-0">
            <View className="bg-primary/15 h-9 w-9 items-center justify-center rounded-xl shrink-0">
              <MapPin size={18} color={colors.primary} />
            </View>
            <View className="flex-1 min-w-0">
              <Text className="text-primary text-xs font-bold uppercase tracking-wide">
                Lokasi Gudang Opname
              </Text>
              <Text className="text-muted-foreground text-[11px]">
                Pastikan gudang sesuai sebelum input fisik
              </Text>
            </View>
          </View>
          <View className="flex-1 w-full min-w-0">
            <SearchableSelect
              value={selectedWarehouseOptionLabel}
              onChange={handleSelectWarehouseByLabel}
              options={warehouseSelectEntries.map((e) => e.label)}
              placeholder="Pilih lokasi gudang yang akan di-opname..."
            />
          </View>
        </View>
      </View>

      <View className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <View className="bg-card border-border/80 rounded-2xl border p-4 shadow-sm">
          <Text className="text-muted-foreground text-xs font-medium">Gudang Terpilih</Text>
          <Text className="text-foreground text-lg md:text-xl font-bold mt-1" numberOfLines={1}>
            {selectedWarehouse ? String(selectedWarehouse.nama) : "-"}
          </Text>
          <Text className="text-muted-foreground text-[11px] mt-0.5">Petugas: {user?.name ?? "-"}</Text>
        </View>

        <View className="bg-card border-border/80 rounded-2xl border p-4 shadow-sm">
          <Text className="text-muted-foreground text-xs font-medium">Total Produk</Text>
          <Text className="text-foreground text-lg md:text-xl font-bold mt-1">
            {products.length} <Text className="text-xs font-normal text-muted-foreground">SKU</Text>
          </Text>
          <Text className="text-muted-foreground text-[11px] mt-0.5">Terdaftar di gudang</Text>
        </View>

        <View className="bg-card border-border/80 rounded-2xl border p-4 shadow-sm">
          <Text className="text-muted-foreground text-xs font-medium">Stok Cocok</Text>
          <Text className="text-success text-lg md:text-xl font-bold mt-1">
            {itemsMatch} <Text className="text-xs font-normal text-muted-foreground">SKU</Text>
          </Text>
          <Text className="text-success/80 text-[11px] mt-0.5">Fisik sesuai sistem</Text>
        </View>

        <View className="bg-card border-border/80 rounded-2xl border p-4 shadow-sm">
          <Text className="text-muted-foreground text-xs font-medium">Ada Selisih</Text>
          <Text className="text-danger text-lg md:text-xl font-bold mt-1">
            {itemsDiff} <Text className="text-xs font-normal text-muted-foreground">SKU</Text>
          </Text>
          <Text className="text-danger/80 text-[11px] mt-0.5">Memerlukan penyesuaian</Text>
        </View>
      </View>

      <View className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <View className="lg:col-span-8 w-full gap-4">
          {/* Universal Filter: Kategori, Merk & Pencarian */}
          <Panel title="Filter Target Opname">
            <View className="gap-3">
              <Input
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Cari nama barang, SKU, atau merk..."
              />
              <View className="gap-2.5">
                <View className="flex-row items-start gap-2">
                  <Text className="text-xs font-semibold text-muted-foreground w-16 pt-1.5">Kategori:</Text>
                  <View className="flex-1 flex-row flex-wrap gap-1.5">
                    {availableCategories.map((c) => (
                      <Button
                        key={c}
                        size="sm"
                        variant={categoryFilter === c ? "default" : "outline"}
                        onPress={() => setCategoryFilter(c)}
                        className="h-7 px-2.5 rounded-full"
                      >
                        <Text className="text-xs">{c}</Text>
                      </Button>
                    ))}
                  </View>
                </View>

                {availableBrands.length > 2 && (
                  <View className="flex-row items-start gap-2">
                    <Text className="text-xs font-semibold text-muted-foreground w-16 pt-1.5">Merk:</Text>
                    <View className="flex-1 flex-row flex-wrap gap-1.5">
                      {availableBrands.map((b) => (
                        <Button
                          key={b}
                          size="sm"
                          variant={brandFilter === b ? "default" : "outline"}
                          onPress={() => setBrandFilter(b)}
                          className="h-7 px-2.5 rounded-full"
                        >
                          <Text className="text-xs">{b}</Text>
                        </Button>
                      ))}
                    </View>
                  </View>
                )}
              </View>
            </View>
          </Panel>

          <Panel
            title={`Perhitungan Fisik: ${selectedWarehouse ? String(selectedWarehouse.nama) : "-"}`}
            subtitle={`Menampilkan ${filteredProducts.length} barang. Stok sistem yang ditampilkan adalah saldo di ${selectedWarehouse ? String(selectedWarehouse.nama) : "gudang terpilih"}.`}
          >
            <View className="gap-2">
              {filteredProducts.map((p) => {
                const pid = String(p.id);
                const systemQty = systemQtyOf(pid);
                const otherWhs = otherWarehousesOf(pid);
                const physQtyStr = counts[pid] ?? String(systemQty);
                const physQty = Number(physQtyStr) || 0;
                const diff = physQty - systemQty;
                const satuan = String(p.satuan ?? "");
                const merk = p.merk || p.brand;

                return (
                  <View
                    key={pid}
                    className="border-border/60 flex-col sm:flex-row sm:items-center sm:justify-between border-b py-3 last:border-b-0 hover:bg-panel/40 px-2 rounded-lg transition-colors gap-2"
                  >
                    <View className="flex-1 min-w-0">
                      <View className="flex-row items-center gap-2 min-w-0">
                        <Text className="text-sm font-semibold text-foreground flex-shrink" numberOfLines={1}>
                          {String(p.nama)}
                        </Text>
                        {merk ? (
                          <View className="bg-panel border-border/60 rounded px-1.5 py-0.5 border shrink-0">
                            <Text className="text-[10px] font-medium text-muted-foreground">{merk}</Text>
                          </View>
                        ) : null}
                      </View>
                      <Text className="text-muted-foreground text-xs mt-0.5" numberOfLines={1}>
                        SKU: {String(p.sku)} · {String(p.kategori ?? "-")} · {p.berSN ? "Ber-SN" : "Non-SN"}
                      </Text>
                      <View className="flex-row flex-wrap items-center gap-1.5 mt-1">
                        <View className="bg-panel border-border/70 rounded-md border px-2 py-0.5">
                          <Text className="text-[11px] font-semibold text-foreground">
                            Saldo Sistem: {systemQty} {satuan}
                          </Text>
                        </View>
                        {otherWhs.length > 0 ? (
                          <View className="bg-amber-500/10 border-amber-500/30 rounded-md border px-2 py-0.5">
                            <Text className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              Gudang lain: {otherWhs.map((o) => `${o.name} (${o.qty})`).join(", ")}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>

                    <View className="flex-row items-center justify-between sm:justify-end gap-3 w-full sm:w-auto pt-2 sm:pt-0 border-t sm:border-t-0 border-border/30">
                      <View className="flex-row items-center gap-2">
                        <Text className="text-xs text-muted-foreground sm:hidden">Fisik:</Text>
                        <View className="w-24">
                          <Input
                            value={physQtyStr}
                            onChangeText={(v) => handleCountChange(pid, v.replace(/\D/g, ""))}
                            keyboardType="numeric"
                            className="h-9 sm:h-10 text-center font-bold"
                          />
                        </View>
                      </View>
                      <View className="min-w-[80px] sm:w-24 items-end">
                        {diff === 0 ? (
                          <Text className="text-success text-xs sm:text-sm font-semibold">Cocok (0)</Text>
                        ) : diff < 0 ? (
                          <Text className="text-danger text-xs sm:text-sm font-semibold">{diff} {satuan}</Text>
                        ) : (
                          <Text className="text-info text-xs sm:text-sm font-semibold">+{diff} {satuan}</Text>
                        )}
                      </View>
                    </View>
                  </View>
                );
              })}
              {filteredProducts.length === 0 ? (
                <Text className="text-muted-foreground text-sm py-6 text-center">Tidak ada produk yang cocok dengan filter.</Text>
              ) : null}
            </View>
          </Panel>
        </View>

        <View className="lg:col-span-4 w-full gap-4 lg:sticky lg:top-4">
          <Panel
            title="Laporan Barang Rusak & Pergantian Unit (SN)"
            subtitle="Temuan barang rusak, retur, dan riwayat pergantian SN (SN lama → SN baru)"
          >
            <View className="flex-row flex-wrap gap-2 mb-3">
              <Button size="sm" variant="outline" className="flex-1 min-w-[120px]" onPress={() => setReportDamageOpen(true)}>
                <Plus size={13} color={colors.text} />
                <Text className="text-xs">Lapor Rusak</Text>
              </Button>
              <Button size="sm" className="flex-1 min-w-[120px]" onPress={() => setReplacementOpen(true)}>
                <RefreshCw size={13} color={colors.background} />
                <Text className="text-xs text-primary-foreground">Ganti Unit SN</Text>
              </Button>
            </View>
            {damageReports.length === 0 ? (
              <Text className="text-muted-foreground text-xs py-2">
                Belum ada laporan barang rusak atau retur yang tercatat.
              </Text>
            ) : (
              <View className="gap-2">
                {damageReports.slice(0, 6).map((dr) => {
                  const hasReplacement = dr.snPengganti && dr.snPengganti !== "-";
                  return (
                    <View
                      key={dr.id}
                      className="bg-panel/50 border-border/70 rounded-xl border p-2.5 gap-1.5"
                    >
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="text-xs font-bold text-foreground flex-1" numberOfLines={1}>
                          {dr.produk}
                        </Text>
                        <StatusBadge status={dr.status || "Dilaporkan"} />
                      </View>
                      <View className="flex-row items-center flex-wrap gap-1.5">
                        <StatusBadge status={dr.jenis || "Rusak"} />
                        {dr.sn && dr.sn !== "-" ? (
                          <Text className="text-[11px] font-mono text-danger font-semibold">
                            SN Lama: {dr.sn}
                          </Text>
                        ) : (
                          <Text className="text-[11px] text-muted-foreground">Qty: {dr.qty || 1}</Text>
                        )}
                        {hasReplacement ? (
                          <Text className="text-[11px] font-mono text-emerald-500 font-bold">
                            → SN Baru: {dr.snPengganti}
                          </Text>
                        ) : null}
                      </View>
                      <View className="flex-row items-center justify-between mt-0.5">
                        <Text className="text-[11px] text-muted-foreground flex-1 mr-2" numberOfLines={1}>
                          {dr.keterangan || "-"}
                        </Text>
                        {!hasReplacement && dr.sn && dr.sn !== "-" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2"
                            onPress={() => {
                              setOldSn(String(dr.sn));
                              setReplaceReason(`Penggantian saat opname untuk ${dr.produk} (SN: ${dr.sn})`);
                              setReplacementOpen(true);
                            }}
                          >
                            <Text className="text-[10px] font-semibold">Terima Ganti SN</Text>
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2"
                            onPress={() => router.push(`/damage-reports/${dr.id}` as any)}
                          >
                            <Text className="text-[10px] text-primary">Detail</Text>
                          </Button>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </Panel>

          <Panel title="Alasan Selisih & Catatan Opname">
            <FormField
              label="Penjelasan Selisih Fisik"
              required
              hint="Wajib menyertakan alasan untuk persetujuan Procurement / Finance"
            >
              <Textarea
                value={reason}
                onChangeText={setReason}
                placeholder="Jelaskan temuan penyebab perbedaan stok fisik dengan sistem"
                numberOfLines={4}
              />
            </FormField>
          </Panel>

          <View className="bg-warning/15 border border-warning/30 flex-row items-start gap-3 rounded-xl p-4">
            <AlertTriangle size={20} color={colors.warning} className="shrink-0 mt-0.5" />
            <Text className="text-warning text-xs leading-relaxed flex-1">
              Penyesuaian stok opname wajib disetujui oleh Procurement atau Finance sebelum saldo sistem dimutasi.
            </Text>
          </View>

          <Button size="lg" onPress={submitOpname} loading={busy} className="w-full">
            <Check size={18} color={colors.background} />
            <Text>{busy ? "Mengajukan..." : "Ajukan Penyesuaian Opname"}</Text>
          </Button>
        </View>
      </View>

      <FormDialog
        def={MODULES["damage-reports"]}
        open={reportDamageOpen}
        onOpenChange={setReportDamageOpen}
      />

      <Dialog open={replacementOpen} onOpenChange={setReplacementOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Pergantian Barang / Unit Ber-SN (SN Lama → SN Baru)</DialogTitle>
          </DialogHeader>
          <View className="gap-4 py-2">
            <Text className="text-muted-foreground text-xs leading-relaxed">
              Gunakan form ini saat menerima barang pengganti (contoh: kamera SN 299292 yang rusak/retur diganti dengan kamera baru SN 94949). Sistem otomatis mengubah SN lama menjadi DIGANTI, mendaftarkan SN baru sebagai DI GUDANG, dan menambah kembali stok tersedia (+1).
            </Text>
            <FormField label="Pilih / Ketik Serial Number Lama (Rusak / Retur)" required>
              <View className="gap-1.5">
                <SearchableSelect
                  value={oldSn}
                  onChange={(v) => {
                    const clean = (v.split(" (")[0] ?? v).trim();
                    setOldSn(clean);
                  }}
                  options={serials
                    .filter((s) => s.rawStatus !== "DIGANTI" && s.status !== "Diganti")
                    .map((s) => `${s.sn} (${s.produk} · ${s.status || "Di gudang"})`)}
                  placeholder="Pilih SN yang rusak / diretur..."
                />
                <Input
                  value={oldSn}
                  onChangeText={setOldSn}
                  placeholder="Atau ketik / scan SN lama (contoh: 299292)"
                />
              </View>
            </FormField>
            <FormField
              label="Serial Number Baru (Unit Pengganti)"
              required
              error={newSnDuplicateError}
              hint={checkingNewSnDb ? "Mengecek ketersediaan SN di sistem..." : undefined}
            >
              <Input
                value={newSn}
                onChangeText={setNewSn}
                placeholder="Ketik / scan SN baru pengganti (contoh: 94949)"
              />
            </FormField>
            <FormField label="Alasan / Catatan Pergantian" required>
              <Textarea
                value={replaceReason}
                onChangeText={setReplaceReason}
                placeholder="Contoh: Unit pengganti klaim retur pemasok untuk kamera rusak"
              />
            </FormField>
          </View>
          <DialogFooter>
            <Button variant="outline" onPress={() => setReplacementOpen(false)} disabled={replaceBusy}>
              <Text>Batal</Text>
            </Button>
            <Button onPress={handleReplacement} disabled={replaceBusy || Boolean(newSnDuplicateError)}>
              <Text>{replaceBusy ? "Memproses..." : "Simpan Pergantian & Tambah Stok"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}
