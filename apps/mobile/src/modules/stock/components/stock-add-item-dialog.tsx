import * as React from "react";
import { ScrollView, Switch, View } from "react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { FormField } from "@/components/akuntra/basics";
import { SearchableSelect, PRODUCT_UNITS, SERVICE_UNITS } from "@/components/akuntra/dialogs";
import {
  analyzeSerialInput,
  dedupeSerialText,
  useSerialDbCheck,
  SerialCheckSummary,
} from "@/components/akuntra/serial-checker";
import { formatDecimalId, parseDecimalId, rupiah } from "@/lib/format";
import { isPackageEnabled } from "@/lib/entitlements";
import { colors } from "@/tokens";
import { useApp } from "@/store/app-store";
import type { ItemKind } from "../types";

interface StockAddItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: any[];
  warehouses: any[];
  onSave: (payload: any) => Promise<void>;
  toast: (msg: string, type?: "success" | "danger" | "info" | "warning") => void;
}

export function StockAddItemDialog({
  open,
  onOpenChange,
  categories,
  warehouses,
  onSave,
  toast,
}: StockAddItemDialogProps) {
  const { can } = useApp();
  // Berbasis izin RBAC "P" (Lihat harga & laba) pada modul products — berlaku juga untuk custom role
  const canPrice = can("products", "P");
  const [newItemKind, setNewItemKind] = React.useState<ItemKind>("BARANG_SN");
  const [newItemName, setNewItemName] = React.useState("");
  const [newItemSku, setNewItemSku] = React.useState("");
  const [newItemBrand, setNewItemBrand] = React.useState("");
  const [newItemCategory, setNewItemCategory] = React.useState("");
  const [newItemUnit, setNewItemUnit] = React.useState("unit");
  const [newItemPrice, setNewItemPrice] = React.useState("");
  const [newItemSellPrice, setNewItemSellPrice] = React.useState("");
  const [newItemMin, setNewItemMin] = React.useState("5");
  const [initialStockEnabled, setInitialStockEnabled] = React.useState(false);
  const [initialWarehouse, setInitialWarehouse] = React.useState("");
  const [initialQty, setInitialQty] = React.useState("0");
  const [initialSerials, setInitialSerials] = React.useState("");
  const [poultryItemType, setPoultryItemType] = React.useState<string>("");
  const [weightPerUnitKg, setWeightPerUnitKg] = React.useState<string>("");
  const [ovkCategory, setOvkCategory] = React.useState<string>("VITAMIN");
  const [subUnit, setSubUnit] = React.useState<string>("ml");
  const [subUnitsPerUnit, setSubUnitsPerUnit] = React.useState<string>("1000");
  const [saving, setSaving] = React.useState(false);
  const hasPoultry = isPackageEnabled("layer_poultry");

  const isJasa = newItemKind === "JASA";
  const isSn = newItemKind === "BARANG_SN";
  const initialStockQty = Math.max(0, Math.floor(Number(String(initialQty).replace(/\D/g, "")) || 0));
  const initialCost = parseDecimalId(newItemPrice);
  const initialTotalValue = initialStockQty * initialCost;
  const initialSnAnalysis = React.useMemo(
    () => analyzeSerialInput(initialSerials),
    [initialSerials],
  );
  const { dbMatches: initialDbMatches, checkingDb: checkingInitialDb } = useSerialDbCheck(
    initialSnAnalysis.uniqueSerials,
    open && initialStockEnabled && isSn,
  );
  const initialDbLowerSet = React.useMemo(
    () => new Set(initialDbMatches.map((m) => m.sn.toLowerCase())),
    [initialDbMatches],
  );
  const validInitialSerials = React.useMemo(
    () =>
      initialSnAnalysis.uniqueSerials.filter(
        (sn) => !initialDbLowerSet.has(sn.toLowerCase()),
      ),
    [initialSnAnalysis.uniqueSerials, initialDbLowerSet],
  );
  const hasInitialSerialIssue =
    initialStockEnabled &&
    isSn &&
    (initialSnAnalysis.inputDuplicateCount > 0 || initialDbMatches.length > 0);
  const serialCountMismatch =
    initialStockEnabled &&
    isSn &&
    initialStockQty > 0 &&
    validInitialSerials.length !== initialStockQty;

  async function handleSaveNewItem() {
    if (saving) return;
    if (!newItemName.trim() || !newItemSku.trim()) {
      toast("Nama barang/jasa dan kode SKU wajib diisi", "danger");
      return;
    }
    const initialStock = initialStockEnabled && !isJasa ? initialStockQty : 0;
    const warehouseRow = initialStock > 0
      ? (warehouses || []).find((w: any) => String(w.nama) === initialWarehouse)
      : undefined;

    if (initialStock > 0) {
      if (!warehouseRow) {
        toast("Gudang penyimpanan stok awal wajib dipilih", "danger");
        return;
      }
      if (canPrice && initialCost <= 0) {
        toast("Harga modal / harga beli per unit wajib lebih dari 0", "danger");
        return;
      }
      if (isSn) {
        if (initialSnAnalysis.inputDuplicateCount > 0) {
          toast("Terdapat Serial Number duplikat pada input. Hapus duplikat terlebih dahulu.", "danger");
          return;
        }
        if (initialDbMatches.length > 0) {
          toast(
            `${initialDbMatches.length} Serial Number sudah terdaftar di sistem (${initialDbMatches.slice(0, 3).map((m) => m.sn).join(", ")})`,
            "danger",
          );
          return;
        }
        if (validInitialSerials.length !== initialStock) {
          toast(
            `Jumlah SN unik (${validInitialSerials.length}) harus sama dengan qty stok awal (${initialStock})`,
            "danger",
          );
          return;
        }
      }
    }

    setSaving(true);
    try {
      await onSave({
        nama: newItemName.trim(),
        sku: newItemSku.trim().toUpperCase(),
        type: isJasa ? "JASA" : "BARANG",
        jenisItem: isJasa ? "Jasa" : "Barang",
        merk: isJasa ? "-" : (newItemBrand.trim() || undefined),
        kategori: newItemCategory || categories?.[0]?.nama || "Umum",
        satuan: newItemUnit || (isJasa ? "lot" : "unit"),
        ...(canPrice
          ? {
              hargaBeli: parseDecimalId(newItemPrice) || 0,
              hargaJual: parseDecimalId(newItemSellPrice) || 0,
            }
          : {}),
        min: isJasa ? 0 : (Number(newItemMin) || 0),
        berSN: isSn,
        ...(hasPoultry && !isJasa
          ? {
              poultryItemType: poultryItemType || null,
              weightPerUnitKg: weightPerUnitKg.trim()
                ? parseDecimalId(weightPerUnitKg) || null
                : null,
              ...(poultryItemType === "OVK"
                ? {
                    ovkCategory: ovkCategory || "VITAMIN",
                    subUnit: subUnit.trim() || "gram",
                    subUnitsPerUnit: parseDecimalId(subUnitsPerUnit) || 1,
                  }
                : {}),
            }
          : {}),
        ...(initialStock > 0
          ? {
              initialStock,
              warehouseId: Number(warehouseRow?.id),
              ...(isSn ? { serialNumbers: validInitialSerials } : {}),
            }
          : {}),
      });
    } catch {
      return;
    } finally {
      setSaving(false);
    }
    onOpenChange(false);
    setNewItemName("");
    setNewItemSku("");
    setNewItemBrand("");
    setNewItemPrice("");
    setNewItemSellPrice("");
    setInitialStockEnabled(false);
    setInitialWarehouse("");
    setInitialQty("0");
    setInitialSerials("");
    setPoultryItemType("");
    setWeightPerUnitKg("");
    toast(
      `${isJasa ? "Jasa" : isSn ? "Barang Ber-SN" : "Barang Non-SN"} berhasil ditambahkan${
        initialStock > 0 ? ` dengan stok awal ${initialStock} ${newItemUnit}` : ""
      }`,
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[96vw] sm:max-w-2xl md:max-w-3xl max-h-[92vh] p-4 sm:p-6">
        <DialogHeader className="pr-8">
          <DialogTitle>Tambah Barang / Jasa</DialogTitle>
        </DialogHeader>
        <ScrollView
          className="max-h-[72vh] pr-1"
          contentContainerClassName="gap-3 py-2"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <FormField label="Jenis Item Persediaan / Katalog" required>
            <View className="flex-row flex-wrap gap-2">
              {([
                { key: "BARANG_SN", label: "Barang Ber-SN" },
                { key: "BARANG_NON_SN", label: "Barang Non-SN" },
                { key: "JASA", label: "Jasa (Instalasi / Layanan)" },
              ] as const).map((opt) => (
                <Button
                  key={opt.key}
                  size="sm"
                  variant={newItemKind === opt.key ? "default" : "outline"}
                  onPress={() => {
                    setNewItemKind(opt.key);
                    if (opt.key === "JASA") {
                      setNewItemUnit("lot");
                      setInitialStockEnabled(false);
                    } else {
                      setNewItemUnit("unit");
                    }
                  }}
                >
                  <Text className="text-xs">{opt.label}</Text>
                </Button>
              ))}
            </View>
          </FormField>
          <FormField label={newItemKind === "JASA" ? "Nama Layanan / Jasa" : "Nama Barang"} required>
            <Input
              value={newItemName}
              onChangeText={setNewItemName}
              placeholder={newItemKind === "JASA" ? "Contoh: Jasa Instalasi & Setting Kamera CCTV" : "Contoh: Kamera IP UNV 4MP Outdoor"}
            />
          </FormField>
          <FormField label="Kode SKU / Kode Jasa" required>
            <Input
              value={newItemSku}
              onChangeText={setNewItemSku}
              placeholder={newItemKind === "JASA" ? "Contoh: JASA-INST-CCTV" : "Contoh: UNV-IPC2124"}
            />
          </FormField>
          {newItemKind !== "JASA" ? (
            <FormField label="Merk / Brand">
              <Input value={newItemBrand} onChangeText={setNewItemBrand} placeholder="Contoh: Uniview, Hikvision, Belden" />
            </FormField>
          ) : null}
          <FormField label="Kategori">
            <SearchableSelect
              value={newItemCategory}
              onChange={setNewItemCategory}
              options={(categories || []).map((c: any) => String(c.nama))}
              placeholder="Pilih kategori..."
            />
          </FormField>
          <View className="flex-row gap-3">
            <View className="flex-1">
              <FormField label="Satuan">
                <SearchableSelect
                  value={newItemUnit}
                  onChange={setNewItemUnit}
                  options={newItemKind === "JASA" ? SERVICE_UNITS : PRODUCT_UNITS}
                  allowCustom
                />
              </FormField>
            </View>
            {canPrice && !(initialStockEnabled && !isJasa) ? (
              <View className="flex-1">
                <FormField label={newItemKind === "JASA" ? "Tarif Dasar Jasa (Rp)" : "Harga Beli / HPP (Rp)"}>
                  <Input
                    value={newItemPrice}
                    onChangeText={(value) => setNewItemPrice(formatDecimalId(value))}
                    keyboardType="decimal-pad"
                    placeholder="0"
                  />
                </FormField>
              </View>
            ) : null}
          </View>

          {hasPoultry && !isJasa ? (
            <View className="border-border bg-input/20 gap-3 rounded-xl border p-3">
              <FormField label="Kategori Modul Poultry (Opsional)">
                <View className="flex-row flex-wrap gap-1.5">
                  {(
                    [
                      { key: "", label: "Umum", unit: "", weight: "" },
                      { key: "FEED", label: "Pakan Ternak", unit: "sak", weight: "50" },
                      { key: "OVK", label: "Vitamin / Obat (OVK)", unit: "botol", weight: "1" },
                      { key: "EGG_A", label: "Telur Grade A", unit: "ikat", weight: "15" },
                      { key: "EGG_B", label: "Telur Grade B", unit: "ikat", weight: "15" },
                      { key: "EGG_CRACKED", label: "Telur Retak / Pecah", unit: "butir", weight: "0,06" },
                      { key: "EGG_OTHER", label: "Telur Khusus / Omega", unit: "ikat", weight: "15" },
                    ] as const
                  ).map((opt) => (
                    <Button
                      key={opt.key || "NONE"}
                      size="sm"
                      variant={poultryItemType === opt.key ? "default" : "outline"}
                      onPress={() => {
                        setPoultryItemType(opt.key);
                        if (opt.unit) setNewItemUnit(opt.unit);
                        if (opt.weight) setWeightPerUnitKg(opt.weight);
                      }}
                    >
                      <Text className="text-xs">{opt.label}</Text>
                    </Button>
                  ))}
                </View>
              </FormField>
              <FormField label={`Berat / Isi per ${newItemUnit || "Satuan"} (Kg atau Liter)`}>
                <Input
                  value={weightPerUnitKg}
                  onChangeText={(v) => setWeightPerUnitKg(formatDecimalId(v))}
                  keyboardType="decimal-pad"
                  placeholder="Contoh: 50 (untuk 50 Kg/sak), 1 (untuk 1 Liter/botol), 15 (untuk 15 Kg/ikat)"
                />
              </FormField>
              {poultryItemType === "OVK" ? (
                <View className="gap-2 pt-1">
                  <FormField label="Kategori OVK">
                    <View className="flex-row flex-wrap gap-1.5">
                      {(["VITAMIN", "VAKSIN", "DESINFEKTAN"] as const).map((cat) => (
                        <Button
                          key={cat}
                          size="sm"
                          variant={ovkCategory === cat ? "default" : "outline"}
                          onPress={() => {
                            setOvkCategory(cat);
                            if (cat === "VAKSIN") {
                              setSubUnit("vial");
                              setSubUnitsPerUnit("10");
                            } else if (cat === "DESINFEKTAN") {
                              setSubUnit("ml");
                              setSubUnitsPerUnit("5000");
                            } else {
                              setSubUnit("ml");
                              setSubUnitsPerUnit("1000");
                            }
                          }}
                        >
                          <Text className="text-xs">{cat}</Text>
                        </Button>
                      ))}
                    </View>
                  </FormField>
                  <View className="flex-row gap-2">
                    <View className="flex-1">
                      <FormField label="Satuan Pakai Terkecil">
                        <Input
                          value={subUnit}
                          onChangeText={setSubUnit}
                          placeholder="gram / ml / vial"
                        />
                      </FormField>
                    </View>
                    <View className="flex-1">
                      <FormField label={`Isi per 1 ${newItemUnit || "satuan"}`}>
                        <Input
                          value={subUnitsPerUnit}
                          onChangeText={(v) => setSubUnitsPerUnit(formatDecimalId(v))}
                          keyboardType="decimal-pad"
                          placeholder="1000"
                        />
                      </FormField>
                    </View>
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}

          {!isJasa ? (
            <View className="border-border bg-input/20 gap-3 rounded-xl border p-3">
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-1">
                  <Text className="text-foreground text-sm font-semibold">Input Saldo Awal Gudang (Opsional)</Text>
                  <Text className="text-muted-foreground mt-0.5 text-[11px]">
                    {canPrice
                      ? "Catat stok fisik awal sekaligus posting jurnal persediaan otomatis."
                      : "Stok fisik langsung tercatat; penilaian harga & jurnal akan dilengkapi tim Finance."}
                  </Text>
                </View>
                <Switch
                  value={initialStockEnabled}
                  onValueChange={(value) => {
                    setInitialStockEnabled(value);
                    if (value && !initialWarehouse) {
                      const first = warehouses?.[0];
                      if (first?.nama) setInitialWarehouse(String(first.nama));
                    }
                  }}
                  trackColor={{ false: colors.border, true: colors.primary }}
                  thumbColor={initialStockEnabled ? "#FFFFFF" : colors.muted}
                  ios_backgroundColor={colors.border}
                  {...({
                    // React Native Web memakai prop ini; tanpa ini thumb aktif memakai hijau bawaan.
                    activeThumbColor: "#FFFFFF",
                    activeTrackColor: colors.primary,
                  } as any)}
                />
              </View>

              {initialStockEnabled ? (
                <>
                  <FormField label="Gudang Penyimpanan" required>
                    <SearchableSelect
                      value={initialWarehouse}
                      onChange={setInitialWarehouse}
                      options={(warehouses || []).map((w: any) => String(w.nama))}
                      placeholder="Pilih gudang..."
                    />
                  </FormField>

                  <View className="flex-row gap-3">
                    <View className="flex-1">
                      <FormField label="Qty Saldo Awal" required>
                        <Input
                          value={initialQty}
                          onChangeText={setInitialQty}
                          keyboardType="numeric"
                          placeholder="0"
                        />
                      </FormField>
                    </View>
                    {canPrice ? (
                      <View className="flex-1">
                        <FormField label="Harga Modal / Unit (Rp)" required>
                          <Input
                            value={newItemPrice}
                            onChangeText={(value) => setNewItemPrice(formatDecimalId(value))}
                            keyboardType="decimal-pad"
                            placeholder="0"
                          />
                        </FormField>
                      </View>
                    ) : null}
                  </View>

                  {isSn ? (
                    <FormField
                      label={`Serial Number (${validInitialSerials.length}/${initialStockQty})`}
                      required
                      hint="Pisahkan dengan koma atau baris baru. Jumlah SN unik harus sama dengan qty saldo awal."
                    >
                      <View className="gap-2">
                        <SerialCheckSummary
                          analysis={initialSnAnalysis}
                          dbMatches={initialDbMatches}
                          checkingDb={checkingInitialDb}
                          targetQty={initialStockQty > 0 ? initialStockQty : null}
                          requireExactTarget
                          onRemoveDuplicates={() =>
                            setInitialSerials((prev) => dedupeSerialText(prev))
                          }
                          onRemoveExistingDb={() =>
                            setInitialSerials((prev) =>
                              dedupeSerialText(prev, initialDbLowerSet),
                            )
                          }
                          compact
                        />
                        <Textarea
                          value={initialSerials}
                          onChangeText={setInitialSerials}
                          placeholder={"SN001\nSN002"}
                          numberOfLines={4}
                        />
                      </View>
                    </FormField>
                  ) : null}

                  {canPrice ? (
                    <View className="bg-background/60 border-border rounded-lg border p-3">
                      <View className="flex-row items-center justify-between gap-3">
                        <Text className="text-muted-foreground text-xs">Total nilai saldo awal</Text>
                        <Text className="text-foreground text-sm font-semibold">{rupiah(initialTotalValue)}</Text>
                      </View>
                      <Text className="text-muted-foreground mt-1 text-[11px]">
                        Nilai ini otomatis dijurnal ke COA Persediaan (Dr) dan Ekuitas Saldo Awal (Cr).
                      </Text>
                      {initialStockQty > 0 && initialCost <= 0 ? (
                        <Text className="text-danger mt-1 text-[11px]">
                          Harga beli/modal wajib lebih dari 0 agar jurnal memiliki nilai.
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </>
              ) : null}
            </View>
          ) : null}

          {canPrice ? (
            <FormField label={newItemKind === "JASA" ? "Harga Jual Jasa (Rp)" : "Harga Jual Produk (Rp)"} hint="Harga acuan default saat dimasukkan ke Penawaran / SO">
              <Input
                value={newItemSellPrice}
                onChangeText={(value) => setNewItemSellPrice(formatDecimalId(value))}
                keyboardType="decimal-pad"
                placeholder="Contoh: 1.500.000"
              />
            </FormField>
          ) : null}
          {newItemKind !== "JASA" ? (
            <FormField label="Batas Stok Minimum">
              <Input value={newItemMin} onChangeText={setNewItemMin} keyboardType="numeric" placeholder="5" />
            </FormField>
          ) : null}
        </ScrollView>
        <DialogFooter className="pt-1">
          <Button variant="outline" disabled={saving} onPress={() => onOpenChange(false)}>
            <Text>Batal</Text>
          </Button>
          <Button onPress={handleSaveNewItem} disabled={saving || serialCountMismatch || hasInitialSerialIssue}>
            <Text>{saving ? "Menyimpan..." : "Simpan ke Katalog"}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

