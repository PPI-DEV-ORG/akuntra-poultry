import * as React from "react";
import { View, Pressable, ScrollView } from "react-native";
import { ArrowLeft, Plus, Pencil, Trash2, Package, RefreshCw } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { PageHeader, FormField } from "@/components/akuntra/basics";
import { DataTable } from "@/components/akuntra/data-table";
import { ConfirmDialog, ProductSelect } from "@/components/akuntra/dialogs";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { useApp } from "@/store/app-store";
import { api } from "@/services/api";
import { colors } from "@/tokens";
import { formatDecimalId, parseDecimalId, rupiah } from "@/lib/format";

export interface ProductBundleItemRow {
  id?: number;
  productId: number;
  qty: number;
  unitPrice: number | null;
  notes?: string | null;
  sortOrder?: number;
  product: {
    id: number;
    sku: string;
    name: string;
    brand?: string | null;
    unit: string;
    hasSerial: boolean;
    type?: string | null;
    purchasePrice?: number;
    status?: string;
  };
}

export interface ProductBundleRow {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  status: "AKTIF" | "NONAKTIF";
  itemCount: number;
  totalPrice: number | null;
  items: ProductBundleItemRow[];
}

type DraftBundleItem = {
  key: string;
  productId: number;
  sku: string;
  name: string;
  brand: string;
  unit: string;
  hasSerial: boolean;
  isService: boolean;
  qty: string;
  unitPrice: string;
  notes: string;
};

interface MasterPaketProdukViewProps {
  onBack: () => void;
  toast: (msg: string, type?: "success" | "danger" | "info" | "warning") => void;
}

export function MasterPaketProdukView({ onBack, toast }: MasterPaketProdukViewProps) {
  const { can } = useApp();
  const canCreate = can("products", "C");
  const canUpdate = can("products", "U");
  const canSeePrice = can("products", "P") || can("quotations", "L") || can("invoices", "L");

  const [bundles, setBundles] = React.useState<ProductBundleRow[]>([]);
  const [loading, setLoading] = React.useState(false);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<number | null>(null);
  const [saving, setSaving] = React.useState(false);

  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [status, setStatus] = React.useState<"AKTIF" | "NONAKTIF">("AKTIF");
  const [draftItems, setDraftItems] = React.useState<DraftBundleItem[]>([]);

  const [deleteTarget, setDeleteTarget] = React.useState<ProductBundleRow | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [detailTarget, setDetailTarget] = React.useState<ProductBundleRow | null>(null);

  const loadBundles = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<any>("GET", "/product-bundles?limit=200");
      const list = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
      setBundles(list);
    } catch (e: any) {
      toast(e?.message || "Gagal memuat daftar paket produk.", "danger");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  React.useEffect(() => {
    let cancelled = false;
    api<any>("GET", "/product-bundles?limit=200")
      .then((res) => {
        if (cancelled) return;
        const list = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
        setBundles(list);
      })
      .catch((e: any) => {
        if (!cancelled) toast(e?.message || "Gagal memuat daftar paket produk.", "danger");
      });
    return () => {
      cancelled = true;
    };
  }, [toast]);

  const openCreate = () => {
    setEditingId(null);
    setCode("");
    setName("");
    setDescription("");
    setStatus("AKTIF");
    setDraftItems([]);
    setFormOpen(true);
  };

  const openEdit = (b: ProductBundleRow) => {
    setEditingId(b.id);
    setCode(b.code || "");
    setName(b.name || "");
    setDescription(b.description || "");
    setStatus(b.status === "NONAKTIF" ? "NONAKTIF" : "AKTIF");
    setDraftItems(
      (b.items ?? []).map((it, idx) => ({
        key: `it-${it.id ?? idx}-${it.productId}`,
        productId: Number(it.productId),
        sku: it.product?.sku || "",
        name: it.product?.name || "",
        brand: it.product?.brand || "",
        unit: it.product?.unit || "unit",
        hasSerial: !!it.product?.hasSerial,
        isService: it.product?.type === "JASA",
        qty: String(it.qty ?? 1),
        unitPrice:
          it.unitPrice != null
            ? formatDecimalId(it.unitPrice)
            : it.product?.purchasePrice
              ? formatDecimalId(it.product.purchasePrice)
              : "",
        notes: it.notes || "",
      })),
    );
    setFormOpen(true);
  };

  const handleAddProduct = (prod: any) => {
    if (!prod) return;
    const pid = Number(prod.id);
    if (!pid) return;
    const existsIdx = draftItems.findIndex((d) => d.productId === pid);
    if (existsIdx >= 0) {
      setDraftItems((prev) =>
        prev.map((d, idx) =>
          idx === existsIdx ? { ...d, qty: String((Number(d.qty) || 0) + 1) } : d,
        ),
      );
      toast(`Qty "${prod.nama || prod.name}" ditambah 1.`, "info");
      return;
    }
    const defaultPrice = Number(prod.hargaJual ?? prod.hargaBeli ?? prod.purchasePrice ?? 0);
    setDraftItems((prev) => [
      ...prev,
      {
        key: `new-${Date.now()}-${pid}`,
        productId: pid,
        sku: String(prod.sku || ""),
        name: String(prod.nama || prod.name || ""),
        brand: String(prod.brand || prod.merek || ""),
        unit: String(prod.satuan || prod.unit || "unit"),
        hasSerial: !!(prod.berSN ?? prod.hasSerial),
        isService: prod.type === "JASA" || prod.jenisItem === "Jasa",
        qty: "1",
        unitPrice: defaultPrice > 0 ? formatDecimalId(defaultPrice) : "",
        notes: "",
      },
    ]);
  };

  const updateDraftItem = (key: string, patch: Partial<DraftBundleItem>) => {
    setDraftItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  };

  const removeDraftItem = (key: string) => {
    setDraftItems((prev) => prev.filter((it) => it.key !== key));
  };

  const estimatedTotal = React.useMemo(() => {
    return draftItems.reduce((sum, it) => {
      const qty = Math.max(0, Number(String(it.qty).replace(",", ".")) || 0);
      const price = Math.max(0, parseDecimalId(it.unitPrice));
      return sum + qty * price;
    }, 0);
  }, [draftItems]);

  const handleSave = async () => {
    if (!name.trim()) {
      toast("Nama paket produk wajib diisi.", "danger");
      return;
    }
    if (draftItems.length === 0) {
      toast("Tambahkan minimal 1 barang atau jasa ke dalam paket.", "danger");
      return;
    }
    const payloadItems = [];
    for (let i = 0; i < draftItems.length; i++) {
      const it = draftItems[i];
      if (!it) continue;
      const qtyNum = Number(String(it.qty).replace(",", "."));
      if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
        toast(`Qty untuk "${it.name}" harus lebih dari 0.`, "danger");
        return;
      }
      const priceRaw = it.unitPrice.trim();
      const priceNum = priceRaw ? Math.max(0, parseDecimalId(priceRaw)) : null;
      payloadItems.push({
        productId: it.productId,
        qty: qtyNum,
        ...(canSeePrice ? { unitPrice: priceNum } : {}),
        notes: it.notes.trim() || undefined,
        sortOrder: i,
      });
    }

    setSaving(true);
    try {
      const payload = {
        code: code.trim() || undefined,
        name: name.trim(),
        description: description.trim() || undefined,
        status,
        items: payloadItems,
      };
      if (editingId) {
        await api("PATCH", `/product-bundles/${editingId}`, payload);
        toast("Paket produk berhasil diperbarui.", "success");
      } else {
        await api("POST", "/product-bundles", payload);
        toast("Paket produk berhasil dibuat.", "success");
      }
      setFormOpen(false);
      await loadBundles();
    } catch (e: any) {
      toast(e?.message || "Gagal menyimpan paket produk.", "danger");
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api("DELETE", `/product-bundles/${deleteTarget.id}`);
      toast(`Paket "${deleteTarget.name}" berhasil dihapus.`, "success");
      setDeleteTarget(null);
      await loadBundles();
    } catch (e: any) {
      toast(e?.message || "Gagal menghapus paket produk.", "danger");
    } finally {
      setDeleting(false);
    }
  };

  const tableRows = React.useMemo(
    () =>
      bundles.map((b) => ({
        ...b,
        id: String(b.id),
        kode: b.code,
        nama: b.name,
        komponenRingkas:
          (b.items ?? [])
            .map((it) => `${it.qty}x ${it.product?.name ?? "-"}`)
            .join(", ") || "-",
        jumlahKomponen: `${b.itemCount ?? b.items?.length ?? 0} item`,
        totalHargaLabel:
          canSeePrice && b.totalPrice != null ? rupiah(b.totalPrice) : "-",
        statusLabel: b.status === "AKTIF" ? "Aktif" : "Nonaktif",
      })),
    [bundles, canSeePrice],
  );

  return (
    <View className="gap-5">
      <PageHeader
        back
        title="Master Paket Produk (Bundle)"
        subtitle={`${bundles.length} paket tersedia untuk dipilih otomatis di Penawaran, SO, Invoice, & Surat Jalan`}
        action={
          <View className="flex-row flex-wrap items-center gap-2 max-w-full">
            <Button variant="outline" size="sm" onPress={onBack}>
              <ArrowLeft size={15} color={colors.text} />
              <Text className="text-xs">Kembali</Text>
            </Button>
            <Button variant="outline" size="sm" onPress={() => void loadBundles()} disabled={loading}>
              <RefreshCw size={14} color={colors.text} />
              <Text className="text-xs">Muat Ulang</Text>
            </Button>
            {canCreate ? (
              <Button size="sm" onPress={openCreate}>
                <Plus size={15} color={colors.background} />
                <Text className="text-xs">Buat Paket Baru</Text>
              </Button>
            ) : null}
          </View>
        }
      />

      <DataTable
        searchable
        searchPlaceholder="Cari kode paket, nama paket, atau isi barang..."
        columns={[
          { key: "kode", label: "Kode", flex: 1 },
          { key: "nama", label: "Nama Paket", primary: true, flex: 2 },
          { key: "komponenRingkas", label: "Isi Komponen", flex: 3 },
          { key: "jumlahKomponen", label: "Item", flex: 0.8 },
          ...(canSeePrice
            ? [{ key: "totalHargaLabel", label: "Estimasi Harga", flex: 1.2 }]
            : []),
          { key: "statusLabel", label: "Status", fmt: "status" as const, flex: 0.8 },
        ]}
        rows={tableRows}
        pageSize={10}
        onRowPress={(row: any) => {
          const orig = bundles.find((b) => String(b.id) === String(row.id));
          if (orig) setDetailTarget(orig);
        }}
        actionsWidth={canUpdate ? 96 : 64}
        renderActions={(row: any) => {
          const orig = bundles.find((b) => String(b.id) === String(row.id));
          if (!orig || !canUpdate) return null;
          return (
            <View className="flex-row items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className="size-8 rounded-lg"
                onPress={() => openEdit(orig)}
              >
                <Pencil size={14} color={colors.primary} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 rounded-lg hover:bg-danger/10"
                onPress={() => setDeleteTarget(orig)}
              >
                <Trash2 size={14} color={colors.danger} />
              </Button>
            </View>
          );
        }}
      />

      <Dialog open={formOpen} onOpenChange={(v) => !saving && setFormOpen(v)}>
        <DialogContent scrollable className="sm:max-w-2xl md:max-w-3xl max-h-[90vh]">
          <DialogHeader>
            <DialogTitle>
              {editingId ? "Edit Paket Produk" : "Buat Paket Produk Baru"}
            </DialogTitle>
          </DialogHeader>

          <View className="gap-4 py-1">
            <View className="flex-row flex-wrap gap-3">
              <View className="flex-1 min-w-[200px]">
                <FormField label="Nama Paket" required>
                  <Input
                    value={name}
                    onChangeText={setName}
                    placeholder="Contoh: Paket Kamera Outdoor 4 Channel"
                  />
                </FormField>
              </View>
              <View className="w-40">
                <FormField label="Kode Paket (Opsional)">
                  <Input
                    value={code}
                    onChangeText={setCode}
                    placeholder="Auto (PKT-0001)"
                  />
                </FormField>
              </View>
            </View>

            <FormField label="Deskripsi / Keterangan Paket">
              <Textarea
                value={description}
                onChangeText={setDescription}
                placeholder="Contoh: Termasuk 4 kamera outdoor 2MP, 4 set kabel 20m, 1 NVR 4CH, dan adaptor."
                numberOfLines={2}
              />
            </FormField>

            {editingId ? (
              <View className="flex-row items-center gap-2">
                <Text className="text-xs font-medium text-muted-foreground">Status:</Text>
                {(["AKTIF", "NONAKTIF"] as const).map((st) => (
                  <Pressable
                    key={st}
                    onPress={() => setStatus(st)}
                    className={`px-3 py-1.5 rounded-lg border ${
                      status === st
                        ? "bg-primary/10 border-primary"
                        : "bg-card border-border"
                    }`}
                  >
                    <Text
                      className={`text-xs font-semibold ${
                        status === st ? "text-primary" : "text-muted-foreground"
                      }`}
                    >
                      {st === "AKTIF" ? "Aktif" : "Nonaktif"}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            <View className="gap-3 p-3.5 rounded-xl border border-border bg-muted/20">
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-row items-center gap-2">
                  <Package size={15} color={colors.primary} />
                  <Text className="text-sm font-semibold text-foreground">
                    Isi Komponen Paket ({draftItems.length})
                  </Text>
                </View>
                {canSeePrice ? (
                  <Text className="text-xs font-bold text-primary">
                    Total: {rupiah(Math.round(estimatedTotal))}
                  </Text>
                ) : null}
              </View>

              <FormField label="Tambah Barang / Jasa ke Paket">
                <ProductSelect
                  value=""
                  filterNonService={false}
                  onChange={handleAddProduct}
                  placeholder="+ Pilih barang atau jasa dari Master Produk..."
                />
              </FormField>

              {draftItems.length === 0 ? (
                <View className="py-6 items-center justify-center rounded-lg border border-dashed border-border bg-card">
                  <Text className="text-xs text-muted-foreground">
                    Belum ada komponen. Pilih barang/jasa di atas untuk mengisi paket.
                  </Text>
                </View>
              ) : (
                <ScrollView
                  style={{ maxHeight: 300 }}
                  nestedScrollEnabled
                  contentContainerStyle={{ gap: 8 }}
                >
                  {draftItems.map((it, idx) => (
                    <View
                      key={it.key}
                      className="p-3 rounded-lg border border-border bg-card gap-2"
                    >
                      <View className="flex-row items-start justify-between gap-2">
                        <View className="flex-1">
                          <Text className="text-xs font-semibold text-foreground">
                            {idx + 1}. {it.name}
                          </Text>
                          <View className="flex-row flex-wrap items-center gap-1.5 mt-0.5">
                            <Text className="text-[11px] text-muted-foreground">
                              {it.sku || "-"} · {it.brand || "Tanpa Brand"}
                            </Text>
                            <StatusBadge
                              status={
                                it.isService
                                  ? "Jasa"
                                  : it.hasSerial
                                    ? "Ber-SN"
                                    : "Non-SN"
                              }
                            />
                          </View>
                        </View>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 rounded-lg"
                          onPress={() => removeDraftItem(it.key)}
                        >
                          <Trash2 size={14} color={colors.danger} />
                        </Button>
                      </View>

                      <View className="flex-row flex-wrap gap-2">
                        <View className="w-24">
                          <Text className="text-[11px] text-muted-foreground mb-1">
                            Qty ({it.unit})
                          </Text>
                          <Input
                            value={it.qty}
                            onChangeText={(v) => updateDraftItem(it.key, { qty: v })}
                            keyboardType="numeric"
                            placeholder="1"
                          />
                        </View>
                        {canSeePrice ? (
                          <View className="flex-1 min-w-[140px]">
                            <Text className="text-[11px] text-muted-foreground mb-1">
                              Harga Satuan Paket (Rp)
                            </Text>
                            <Input
                              value={it.unitPrice}
                              onChangeText={(v) =>
                                updateDraftItem(it.key, { unitPrice: formatDecimalId(v) })
                              }
                              keyboardType="numeric"
                              placeholder="Opsional (default katalog)"
                            />
                          </View>
                        ) : null}
                        <View className="flex-1 min-w-[140px]">
                          <Text className="text-[11px] text-muted-foreground mb-1">
                            Catatan (Opsional)
                          </Text>
                          <Input
                            value={it.notes}
                            onChangeText={(v) => updateDraftItem(it.key, { notes: v })}
                            placeholder="Mis. kabel 20m"
                          />
                        </View>
                      </View>
                    </View>
                  ))}
                </ScrollView>
              )}
            </View>
          </View>

          <DialogFooter>
            <Button variant="outline" onPress={() => setFormOpen(false)} disabled={saving}>
              <Text>Batal</Text>
            </Button>
            <Button onPress={() => void handleSave()} disabled={saving}>
              <Text>{saving ? "Menyimpan..." : editingId ? "Simpan Perubahan" : "Simpan Paket"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!detailTarget} onOpenChange={(v) => !v && setDetailTarget(null)}>
        <DialogContent scrollable className="sm:max-w-2xl md:max-w-3xl max-h-[88vh]">
          <DialogHeader>
            <DialogTitle>{detailTarget?.name || "Detail Paket Produk"}</DialogTitle>
          </DialogHeader>
          {detailTarget ? (
            <View className="gap-4 py-1">
              <View className="flex-row flex-wrap items-center justify-between gap-2 p-3 rounded-xl border border-border bg-muted/20">
                <View className="gap-0.5">
                  <Text className="text-xs text-muted-foreground">
                    Kode: <Text className="font-semibold text-foreground">{detailTarget.code}</Text>
                  </Text>
                  {detailTarget.description ? (
                    <Text className="text-xs text-muted-foreground">
                      {detailTarget.description}
                    </Text>
                  ) : null}
                </View>
                <View className="flex-row items-center gap-2">
                  <StatusBadge status={detailTarget.status === "AKTIF" ? "Aktif" : "Nonaktif"} />
                  {canSeePrice && detailTarget.totalPrice != null ? (
                    <Text className="text-sm font-bold text-primary">
                      {rupiah(detailTarget.totalPrice)}
                    </Text>
                  ) : null}
                </View>
              </View>

              <View className="rounded-xl border border-border overflow-hidden">
                <View className="flex-row items-center bg-muted/40 px-3 py-2 border-b border-border">
                  <Text className="flex-[2.2] text-[11px] font-semibold text-muted-foreground">
                    Barang / Jasa
                  </Text>
                  <Text className="w-20 text-right text-[11px] font-semibold text-muted-foreground">
                    Qty
                  </Text>
                  {canSeePrice ? (
                    <>
                      <Text className="w-28 text-right text-[11px] font-semibold text-muted-foreground">
                        Harga Satuan
                      </Text>
                      <Text className="w-28 text-right text-[11px] font-semibold text-muted-foreground">
                        Subtotal
                      </Text>
                    </>
                  ) : null}
                </View>
                <ScrollView style={{ maxHeight: 300 }} nestedScrollEnabled>
                  {(detailTarget.items ?? []).map((it, idx) => {
                    const price =
                      it.unitPrice != null
                        ? Number(it.unitPrice)
                        : Number(it.product?.purchasePrice ?? 0);
                    const sub = Number(it.qty ?? 0) * price;
                    return (
                      <View
                        key={`${it.id ?? idx}-${it.productId}`}
                        className="flex-row items-center px-3 py-2.5 border-b border-border/60 bg-card"
                      >
                        <View className="flex-[2.2] pr-2">
                          <Text className="text-xs font-semibold text-foreground">
                            {idx + 1}. {it.product?.name ?? "-"}
                          </Text>
                          <Text className="text-[11px] text-muted-foreground">
                            {it.product?.sku || "-"} · {it.product?.brand || "Tanpa Brand"} ·{" "}
                            {it.product?.type === "JASA"
                              ? "Jasa"
                              : it.product?.hasSerial
                                ? "Ber-SN"
                                : "Non-SN"}
                            {it.notes ? ` · ${it.notes}` : ""}
                          </Text>
                        </View>
                        <Text className="w-20 text-right text-xs font-medium text-foreground">
                          {it.qty} {it.product?.unit || "unit"}
                        </Text>
                        {canSeePrice ? (
                          <>
                            <Text className="w-28 text-right text-xs text-muted-foreground">
                              {rupiah(price)}
                            </Text>
                            <Text className="w-28 text-right text-xs font-semibold text-foreground">
                              {rupiah(sub)}
                            </Text>
                          </>
                        ) : null}
                      </View>
                    );
                  })}
                </ScrollView>
              </View>
            </View>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onPress={() => setDetailTarget(null)}>
              <Text>Tutup</Text>
            </Button>
            {canUpdate && detailTarget ? (
              <Button
                onPress={() => {
                  const target = detailTarget;
                  setDetailTarget(null);
                  openEdit(target);
                }}
              >
                <Pencil size={14} color={colors.background} />
                <Text>Edit Harga & Barang</Text>
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(v) => !deleting && !v && setDeleteTarget(null)}
        title="Hapus Paket Produk?"
        description={`Paket "${deleteTarget?.name ?? ""}" akan dihapus permanen. Dokumen lama yang pernah memakai paket ini tidak terpengaruh.`}
        confirmLabel={deleting ? "Menghapus..." : "Ya, Hapus"}
        destructive
        onConfirm={() => void handleConfirmDelete()}
      />
    </View>
  );
}
