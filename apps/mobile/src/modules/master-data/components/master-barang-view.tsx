import * as React from "react";
import { View, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { ArrowLeft, Edit3, Layers, Plus, RefreshCw } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { PageHeader, FormField } from "@/components/akuntra/basics";
import { SearchableSelect, formatThousands, PRODUCT_UNITS } from "@/components/akuntra/dialogs";
import { formatDecimalId, parseDecimalId, rupiah } from "@/lib/format";
import { DataTable, FilterBar } from "@/components/akuntra/data-table";
import { BatchSerialRegisterModal } from "@/components/akuntra/serial-item-picker";
import { ConvertNonSerialDialog } from "@/modules/stock/components/convert-non-serial-dialog";
import { colors } from "@/tokens";
import { useApp } from "@/store/app-store";
import type { MasterKey } from "../types";

interface MasterBarangViewProps {
  data: any;
  user: any;
  onBack: () => void;
  onSelectCategory: (cat: MasterKey) => void;
  addRow: (module: string, payload: any) => void;
  patchRow?: (module: string, id: string | number, payload: any) => Promise<any>;
  toast: (msg: string, type?: "success" | "danger" | "info" | "warning") => void;
  renderActions?: (row: any) => React.ReactNode;
}

export function MasterBarangView({
  data,
  user,
  onBack,
  onSelectCategory,
  addRow,
  patchRow,
  toast,
  renderActions,
}: MasterBarangViewProps) {
  const router = useRouter();
  const { can, refreshModule } = useApp();
  // Berbasis izin RBAC "P" (Lihat harga & laba) pada modul products — berlaku juga untuk custom role
  const canPrice = can("products", "P");
  const [barangOpen, setBarangOpen] = React.useState(false);
  const [barangNama, setBarangNama] = React.useState("");
  const [barangMerk, setBarangMerk] = React.useState("");
  const [barangDesc, setBarangDesc] = React.useState("");
  const [barangSku, setBarangSku] = React.useState("");
  const [barangKategori, setBarangKategori] = React.useState("IP Camera");
  const [barangSatuan, setBarangSatuan] = React.useState("unit");
  const [barangIsiUnit, setBarangIsiUnit] = React.useState("");
  const [barangHargaBeli, setBarangHargaBeli] = React.useState("");
  const [barangHargaJual, setBarangHargaJual] = React.useState("");
  const [barangMinStok, setBarangMinStok] = React.useState("5");
  const [barangGaransi, setBarangGaransi] = React.useState("2 tahun");
  const [barangSN, setBarangSN] = React.useState("Ya (Serial Number)");
  const [batchSnOpen, setBatchSnOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [categoryFilter, setCategoryFilter] = React.useState("");

  // Edit Harga & Min Stok Dialog State
  const [editPriceOpen, setEditPriceOpen] = React.useState(false);
  const [editingProduct, setEditingProduct] = React.useState<any>(null);
  const [editNamaVal, setEditNamaVal] = React.useState("");
  const [editMerkVal, setEditMerkVal] = React.useState("");
  const [editCategoryVal, setEditCategoryVal] = React.useState("");
  const [editSkuVal, setEditSkuVal] = React.useState("");
  const [editSatuanVal, setEditSatuanVal] = React.useState("unit");
  const [editGaransiVal, setEditGaransiVal] = React.useState("2 tahun");
  const [editHargaVal, setEditHargaVal] = React.useState("");
  const [editHargaJualVal, setEditHargaJualVal] = React.useState("");
  const [editMinStokVal, setEditMinStokVal] = React.useState("");
  const [isSavingPrice, setIsSavingPrice] = React.useState(false);
  const [convertTarget, setConvertTarget] = React.useState<any>(null);

  const canAddBarang = can("products", "C");
  const canEditPrice = can("products", "U");
  const canConvertNonSerial = ["super_admin", "admin", "bos"].includes(String(user?.role ?? "").toLowerCase());

  const stockSummary: any[] = React.useMemo(() => data.stockSummary ?? [], [data.stockSummary]);
  const serials: any[] = React.useMemo(() => data.serials ?? [], [data.serials]);

  const getProductStock = React.useCallback(
    (product: any): number => {
      if (product.type === "JASA") return 0;
      if (product.berSN) {
        return serials.filter(
          (s: any) =>
            (String(s.productId) === String(product.id) || s.produk === product.nama) &&
            (s.rawStatus === "DI_GUDANG" || s.rawStatus === "RESERVED" || s.status === "Di gudang" || s.status === "Reserved"),
        ).length;
      }
      return stockSummary
        .filter((s: any) => String(s.productId) === String(product.id))
        .reduce((acc: number, cur: any) => acc + Number(cur.saldo ?? cur.qty ?? 0), 0);
    },
    [serials, stockSummary],
  );

  function handleOpenEditPrice(product: any) {
    setEditingProduct(product);
    setEditNamaVal(product.nama || product.name || "");
    setEditSkuVal(product.sku || "");
    setEditSatuanVal(product.satuan || product.unit || "unit");
    setEditMerkVal(product.merk && product.merk !== "-" ? product.merk : (product.brand && product.brand !== "-" ? product.brand : ""));
    const defaultCat = data.productCategories?.[0]?.nama ? String(data.productCategories[0].nama) : "Kamera CCTV";
    setEditCategoryVal(product.kategori || product.category?.name || defaultCat);
    setEditGaransiVal(product.garansi && product.garansi !== "-" ? product.garansi : (product.warrantyMonths ? `${product.warrantyMonths} bulan` : "2 tahun"));
    const currPrice = product.hargaBeli ?? product.purchasePrice ?? 0;
    const currSellPrice = product.hargaJual ?? product.price ?? 0;
    const currMin = product.minStock ?? product.min ?? 0;
    setEditHargaVal(currPrice > 0 ? String(currPrice) : "");
    setEditHargaJualVal(currSellPrice > 0 ? String(currSellPrice) : "");
    setEditMinStokVal(String(currMin));
    setEditPriceOpen(true);
  }

  async function handleSavePrice() {
    if (!editingProduct || !patchRow) return;
    if (!editSkuVal.trim()) {
      toast("Kode SKU wajib diisi", "danger");
      return;
    }
    setIsSavingPrice(true);
    try {
      const cleanPrice = parseDecimalId(editHargaVal);
      const cleanSellPrice = parseDecimalId(editHargaJualVal);
      const cleanMin = Number(editMinStokVal.replace(/\D/g, "")) || 0;
      const matchedCat = (data.productCategories || []).find(
        (c: any) => c.nama === editCategoryVal || c.name === editCategoryVal
      );
      await patchRow("products", editingProduct.id, {
        nama: editNamaVal.trim() || editingProduct.nama,
        name: editNamaVal.trim() || editingProduct.nama,
        sku: editSkuVal.trim().toUpperCase(),
        satuan: editSatuanVal.trim() || editingProduct.satuan || "unit",
        unit: editSatuanVal.trim() || editingProduct.satuan || "unit",
        merk: editMerkVal.trim() || "-",
        brand: editMerkVal.trim() || "-",
        kategori: editCategoryVal,
        categoryId: matchedCat?.id ? Number(matchedCat.id) : undefined,
        garansi: editGaransiVal,
        ...(canPrice ? { hargaBeli: cleanPrice, purchasePrice: cleanPrice, hargaJual: cleanSellPrice, price: cleanSellPrice } : {}),
        min: cleanMin,
        minStock: cleanMin,
      });
      toast(`Data barang "${editNamaVal.trim() || editingProduct.nama || editSkuVal}" berhasil diperbarui`);
      setEditPriceOpen(false);
      setEditingProduct(null);
    } catch (err: any) {
      toast(err?.message || "Gagal mengubah data barang", "danger");
    } finally {
      setIsSavingPrice(false);
    }
  }

  function handleSaveBarang() {
    if (!barangNama.trim() || !barangSku.trim()) {
      toast("Nama barang dan SKU wajib diisi", "danger");
      return;
    }
    let satuanDisplay = barangSatuan;
    if (barangSatuan === "roll" && barangIsiUnit.trim()) {
      satuanDisplay = `roll (@${barangIsiUnit.trim()} m)`;
    } else if ((barangSatuan === "box" || barangSatuan === "pack" || barangSatuan === "set") && barangIsiUnit.trim()) {
      satuanDisplay = `${barangSatuan} (@${barangIsiUnit.trim()} pcs)`;
    }

    const isJasa = barangSN.includes("Jasa");
    addRow("products", {
      nama: barangNama,
      sku: barangSku.toUpperCase(),
      type: isJasa ? "JASA" : "BARANG",
      jenisItem: isJasa ? "Jasa" : "Barang",
      merk: isJasa ? "-" : (barangMerk.trim() || undefined),
      brand: isJasa ? "-" : (barangMerk.trim() || undefined),
      deskripsi: barangDesc.trim() || undefined,
      description: barangDesc.trim() || undefined,
      kategori: barangKategori,
      satuan: satuanDisplay,
      isiPerUnit: barangIsiUnit ? Number(barangIsiUnit) : undefined,
      satuanDasar: barangSatuan,
      ...(canPrice
        ? {
            hargaBeli: parseDecimalId(barangHargaBeli),
            hargaJual: parseDecimalId(barangHargaJual),
            price: parseDecimalId(barangHargaJual),
          }
        : {}),
      min: isJasa ? 0 : (Number(barangMinStok) || 0),
      garansi: isJasa ? "Tanpa garansi" : barangGaransi,
      berSN: isJasa ? false : barangSN.includes("Ya"),
    });
    setBarangOpen(false);
    setBarangNama("");
    setBarangMerk("");
    setBarangDesc("");
    setBarangSku("");
    setBarangIsiUnit("");
    setBarangHargaBeli("");
    setBarangHargaJual("");
    setBarangMinStok("5");
    toast("Master barang berhasil ditambahkan");
  }

  const masterProducts = React.useMemo(() => {
    return (data.products || []).filter(
      (p: any) =>
        p.type !== "NON_MASTER" &&
        !String(p.sku ?? "").startsWith("SKU-PR-") &&
        !String(p.deskripsi ?? p.description ?? "").includes("Non-Master")
    );
  }, [data.products]);

  const categoryOptions = React.useMemo(() => {
    const names = new Set<string>();
    for (const c of data.productCategories ?? []) {
      const n = String(c?.nama ?? c?.name ?? "").trim();
      if (n && n !== "-") names.add(n);
    }
    for (const p of masterProducts) {
      const n = String(p?.kategori ?? p?.category?.name ?? "").trim();
      if (n && n !== "-") names.add(n);
    }
    return ["Semua Kategori", ...Array.from(names).sort((a, b) => a.localeCompare(b))];
  }, [data.productCategories, masterProducts]);

  const filteredProducts = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return masterProducts.filter((p: any) => {
      if (categoryFilter) {
        const cat = String(p.kategori ?? p.category?.name ?? "").trim();
        if (cat.toLowerCase() !== categoryFilter.toLowerCase()) return false;
      }
      if (!q) return true;
      const hay = [
        p.nama,
        p.name,
        p.merk,
        p.brand,
        p.sku,
        p.kategori,
        p.category?.name,
        p.satuan,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [masterProducts, categoryFilter, search]);

  return (
    <View className="gap-5">
      <PageHeader
        back
        title="Master Barang & Jasa (SN / Non-SN)"
        subtitle={`${masterProducts.length} barang & jasa terdaftar (Dikelola Gudang)`}
        action={
          <View className="flex-row flex-wrap items-center gap-2 max-w-full">
            <Button variant="outline" size="sm" onPress={onBack}>
              <ArrowLeft size={15} color={colors.text} />
              <Text className="text-xs">Kembali</Text>
            </Button>
            <Button variant="outline" size="sm" onPress={() => onSelectCategory("kategori-barang")}>
              <Layers size={14} color={colors.text} />
              <Text className="text-xs">Kategori Produk</Text>
            </Button>
            {canAddBarang ? (
              <>
                <Button variant="outline" size="sm" onPress={() => setBatchSnOpen(true)}>
                  <Plus size={15} color={colors.text} />
                  <Text className="text-xs">Daftar Unit per SN</Text>
                </Button>
                <Button size="sm" onPress={() => setBarangOpen(true)}>
                  <Plus size={15} color={colors.background} />
                  <Text className="text-xs">Tambah Barang / Jasa</Text>
                </Button>
              </>
            ) : null}
            <Button variant="outline" size="sm" onPress={() => router.push("/stock")}>
              <Text className="text-xs">Lihat Stok Fisik</Text>
            </Button>
          </View>
        }
      />
      <FilterBar
        search={search}
        onSearch={setSearch}
        placeholder="Cari nama barang, merk, SKU, atau kategori..."
        right={
          <View className="w-full sm:w-56">
            <SearchableSelect
              value={categoryFilter || "Semua Kategori"}
              options={categoryOptions}
              onChange={(v) => setCategoryFilter(v === "Semua Kategori" ? "" : v)}
              placeholder="Semua Kategori"
            />
          </View>
        }
      />
      <DataTable
        columns={[
          { key: "nama", label: "Nama Barang / Jasa", primary: true, flex: 1.8 },
          { key: "merk", label: "Merk / Brand", flex: 1 },
          { key: "sku", label: "SKU / Kode", flex: 1 },
          { key: "kategori", label: "Kategori", flex: 1 },
          { key: "satuan", label: "Satuan", flex: 0.7 },
          ...(canPrice
            ? [
                { key: "hargaDisplay", label: "Harga Beli", flex: 1.1 },
                { key: "hargaJualDisplay", label: "Harga Jual", flex: 1.1 },
              ]
            : []),
          { key: "stokDisplay", label: "Stok Fisik", flex: 0.9 },
          { key: "minDisplay", label: "Min Stok", flex: 0.8 },
          { key: "tipeSN", label: "Tipe Item", flex: 1 },
        ]}
        rows={filteredProducts.map((p: any) => {
          const rawPrice = Number(p.hargaBeli ?? p.purchasePrice ?? 0);
          const rawSellPrice = Number(p.hargaJual ?? p.price ?? 0);
          const minVal = Number(p.minStock ?? p.min ?? 0);
          const currStock = getProductStock(p);
          const isJasa = p.type === "JASA";
          return {
            ...p,
            merk: p.merk || p.brand || "-",
            hargaDisplay: rawPrice > 0 ? rupiah(rawPrice) : "-",
            hargaJualDisplay: rawSellPrice > 0 ? rupiah(rawSellPrice) : "-",
            stokNum: currStock,
            stokDisplay: isJasa ? "-" : `${currStock} ${p.satuan || "unit"}`,
            minDisplay: isJasa ? "-" : `${minVal} ${p.satuan || "unit"}`,
            tipeSN: isJasa ? "Jasa (Non-Stok)" : p.berSN ? "Barang Ber-SN" : "Barang Non-SN",
          };
        })}
        pageSize={8}
        actionsWidth={canEditPrice ? 96 : canAddBarang ? 72 : 64}
        renderActions={(row: any) => (
          <View className="flex-row items-center gap-1">
            {canEditPrice ? (
              <Button
                variant="ghost"
                size="icon"
                className="size-8 rounded-lg hover:bg-primary/10"
                onPress={() => handleOpenEditPrice(row)}
              >
                <Edit3 size={15} color={colors.primary} />
              </Button>
            ) : null}
            {renderActions ? renderActions(row) : null}
          </View>
        )}
      />

      {/* Modal Tambah Barang (Gudang) */}
      <Dialog open={barangOpen} onOpenChange={setBarangOpen}>
        <DialogContent className="sm:max-w-xl md:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tambah Master Barang & Produk</DialogTitle>
          </DialogHeader>
          <View className="gap-4">
            <FormField label="Nama Produk / Barang" required>
              <Input
                value={barangNama}
                onChangeText={setBarangNama}
                placeholder="Contoh: Switch PoE 24 Port Managed"
              />
            </FormField>
            <FormField label="Merk / Brand (Pabrikan)">
              <Input
                value={barangMerk}
                onChangeText={setBarangMerk}
                placeholder="Contoh: Uniview, Hikvision, Belden, Ruijie"
              />
            </FormField>
            <FormField label="Kode SKU" required>
              <Input
                value={barangSku}
                onChangeText={setBarangSku}
                placeholder="Contoh: SW-POE-24P"
              />
            </FormField>
            <FormField label="Kategori Produk" required>
              <SearchableSelect
                value={barangKategori}
                onChange={setBarangKategori}
                options={(data.productCategories || []).map((c: any) => String(c.nama))}
              />
            </FormField>
            <FormField label="Unit Satuan" required>
              <SearchableSelect
                value={barangSatuan}
                onChange={setBarangSatuan}
                options={PRODUCT_UNITS}
                allowCustom
              />
            </FormField>

            {barangSatuan === "roll" ? (
              <FormField label="Panjang per Roll (Meter)" required>
                <Input
                  value={barangIsiUnit}
                  onChangeText={setBarangIsiUnit}
                  keyboardType="numeric"
                  placeholder="Contoh: 305 (untuk roll 305 meter)"
                />
              </FormField>
            ) : ["box", "pack", "set", "pcs"].includes(barangSatuan) ? (
              <FormField label={`Isi per ${barangSatuan.toUpperCase()} (Pcs / Unit)`}>
                <Input
                  value={barangIsiUnit}
                  onChangeText={setBarangIsiUnit}
                  keyboardType="numeric"
                  placeholder="Contoh: 50 atau 100"
                />
              </FormField>
            ) : null}
            {canPrice ? (
              <>
                <FormField label="Estimasi Harga Beli (Rp)">
                  <Input
                    value={barangHargaBeli}
                    onChangeText={(v) => setBarangHargaBeli(formatDecimalId(v))}
                    keyboardType="decimal-pad"
                    placeholder="Contoh: 1.200.000"
                  />
                </FormField>
                <FormField label="Harga Jual Acuan (Rp)">
                  <Input
                    value={barangHargaJual ? formatThousands(barangHargaJual) : ""}
                    onChangeText={(v) => setBarangHargaJual(v.replace(/\D/g, ""))}
                    keyboardType="numeric"
                    placeholder="Contoh: 1.500.000"
                  />
                </FormField>
              </>
            ) : null}
            <FormField label="Stok Minimum Peringatan">
              <Input
                value={barangMinStok}
                onChangeText={setBarangMinStok}
                keyboardType="numeric"
                placeholder="Contoh: 5"
              />
            </FormField>
            <FormField label="Garansi Unit" required>
              <SearchableSelect
                value={barangGaransi}
                onChange={setBarangGaransi}
                options={["1 tahun", "2 tahun", "3 tahun", "Tanpa garansi"]}
              />
            </FormField>
            <FormField label="Tipe Item (Barang Ber-SN / Non-SN / Jasa)" required>
              <SearchableSelect
                value={barangSN}
                onChange={setBarangSN}
                options={["Ya (Serial Number)", "Tidak (Non-SN / Curah)", "Jasa (Instalasi / Layanan Non-Stok)"]}
              />
            </FormField>
          </View>
          <DialogFooter>
            <Button variant="outline" onPress={() => setBarangOpen(false)}>
              <Text>Batal</Text>
            </Button>
            <Button onPress={handleSaveBarang}>
              <Text>Simpan Barang</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Edit Master Barang & Produk */}
      <Dialog open={editPriceOpen} onOpenChange={setEditPriceOpen}>
        <DialogContent className="sm:max-w-xl md:max-w-2xl max-h-[90vh]">
          <DialogHeader>
            <DialogTitle>Edit Data Master Barang & Produk</DialogTitle>
          </DialogHeader>
          <ScrollView className="max-h-[70vh]" contentContainerStyle={{ paddingBottom: 8 }}>
            <View className="gap-3.5 py-1">
              <View className="bg-muted/40 p-3 rounded-lg border border-border/60 gap-1">
                <Text className="text-xs text-muted-foreground">Item Saat Ini:</Text>
                <Text className="text-sm font-bold text-foreground">
                  {editingProduct?.nama}
                </Text>
                <Text className="text-xs font-mono text-primary">
                  SKU Awal: {editingProduct?.sku} · Satuan: {editingProduct?.satuan}
                </Text>
              </View>

              <FormField label="Nama Produk / Barang" required>
                <Input
                  value={editNamaVal}
                  onChangeText={setEditNamaVal}
                  placeholder="Contoh: Switch PoE 24 Port Managed"
                />
              </FormField>

              <View className="flex-row flex-wrap gap-3">
                <View className="flex-1 min-w-[200px]">
                  <FormField label="Kode SKU" required>
                    <Input
                      value={editSkuVal}
                      onChangeText={(v) => setEditSkuVal(v.toUpperCase())}
                      placeholder="Contoh: SW-POE-24P"
                    />
                  </FormField>
                </View>

                <View className="flex-1 min-w-[200px]">
                  <FormField label="Merk / Brand (Pabrikan)">
                    <Input
                      value={editMerkVal}
                      onChangeText={setEditMerkVal}
                      placeholder="Contoh: Uniview, Hikvision, Ruijie"
                    />
                  </FormField>
                </View>
              </View>

              <View className="flex-row flex-wrap gap-3">
                <View className="flex-1 min-w-[200px]">
                  <FormField label="Kategori Produk" required>
                    <SearchableSelect
                      value={editCategoryVal}
                      onChange={setEditCategoryVal}
                      options={(data.productCategories || []).map((c: any) => String(c.nama))}
                      placeholder="Pilih kategori..."
                    />
                  </FormField>
                </View>

                <View className="flex-1 min-w-[200px]">
                  <FormField label="Satuan Barang" required>
                    <SearchableSelect
                      value={editSatuanVal}
                      onChange={setEditSatuanVal}
                      options={Array.from(new Set([...PRODUCT_UNITS, ...(editSatuanVal ? [editSatuanVal] : [])]))}
                      placeholder="Pilih satuan (unit, meter, roll, pcs...)"
                    />
                  </FormField>
                </View>

                <View className="flex-1 min-w-[200px]">
                  <FormField label="Garansi Unit" required>
                    <SearchableSelect
                      value={editGaransiVal}
                      onChange={setEditGaransiVal}
                      options={["1 tahun", "2 tahun", "3 tahun", "5 tahun", "Tanpa garansi"]}
                      placeholder="Pilih masa garansi..."
                    />
                  </FormField>
                </View>
              </View>

              {editingProduct?.berSN && canConvertNonSerial ? (
                <View className="bg-primary/5 border-primary/25 flex-row flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                  <View className="flex-1 min-w-[180px] gap-0.5">
                    <Text className="text-xs font-semibold text-foreground">Tipe Item: Barang Ber-SN</Text>
                    <Text className="text-[11px] text-muted-foreground">
                      Ingin ubah jadi Non-SN (mis. kabel roll → meter) atau hapus semua SN di gudang?
                    </Text>
                  </View>
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() => {
                      const prod = editingProduct;
                      setEditPriceOpen(false);
                      setConvertTarget(prod);
                    }}
                  >
                    <RefreshCw size={13} color={colors.primary} />
                    <Text className="text-xs text-primary">Ubah ke Non-SN</Text>
                  </Button>
                </View>
              ) : null}

              {canPrice ? (
              <View className="flex-row flex-wrap gap-3">
                <View className="flex-1 min-w-[200px]">
                  <FormField label="Harga Beli / Acuan (Rp)" required>
                    <Input
                      value={editHargaVal}
                      onChangeText={(v) => setEditHargaVal(formatDecimalId(v))}
                      keyboardType="decimal-pad"
                      placeholder="Contoh: 1.500.000"
                    />
                  </FormField>
                </View>

                <View className="flex-1 min-w-[200px]">
                  <FormField label="Harga Jual Acuan (Rp)">
                    <Input
                      value={editHargaJualVal ? formatThousands(editHargaJualVal) : ""}
                      onChangeText={(v) => setEditHargaJualVal(v.replace(/\D/g, ""))}
                      keyboardType="numeric"
                      placeholder="Contoh: 1.800.000"
                    />
                  </FormField>
                </View>
              </View>
              ) : null}

              {editingProduct?.type !== "JASA" && (
                <FormField
                  label="Stok Minimum Peringatan (Unit)"
                  hint="Bila saldo stok di gudang berada di bawah angka ini, sistem menandai peringatan stok rendah"
                >
                  <Input
                    value={editMinStokVal}
                    onChangeText={(v) => setEditMinStokVal(v.replace(/\D/g, ""))}
                    keyboardType="numeric"
                    placeholder="Contoh: 5"
                  />
                </FormField>
              )}
            </View>
          </ScrollView>
          <DialogFooter>
            <Button variant="outline" onPress={() => setEditPriceOpen(false)} disabled={isSavingPrice}>
              <Text>Batal</Text>
            </Button>
            <Button onPress={handleSavePrice} disabled={isSavingPrice}>
              <Text>{isSavingPrice ? "Menyimpan..." : "Simpan Perubahan"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BatchSerialRegisterModal open={batchSnOpen} onClose={() => setBatchSnOpen(false)} allowNonSerial />
      <ConvertNonSerialDialog
        open={!!convertTarget}
        onOpenChange={(v) => !v && setConvertTarget(null)}
        product={convertTarget}
        currentStockQty={convertTarget ? getProductStock(convertTarget) : 0}
        toast={toast}
        onSuccess={async () => {
          if (refreshModule) {
            await Promise.all([
              refreshModule("products"),
              refreshModule("serials"),
              refreshModule("stockSummary"),
            ]);
          }
        }}
      />
    </View>
  );
}

