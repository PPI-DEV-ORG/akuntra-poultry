import * as React from "react";
import { View, Pressable, ScrollView, TextInput } from "react-native";
import {
  Package,
  Wrench,
  Check,
  Tag,
  ScanLine,
  X,
} from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { FormField } from "@/components/akuntra/basics";
import { SearchableSelect, ProductSelect } from "@/components/akuntra/dialogs";
import { useApp } from "@/store/app-store";
import { useProductSerials } from "@/lib/use-product-serials";
import { colors } from "@/tokens";
import {
  rupiah,
  formatThousands,
  formatDecimalId,
  parseDecimalId,
  unitPriceFromSubtotal,
} from "@/lib/format";
import {
  PPH_MODE_OPTIONS,
  pphModeToTipe,
  pphRateFor,
  type PphMode,
} from "@/modules/quotation/lib";
import { cn } from "@/lib/utils";
import type { Row } from "@/constants/modules";

interface ItemEditorDialogItem {
  id?: number | string | null;
  productId?: number | string | null;
  warehouseId?: number | string | null;
  warehouseName?: string;
  item?: string;
  name?: string;
  productName?: string;
  customName?: string;
  qty?: number | string;
  satuan?: string;
  unit?: string;
  customUnit?: string;
  harga?: number | string;
  price?: number | string;
  pphMode?: PphMode;
  sn?: string;
  serialNumbers?: string[];
  notes?: string;
  keterangan?: string;
  note?: string;
  itemType?: "BARANG" | "JASA";
  isNonInventory?: boolean;
  [key: string]: unknown;
}

interface ProductLike {
  id?: number | string | null;
  productId?: number | string | null;
  sku?: string;
  nama?: string;
  name?: string;
  satuan?: string;
  unit?: string;
  hargaBeli?: number | string;
  purchasePrice?: number | string;
  harga?: number | string;
  hargaJual?: number | string;
  price?: number | string;
  berSN?: boolean;
  hasSerial?: boolean;
  [key: string]: unknown;
}

interface SerialEntry {
  id?: number | string | null;
  productId?: number | string | null;
  produk?: string;
  sn?: string;
  rawStatus?: string;
  status?: string;
  [key: string]: unknown;
}

export interface ItemEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item?: ItemEditorDialogItem | null;
  initialItem?: ItemEditorDialogItem | null;
  itemIndex?: number | null;
  onSave: (savedItem: ItemEditorDialogItem, index?: number | null) => void | Promise<void>;
  title?: string;
  isBuyPrice?: boolean; // true for PO, false for SO / Penawaran / Invoice
  existingItems?: ItemEditorDialogItem[];
  /** Tampilkan input diskon per item (Rp / %). Dipakai di penawaran. */
  allowDiscount?: boolean;
}

const COMMON_UNITS = ["Unit", "Pcs", "Meter", "Roll", "Box", "Pack", "Set", "Batang", "Lembar", "Kg", "Liter", "Paket", "Titik", "Lot"];

export function ItemEditorDialog(props: ItemEditorDialogProps) {
  const { open, onOpenChange, item: rawItem, initialItem, itemIndex } = props;
  const item = rawItem ?? initialItem;
  const key = open ? `${itemIndex ?? "new"}-${item?.productId ?? item?.id ?? item?.name ?? "item"}` : "closed";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <ItemEditorInner key={key} {...props} /> : null}
    </Dialog>
  );
}

function ItemEditorInner({
  onOpenChange,
  item: rawItem,
  initialItem,
  itemIndex,
  onSave,
  title,
  isBuyPrice = false,
  existingItems = [],
  allowDiscount = true,
}: ItemEditorDialogProps) {
  const item = rawItem ?? initialItem;
  const { data, toast, isPackageEnabled } = useApp();
  const hasSupplyChain = isPackageEnabled("supply_chain");

  const isJasaInitial = item ? (item.itemType === "JASA" || item.isNonInventory || /^\[JASA\]/i.test(item.item || item.name || "")) : false;
  const rawPriceInitial = item ? (item.harga ?? item.price ?? 0) : 0;
  const snStrInitial = item
    ? (Array.isArray(item.serialNumbers) && item.serialNumbers.length > 0
        ? item.serialNumbers.join(", ")
        : (item.sn || ""))
    : "";

  const [mode, setMode] = React.useState<"master" | "custom">(() =>
    !hasSupplyChain ? "custom" : item?.productId ? "master" : item ? "custom" : "master",
  );
  const effectiveMode = hasSupplyChain ? mode : "custom";
  const [nonInvType, setNonInvType] = React.useState<"BARANG" | "JASA">(() => (isJasaInitial ? "JASA" : "BARANG"));
  const [selectedProductId, setSelectedProductId] = React.useState<string>(() => (item?.productId ? String(item.productId) : ""));
  const [selectedWarehouseId, setSelectedWarehouseId] = React.useState<string>(() =>
    item?.warehouseId ? String(item.warehouseId) : "",
  );
  const [name, setName] = React.useState(() => (item?.item || item?.name || item?.productName || item?.customName || ""));
  const [qty, setQty] = React.useState(() => (item?.qty != null ? String(item.qty) : "1"));
  const [unit, setUnit] = React.useState(() => (item?.satuan || item?.unit || item?.customUnit || "Unit"));
  const [price, setPrice] = React.useState(() => (Number(rawPriceInitial) > 0 ? formatDecimalId(Number(rawPriceInitial)) : ""));
  const [pphMode, setPphMode] = React.useState<PphMode>(() => ((item?.pphMode as PphMode) || "none"));
  const [sn, setSn] = React.useState(() => snStrInitial);
  const [notes, setNotes] = React.useState(() => (item?.notes || item?.keterangan || item?.note || ""));
  const [saving, setSaving] = React.useState(false);
  // Diskon per item: persen atau nominal Rp (untuk seluruh qty baris ini)
  const [discType, setDiscType] = React.useState<"percent" | "nominal">(() =>
    Number(item?.diskonPct) > 0 || !(Number(item?.diskon) > 0) ? "percent" : "nominal"
  );
  const [discInput, setDiscInput] = React.useState<string>(() => {
    if (Number(item?.diskonPct) > 0) return String(item?.diskonPct);
    if (Number(item?.diskon) > 0) return formatThousands(Number(item?.diskon));
    return "";
  });

  // Selected product object from master store
  const selectedProductObj = React.useMemo(() => {
    if (!selectedProductId) return null;
    return (data.products ?? []).find(
      (p: any) => String(p.id) === String(selectedProductId)
    );
  }, [data.products, selectedProductId]);

  const [snQuery, setSnQuery] = React.useState("");
  const [snVisibleLimit, setSnVisibleLimit] = React.useState(50);
  const [snScanInput, setSnScanInput] = React.useState("");
  const [snScanFeedback, setSnScanFeedback] = React.useState<{
    type: "success" | "warning" | "info";
    message: string;
  } | null>(null);
  const snScanRef = React.useRef<any>(null);

  const isSelectedProductSerial = Boolean(selectedProductObj && (selectedProductObj.berSN || selectedProductObj.hasSerial));
  const { serials: remoteProductSerials } = useProductSerials({
    productId: selectedProductObj?.id,
    status: "DI_GUDANG",
    enabled: isSelectedProductSerial,
  });

  // Available serial numbers for selected product (prioritaskan hasil server agar tidak terpotong batas 1.000 cache)
  const availableSerials = React.useMemo(() => {
    if (!selectedProductObj || !isSelectedProductSerial) return [];
    if (remoteProductSerials !== null) return remoteProductSerials;

    return (data.serials ?? []).filter(
      (s: any) =>
        (String(s.productId) === String(selectedProductObj.id) ||
          s.produk === selectedProductObj.nama ||
          s.produk === selectedProductObj.name) &&
        (s.rawStatus === "DI_GUDANG" || s.status === "Di gudang" || s.status === "Tersedia")
    );
  }, [data.serials, selectedProductObj, isSelectedProductSerial, remoteProductSerials]);

  const selectedSnList = React.useMemo(
    () =>
      sn
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    [sn],
  );

  const pickedSnSet = React.useMemo(
    () => new Set(selectedSnList.map((x) => x.toLowerCase())),
    [selectedSnList],
  );

  const addScannedSns = React.useCallback(
    (rawText: string) => {
      const tokens = rawText
        .split(/[\n,;]+/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (tokens.length === 0) return;

      const existingLower = new Set(selectedSnList.map((x) => x.toLowerCase()));
      const availByLower = new Map<string, string>();
      for (const s of availableSerials) {
        const val = String(s.sn || "").trim();
        if (val) availByLower.set(val.toLowerCase(), val);
      }

      const added: string[] = [];
      const duplicates: string[] = [];
      let manualCount = 0;

      for (const token of tokens) {
        const lower = token.toLowerCase();
        if (existingLower.has(lower)) {
          duplicates.push(token);
          continue;
        }
        existingLower.add(lower);
        const canonical = availByLower.get(lower);
        if (canonical) {
          added.push(canonical);
        } else {
          added.push(token);
          manualCount++;
        }
      }

      if (added.length > 0) {
        setSn([...selectedSnList, ...added].join(", "));
      }
      setSnScanInput("");

      if (added.length > 0 && duplicates.length > 0) {
        setSnScanFeedback({
          type: "warning",
          message: `${added.length} SN ditambahkan, ${duplicates.length} duplikat dilewati (${duplicates[0]}).`,
        });
      } else if (added.length === 0 && duplicates.length > 0) {
        setSnScanFeedback({
          type: "warning",
          message: `Duplikat: ${duplicates[0]} sudah ada di daftar terpilih.`,
        });
      } else if (added.length > 0 && manualCount > 0 && availableSerials.length > 0) {
        setSnScanFeedback({
          type: "info",
          message: `${added.length} SN ditambahkan (${manualCount} input manual di luar daftar gudang).`,
        });
      } else if (added.length > 0) {
        setSnScanFeedback({
          type: "success",
          message: added.length === 1 ? `SN ${added[0]} ditambahkan.` : `${added.length} SN berhasil ditambahkan.`,
        });
      }
      setTimeout(() => snScanRef.current?.focus(), 30);
    },
    [selectedSnList, availableSerials],
  );

  const removeSn = React.useCallback(
    (targetSn: string) => {
      const next = selectedSnList.filter((x) => x.toLowerCase() !== targetSn.toLowerCase());
      setSn(next.join(", "));
    },
    [selectedSnList],
  );

  const warehouseStockOptions = React.useMemo(() => {
    const whs = (data.warehouses ?? []) as any[];
    const sumMap = new Map<string, number>();
    if (selectedProductObj) {
      for (const s of (data.stockSummary ?? []) as any[]) {
        if (String(s.productId) === String(selectedProductObj.id)) {
          sumMap.set(String(s.warehouseId), Number(s.saldo ?? s.qty ?? 0));
        }
      }
    }
    return whs.map((w) => ({
      id: String(w.id),
      name: String(w.nama || w.name || `Gudang #${w.id}`),
      qty: sumMap.get(String(w.id)) ?? 0,
    }));
  }, [data.warehouses, data.stockSummary, selectedProductObj]);

  const selectedWarehouseObj = React.useMemo(
    () => warehouseStockOptions.find((w) => w.id === selectedWarehouseId) ?? null,
    [warehouseStockOptions, selectedWarehouseId],
  );

  // Available serials for the selected product (filter per gudang bila gudang asal dipilih)
  const filteredAvailableSerials = React.useMemo(() => {
    let base = availableSerials;
    if (selectedWarehouseObj) {
      const targetName = selectedWarehouseObj.name.toLowerCase();
      base = base.filter(
        (s: any) =>
          (s.warehouseId != null && String(s.warehouseId) === selectedWarehouseObj.id) ||
          String(s.gudang || "").toLowerCase() === targetName,
      );
    }
    const q = snQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (s: any) =>
        String(s.sn || "").toLowerCase().includes(q) ||
        String(s.gudang || "").toLowerCase().includes(q),
    );
  }, [availableSerials, snQuery, selectedWarehouseObj]);

  // Stock summary calculation — utamakan stockSummary (selaras halaman Gudang) agar tidak terpotong limit serials
  const productStock = React.useMemo(() => {
    if (!selectedProductObj) return null;
    const sum = (data.stockSummary ?? [])
      .filter((s: any) => String(s.productId) === String(selectedProductObj.id))
      .reduce((acc: number, cur: any) => acc + Number(cur.saldo ?? cur.qty ?? cur.stok ?? 0), 0);
    if (sum > 0) return sum;
    if (selectedProductObj.berSN || selectedProductObj.hasSerial) {
      return availableSerials.length;
    }
    return 0;
  }, [selectedProductObj, availableSerials, data.stockSummary]);

  // When a master product is picked
  function handleSelectProduct(prod: Row | null) {
    if (!prod) {
      setSelectedProductId("");
      setSelectedWarehouseId("");
      return;
    }
    setSelectedProductId(String(prod.id));
    setSelectedWarehouseId("");
    setName(prod.nama || prod.name || "");
    if (prod.satuan || prod.unit) {
      setUnit(prod.satuan || prod.unit);
    }
    const refPrice = isBuyPrice
      ? (prod.hargaBeli ?? prod.purchasePrice ?? prod.harga ?? 0)
      : (prod.hargaJual ?? prod.price ?? prod.harga ?? 0);
    if (Number(refPrice) > 0) {
      setPrice(formatDecimalId(Number(refPrice)));
    }
  }

  // Financial preview calculation (harga satuan presisi 4 desimal, total baris Rupiah utuh)
  const parsedQty = Math.max(0.001, parseFloat(qty.replace(/,/g, ".")) || 1);
  const selectedMasterProduct = React.useMemo(
    () =>
      (data.products || []).find(
        (p) => String(p.id ?? p.productId) === String(selectedProductId),
      ),
    [data.products, selectedProductId],
  );
  const weightPerUnit = Number(selectedMasterProduct?.weightPerUnitKg ?? 0);
  const parsedPrice = parseDecimalId(price);
  const grossLine = Math.round(parsedQty * parsedPrice);
  const discPct = allowDiscount && discType === "percent" ? Math.min(100, Math.max(0, parseFloat(discInput.replace(",", ".")) || 0)) : 0;
  const discAmount = !allowDiscount
    ? 0
    : discType === "percent"
    ? Math.round((grossLine * discPct) / 100)
    : Math.min(grossLine, Number(String(discInput).replace(/\D/g, "")) || 0);
  const subtotal = Math.max(0, grossLine - discAmount);
  const itemPphAmount = Math.round(subtotal * pphRateFor(pphMode));
  // Penjualan: PPh dipotong customer saat bayar -> tidak mengurangi nilai item. Pembelian: kita yang memotong.
  const totalNet = isBuyPrice ? Math.max(0, subtotal - itemPphAmount) : subtotal;

  // Submit save
  async function handleSave() {
    if (!name.trim()) {
      toast("Nama barang / jasa wajib diisi!", "danger");
      return;
    }
    if (parsedQty <= 0) {
      toast("Jumlah (Qty) harus lebih dari 0!", "danger");
      return;
    }

    // Check duplicate SN in existingItems if SN filled
    const cleanSn = sn.trim();
    if (cleanSn) {
      const isDuplicate = existingItems.some((it, i) => {
        if (itemIndex !== undefined && itemIndex !== null && i === itemIndex) return false;
        const existSn = it.sn || (Array.isArray(it.serialNumbers) ? it.serialNumbers.join(", ") : "");
        return existSn && existSn.trim().toUpperCase() === cleanSn.toUpperCase();
      });
      if (isDuplicate) {
        toast(`Serial number (${cleanSn}) sudah ada di daftar item lain!`, "danger");
        return;
      }
    }

    const isJasa = nonInvType === "JASA" || pphMode !== "none" || /^\[JASA\]/i.test(name.trim());
    const finalName = name.trim();

    const resultItem = {
      ...(item ? item : {}),
      id: item?.id ? String(item.id) : undefined,
      item: finalName,
      name: finalName,
      productName: finalName,
      productId: selectedProductId ? Number(selectedProductId) : (item?.productId || undefined),
      warehouseId: selectedWarehouseObj ? Number(selectedWarehouseObj.id) : undefined,
      warehouseName: selectedWarehouseObj ? selectedWarehouseObj.name : undefined,
      qty: parsedQty,
      satuan: unit.trim() || (isJasa ? "paket" : "Unit"),
      unit: unit.trim() || (isJasa ? "paket" : "Unit"),
      harga: parsedPrice,
      price: parsedPrice,
      subtotal,
      total: subtotal,
      ...(allowDiscount
        ? { diskon: discAmount > 0 ? discAmount : undefined, diskonPct: discPct > 0 ? discPct : undefined }
        : {}),
      sn: cleanSn || undefined,
      serialNumbers: cleanSn ? cleanSn.split(",").map((s: string) => s.trim()).filter(Boolean) : undefined,
      itemType: isJasa ? ("JASA" as const) : ("BARANG" as const),
      isNonInventory: isJasa,
      pphMode,
      tipePph: pphModeToTipe(pphMode),
      pph: itemPphAmount,
      notes: notes.trim() || undefined,
      note: notes.trim() || undefined,
      keterangan: notes.trim() || undefined,
    };

    setSaving(true);
    try {
      await onSave(resultItem, itemIndex);
      onOpenChange(false);
    } catch (e: any) {
      toast(e?.message || "Gagal menyimpan item", "danger");
    } finally {
      setSaving(false);
    }
  }

  const isEditing = itemIndex !== undefined && itemIndex !== null && itemIndex >= 0;
  const dialogHeading = title || (isEditing ? "Edit Rincian Barang / Jasa" : "Tambah Barang / Jasa");

  return (
    <DialogContent scrollable className="sm:max-w-2xl md:max-w-3xl w-[94vw] sm:w-full max-h-[92vh] overflow-y-auto p-4 sm:p-6">
      <DialogHeader>
        <DialogTitle>{dialogHeading}</DialogTitle>
      </DialogHeader>

        <View className="gap-3.5 py-1">
          {/* Tab Pilihan: Master Stok vs Item Manual (hanya tampil jika paket supply_chain aktif) */}
          {hasSupplyChain ? (
            <View className="flex-row items-center gap-1.5 p-1 bg-muted/50 rounded-xl border border-border/60">
              <Button
                size="sm"
                variant={effectiveMode === "master" ? "default" : "ghost"}
                onPress={() => setMode("master")}
                className="flex-1 h-8 rounded-lg flex-row items-center justify-center gap-1.5"
              >
                <Package size={13} color={effectiveMode === "master" ? "#fff" : colors.muted} />
                <Text className="text-xs font-semibold">Master Stok Gudang</Text>
              </Button>
              <Button
                size="sm"
                variant={effectiveMode === "custom" ? "default" : "ghost"}
                onPress={() => setMode("custom")}
                className="flex-1 h-8 rounded-lg flex-row items-center justify-center gap-1.5"
              >
                <Wrench size={13} color={effectiveMode === "custom" ? "#fff" : colors.muted} />
                <Text className="text-xs font-semibold">Item Manual / Jasa</Text>
              </Button>
            </View>
          ) : null}

          {/* MODE 1: MASTER STOK */}
          {effectiveMode === "master" ? (
            <View className="gap-2.5">
              <FormField
                label="Pilih Produk dari Master Stok"
                hint="Katalog produk, kategori, dan ketersediaan stok riil gudang"
              >
                <ProductSelect
                  productId={selectedProductId}
                  onChange={handleSelectProduct}
                  placeholder="Ketik untuk mencari produk master..."
                  filterNonService={false}
                />
              </FormField>

              {/* Product Info Chip */}
              {selectedProductObj ? (
                <View className="bg-primary/5 border border-primary/20 rounded-xl p-3 gap-1.5">
                  <View className="flex-row items-center justify-between">
                    <View className="flex-row items-center gap-1.5">
                      <Tag size={13} color={colors.primary} />
                      <Text className="text-xs font-bold text-primary">
                        {selectedProductObj.sku ? `SKU: ${selectedProductObj.sku}` : "Produk Master"}
                      </Text>
                    </View>
                    {productStock !== null && (
                      <View className="flex-row items-center gap-1">
                        <Text className="text-[11px] text-muted-foreground">Stok:</Text>
                        <Text
                          className={cn(
                            "text-xs font-bold",
                            productStock > 0 ? "text-emerald-600" : "text-danger"
                          )}
                        >
                          {productStock} {selectedProductObj.satuan || selectedProductObj.unit || "Unit"}
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text className="text-xs font-medium text-foreground">
                    {selectedProductObj.nama || selectedProductObj.name}
                  </Text>
                  {warehouseStockOptions.some((w) => w.qty > 0) ? (
                    <Text className="text-[11px] text-muted-foreground">
                      Sebaran gudang:{" "}
                      {warehouseStockOptions
                        .filter((w) => w.qty > 0)
                        .map((w) => `${w.name}: ${w.qty}`)
                        .join(" · ")}
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {/* Pilihan Gudang Asal (untuk SO / Penawaran / Invoice) */}
              {!isBuyPrice &&
              selectedProductObj &&
              selectedProductObj.type !== "JASA" &&
              selectedProductObj.jenisItem !== "Jasa" &&
              warehouseStockOptions.length > 0 ? (
                <FormField
                  label="Gudang Asal (Opsional)"
                  hint={
                    selectedProductObj.berSN || selectedProductObj.hasSerial
                      ? "Memfilter daftar SN yang tersedia di gudang tersebut"
                      : "Stok Non-SN akan dipotong dari gudang ini saat Surat Jalan dikirim"
                  }
                >
                  <SearchableSelect
                    value={
                      selectedWarehouseObj
                        ? `${selectedWarehouseObj.name} (${selectedWarehouseObj.qty} ${selectedProductObj.satuan || unit || "unit"})`
                        : "Semua / Otomatis"
                    }
                    options={[
                      "Semua / Otomatis",
                      ...warehouseStockOptions.map(
                        (w) =>
                          `${w.name} (${w.qty} ${selectedProductObj.satuan || unit || "unit"})`,
                      ),
                    ]}
                    onChange={(val) => {
                      if (val === "Semua / Otomatis") {
                        setSelectedWarehouseId("");
                        return;
                      }
                      const found = warehouseStockOptions.find(
                        (w) =>
                          `${w.name} (${w.qty} ${selectedProductObj.satuan || unit || "unit"})` ===
                          val,
                      );
                      setSelectedWarehouseId(found ? found.id : "");
                    }}
                  />
                  {selectedWarehouseObj &&
                  !(selectedProductObj.berSN || selectedProductObj.hasSerial) &&
                  parsedQty > selectedWarehouseObj.qty ? (
                    <View className="mt-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2">
                      <Text className="text-[11px] text-amber-700 dark:text-amber-400">
                        Stok di {selectedWarehouseObj.name} hanya {selectedWarehouseObj.qty}{" "}
                        {selectedProductObj.satuan || unit || "unit"} (kurang{" "}
                        {Math.max(0, parsedQty - selectedWarehouseObj.qty)}). Anda tetap bisa
                        menyimpan dokumen ini, namun saat kirim Surat Jalan perlu transfer stok
                        atau bagi menjadi 2 baris gudang.
                      </Text>
                    </View>
                  ) : null}
                </FormField>
              ) : null}
            </View>
          ) : (
            /* MODE 2: MANUAL / JASA */
            <View className="gap-2.5">
              <View className="gap-1.5">
                <Text className="text-xs font-medium text-muted-foreground">Kategori Item Manual:</Text>
                <View className="flex-row gap-2">
                  <Button
                    size="sm"
                    variant={nonInvType === "BARANG" ? "default" : "outline"}
                    onPress={() => {
                      setNonInvType("BARANG");
                      setUnit("Unit");
                    }}
                    className="flex-1 h-8 px-2.5"
                  >
                    <Text className="text-xs">Barang Non-Stok / Ritel</Text>
                  </Button>
                  <Button
                    size="sm"
                    variant={nonInvType === "JASA" ? "default" : "outline"}
                    onPress={() => {
                      setNonInvType("JASA");
                      setUnit("paket");
                      setPphMode("pph23");
                    }}
                    className="flex-1 h-8 px-2.5"
                  >
                    <Text className="text-xs">Jasa / Instalasi / Subkon</Text>
                  </Button>
                </View>
              </View>
            </View>
          )}

          {/* Nama Barang / Jasa */}
          <FormField label="Nama Barang / Jasa" required>
            <Input
              value={name}
              onChangeText={setName}
              placeholder="Contoh: Kamera Thermal Uniview / Jasa Instalasi CCTV"
            />
          </FormField>

          {/* Qty & Satuan */}
          <View className="flex-row gap-3">
            <View className="w-32">
              <FormField label="Jumlah (Qty)" required>
                <Input
                  value={qty}
                  onChangeText={setQty}
                  keyboardType="numeric"
                  placeholder="1"
                />
              </FormField>
            </View>
            <View className="flex-1">
              <FormField label="Satuan" required>
                <Input
                  value={unit}
                  onChangeText={setUnit}
                  placeholder="Unit, Pcs, Paket..."
                />
              </FormField>
            </View>
          </View>

          {/* Info Estimasi Berat / Isi Total untuk barang ber-konversi (Pakan, OVK, Telur) */}
          {effectiveMode === "master" && weightPerUnit > 0 ? (
            <View className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
              <Text className="text-xs text-foreground">
                Isi per {unit || "satuan"}: <Text className="font-bold">{weightPerUnit} Kg/Ltr</Text> • Total estimasi:{" "}
                <Text className="font-bold text-primary">
                  {(parsedQty * weightPerUnit).toLocaleString("id-ID", { maximumFractionDigits: 2 })} Kg/Ltr
                </Text>
              </Text>
            </View>
          ) : null}

          {/* Unit suggestion pills */}
          <View className="flex-row flex-wrap items-center gap-1.5 -mt-1.5">
            <Text className="text-[11px] text-muted-foreground mr-1">Pilihan:</Text>
            {COMMON_UNITS.map((u) => (
              <Pressable
                key={u}
                onPress={() => setUnit(u)}
                className={cn(
                  "px-2 py-0.5 rounded-md border text-[11px]",
                  unit.toLowerCase() === u.toLowerCase()
                    ? "bg-primary/15 border-primary text-primary font-semibold"
                    : "bg-panel border-border/80 text-muted-foreground hover:bg-muted"
                )}
              >
                <Text
                  className={cn(
                    "text-[11px]",
                    unit.toLowerCase() === u.toLowerCase()
                      ? "text-primary font-bold"
                      : "text-muted-foreground"
                  )}
                >
                  {u}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* Harga Satuan (presisi 4 desimal) <-> Subtotal Baris (Rupiah utuh) */}
          <View className="flex-row flex-wrap gap-2.5">
            <View className="flex-1 min-w-[160px]">
              <FormField
                label={isBuyPrice ? "Harga Satuan Beli (Rp)" : "Harga Satuan Jual (Rp)"}
                hint="Boleh desimal koma, mis. 121.564,6667"
                required
              >
                <Input
                  value={price}
                  onChangeText={(v) => setPrice(formatDecimalId(v))}
                  keyboardType="decimal-pad"
                  placeholder="0"
                />
              </FormField>
            </View>
            <View className="flex-1 min-w-[160px]">
              <FormField
                label="Subtotal Baris (Rp utuh)"
                hint="Atau ketik total di sini — harga satuan otomatis dihitung"
              >
                <Input
                  value={grossLine > 0 ? formatThousands(grossLine) : ""}
                  onChangeText={(v) => {
                    const sub = Number(v.replace(/\D/g, "")) || 0;
                    setPrice(sub > 0 ? formatDecimalId(unitPriceFromSubtotal(sub, parsedQty)) : "");
                  }}
                  keyboardType="numeric"
                  placeholder="Mis. 364.694"
                />
              </FormField>
            </View>
          </View>

          {name.trim() && parsedPrice <= 0 ? (
            <View className="flex-row items-center gap-2 px-3 py-2 rounded-lg border bg-danger/10 border-danger/30">
              <Text className="text-xs font-medium text-danger flex-1">
                Harga barang masih Rp 0 (kemungkinan barang baru dari Gudang / belum ada harga di katalog). Pastikan mengisi harga sebelum menyimpan.
              </Text>
            </View>
          ) : null}

          {/* Diskon per item (opsional) */}
          {allowDiscount ? (
            <View className="gap-1.5">
              <View className="flex-row items-center justify-between">
                <Text className="text-sm font-medium text-foreground">Diskon Item Ini (Opsional)</Text>
                <View className="flex-row rounded-lg bg-panel p-0.5 border border-border">
                  {([
                    { id: "percent", label: "Persen (%)" },
                    { id: "nominal", label: "Nominal (Rp)" },
                  ] as const).map((opt) => {
                    const active = discType === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => {
                          if (active) return;
                          // Konversi nilai yang sudah diisi agar tidak hilang saat ganti tipe
                          if (opt.id === "nominal") setDiscInput(discAmount > 0 ? formatThousands(discAmount) : "");
                          else setDiscInput(grossLine > 0 && discAmount > 0 ? String(Math.round((discAmount / grossLine) * 1000) / 10) : "");
                          setDiscType(opt.id);
                        }}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active }}
                        className={cn("h-6 px-2.5 rounded-md items-center justify-center", active ? "bg-primary" : "")}
                      >
                        <Text className={cn("text-xs", active ? "text-primary-foreground font-semibold" : "text-muted-foreground")}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <Input
                value={discInput}
                onChangeText={(v) =>
                  setDiscInput(discType === "percent" ? v.replace(/[^\d.,]/g, "") : formatThousands(v))
                }
                keyboardType="numeric"
                placeholder={discType === "percent" ? "Contoh: 10" : "Contoh: 250.000"}
              />
              {discAmount > 0 ? (
                <Text className="text-[11px] text-muted-foreground">
                  {discType === "percent"
                    ? `Potongan ${rupiah(discAmount)} untuk ${parsedQty} ${unit}`
                    : `Setara ${grossLine > 0 ? Math.round((discAmount / grossLine) * 1000) / 10 : 0}% dari nilai baris`}
                </Text>
              ) : null}
            </View>
          ) : null}

          {/* PPh Barang / Jasa (Opsional) */}
          <FormField label="PPh Barang / Jasa (Opsional)" hint="Pilih pemotongan PPh jika ada">
            <SearchableSelect
              value={pphModeToTipe(pphMode)}
              options={PPH_MODE_OPTIONS.map((o) => o.label)}
              onChange={(lbl) => {
                const opt = PPH_MODE_OPTIONS.find((o) => o.label === lbl);
                setPphMode(opt?.id || "none");
              }}
              placeholder="Tanpa PPh"
            />
          </FormField>

          {/* Serial Number (SN) / Alokasi Unit (hanya tampil jika paket supply_chain aktif) */}
          {hasSupplyChain ? (
          <View className="gap-2.5">
            <View className="p-3 rounded-xl border border-primary/40 bg-primary/5 gap-2">
              <View className="flex-row flex-wrap items-center justify-between gap-1.5">
                <View className="flex-row items-center gap-1.5">
                  <ScanLine size={15} color={colors.primary} />
                  <Text className="text-xs font-bold text-primary">
                    Scan / Input Serial Number (SN)
                  </Text>
                </View>
                <View className="flex-row items-center gap-1.5">
                  <View className="px-2 py-0.5 rounded-full bg-background border border-border">
                    <Text className="text-[11px] font-semibold text-foreground">
                      Qty: {Number(qty) || 0}
                    </Text>
                  </View>
                  <View
                    className={cn(
                      "px-2 py-0.5 rounded-full border",
                      selectedSnList.length > 0 && selectedSnList.length === (Number(qty) || 0)
                        ? "bg-emerald-500/15 border-emerald-500/40"
                        : "bg-primary/10 border-primary/30",
                    )}
                  >
                    <Text
                      className={cn(
                        "text-[11px] font-bold",
                        selectedSnList.length > 0 && selectedSnList.length === (Number(qty) || 0)
                          ? "text-emerald-700 dark:text-emerald-300"
                          : "text-primary",
                      )}
                    >
                      SN Terpilih: {selectedSnList.length}
                    </Text>
                  </View>
                </View>
              </View>

              <View className="flex-col sm:flex-row gap-2">
                <View className="flex-1 bg-background border border-border rounded-lg flex-row items-center px-2.5 h-10">
                  <ScanLine size={15} color={colors.muted} style={{ marginRight: 6 }} />
                  <TextInput
                    ref={snScanRef}
                    value={snScanInput}
                    onChangeText={setSnScanInput}
                    onSubmitEditing={() => addScannedSns(snScanInput)}
                    placeholder="Scan barcode SN / ketik SN lalu Enter (bisa pisah koma)..."
                    placeholderTextColor={colors.muted}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    returnKeyType="done"
                    blurOnSubmit={false}
                    style={{ flex: 1, color: colors.text, fontSize: 13, outlineStyle: "none" } as any}
                  />
                  {snScanInput.trim().length > 0 ? (
                    <Pressable onPress={() => setSnScanInput("")} hitSlop={8} className="p-1">
                      <X size={13} color={colors.muted} />
                    </Pressable>
                  ) : null}
                </View>
                <Button
                  size="sm"
                  className="h-10 px-4 bg-primary w-full sm:w-auto"
                  disabled={!snScanInput.trim()}
                  onPress={() => addScannedSns(snScanInput)}
                >
                  <Text className="text-xs font-semibold text-white">Scan / Tambah</Text>
                </Button>
              </View>

              {snScanFeedback ? (
                <Text
                  className={cn(
                    "text-[11px] font-medium",
                    snScanFeedback.type === "success"
                      ? "text-emerald-700 dark:text-emerald-300"
                      : snScanFeedback.type === "warning"
                        ? "text-amber-700 dark:text-amber-300"
                        : "text-primary",
                  )}
                >
                  {snScanFeedback.message}
                </Text>
              ) : null}

              {/* Daftar SN Terpilih yang jelas kelihatan & mudah dihapus 1-1 */}
              {selectedSnList.length > 0 ? (
                <View className="pt-1.5 border-t border-primary/20 gap-1.5">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[11px] font-semibold text-foreground">
                      Unit SN Terpilih ({selectedSnList.length} unit):
                    </Text>
                    <Pressable
                      onPress={() => {
                        setSn("");
                        setSnScanFeedback(null);
                      }}
                    >
                      <Text className="text-[11px] font-semibold text-danger">Hapus semua</Text>
                    </Pressable>
                  </View>
                  <ScrollView nestedScrollEnabled className="max-h-36">
                    <View className="flex-row flex-wrap gap-1.5">
                      {selectedSnList.map((snVal, i) => (
                        <View
                          key={`${snVal}-${i}`}
                          className="flex-row items-center gap-1.5 rounded-lg bg-primary/15 border border-primary/40 px-2 py-1"
                        >
                          <Text className="text-[10px] font-bold text-primary">#{i + 1}</Text>
                          <Text className="text-[11px] font-mono font-semibold text-foreground">
                            {snVal}
                          </Text>
                          <Pressable
                            onPress={() => removeSn(snVal)}
                            hitSlop={6}
                            className="rounded-full p-0.5 hover:bg-danger/20"
                          >
                            <X size={12} color={colors.danger} />
                          </Pressable>
                        </View>
                      ))}
                    </View>
                  </ScrollView>
                </View>
              ) : (
                <Text className="text-[11px] text-muted-foreground">
                  Belum ada SN dipilih. Scan barcode di atas atau centang dari daftar gudang di bawah.
                </Text>
              )}
            </View>

            {/* Pencarian & Daftar Vertikal Unit SN Tersedia di Gudang */}
            {availableSerials.length > 0 ? (
              <View className="p-2.5 bg-muted/40 rounded-xl border border-border/60 gap-2">
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text className="text-[11px] font-semibold text-foreground">
                    Pilih dari Gudang ({filteredAvailableSerials.length}
                    {snQuery.trim() ? ` dari ${availableSerials.length}` : ""} unit tersedia)
                  </Text>
                </View>

                <Input
                  value={snQuery}
                  onChangeText={(v) => {
                    setSnQuery(v);
                    setSnVisibleLimit(50);
                  }}
                  placeholder="Cari nomor SN atau nama gudang..."
                  className="h-9 bg-background text-xs"
                />

                <ScrollView
                  nestedScrollEnabled
                  className="max-h-48 rounded-lg border border-border bg-card"
                >
                  {filteredAvailableSerials.length === 0 ? (
                    <Text className="text-xs text-muted-foreground text-center py-4">
                      SN &quot;{snQuery.trim()}&quot; tidak ditemukan.
                    </Text>
                  ) : (
                    <>
                      {filteredAvailableSerials.slice(0, snVisibleLimit).map((s: any, idx: number) => {
                        const snVal = String(s.sn || "");
                        const isPicked = pickedSnSet.has(snVal.toLowerCase());
                        return (
                          <Pressable
                            key={s.id || snVal}
                            onPress={() => {
                              const currentList = sn
                                .split(",")
                                .map((x) => x.trim())
                                .filter(Boolean);
                              if (isPicked) {
                                const remaining = currentList.filter(
                                  (x) => x.toLowerCase() !== snVal.toLowerCase(),
                                );
                                setSn(remaining.join(", "));
                              } else {
                                setSn([...currentList, snVal].join(", "));
                              }
                            }}
                            className={cn(
                              "flex-row items-center gap-2.5 px-3 py-2",
                              idx > 0 && "border-t border-border/60",
                              isPicked ? "bg-primary/10" : "hover:bg-muted/50",
                            )}
                          >
                            <View
                              className={cn(
                                "w-4 h-4 rounded border items-center justify-center shrink-0",
                                isPicked ? "bg-primary border-primary" : "border-border bg-background",
                              )}
                            >
                              {isPicked ? <Check size={11} color="#fff" /> : null}
                            </View>
                            <View className="flex-1 min-w-0">
                              <Text
                                className={cn(
                                  "text-xs font-mono",
                                  isPicked ? "text-primary font-bold" : "text-foreground font-semibold",
                                )}
                              >
                                {snVal}
                              </Text>
                              {s.gudang ? (
                                <Text className="text-[10px] text-muted-foreground" numberOfLines={1}>
                                  {String(s.gudang)}
                                </Text>
                              ) : null}
                            </View>
                          </Pressable>
                        );
                      })}
                      {filteredAvailableSerials.length > snVisibleLimit ? (
                        <Pressable
                          onPress={() => setSnVisibleLimit((n) => n + 50)}
                          className="py-2.5 px-3 border-t border-border/60 items-center bg-muted/30"
                        >
                          <Text className="text-xs font-semibold text-primary">
                            Tampilkan lebih banyak ({filteredAvailableSerials.length - snVisibleLimit} SN lagi)
                          </Text>
                        </Pressable>
                      ) : null}
                    </>
                  )}
                </ScrollView>
              </View>
            ) : null}
          </View>
          ) : null}

          {/* Keterangan / Spesifikasi (Opsional) */}
          <FormField label="Keterangan / Spesifikasi Tambahan (Opsional)">
            <Input
              value={notes}
              onChangeText={setNotes}
              placeholder="Contoh: Garansi 2 tahun, bonus bracket wallmount"
            />
          </FormField>

          {/* Live Subtotal Card */}
          <View className="bg-card border border-border/80 rounded-xl p-3 gap-1.5 mt-1">
            <View className="flex-row justify-between items-center">
              <Text className="text-xs text-muted-foreground">Kuantitas & Harga Satuan:</Text>
              <Text className="text-xs font-medium text-foreground">
                {parsedQty} {unit} × {rupiah(parsedPrice)}
              </Text>
            </View>
            {discAmount > 0 ? (
              <View className="flex-row justify-between items-center">
                <Text className="text-xs text-danger font-medium">
                  Diskon item{discType === "percent" && discPct > 0 ? ` (${discPct}%)` : ""}:
                </Text>
                <Text className="text-xs font-semibold text-danger">-{rupiah(discAmount)}</Text>
              </View>
            ) : null}
            <View className="flex-row justify-between items-center">
              <Text className="text-xs text-muted-foreground">Subtotal DPP:</Text>
              <Text className="text-xs font-semibold text-foreground">{rupiah(subtotal)}</Text>
            </View>
            {itemPphAmount > 0 && (
              <View className="flex-row justify-between items-center">
                <Text className={cn("text-xs font-medium", isBuyPrice ? "text-danger" : "text-muted-foreground")}>
                  {isBuyPrice ? `Potongan ${pphModeToTipe(pphMode)}:` : `${pphModeToTipe(pphMode)} dipotong customer saat bayar:`}
                </Text>
                <Text className={cn("text-xs font-semibold", isBuyPrice ? "text-danger" : "text-muted-foreground")}>
                  {isBuyPrice ? "-" : ""}
                  {rupiah(itemPphAmount)}
                </Text>
              </View>
            )}
            <View className="flex-row justify-between items-center pt-1 border-t border-border/60 mt-0.5">
              <Text className="text-xs font-bold text-foreground">Total Nilai Item:</Text>
              <Text className="text-sm font-bold text-primary">{rupiah(totalNet)}</Text>
            </View>
          </View>
        </View>

        <DialogFooter className="flex-row items-center justify-end gap-2 pt-2 border-t border-border/60">
          <Button variant="outline" onPress={() => onOpenChange(false)} disabled={saving}>
            <Text>Batal</Text>
          </Button>
          <Button onPress={handleSave} disabled={saving}>
            <Text className="text-white font-semibold">
              {saving ? "Menyimpan..." : isEditing ? "Simpan Perubahan" : "Simpan Item"}
            </Text>
          </Button>
        </DialogFooter>
      </DialogContent>
  );
}
