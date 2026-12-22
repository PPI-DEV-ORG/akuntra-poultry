import * as React from "react";
import { View, ScrollView, Pressable } from "react-native";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/text";
import { FormField } from "@/components/akuntra/basics";
import { FileUploader } from "@/components/akuntra/file-uploader";
import { api } from "@/services/api";
import { useApp } from "@/store/app-store";
import { cn } from "@/lib/utils";
import type { LendingCondition, LendingTransactionRecord } from "./types";

const CONDITION_OPTIONS: { value: LendingCondition; label: string }[] = [
  { value: "BAIK", label: "Baik" },
  { value: "RUSAK_RINGAN", label: "Rusak Ringan" },
  { value: "RUSAK_BERAT", label: "Rusak Berat" },
  { value: "HILANG", label: "Hilang" },
];

export function LendingHandoverDialog({
  open,
  onOpenChange,
  loan,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  loan: LendingTransactionRecord | null;
  onDone: () => void;
}) {
  const { toast } = useApp();
  const [notes, setNotes] = React.useState("");
  const [photoIds, setPhotoIds] = React.useState<number[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [prevKey, setPrevKey] = React.useState("");
  const curKey = `${open}:${loan?.id ?? 0}`;
  if (curKey !== prevKey) {
    setPrevKey(curKey);
    if (open) {
      setNotes("");
      setPhotoIds([]);
    }
  }

  async function handleConfirm() {
    if (!loan) return;
    setSaving(true);
    try {
      await api("POST", `/lending/${loan.id}/handover`, {
        handoverNotes: notes.trim() || undefined,
        handoverPhotoIds: photoIds.length > 0 ? photoIds : undefined,
      });
      toast(`Serah terima ${loan.loanNumber} dicatat. Status: Dipinjam.`);
      onOpenChange(false);
      onDone();
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Gagal mencatat serah terima", "danger");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Serah Terima Barang — {loan?.loanNumber}</DialogTitle>
          <Text className="text-xs text-muted-foreground">
            Konfirmasi penyerahan fisik barang kepada {loan?.borrowerName}. Stok akan otomatis ditandai sedang dipinjam.
          </Text>
        </DialogHeader>
        <View className="gap-3">
          <FormField label="Catatan Kondisi Awal / Serah Terima">
            <Textarea value={notes} onChangeText={setNotes} placeholder="mis. Semua barang dicek lengkap dan berfungsi baik" numberOfLines={3} />
          </FormField>
          <FormField label="Foto Bukti Serah Terima (Opsional)">
            <FileUploader
              label={photoIds.length > 0 ? `${photoIds.length} foto terlampir — tambah foto` : "Ambil / Pilih Foto Bukti"}
              kind="foto"
              autoFlush
              onUploaded={(fileId) => {
                setPhotoIds((prev) => [...prev, fileId]);
                toast("Foto serah terima diunggah.");
              }}
            />
          </FormField>
        </View>
        <DialogFooter className="flex-row justify-end gap-2 pt-3">
          <Button variant="ghost" size="sm" onPress={() => onOpenChange(false)}>
            <Text className="text-xs">Batal</Text>
          </Button>
          <Button size="sm" disabled={saving} onPress={handleConfirm}>
            <Text className="text-xs font-semibold text-primary-foreground">
              {saving ? "Memproses..." : "Konfirmasi Serah Terima"}
            </Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface ReturnLineState {
  lendingItemId: number;
  productName: string;
  remaining: number;
  qtyReturned: string;
  conditionStatus: LendingCondition;
  damageNotes: string;
  photoFileIds: number[];
}

export function LendingReturnDialog({
  open,
  onOpenChange,
  loan,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  loan: LendingTransactionRecord | null;
  onDone: () => void;
}) {
  const { toast } = useApp();
  const [remarks, setRemarks] = React.useState("");
  const [rows, setRows] = React.useState<ReturnLineState[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [prevKey, setPrevKey] = React.useState("");
  const curKey = `${open}:${loan?.id ?? 0}:${loan?.items.length ?? 0}`;
  if (curKey !== prevKey) {
    setPrevKey(curKey);
    if (open && loan) {
      setRemarks("");
      const activeRows: ReturnLineState[] = loan.items
        .map((it) => {
          const rem = Math.max(0, it.qtyBorrowed - it.qtyReturned - it.qtyLostDamaged);
          return {
            lendingItemId: it.id,
            productName: `${it.product?.name || "Barang"}${it.serialNumber ? ` (SN: ${it.serialNumber})` : ""}`,
            remaining: rem,
            qtyReturned: String(rem),
            conditionStatus: "BAIK" as LendingCondition,
            damageNotes: "",
            photoFileIds: [],
          };
        })
        .filter((r) => r.remaining > 0);
      setRows(activeRows);
    }
  }

  function updateRow(id: number, patch: Partial<ReturnLineState>) {
    setRows((prev) => prev.map((r) => (r.lendingItemId === id ? { ...r, ...patch } : r)));
  }

  async function handleSubmit() {
    if (!loan) return;
    const payloadItems = rows
      .filter((r) => Number(r.qtyReturned) > 0)
      .map((r) => ({
        lendingItemId: r.lendingItemId,
        qtyReturned: Number(r.qtyReturned),
        conditionStatus: r.conditionStatus,
        damageNotes: r.damageNotes.trim() || undefined,
        photoFileIds: r.photoFileIds.length > 0 ? r.photoFileIds : undefined,
      }));
    if (payloadItems.length === 0) return toast("Masukkan minimal 1 jumlah pengembalian", "warning");

    setSaving(true);
    try {
      await api("POST", `/lending/${loan.id}/returns`, {
        remarks: remarks.trim() || undefined,
        items: payloadItems,
      });
      toast(`Pengembalian untuk ${loan.loanNumber} berhasil diverifikasi.`);
      onOpenChange(false);
      onDone();
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Gagal mencatat pengembalian", "danger");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh]">
        <DialogHeader>
          <DialogTitle>Catat Pengembalian — {loan?.loanNumber}</DialogTitle>
          <Text className="text-xs text-muted-foreground">
            Mendukung pengembalian penuh maupun parsial. Barang berkondisi Baik otomatis kembali ke stok tersedia.
          </Text>
        </DialogHeader>
        <ScrollView className="flex-1" showsVerticalScrollIndicator>
          <View className="gap-3 pb-3">
            {rows.map((r) => (
              <View key={r.lendingItemId} className="border border-border rounded-xl p-3 gap-2.5 bg-card">
                <View className="flex-row items-center justify-between gap-2">
                  <Text className="text-xs font-bold text-foreground flex-1">{r.productName}</Text>
                  <Text className="text-xs text-muted-foreground">Sisa: {r.remaining}</Text>
                </View>
                <View className="flex-row flex-wrap gap-2">
                  <View className="w-28">
                    <FormField label="Qty Kembali">
                      <Input
                        value={r.qtyReturned}
                        onChangeText={(v) => updateRow(r.lendingItemId, { qtyReturned: v.replace(/\D/g, "") })}
                        keyboardType="numeric"
                      />
                    </FormField>
                  </View>
                  <View className="flex-1 min-w-[200px]">
                    <FormField label="Kondisi Saat Kembali *">
                      <View className="flex-row flex-wrap gap-1.5">
                        {CONDITION_OPTIONS.map((opt) => {
                          const active = r.conditionStatus === opt.value;
                          return (
                            <Pressable
                              key={opt.value}
                              onPress={() => updateRow(r.lendingItemId, { conditionStatus: opt.value })}
                              className={cn(
                                "px-2.5 py-1.5 rounded-lg border",
                                active ? "bg-primary border-primary" : "bg-panel border-border",
                              )}
                            >
                              <Text
                                className={cn(
                                  "text-xs font-semibold",
                                  active ? "text-primary-foreground" : "text-foreground",
                                )}
                              >
                                {opt.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </FormField>
                  </View>
                </View>
                {r.conditionStatus !== "BAIK" ? (
                  <View className="gap-2">
                    <FormField label="Catatan Kerusakan / Kehilangan *">
                      <Textarea
                        value={r.damageNotes}
                        onChangeText={(v) => updateRow(r.lendingItemId, { damageNotes: v })}
                        placeholder="Jelaskan detail kerusakan atau kronologi kehilangan..."
                        numberOfLines={2}
                      />
                    </FormField>
                    <FileUploader
                      label={r.photoFileIds.length > 0 ? `${r.photoFileIds.length} foto bukti` : "Unggah Foto Bukti Kerusakan"}
                      kind="foto"
                      autoFlush
                      onUploaded={(fileId) => {
                        updateRow(r.lendingItemId, { photoFileIds: [...r.photoFileIds, fileId] });
                        toast("Foto bukti diunggah.");
                      }}
                    />
                  </View>
                ) : null}
              </View>
            ))}

            <FormField label="Catatan Pengembalian (Opsional)">
              <Textarea value={remarks} onChangeText={setRemarks} placeholder="Catatan umum penerimaan kembali..." numberOfLines={2} />
            </FormField>
          </View>
        </ScrollView>
        <DialogFooter className="flex-row justify-end gap-2 pt-3 border-t border-border">
          <Button variant="ghost" size="sm" onPress={() => onOpenChange(false)}>
            <Text className="text-xs">Batal</Text>
          </Button>
          <Button size="sm" disabled={saving} onPress={handleSubmit}>
            <Text className="text-xs font-semibold text-primary-foreground">
              {saving ? "Menyimpan..." : "Verifikasi Pengembalian"}
            </Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LendingExtensionDialog({
  open,
  onOpenChange,
  loan,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  loan: LendingTransactionRecord | null;
  onDone: () => void;
}) {
  const { toast } = useApp();
  const [requestedDueDate, setRequestedDueDate] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [prevKey, setPrevKey] = React.useState("");
  const curKey = `${open}:${loan?.id ?? 0}:${loan?.dueDate ?? ""}`;
  if (curKey !== prevKey) {
    setPrevKey(curKey);
    if (open && loan) {
      const base = new Date(loan.dueDate);
      base.setUTCDate(base.getUTCDate() + 7);
      setRequestedDueDate(base.toISOString().slice(0, 10));
      setReason("");
    }
  }

  async function handleSubmit() {
    if (!loan) return;
    if (!reason.trim()) return toast("Alasan perpanjangan wajib diisi", "warning");
    setSaving(true);
    try {
      await api("POST", `/lending/${loan.id}/extensions`, {
        requestedDueDate,
        reason: reason.trim(),
      });
      toast("Pengajuan perpanjangan dikirim ke Approver.");
      onOpenChange(false);
      onDone();
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Gagal mengajukan perpanjangan", "danger");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Ajukan Perpanjangan — {loan?.loanNumber}</DialogTitle>
          <Text className="text-xs text-muted-foreground">
            Jatuh tempo saat ini: {loan ? String(loan.dueDate).slice(0, 10) : "-"}
          </Text>
        </DialogHeader>
        <View className="gap-3">
          <FormField label="Tanggal Jatuh Tempo Baru (YYYY-MM-DD) *">
            <Input value={requestedDueDate} onChangeText={setRequestedDueDate} placeholder="2027-01-05" />
          </FormField>
          <FormField label="Alasan Perpanjangan *">
            <Textarea value={reason} onChangeText={setReason} placeholder="Jelaskan alasan perpanjangan waktu pinjam..." numberOfLines={3} />
          </FormField>
        </View>
        <DialogFooter className="flex-row justify-end gap-2 pt-3">
          <Button variant="ghost" size="sm" onPress={() => onOpenChange(false)}>
            <Text className="text-xs">Batal</Text>
          </Button>
          <Button size="sm" disabled={saving} onPress={handleSubmit}>
            <Text className="text-xs font-semibold text-primary-foreground">
              {saving ? "Mengirim..." : "Ajukan Perpanjangan"}
            </Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
