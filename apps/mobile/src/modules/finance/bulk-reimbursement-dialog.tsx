import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Check, Wallet } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { FormField } from "@/components/akuntra/basics";
import { SearchableSelect } from "@/components/akuntra/dialogs";
import { FileUploader, type FileUploaderHandle } from "@/components/akuntra/file-uploader";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { getKasBankAccounts } from "@/lib/accounting";
import { rupiah } from "@/lib/format";
import { api } from "@/services/api";
import { useApp } from "@/store/app-store";
import { colors } from "@/tokens";

export type BulkReimbursementItem = {
  id: string;
  tanggal: string;
  kategori?: string;
  alasan?: string;
  nominal: number;
  status: string;
};

export function BulkReimbursementDialog({
  open,
  onOpenChange,
  reporterName,
  reporterBank,
  items,
  initialSelectedIds,
  onPaid,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  reporterName: string;
  reporterBank?: string | null;
  items: BulkReimbursementItem[];
  initialSelectedIds?: string[];
  onPaid: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <BulkReimbursementInner
          reporterName={reporterName}
          reporterBank={reporterBank}
          items={items}
          initialSelectedIds={initialSelectedIds}
          onClose={() => onOpenChange(false)}
          onPaid={onPaid}
        />
      ) : null}
    </Dialog>
  );
}

function BulkReimbursementInner({
  reporterName,
  reporterBank,
  items,
  initialSelectedIds,
  onClose,
  onPaid,
}: {
  reporterName: string;
  reporterBank?: string | null;
  items: BulkReimbursementItem[];
  initialSelectedIds?: string[];
  onClose: () => void;
  onPaid: () => void;
}) {
  const { toast } = useApp();
  const kasBankOptions = React.useMemo(() => getKasBankAccounts(), []);
  const [selectedIds, setSelectedIds] = React.useState<string[]>(() =>
    initialSelectedIds && initialSelectedIds.length > 0
      ? initialSelectedIds.filter((id) => items.some((it) => it.id === id))
      : items.map((it) => it.id),
  );
  const [fundSource, setFundSource] = React.useState<string>(() => {
    const def = kasBankOptions.find((o) => o.code === "1000.02" || /bank|mandiri/i.test(o.rawName)) ?? kasBankOptions[0];
    return def?.code || "1000.02";
  });
  const [adminFee, setAdminFee] = React.useState("");
  const [note, setNote] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const fileHandle = React.useRef<FileUploaderHandle | null>(null);

  const selectedItems = items.filter((it) => selectedIds.includes(it.id));
  const totalAmount = selectedItems.reduce((s, it) => s + Math.round(Number(it.nominal || 0)), 0);
  const adminFeeNum = Number(adminFee.replace(/\D/g, "")) || 0;
  const totalTransferred = totalAmount + adminFeeNum;

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  async function handleSubmit() {
    if (selectedItems.length === 0) {
      toast("Pilih minimal 1 pengeluaran untuk dibayar", "danger");
      return;
    }
    setSubmitting(true);
    try {
      const paidFileId = (await fileHandle.current?.flush()) ?? undefined;
      const selectedAcc = kasBankOptions.find((o) => o.code === fundSource) || kasBankOptions[0];
      const isCash = selectedAcc?.code === "1000.01" || /kas/i.test(selectedAcc?.rawName || "");
      const paymentMethod = isCash ? "Kas Kecil" : "Transfer Bank";

      await api("POST", "/expenses/bulk-pay-reimbursement", {
        expenseIds: selectedItems.map((it) => Number(it.id)),
        paidAccountCode: selectedAcc?.code || fundSource,
        paymentMethod,
        ...(paidFileId ? { paidFileId } : {}),
        ...(adminFeeNum > 0 ? { adminFee: adminFeeNum } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast(`${selectedItems.length} reimbursement (${rupiah(totalAmount)}) untuk ${reporterName} berhasil dibayar`);
      onPaid();
      onClose();
    } catch (e: any) {
      toast(e?.message || "Gagal membayar reimbursement sekaligus", "danger");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <DialogContent scrollable className="w-[95vw] sm:max-w-lg max-h-[90vh]">
      <DialogHeader>
        <DialogTitle>Bayar Reimbursement Sekaligus</DialogTitle>
        <DialogDescription>
          Pelapor: <Text className="font-semibold text-foreground">{reporterName}</Text> ·{" "}
          <Text className="font-semibold text-primary">{selectedItems.length} klaim dipilih</Text>
        </DialogDescription>
      </DialogHeader>

      <View className="gap-3 py-1">
        <View className="bg-panel/60 border-border rounded-xl border p-3 gap-1">
          <Text className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Tujuan Transfer ({reporterName})
          </Text>
          <Text className="text-sm font-semibold text-foreground" selectable>
            {reporterBank && reporterBank !== "-"
              ? reporterBank
              : "Belum mengisi nomor rekening / e-wallet di Data Pengguna"}
          </Text>
        </View>

        <View className="gap-1.5">
          <View className="flex-row items-center justify-between">
            <Text className="text-xs font-semibold text-foreground">
              Rincian Klaim ({selectedItems.length}/{items.length})
            </Text>
            <View className="flex-row items-center gap-3">
              <Pressable onPress={() => setSelectedIds(items.map((it) => it.id))}>
                <Text className="text-xs font-semibold text-primary">Pilih semua</Text>
              </Pressable>
              {selectedIds.length > 0 ? (
                <Pressable onPress={() => setSelectedIds([])}>
                  <Text className="text-xs text-muted-foreground">Kosongkan</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <ScrollView nestedScrollEnabled className="max-h-48 rounded-xl border border-border bg-background">
            {items.map((it, idx) => {
              const checked = selectedIds.includes(it.id);
              return (
                <Pressable
                  key={it.id}
                  onPress={() => toggleItem(it.id)}
                  className={`flex-row items-start gap-2.5 px-3 py-2.5 ${idx > 0 ? "border-t border-border/70" : ""} ${checked ? "bg-primary/5" : ""}`}
                >
                  <View
                    className={`w-4 h-4 mt-0.5 rounded border items-center justify-center shrink-0 ${
                      checked ? "bg-primary border-primary" : "border-border"
                    }`}
                  >
                    {checked ? <Check size={11} color="#fff" /> : null}
                  </View>
                  <View className="flex-1 min-w-0 gap-0.5">
                    <View className="flex-row items-center justify-between gap-2">
                      <Text className="text-xs font-semibold text-foreground flex-1" numberOfLines={1}>
                        {it.alasan || it.kategori || `Pengeluaran #${it.id}`}
                      </Text>
                      <Text className="text-xs font-bold text-foreground shrink-0">{rupiah(it.nominal)}</Text>
                    </View>
                    <View className="flex-row flex-wrap items-center justify-between gap-1.5">
                      <Text className="text-[11px] text-muted-foreground">
                        #{it.id} · {it.tanggal}{it.kategori ? ` · ${it.kategori}` : ""}
                      </Text>
                      <StatusBadge status={it.status} />
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <View className="rounded-xl border border-primary/30 bg-primary/5 p-3 gap-1">
          <View className="flex-row items-center justify-between">
            <View className="flex-row items-center gap-1.5">
              <Wallet size={14} color={colors.primary} />
              <Text className="text-xs font-semibold text-foreground">Total Reimbursement</Text>
            </View>
            <Text className="text-base font-bold text-primary">{rupiah(totalAmount)}</Text>
          </View>
          {adminFeeNum > 0 ? (
            <View className="flex-row items-center justify-between">
              <Text className="text-[11px] text-muted-foreground">Total kas/bank keluar (+ adm {rupiah(adminFeeNum)})</Text>
              <Text className="text-xs font-semibold text-foreground">{rupiah(totalTransferred)}</Text>
            </View>
          ) : null}
        </View>

        <FormField label="Akun Kas / Bank (CoA)" required>
          <SearchableSelect
            value={
              kasBankOptions.find((o) => o.code === fundSource)?.name ||
              kasBankOptions[0]?.name ||
              ""
            }
            options={kasBankOptions.map((o) => o.name)}
            onChange={(val) => {
              const match = kasBankOptions.find((o) => o.name === val || val.includes(o.code));
              if (match) setFundSource(match.code);
            }}
            placeholder="Pilih akun Kas / Bank..."
          />
        </FormField>

        <FormField
          label="Biaya Admin Bank (Rp, opsional)"
          hint="Dicatat 1x ke COA Biaya Adm Bank (7200.01) untuk seluruh transfer ini"
        >
          <Input
            value={adminFee}
            onChangeText={(v) => {
              const digits = v.replace(/\D/g, "");
              setAdminFee(digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".") : "");
            }}
            keyboardType="numeric"
            placeholder="0"
          />
        </FormField>

        <FormField label="Bukti Transfer (1 foto / PDF untuk semua klaim)">
          <FileUploader
            label="Upload Bukti Transfer Bank / E-Wallet"
            kind="semua"
            category="foto-struk"
            handleRef={(h) => {
              fileHandle.current = h;
            }}
          />
        </FormField>

        <FormField label="Catatan / Referensi Transfer (Opsional)">
          <Input
            value={note}
            onChangeText={setNote}
            placeholder="Contoh: TRF-BCA-981290 / Reimburse mingguan"
          />
        </FormField>
      </View>

      <DialogFooter>
        <Button variant="outline" onPress={onClose} disabled={submitting}>
          <Text>Batal</Text>
        </Button>
        <Button onPress={() => void handleSubmit()} disabled={submitting || selectedItems.length === 0} loading={submitting}>
          <Check size={15} color={colors.background} />
          <Text className="text-white font-semibold">
            {submitting ? "Memproses..." : `Bayar ${selectedItems.length} Klaim (${rupiah(totalAmount)})`}
          </Text>
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
