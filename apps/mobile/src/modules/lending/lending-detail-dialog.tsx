import * as React from "react";
import { View, ScrollView, Pressable } from "react-native";
import {
  Bell,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Printer,
  RotateCcw,
  Send,
  XCircle,
} from "lucide-react-native";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { Input } from "@/components/ui/input";
import { api, downloadLendingReceiptPdf } from "@/services/api";
import { useApp } from "@/store/app-store";
import { cn } from "@/lib/utils";
import {
  LENDING_CONDITION_META,
  LENDING_STATUS_META,
  type LendingTransactionRecord,
} from "./types";

type DetailTab = "summary" | "returns" | "extensions" | "audit";

export function LendingDetailDialog({
  open,
  onOpenChange,
  lendingId,
  onChanged,
  onEdit,
  onOpenHandover,
  onOpenReturn,
  onOpenExtension,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  lendingId: number | null;
  onChanged: () => void;
  onEdit: (loan: LendingTransactionRecord) => void;
  onOpenHandover: (loan: LendingTransactionRecord) => void;
  onOpenReturn: (loan: LendingTransactionRecord) => void;
  onOpenExtension: (loan: LendingTransactionRecord) => void;
}) {
  const { user, can, toast } = useApp();
  const [loan, setLoan] = React.useState<LendingTransactionRecord | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [tab, setTab] = React.useState<DetailTab>("summary");
  const [rejectReason, setRejectReason] = React.useState("");
  const [showRejectBox, setShowRejectBox] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const canApprove = can("lending", "V");
  const canWarehouse = can("lending", "U");

  const [prevKey, setPrevKey] = React.useState("");
  const curKey = `${open}:${lendingId ?? 0}`;
  if (curKey !== prevKey) {
    setPrevKey(curKey);
    if (open && lendingId) {
      setTab("summary");
      setShowRejectBox(false);
      setRejectReason("");
    }
  }

  const loadDetail = React.useCallback(async () => {
    if (!lendingId) return;
    setLoading(true);
    try {
      const data = await api<LendingTransactionRecord>("GET", `/lending/${lendingId}`);
      setLoan(data);
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Gagal memuat detail peminjaman", "danger");
    } finally {
      setLoading(false);
    }
  }, [lendingId, toast]);

  React.useEffect(() => {
    if (!open || !lendingId) return;
    let cancelled = false;
    api<LendingTransactionRecord>("GET", `/lending/${lendingId}`)
      .then((data) => {
        if (!cancelled) setLoan(data);
      })
      .catch((e: unknown) => {
        if (!cancelled) toast((e as Error)?.message ?? "Gagal memuat detail peminjaman", "danger");
      });
    return () => {
      cancelled = true;
    };
  }, [open, lendingId, toast]);

  async function runAction(fn: () => Promise<unknown>, successMsg: string) {
    setBusy(true);
    try {
      await fn();
      toast(successMsg);
      await loadDetail();
      onChanged();
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Aksi gagal dijalankan", "danger");
    } finally {
      setBusy(false);
    }
  }

  const meta = loan ? LENDING_STATUS_META[loan.status] : null;
  const isActiveLoan = loan && ["ON_LOAN", "OVERDUE", "PARTIALLY_RETURNED"].includes(loan.status);
  const isOwner = loan && user && (loan.createdById === Number(user.id) || loan.borrowerUserId === Number(user.id));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh]">
        <DialogHeader>
          <View className="flex-row flex-wrap items-center justify-between gap-2">
            <View>
              <DialogTitle>{loan?.loanNumber || "Detail Peminjaman Barang"}</DialogTitle>
              {loan ? (
                <Text className="text-xs text-muted-foreground">
                  {loan.borrowerName} ({loan.borrowerType}) · Gudang {loan.warehouse?.name || "-"}
                </Text>
              ) : null}
            </View>
            {meta ? (
              <View className={cn("px-2.5 py-1 rounded-full", meta.tone)}>
                <Text className="text-xs font-semibold">{meta.label}</Text>
              </View>
            ) : null}
          </View>
        </DialogHeader>

        {/* Action Bar Responsif */}
        {loan ? (
          <View className="flex-row flex-wrap gap-2 pb-2 border-b border-border">
            {(loan.status === "DRAFT" || loan.status === "REJECTED") && (isOwner || canWarehouse) ? (
              <>
                <Button size="sm" variant="outline" onPress={() => onEdit(loan)} className="flex-row items-center gap-1.5">
                  <Edit3 size={14} />
                  <Text className="text-xs">Edit</Text>
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  onPress={() => runAction(() => api("POST", `/lending/${loan.id}/submit`, {}), "Pengajuan dikirim untuk persetujuan.")}
                  className="flex-row items-center gap-1.5"
                >
                  <Send size={14} color="#ffffff" />
                  <Text className="text-xs text-primary-foreground">Ajukan Persetujuan</Text>
                </Button>
              </>
            ) : null}

            {loan.status === "PENDING_APPROVAL" && canApprove ? (
              <>
                <Button
                  size="sm"
                  disabled={busy}
                  onPress={() => runAction(() => api("POST", `/lending/${loan.id}/approve`, {}), "Peminjaman disetujui & stok direservasi.")}
                  className="flex-row items-center gap-1.5"
                >
                  <CheckCircle2 size={14} color="#ffffff" />
                  <Text className="text-xs text-primary-foreground">Setujui</Text>
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onPress={() => setShowRejectBox((v) => !v)}
                  className="flex-row items-center gap-1.5"
                >
                  <XCircle size={14} color="#ffffff" />
                  <Text className="text-xs text-white">Tolak</Text>
                </Button>
              </>
            ) : null}

            {loan.status === "APPROVED" && canWarehouse ? (
              <Button size="sm" onPress={() => onOpenHandover(loan)} className="flex-row items-center gap-1.5">
                <ClipboardCheck size={14} color="#ffffff" />
                <Text className="text-xs text-primary-foreground">Serah Terima Barang</Text>
              </Button>
            ) : null}

            {isActiveLoan && canWarehouse ? (
              <Button size="sm" onPress={() => onOpenReturn(loan)} className="flex-row items-center gap-1.5">
                <RotateCcw size={14} color="#ffffff" />
                <Text className="text-xs text-primary-foreground">Catat Pengembalian</Text>
              </Button>
            ) : null}

            {isActiveLoan ? (
              <Button size="sm" variant="outline" onPress={() => onOpenExtension(loan)} className="flex-row items-center gap-1.5">
                <CalendarPlus size={14} />
                <Text className="text-xs">Perpanjang Waktu</Text>
              </Button>
            ) : null}

            {isActiveLoan && (canWarehouse || canApprove) ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onPress={() => runAction(() => api("POST", `/lending/${loan.id}/remind`, {}), "Pengingat berhasil dikirim ke peminjam.")}
                className="flex-row items-center gap-1.5"
              >
                <Bell size={14} />
                <Text className="text-xs">Kirim Pengingat</Text>
              </Button>
            ) : null}

            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onPress={() =>
                runAction(() => downloadLendingReceiptPdf(loan.id, loan.loanNumber), "Bukti peminjaman PDF berhasil diunduh.")
              }
              className="flex-row items-center gap-1.5"
            >
              <Printer size={14} />
              <Text className="text-xs">Cetak Bukti PDF</Text>
            </Button>
          </View>
        ) : null}

        {showRejectBox && loan ? (
          <View className="flex-row flex-wrap items-center gap-2 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
            <View className="flex-1 min-w-[200px]">
              <Input value={rejectReason} onChangeText={setRejectReason} placeholder="Alasan penolakan..." />
            </View>
            <Button
              size="sm"
              variant="destructive"
              disabled={busy}
              onPress={() =>
                runAction(
                  () => api("POST", `/lending/${loan.id}/reject`, { reason: rejectReason.trim() || "Ditolak" }),
                  "Pengajuan peminjaman ditolak.",
                )
              }
            >
              <Text className="text-xs text-white">Konfirmasi Tolak</Text>
            </Button>
          </View>
        ) : null}

        {/* Tabs */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="my-2">
          <View className="flex-row gap-2">
            {(
              [
                { id: "summary", label: `Barang (${loan?.items.length ?? 0})` },
                { id: "returns", label: `Pengembalian (${loan?.returns?.length ?? 0})` },
                { id: "extensions", label: `Perpanjangan (${loan?.extensions?.length ?? 0})` },
                { id: "audit", label: `Audit (${loan?.auditLogs?.length ?? 0})` },
              ] as const
            ).map((t) => (
              <Pressable
                key={t.id}
                onPress={() => setTab(t.id)}
                className={cn(
                  "px-3 py-1.5 rounded-lg border",
                  tab === t.id ? "bg-primary border-primary" : "bg-panel border-border",
                )}
              >
                <Text className={cn("text-xs font-semibold", tab === t.id ? "text-primary-foreground" : "text-foreground")}>
                  {t.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>

        {loading || !loan ? (
          <View className="py-10 items-center">
            <Text className="text-sm text-muted-foreground">Memuat detail transaksi...</Text>
          </View>
        ) : (
          <ScrollView className="flex-1" showsVerticalScrollIndicator>
            {tab === "summary" ? (
              <View className="gap-3 pb-4">
                <View className="border border-border rounded-xl p-3.5 bg-card gap-1.5">
                  <Text className="text-xs text-muted-foreground">
                    Periode: <Text className="font-semibold text-foreground">{String(loan.loanDate).slice(0, 10)} s/d {String(loan.dueDate).slice(0, 10)}</Text>
                  </Text>
                  <Text className="text-xs text-muted-foreground">
                    Kontak PIC: <Text className="font-semibold text-foreground">{loan.picContact}</Text>
                  </Text>
                  <Text className="text-xs text-muted-foreground">
                    Lokasi Penggunaan: <Text className="font-semibold text-foreground">{loan.usageLocation}</Text>
                  </Text>
                  <Text className="text-xs text-muted-foreground">
                    Tujuan: <Text className="text-foreground">{loan.purpose}</Text>
                  </Text>
                  {loan.rejectionReason ? (
                    <Text className="text-xs text-destructive font-semibold">Alasan Ditolak: {loan.rejectionReason}</Text>
                  ) : null}
                </View>

                {loan.items.map((it) => {
                  const rem = Math.max(0, it.qtyBorrowed - it.qtyReturned - it.qtyLostDamaged);
                  return (
                    <View key={it.id} className="border border-border rounded-xl p-3 bg-card gap-1">
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="text-sm font-bold text-foreground flex-1">
                          {it.product?.name || "-"} {it.product?.brand ? `(${it.product.brand})` : ""}
                        </Text>
                        <Text className="text-xs font-mono text-primary">
                          Pinjam: {it.qtyBorrowed} {it.product?.unit || "unit"}
                        </Text>
                      </View>
                      <Text className="text-xs text-muted-foreground">
                        SKU: {it.product?.sku || "-"} {it.serialNumber ? `· SN: ${it.serialNumber}` : ""} · Gudang: {it.warehouse?.name || "-"}
                      </Text>
                      <View className="flex-row flex-wrap gap-3 mt-1">
                        <Text className="text-xs text-emerald-700">Kembali Baik: {it.qtyReturned}</Text>
                        <Text className="text-xs text-rose-700">Rusak/Hilang: {it.qtyLostDamaged}</Text>
                        <Text className="text-xs font-semibold text-foreground">Sisa: {rem}</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {tab === "returns" ? (
              <View className="gap-3 pb-4">
                {(loan.returns ?? []).length === 0 ? (
                  <Text className="text-xs text-muted-foreground text-center py-6">Belum ada riwayat pengembalian.</Text>
                ) : (
                  (loan.returns ?? []).map((ret) => (
                    <View key={ret.id} className="border border-border rounded-xl p-3 bg-card gap-1.5">
                      <View className="flex-row items-center justify-between">
                        <Text className="text-xs font-bold text-foreground">{ret.returnNumber}</Text>
                        <Text className="text-xs text-muted-foreground">
                          {String(ret.returnDate).slice(0, 10)} · Diterima: {ret.receivedBy?.name || "-"}
                        </Text>
                      </View>
                      {ret.items.map((ri) => (
                        <Text key={ri.id} className="text-xs text-foreground">
                          • {ri.lendingItem?.product?.name || "Barang"} — {ri.qtyReturned} ({LENDING_CONDITION_META[ri.conditionStatus]?.label || ri.conditionStatus})
                          {ri.damageNotes ? ` · Catatan: ${ri.damageNotes}` : ""}
                        </Text>
                      ))}
                    </View>
                  ))
                )}
              </View>
            ) : null}

            {tab === "extensions" ? (
              <View className="gap-3 pb-4">
                {(loan.extensions ?? []).length === 0 ? (
                  <Text className="text-xs text-muted-foreground text-center py-6">Belum ada pengajuan perpanjangan waktu.</Text>
                ) : (
                  (loan.extensions ?? []).map((ext) => (
                    <View key={ext.id} className="border border-border rounded-xl p-3 bg-card gap-2">
                      <View className="flex-row items-center justify-between">
                        <Text className="text-xs font-bold text-foreground">
                          {String(ext.previousDueDate).slice(0, 10)} → {String(ext.requestedDueDate).slice(0, 10)}
                        </Text>
                        <Text className="text-xs font-semibold text-primary">{ext.status}</Text>
                      </View>
                      <Text className="text-xs text-muted-foreground">Alasan: {ext.reason}</Text>
                      {ext.status === "PENDING" && canApprove ? (
                        <View className="flex-row gap-2">
                          <Button
                            size="sm"
                            disabled={busy}
                            onPress={() =>
                              runAction(
                                () => api("POST", `/lending/${loan.id}/extensions/${ext.id}/decide`, { decision: "APPROVED" }),
                                "Perpanjangan waktu disetujui.",
                              )
                            }
                          >
                            <Text className="text-xs text-primary-foreground">Setujui</Text>
                          </Button>
                          <Button
                            size="sm"
                            variant="destructive"
                            disabled={busy}
                            onPress={() =>
                              runAction(
                                () => api("POST", `/lending/${loan.id}/extensions/${ext.id}/decide`, { decision: "REJECTED" }),
                                "Perpanjangan waktu ditolak.",
                              )
                            }
                          >
                            <Text className="text-xs text-white">Tolak</Text>
                          </Button>
                        </View>
                      ) : null}
                    </View>
                  ))
                )}
              </View>
            ) : null}

            {tab === "audit" ? (
              <View className="gap-2 pb-4">
                {(loan.auditLogs ?? []).map((log) => (
                  <View key={log.id} className="border border-border rounded-lg p-2.5 bg-panel/40">
                    <View className="flex-row items-center justify-between">
                      <Text className="text-xs font-bold text-foreground">{log.action}</Text>
                      <Text className="text-[11px] text-muted-foreground">
                        {log.performedBy?.name || "Sistem"} · {String(log.createdAt).slice(0, 16).replace("T", " ")}
                      </Text>
                    </View>
                    {log.note ? <Text className="text-xs text-muted-foreground mt-0.5">{log.note}</Text> : null}
                  </View>
                ))}
              </View>
            ) : null}
          </ScrollView>
        )}

        <DialogFooter className="pt-2 border-t border-border">
          <Button variant="outline" size="sm" onPress={() => onOpenChange(false)}>
            <Text className="text-xs">Tutup</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
