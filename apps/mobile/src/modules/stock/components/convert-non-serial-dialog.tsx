import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { AlertTriangle, RefreshCw } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/akuntra/basics";
import { PRODUCT_UNITS, SearchableSelect } from "@/components/akuntra/dialogs";
import { api } from "@/services/api";
import { rupiah } from "@/lib/format";
import { colors } from "@/tokens";

interface ConvertNonSerialDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: any | null;
  currentStockQty?: number;
  onSuccess?: (res: any) => Promise<void> | void;
  toast: (msg: string, type?: "success" | "danger" | "info" | "warning") => void;
}

export function ConvertNonSerialDialog({
  open,
  onOpenChange,
  product,
  currentStockQty = 0,
  onSuccess,
  toast,
}: ConvertNonSerialDialogProps) {
  const [mode, setMode] = React.useState<"CONVERT_STOCK" | "CLEAR_STOCK">("CONVERT_STOCK");
  const [newUnit, setNewUnit] = React.useState("meter");
  const [multiplier, setMultiplier] = React.useState("1");
  const [submitting, setSubmitting] = React.useState(false);

  const syncKey = `${open}:${product?.id ?? ""}`;
  const [prevSyncKey, setPrevSyncKey] = React.useState(syncKey);
  if (syncKey !== prevSyncKey) {
    setPrevSyncKey(syncKey);
    if (open && product) {
      setMode("CONVERT_STOCK");
      setNewUnit(String(product.satuan ?? product.unit ?? "unit"));
      setMultiplier("1");
      setSubmitting(false);
    }
  }

  const parsedMultiplier = Math.max(1, Number(multiplier.replace(/\D/g, "")) || 1);
  const oldUnit = String(product?.satuan ?? product?.unit ?? "unit");
  const oldPrice = Number(product?.hargaBeli ?? product?.purchasePrice ?? 0);
  const previewQty = currentStockQty * parsedMultiplier;
  const previewPrice = parsedMultiplier > 1 && oldPrice > 0 ? oldPrice / parsedMultiplier : oldPrice;

  const unitOptions = React.useMemo(() => {
    const set = new Set<string>([...PRODUCT_UNITS]);
    if (oldUnit) set.add(oldUnit);
    if (newUnit) set.add(newUnit);
    return Array.from(set);
  }, [oldUnit, newUnit]);

  async function handleConfirm() {
    if (!product?.id) return;
    const cleanUnit = newUnit.trim() || oldUnit;
    setSubmitting(true);
    try {
      const res = await api<any>("POST", `/products/${product.id}/convert-to-non-serial`, {
        mode,
        newUnit: cleanUnit,
        multiplier: mode === "CONVERT_STOCK" ? parsedMultiplier : 1,
      });
      const deletedCount = Number(res?.deletedSerialCount ?? 0);
      const keptCount = Number(res?.keptHistoricalSerialCount ?? 0);
      const summary =
        mode === "CLEAR_STOCK"
          ? `Barang diubah ke Non-SN (${cleanUnit}), ${deletedCount} SN dihapus, stok dijadikan 0.`
          : `Barang diubah ke Non-SN (${cleanUnit}), ${deletedCount} SN dikonversi menjadi ${Number(res?.totalNewQty ?? previewQty)} ${cleanUnit}.`;
      toast(
        keptCount > 0 ? `${summary} (${keptCount} SN historis tetap diarsipkan)` : summary,
        "success",
      );
      onOpenChange(false);
      await onSuccess?.(res);
    } catch (err: any) {
      toast(err?.message || "Gagal mengubah barang ke Non-SN", "danger");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !submitting && onOpenChange(v)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ubah Barang Ber-SN ke Non-SN</DialogTitle>
        </DialogHeader>

        <ScrollView className="max-h-[70vh]" contentContainerStyle={{ paddingBottom: 8 }}>
          <View className="gap-3.5 py-1">
            <View className="bg-muted/40 border-border/60 rounded-lg border p-3 gap-0.5">
              <Text className="text-xs text-muted-foreground">Barang yang akan diubah:</Text>
              <Text className="text-sm font-bold text-foreground">{product?.nama || product?.name || "-"}</Text>
              <Text className="text-xs font-mono text-primary">
                SKU: {product?.sku || "-"} · Stok saat ini: {currentStockQty} {oldUnit}
              </Text>
            </View>

            <View className="gap-2">
              <Text className="text-xs font-semibold text-foreground">Pilih Cara Konversi Stok</Text>
              <Pressable
                onPress={() => setMode("CONVERT_STOCK")}
                className={`rounded-xl border p-3 gap-1 ${
                  mode === "CONVERT_STOCK"
                    ? "border-primary bg-primary/10"
                    : "border-border bg-card"
                }`}
              >
                <Text className="text-xs font-bold text-foreground">
                  Konversi Stok SN ke Non-SN (Disarankan)
                </Text>
                <Text className="text-[11px] text-muted-foreground">
                  SN di gudang dihapus dan jumlahnya dipindah ke saldo Non-SN. Bisa sekalian ubah satuan &amp; faktor pengali (mis. 1 roll → 100 meter) tanpa mengubah total nilai COA.
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setMode("CLEAR_STOCK")}
                className={`rounded-xl border p-3 gap-1 ${
                  mode === "CLEAR_STOCK"
                    ? "border-danger bg-danger/10"
                    : "border-border bg-card"
                }`}
              >
                <Text className="text-xs font-bold text-danger">
                  Hapus Semua SN di Gudang &amp; Jadikan Stok 0
                </Text>
                <Text className="text-[11px] text-muted-foreground">
                  Khusus koreksi barang salah input. Semua SN di gudang (tanpa riwayat keluar) dihapus dan saldo dijadikan 0.
                </Text>
              </Pressable>
            </View>

            <FormField label="Satuan Baru" required>
              <SearchableSelect
                value={newUnit}
                onChange={setNewUnit}
                options={unitOptions}
                placeholder="Pilih satuan (mis. meter, pcs, unit)..."
              />
            </FormField>

            {mode === "CONVERT_STOCK" ? (
              <>
                <FormField
                  label={`Faktor Konversi (1 ${oldUnit} = berapa ${newUnit || "satuan baru"}?)`}
                  hint="Isi 1 jika satuan tidak berubah. Isi 100 jika 1 roll = 100 meter."
                >
                  <Input
                    value={multiplier}
                    onChangeText={(v) => setMultiplier(v.replace(/\D/g, ""))}
                    keyboardType="numeric"
                    placeholder="Contoh: 100"
                  />
                </FormField>

                <View className="bg-primary/5 border-primary/25 rounded-lg border p-3 gap-1">
                  <Text className="text-xs font-semibold text-foreground">Ringkasan Hasil Konversi:</Text>
                  <Text className="text-xs text-foreground">
                    Stok: <Text className="font-bold text-primary">{currentStockQty} {oldUnit}</Text> →{" "}
                    <Text className="font-bold text-primary">{previewQty} {newUnit || oldUnit}</Text>
                  </Text>
                  {oldPrice > 0 && parsedMultiplier > 1 ? (
                    <Text className="text-xs text-muted-foreground">
                      Harga beli/HPP: {rupiah(oldPrice)}/{oldUnit} → {rupiah(previewPrice)}/{newUnit || oldUnit} (total valuasi tetap sama)
                    </Text>
                  ) : null}
                </View>
              </>
            ) : (
              <View className="bg-warning/10 border-warning/30 flex-row items-start gap-2 rounded-lg border p-3">
                <AlertTriangle size={15} color={colors.warning} style={{ marginTop: 1 }} />
                <Text className="flex-1 text-[11px] text-foreground">
                  Peringatan: Opsi ini mengosongkan stok fisik tanpa membuat jurnal penyesuaian COA. Gunakan hanya untuk barang salah input.
                </Text>
              </View>
            )}

            <Text className="text-[11px] text-muted-foreground">
              Catatan: SN yang sudah pernah dikirim/terpasang tetap disimpan sebagai arsip historis. Barang dengan SN berstatus RESERVED atau DIPINJAM tidak bisa dikonversi sebelum reservasi dibatalkan.
            </Text>
          </View>
        </ScrollView>

        <DialogFooter>
          <Button variant="outline" onPress={() => onOpenChange(false)} disabled={submitting}>
            <Text>Batal</Text>
          </Button>
          <Button
            variant={mode === "CLEAR_STOCK" ? "destructive" : "default"}
            onPress={() => void handleConfirm()}
            disabled={submitting}
          >
            <RefreshCw size={14} color={colors.background} />
            <Text>{submitting ? "Memproses..." : "Ubah ke Non-SN"}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
