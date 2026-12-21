import * as React from "react";
import { View, Platform, Pressable, ScrollView } from "react-native";
import { ArrowLeft, Check, Eye, FileDown, FileSpreadsheet } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { FormField } from "@/components/akuntra/basics";
import { SearchableSelect } from "@/components/akuntra/dialogs";
import { PdfWebView } from "@/components/akuntra/pdf-webview";
import { apiBase, getAccess, hydrateTokens } from "@/services/api";
import { downloadAndShareUrl } from "@/lib/native-download";
import { colors } from "@/tokens";
import type { Row } from "@/constants/modules";

interface StockExportPdfDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  warehouses: Row[];
  categories: Row[];
  canSeeValuation: boolean;
  defaultWarehouseId?: string;
  defaultSearch?: string;
  defaultPrinterName?: string;
  defaultCity?: string;
  defaultApproverName?: string;
  defaultApproverTitle?: string;
  toast: (msg: string, type?: "success" | "danger" | "info" | "warning") => void;
}

function ToggleRow({
  label,
  hint,
  checked,
  onToggle,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <Pressable
      onPress={onToggle}
      className={`flex-row items-start gap-3 rounded-xl border p-3 ${
        checked ? "border-primary/40 bg-primary/5" : "border-border bg-card"
      }`}
    >
      <View
        className={`mt-0.5 h-5 w-5 items-center justify-center rounded border ${
          checked ? "border-primary bg-primary" : "border-border bg-background"
        }`}
      >
        {checked ? <Check size={13} color="#ffffff" /> : null}
      </View>
      <View className="flex-1 min-w-0">
        <Text className="text-xs font-semibold text-foreground">{label}</Text>
        {hint ? <Text className="text-[11px] text-muted-foreground mt-0.5">{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

export function StockExportPdfDialog({
  open,
  onOpenChange,
  warehouses,
  categories,
  canSeeValuation,
  defaultWarehouseId = "",
  defaultSearch = "",
  defaultPrinterName = "",
  defaultCity = "Bekasi",
  defaultApproverName = "",
  defaultApproverTitle = "Direktur",
  toast,
}: StockExportPdfDialogProps) {
  const [step, setStep] = React.useState<"filter" | "preview">("filter");
  const [warehouseName, setWarehouseName] = React.useState<string>("Semua Gudang");
  const [categoryName, setCategoryName] = React.useState<string>("Semua Kategori");
  const [itemType, setItemType] = React.useState<"all" | "sn" | "non-sn">("all");
  const [lowStockOnly, setLowStockOnly] = React.useState(false);
  const [includeZeroStock, setIncludeZeroStock] = React.useState(true);
  const [includeSerials, setIncludeSerials] = React.useState(false);
  const [includeValuation, setIncludeValuation] = React.useState(canSeeValuation);
  const [useCurrentSearch, setUseCurrentSearch] = React.useState(false);
  const [printedByName, setPrintedByName] = React.useState<string>(defaultPrinterName);
  const [preparedByName, setPreparedByName] = React.useState<string>(defaultPrinterName);
  const [preparedByTitle, setPreparedByTitle] = React.useState<string>("PIC Gudang / Admin Persediaan");
  const [approvedByName, setApprovedByName] = React.useState<string>(defaultApproverName);
  const [approvedByTitle, setApprovedByTitle] = React.useState<string>(defaultApproverTitle);
  const [signCity, setSignCity] = React.useState<string>(defaultCity);
  const [downloadingFormat, setDownloadingFormat] = React.useState<"pdf" | "xlsx" | null>(null);
  const [previewUrl, setPreviewUrl] = React.useState<string>("");
  const [previewKey, setPreviewKey] = React.useState<number>(0);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const [wasOpen, setWasOpen] = React.useState(false);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setStep("filter");
      setPreviewUrl("");
      setPreviewError(null);
      const defWh = warehouses.find((w) => String(w.id) === defaultWarehouseId);
      setWarehouseName(defWh ? String(defWh.nama ?? defWh.name ?? "Semua Gudang") : "Semua Gudang");
      setIncludeValuation(canSeeValuation);
      setUseCurrentSearch(Boolean(defaultSearch.trim()));
      setPrintedByName(defaultPrinterName);
      setPreparedByName(defaultPrinterName);
      setPreparedByTitle("PIC Gudang / Admin Persediaan");
      setApprovedByName(defaultApproverName);
      setApprovedByTitle(defaultApproverTitle || "Direktur");
      setSignCity(defaultCity || "Bekasi");
    }
  }

  const warehouseOptions = React.useMemo(
    () => [
      "Semua Gudang",
      ...warehouses.map((w) => String(w.nama ?? w.name ?? `Gudang #${w.id}`)),
    ],
    [warehouses],
  );

  const categoryOptions = React.useMemo(
    () => [
      "Semua Kategori",
      ...categories.map((c) => String(c.nama ?? c.name ?? `Kategori #${c.id}`)),
    ],
    [categories],
  );

  function buildQueryParams(): URLSearchParams {
    const params = new URLSearchParams();
    const selectedWh =
      warehouseName !== "Semua Gudang"
        ? warehouses.find((w) => String(w.nama ?? w.name ?? `Gudang #${w.id}`) === warehouseName)
        : undefined;
    const selectedCat =
      categoryName !== "Semua Kategori"
        ? categories.find((c) => String(c.nama ?? c.name ?? `Kategori #${c.id}`) === categoryName)
        : undefined;
    if (selectedWh?.id) params.set("warehouseId", String(selectedWh.id));
    if (selectedCat?.id) params.set("categoryId", String(selectedCat.id));
    if (itemType !== "all") params.set("itemType", itemType);
    if (lowStockOnly) params.set("lowStockOnly", "true");
    params.set("includeZeroStock", includeZeroStock ? "true" : "false");
    if (includeSerials) params.set("includeSerials", "true");
    if (canSeeValuation && includeValuation) params.set("includeValuation", "true");
    if (useCurrentSearch && defaultSearch.trim()) params.set("q", defaultSearch.trim());
    if (printedByName.trim()) params.set("printedByName", printedByName.trim());
    if (preparedByName.trim()) params.set("preparedByName", preparedByName.trim());
    if (preparedByTitle.trim()) params.set("preparedByTitle", preparedByTitle.trim());
    if (approvedByName.trim()) params.set("approvedByName", approvedByName.trim());
    if (approvedByTitle.trim()) params.set("approvedByTitle", approvedByTitle.trim());
    if (signCity.trim()) params.set("signCity", signCity.trim());
    return params;
  }

  async function handleOpenPreview() {
    await hydrateTokens();
    const params = buildQueryParams();
    setPreviewError(null);
    setPreviewUrl(`${apiBase()}/stock/export-pdf?${params.toString()}`);
    setPreviewKey((k) => k + 1);
    setStep("preview");
  }

  async function handleDownload(format: "pdf" | "xlsx") {
    if (downloadingFormat) return;
    setDownloadingFormat(format);
    try {
      await hydrateTokens();
      const token = getAccess();
      const params = buildQueryParams();
      const endpoint = format === "pdf" ? "/stock/export-pdf" : "/stock/export-excel";
      const url = `${apiBase()}${endpoint}?${params.toString()}`;
      const dateStamp = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const fallbackFilename = `laporan-data-gudang-${dateStamp}.${format}`;
      const mime =
        format === "pdf"
          ? "application/pdf"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

      const isNative = Platform.OS !== "web" || typeof window === "undefined" || typeof document === "undefined";
      if (isNative) {
        const shared = await downloadAndShareUrl(
          url,
          fallbackFilename,
          token ? { Authorization: `Bearer ${token}` } : undefined,
          mime,
        );
        if (!shared) throw new Error(`Gagal mengunduh file ${format.toUpperCase()}`);
        toast(`Laporan Data Gudang (.${format}) siap disimpan/dibagikan`);
        return;
      }

      const res = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: "no-store",
      });
      if (!res.ok) {
        let msg = `Gagal membuat ${format.toUpperCase()} (${res.status})`;
        try {
          const j = await res.json();
          if (j?.message) msg = Array.isArray(j.message) ? j.message.join(", ") : String(j.message);
        } catch {}
        throw new Error(msg);
      }

      const dispo = res.headers.get("content-disposition") || "";
      const nameMatch = dispo.match(/filename="?([^"]+)"?/i);
      const filename = nameMatch?.[1] || fallbackFilename;

      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);

      toast(`Laporan Data Gudang berhasil diunduh (.${format})`);
    } catch (err: any) {
      toast(err?.message ?? `Gagal mengekspor ${format.toUpperCase()} data gudang`, "danger");
    } finally {
      setDownloadingFormat(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={
          step === "preview"
            ? "w-[96vw] sm:max-w-5xl max-h-[92vh]"
            : "w-[95vw] sm:max-w-lg max-h-[88vh]"
        }
      >
        <DialogHeader>
          <DialogTitle>
            {step === "preview"
              ? "Preview Laporan Data Gudang"
              : "Export Laporan Data Gudang (PDF / Excel)"}
          </DialogTitle>
          <Text className="text-xs text-muted-foreground mt-1">
            {step === "preview"
              ? "Periksa tampilan laporan di bawah, lalu pilih Download PDF atau Download Excel (.xlsx)."
              : "Hasil laporan dilengkapi kop surat perusahaan, ringkasan per gudang, tabel stok, dan kolom tanda tangan untuk pimpinan."}
          </Text>
        </DialogHeader>

        {step === "filter" ? (
          <>
            <ScrollView className="max-h-[58vh]" contentContainerStyle={{ gap: 12, paddingVertical: 4 }}>
              <FormField label="Gudang">
                <SearchableSelect
                  value={warehouseName}
                  onChange={setWarehouseName}
                  options={warehouseOptions}
                  placeholder="Semua Gudang"
                />
              </FormField>

              <FormField label="Kategori Barang">
                <SearchableSelect
                  value={categoryName}
                  onChange={setCategoryName}
                  options={categoryOptions}
                  placeholder="Semua Kategori"
                />
              </FormField>

              <FormField label="Tipe Barang">
                <View className="flex-row gap-2">
                  {(
                    [
                      { id: "all", label: "Semua Barang" },
                      { id: "sn", label: "Ber-SN" },
                      { id: "non-sn", label: "Non-SN" },
                    ] as const
                  ).map((opt) => {
                    const active = itemType === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => setItemType(opt.id)}
                        className={`flex-1 items-center justify-center rounded-lg border py-2 px-2 ${
                          active ? "border-primary bg-primary/10" : "border-border bg-card"
                        }`}
                      >
                        <Text className={`text-xs font-medium ${active ? "text-primary" : "text-foreground"}`}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </FormField>

              <View className="gap-2 pt-1">
                <Text className="text-xs font-semibold text-foreground">Opsi Isi Laporan</Text>
                <ToggleRow
                  label="Hanya stok menipis / habis"
                  hint="Cocok untuk laporan pengajuan restock ke pimpinan"
                  checked={lowStockOnly}
                  onToggle={() => setLowStockOnly((v) => !v)}
                />
                <ToggleRow
                  label="Sertakan barang dengan saldo 0"
                  hint="Tetap menampilkan produk katalog yang stoknya sedang kosong"
                  checked={includeZeroStock}
                  onToggle={() => setIncludeZeroStock((v) => !v)}
                />
                <ToggleRow
                  label="Sertakan lampiran daftar Serial Number (SN)"
                  hint="Menambah tabel daftar SN aktif di gudang (bisa menambah jumlah halaman jika SN banyak)"
                  checked={includeSerials}
                  onToggle={() => setIncludeSerials((v) => !v)}
                />
                {canSeeValuation ? (
                  <ToggleRow
                    label="Sertakan HPP & Total Nilai Persediaan"
                    hint="Menampilkan estimasi nilai stok gudang berdasarkan HPP rata-rata"
                    checked={includeValuation}
                    onToggle={() => setIncludeValuation((v) => !v)}
                  />
                ) : null}
                {defaultSearch.trim() ? (
                  <ToggleRow
                    label={`Gunakan kata pencarian aktif ("${defaultSearch.trim()}")`}
                    hint="Hanya mengekspor barang yang cocok dengan pencarian di halaman ini"
                    checked={useCurrentSearch}
                    onToggle={() => setUseCurrentSearch((v) => !v)}
                  />
                ) : null}
              </View>

              <View className="gap-2.5 border-t border-border pt-3">
                <Text className="text-xs font-semibold text-foreground">Info Pencetak & Tanda Tangan</Text>
                <View className="flex-row gap-2">
                  <View className="flex-1">
                    <FormField label="Dicetak oleh">
                      <Input
                        value={printedByName}
                        onChangeText={setPrintedByName}
                        placeholder="Nama pencetak"
                        className="h-9 text-xs"
                      />
                    </FormField>
                  </View>
                  <View className="flex-1">
                    <FormField label="Kota">
                      <Input
                        value={signCity}
                        onChangeText={setSignCity}
                        placeholder="Contoh: Bekasi"
                        className="h-9 text-xs"
                      />
                    </FormField>
                  </View>
                </View>

                <View className="flex-row gap-2">
                  <View className="flex-1">
                    <FormField label="Dibuat oleh (Nama)">
                      <Input
                        value={preparedByName}
                        onChangeText={setPreparedByName}
                        placeholder="Nama pembuat laporan"
                        className="h-9 text-xs"
                      />
                    </FormField>
                  </View>
                  <View className="flex-1">
                    <FormField label="Jabatan Pembuat">
                      <Input
                        value={preparedByTitle}
                        onChangeText={setPreparedByTitle}
                        placeholder="PIC Gudang / Admin Persediaan"
                        className="h-9 text-xs"
                      />
                    </FormField>
                  </View>
                </View>

                <View className="flex-row gap-2">
                  <View className="flex-1">
                    <FormField label="Mengetahui (Nama Pimpinan)">
                      <Input
                        value={approvedByName}
                        onChangeText={setApprovedByName}
                        placeholder="Kosongkan untuk garis titik-titik"
                        className="h-9 text-xs"
                      />
                    </FormField>
                  </View>
                  <View className="flex-1">
                    <FormField label="Jabatan Mengetahui">
                      <Input
                        value={approvedByTitle}
                        onChangeText={setApprovedByTitle}
                        placeholder="Direktur / Pimpinan"
                        className="h-9 text-xs"
                      />
                    </FormField>
                  </View>
                </View>
              </View>
            </ScrollView>

            <DialogFooter className="flex-row justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onPress={() => onOpenChange(false)}>
                <Text className="text-xs">Batal</Text>
              </Button>
              <Button size="sm" onPress={() => void handleOpenPreview()}>
                <Eye size={14} color={colors.background} />
                <Text className="text-xs font-semibold">Lihat Preview</Text>
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <View className="border-border overflow-hidden rounded-xl border bg-muted/30 h-[58vh] min-h-[340px]">
              {previewError ? (
                <View className="flex-1 items-center justify-center p-6 gap-2">
                  <Text className="text-sm font-semibold text-destructive">Gagal memuat preview</Text>
                  <Text className="text-xs text-muted-foreground text-center">{previewError}</Text>
                  <Text className="text-xs text-muted-foreground text-center mt-1">
                    Anda tetap bisa mengunduh langsung lewat tombol PDF atau Excel di bawah.
                  </Text>
                </View>
              ) : previewUrl ? (
                <PdfWebView
                  key={previewKey}
                  url={previewUrl}
                  title="Preview Laporan Data Gudang"
                  onError={(msg) => setPreviewError(msg)}
                />
              ) : null}
            </View>

            <DialogFooter className="flex-row flex-wrap items-center justify-between gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onPress={() => setStep("filter")}
                disabled={downloadingFormat !== null}
              >
                <ArrowLeft size={14} color={colors.text} />
                <Text className="text-xs">Ubah Filter</Text>
              </Button>

              <View className="flex-row flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => void handleDownload("xlsx")}
                  disabled={downloadingFormat !== null}
                >
                  <FileSpreadsheet size={14} color={colors.success} />
                  <Text className="text-xs font-semibold">
                    {downloadingFormat === "xlsx" ? "Mengunduh..." : "Download Excel"}
                  </Text>
                </Button>
                <Button
                  size="sm"
                  onPress={() => void handleDownload("pdf")}
                  disabled={downloadingFormat !== null}
                >
                  <FileDown size={14} color={colors.background} />
                  <Text className="text-xs font-semibold">
                    {downloadingFormat === "pdf" ? "Mengunduh..." : "Download PDF"}
                  </Text>
                </Button>
              </View>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
