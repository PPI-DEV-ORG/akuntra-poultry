import * as React from "react";
import { View, ScrollView, Pressable, Linking } from "react-native";
import { useRouter } from "expo-router";
import {
  ArrowLeft,
  Bell,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  ExternalLink,
  FileDown,
  FileText,
  RotateCcw,
  Send,
  XCircle,
} from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { PageHeader, Panel } from "@/components/akuntra/basics";
import { FileUploader } from "@/components/akuntra/file-uploader";
import { DocumentGeneratorModal } from "@/modules/shared/document-generator-modal";
import { api, authFileUrl } from "@/services/api";
import { useApp } from "@/store/app-store";
import { useBreakpoint } from "@/hooks/use-breakpoint";
import { colors } from "@/tokens";
import { cn } from "@/lib/utils";
import {
  LENDING_CONDITION_META,
  LENDING_STATUS_META,
  type LendingTransactionRecord,
} from "./types";
import { LendingFormDialog } from "./lending-form-dialog";
import {
  LendingExtensionDialog,
  LendingHandoverDialog,
  LendingReturnDialog,
} from "./lending-action-dialogs";

type DetailTab = "items" | "returns" | "extensions" | "audit";

const FLOW_STEPS: { key: string; label: string }[] = [
  { key: "DRAFT", label: "Draf" },
  { key: "PENDING_APPROVAL", label: "Persetujuan" },
  { key: "APPROVED", label: "Disetujui" },
  { key: "ON_LOAN", label: "Dipinjam" },
  { key: "RETURNED", label: "Selesai" },
];

function flowStepIndex(status: string): number {
  switch (status) {
    case "DRAFT":
    case "REJECTED":
      return 0;
    case "PENDING_APPROVAL":
      return 1;
    case "APPROVED":
      return 2;
    case "ON_LOAN":
    case "OVERDUE":
    case "PARTIALLY_RETURNED":
      return 3;
    case "RETURNED":
    case "LOST_DAMAGED":
      return 4;
    default:
      return 0;
  }
}

export function LendingDetailScreen({ id }: { id: number }) {
  const router = useRouter();
  const { user, companyProfile, can, toast } = useApp();
  const { isDesktop, isMobile } = useBreakpoint();
  const [loan, setLoan] = React.useState<LendingTransactionRecord | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [tab, setTab] = React.useState<DetailTab>("items");
  const [rejectReason, setRejectReason] = React.useState("");
  const [showRejectBox, setShowRejectBox] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

  const [editOpen, setEditOpen] = React.useState(false);
  const [handoverOpen, setHandoverOpen] = React.useState(false);
  const [returnOpen, setReturnOpen] = React.useState(false);
  const [extensionOpen, setExtensionOpen] = React.useState(false);
  const [docGenOpen, setDocGenOpen] = React.useState(false);

  const canApprove = can("lending", "V");
  const canWarehouse = can("lending", "U");

  const loadDetail = React.useCallback(async () => {
    if (!Number.isFinite(id) || id <= 0) return;
    try {
      const data = await api<LendingTransactionRecord>("GET", `/lending/${id}`);
      setLoan(data);
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Gagal memuat detail peminjaman", "danger");
    } finally {
      setLoading(false);
    }
  }, [id, toast]);

  React.useEffect(() => {
    let cancelled = false;
    if (!Number.isFinite(id) || id <= 0) return;
    api<LendingTransactionRecord>("GET", `/lending/${id}`)
      .then((data) => {
        if (!cancelled) setLoan(data);
      })
      .catch((e: unknown) => {
        if (!cancelled) toast((e as Error)?.message ?? "Gagal memuat detail peminjaman", "danger");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, toast]);

  async function runAction(fn: () => Promise<unknown>, successMsg: string) {
    setBusy(true);
    try {
      await fn();
      toast(successMsg);
      await loadDetail();
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Aksi gagal dijalankan", "danger");
    } finally {
      setBusy(false);
    }
  }

  async function handleAttachFile(fileId: number, category: "handover" | "supporting") {
    if (!loan) return;
    await runAction(
      () => api("POST", `/lending/${loan.id}/attachments`, { fileId, category }),
      category === "handover"
        ? "Surat / bukti serah terima berhasil disimpan."
        : "Dokumen pendukung berhasil disimpan.",
    );
  }

  if (loading) {
    return (
      <View className="flex-1 items-center justify-center py-20">
        <Text className="text-sm text-muted-foreground">Memuat detail peminjaman barang...</Text>
      </View>
    );
  }

  if (!loan) {
    return (
      <View className="flex-1 items-center justify-center gap-3 py-20">
        <Text className="text-base font-bold text-foreground">Data peminjaman tidak ditemukan</Text>
        <Button variant="outline" size="sm" onPress={() => router.replace("/lending" as any)}>
          <ArrowLeft size={14} color={colors.text} />
          <Text className="text-xs">Kembali ke Daftar Peminjaman</Text>
        </Button>
      </View>
    );
  }

  const meta = LENDING_STATUS_META[loan.status];
  const isActiveLoan = ["ON_LOAN", "OVERDUE", "PARTIALLY_RETURNED"].includes(loan.status);
  const isOwner = Boolean(
    user && (loan.createdById === Number(user.id) || loan.borrowerUserId === Number(user.id)),
  );
  const currentStep = flowStepIndex(loan.status);
  const handoverFiles = Array.isArray(loan.handoverPhotoIds) ? loan.handoverPhotoIds : [];
  const supportingFiles = Array.isArray(loan.supportingDocIds) ? loan.supportingDocIds : [];

  return (
    <ScrollView className="flex-1 bg-background" contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}>
      <PageHeader
        back
        title={loan.loanNumber}
        subtitle={`${loan.borrowerName} (${loan.borrowerType}) · Gudang ${loan.warehouse?.name || "-"}`}
        action={
          <View className="flex-row flex-wrap items-center gap-2">
            <View className={cn("px-3 py-1 rounded-full", meta.tone)}>
              <Text className="text-xs font-bold">{meta.label}</Text>
            </View>
            <Button
              variant="outline"
              size="sm"
              onPress={() => router.replace("/lending" as any)}
              className="flex-row items-center gap-1.5"
            >
              <ArrowLeft size={14} color={colors.text} />
              <Text className="text-xs">Daftar Peminjaman</Text>
            </Button>
          </View>
        }
      />

      {/* Stepper Alur Peminjaman — seluruh 5 langkah tampil sekaligus & rapi di semua lebar layar */}
      <View className="bg-card border border-border rounded-2xl px-2.5 py-3">
        <View className="flex-row items-start">
          {FLOW_STEPS.map((st, idx) => {
            const done = idx < currentStep || (idx === 4 && currentStep === 4);
            const active = idx === currentStep;
            const isLast = idx === FLOW_STEPS.length - 1;
            return (
              <View key={st.key} className="flex-1 items-center relative">
                {!isLast ? (
                  <View
                    className={cn(
                      "absolute top-3 left-1/2 right-[-50%] h-[2px]",
                      idx < currentStep ? "bg-primary" : "bg-border",
                    )}
                  />
                ) : null}
                <View
                  className={cn(
                    "w-6 h-6 rounded-full items-center justify-center z-10",
                    done || active ? "bg-primary" : "bg-panel border border-border",
                  )}
                >
                  <Text
                    className={cn(
                      "text-[11px] font-bold",
                      done || active ? "text-primary-foreground" : "text-muted-foreground",
                    )}
                  >
                    {idx + 1}
                  </Text>
                </View>
                <Text
                  numberOfLines={1}
                  className={cn(
                    "mt-1 text-center",
                    isMobile ? "text-[10px]" : "text-xs",
                    active ? "font-bold text-primary" : done ? "font-semibold text-foreground" : "text-muted-foreground",
                  )}
                >
                  {st.label}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* Toolbar Aksi Operasional */}
      <View className="bg-card border border-border rounded-2xl p-3.5 gap-2.5">
        <View className={cn("flex-row flex-wrap gap-2", isMobile && "w-full")}>
          {(loan.status === "DRAFT" || loan.status === "REJECTED") && (isOwner || canWarehouse) ? (
            <>
              <Button
                size="sm"
                variant="outline"
                onPress={() => setEditOpen(true)}
                className={cn("flex-row items-center justify-center gap-1.5", isMobile && "flex-1 min-w-[130px]")}
              >
                <Edit3 size={14} color={colors.text} />
                <Text className="text-xs">Edit Draf</Text>
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onPress={() => runAction(() => api("POST", `/lending/${loan.id}/submit`, {}), "Pengajuan dikirim untuk persetujuan.")}
                className={cn("flex-row items-center justify-center gap-1.5", isMobile && "w-full")}
              >
                <Send size={14} color="#ffffff" />
                <Text className="text-xs font-semibold text-primary-foreground">Ajukan Persetujuan</Text>
              </Button>
            </>
          ) : null}

          {loan.status === "PENDING_APPROVAL" && canApprove ? (
            <>
              <Button
                size="sm"
                disabled={busy}
                onPress={() => runAction(() => api("POST", `/lending/${loan.id}/approve`, {}), "Peminjaman disetujui & stok direservasi.")}
                className={cn("flex-row items-center justify-center gap-1.5", isMobile && "flex-1 min-w-[130px]")}
              >
                <CheckCircle2 size={14} color="#ffffff" />
                <Text className="text-xs font-semibold text-primary-foreground">Setujui</Text>
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={busy}
                onPress={() => setShowRejectBox((v) => !v)}
                className={cn("flex-row items-center justify-center gap-1.5", isMobile && "flex-1 min-w-[100px]")}
              >
                <XCircle size={14} color="#ffffff" />
                <Text className="text-xs font-semibold text-white">Tolak</Text>
              </Button>
            </>
          ) : null}

          {loan.status === "APPROVED" && canWarehouse ? (
            <Button
              size="sm"
              onPress={() => setHandoverOpen(true)}
              className={cn("flex-row items-center justify-center gap-1.5", isMobile && "w-full")}
            >
              <ClipboardCheck size={14} color="#ffffff" />
              <Text className="text-xs font-semibold text-primary-foreground">Tandai Dipinjam (Serah Terima)</Text>
            </Button>
          ) : null}

          {isActiveLoan && canWarehouse ? (
            <Button
              size="sm"
              onPress={() => setReturnOpen(true)}
              className={cn("flex-row items-center justify-center gap-1.5", isMobile && "w-full")}
            >
              <RotateCcw size={14} color="#ffffff" />
              <Text className="text-xs font-semibold text-primary-foreground">Catat Pengembalian</Text>
            </Button>
          ) : null}

          {isActiveLoan ? (
            <Button
              size="sm"
              variant="outline"
              onPress={() => setExtensionOpen(true)}
              className={cn("flex-row items-center justify-center gap-1.5", isMobile && "flex-1 min-w-[130px]")}
            >
              <CalendarPlus size={14} color={colors.text} />
              <Text className="text-xs">Perpanjang</Text>
            </Button>
          ) : null}

          {isActiveLoan && (canWarehouse || canApprove) ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onPress={() => runAction(() => api("POST", `/lending/${loan.id}/remind`, {}), "Pengingat berhasil dikirim ke peminjam.")}
              className={cn("flex-row items-center justify-center gap-1.5", isMobile && "flex-1 min-w-[130px]")}
            >
              <Bell size={14} color={colors.text} />
              <Text className="text-xs">Pengingat</Text>
            </Button>
          ) : null}

          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onPress={() => setDocGenOpen(true)}
            className={cn("flex-row items-center justify-center gap-1.5", isMobile && "w-full")}
          >
            <FileDown size={14} color={colors.primary} />
            <Text className="text-xs font-semibold text-primary">Generate Dokumen</Text>
          </Button>
        </View>

        {showRejectBox ? (
          <View className="flex-row flex-wrap items-center gap-2 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
            <View className="flex-1 min-w-[200px]">
              <Input value={rejectReason} onChangeText={setRejectReason} placeholder="Tuliskan alasan penolakan..." />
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
      </View>

      {/* Grid Informasi & Dokumen Serah Terima */}
      <View className={cn("gap-4", isDesktop ? "flex-row items-start" : "flex-col")}>
        <View className={cn("gap-4", isDesktop ? "flex-[3]" : "w-full")}>
          <Panel title="Informasi Peminjaman" subtitle="Detail pihak peminjam, lokasi penggunaan, dan jadwal pengembalian">
            <View className="gap-2">
              <View className="flex-row flex-wrap gap-4">
                <View className="flex-1 min-w-[180px] gap-1">
                  <Text className="text-[11px] uppercase tracking-wider text-muted-foreground">Peminjam</Text>
                  <Text className="text-sm font-bold text-foreground">{loan.borrowerName}</Text>
                  <Text className="text-xs text-muted-foreground">
                    {loan.borrowerType === "INTERNAL" ? "Internal (Karyawan)" : "Eksternal"}
                    {loan.borrowerOrg ? ` · ${loan.borrowerOrg}` : ""}
                  </Text>
                </View>
                <View className="flex-1 min-w-[180px] gap-1">
                  <Text className="text-[11px] uppercase tracking-wider text-muted-foreground">Kontak PIC</Text>
                  <Text className="text-sm font-bold text-foreground">{loan.picContact}</Text>
                  {loan.picIdentity ? (
                    <Text className="text-xs text-muted-foreground">ID: {loan.picIdentity}</Text>
                  ) : null}
                </View>
              </View>

              <View className="flex-row flex-wrap gap-4 pt-2 border-t border-border/60">
                <View className="flex-1 min-w-[180px] gap-1">
                  <Text className="text-[11px] uppercase tracking-wider text-muted-foreground">Periode Pinjam</Text>
                  <Text className="text-sm font-bold text-foreground">
                    {String(loan.loanDate).slice(0, 10)} s/d {String(loan.dueDate).slice(0, 10)}
                  </Text>
                  {loan.originalDueDate && String(loan.originalDueDate).slice(0, 10) !== String(loan.dueDate).slice(0, 10) ? (
                    <Text className="text-xs text-amber-700">
                      Jatuh tempo awal: {String(loan.originalDueDate).slice(0, 10)} (Diperpanjang)
                    </Text>
                  ) : null}
                </View>
                <View className="flex-1 min-w-[180px] gap-1">
                  <Text className="text-[11px] uppercase tracking-wider text-muted-foreground">Gudang & Lokasi</Text>
                  <Text className="text-sm font-bold text-foreground">{loan.warehouse?.name || "-"}</Text>
                  <Text className="text-xs text-muted-foreground">Lokasi pakai: {loan.usageLocation}</Text>
                </View>
              </View>

              <View className="pt-2 border-t border-border/60 gap-1">
                <Text className="text-[11px] uppercase tracking-wider text-muted-foreground">Tujuan Peminjaman</Text>
                <Text className="text-sm text-foreground">{loan.purpose}</Text>
              </View>

              {loan.handoverNotes ? (
                <View className="pt-2 border-t border-border/60 gap-1">
                  <Text className="text-[11px] uppercase tracking-wider text-muted-foreground">Catatan Serah Terima</Text>
                  <Text className="text-sm text-foreground">{loan.handoverNotes}</Text>
                </View>
              ) : null}

              {loan.rejectionReason ? (
                <View className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 mt-1">
                  <Text className="text-xs font-semibold text-rose-700">Alasan Ditolak: {loan.rejectionReason}</Text>
                </View>
              ) : null}
            </View>
          </Panel>
        </View>

        {/* Panel Upload & Daftar Surat Serah Terima */}
        <View className={cn("gap-4", isDesktop ? "flex-[2]" : "w-full")}>
          <Panel
            title="Surat Serah Terima & Lampiran"
            subtitle="Unggah scan surat serah terima bertanda tangan atau foto kondisi barang"
          >
            <View className="gap-3">
              <FileUploader
                label="Upload Surat Serah Terima / Foto Bukti"
                kind="dokumen"
                autoFlush
                onUploaded={(fileId) => void handleAttachFile(fileId, "handover")}
              />

              {handoverFiles.length > 0 ? (
                <View className="gap-1.5">
                  <Text className="text-xs font-bold text-foreground">
                    Bukti Serah Terima ({handoverFiles.length})
                  </Text>
                  {handoverFiles.map((fid, idx) => (
                    <Pressable
                      key={`ho-${fid}`}
                      onPress={() => void Linking.openURL(authFileUrl(fid))}
                      className="flex-row items-center justify-between bg-panel border border-border rounded-lg px-3 py-2"
                    >
                      <View className="flex-row items-center gap-2">
                        <FileText size={14} color={colors.primary} />
                        <Text className="text-xs font-semibold text-foreground">
                          Surat / Foto Serah Terima #{idx + 1}
                        </Text>
                      </View>
                      <ExternalLink size={13} color={colors.primary} />
                    </Pressable>
                  ))}
                </View>
              ) : null}

              {supportingFiles.length > 0 ? (
                <View className="gap-1.5">
                  <Text className="text-xs font-bold text-foreground">
                    Dokumen Pendukung ({supportingFiles.length})
                  </Text>
                  {supportingFiles.map((fid, idx) => (
                    <Pressable
                      key={`sup-${fid}`}
                      onPress={() => void Linking.openURL(authFileUrl(fid))}
                      className="flex-row items-center justify-between bg-panel border border-border rounded-lg px-3 py-2"
                    >
                      <View className="flex-row items-center gap-2">
                        <FileText size={14} color={colors.muted} />
                        <Text className="text-xs font-medium text-foreground">
                          Lampiran Pendukung #{idx + 1}
                        </Text>
                      </View>
                      <ExternalLink size={13} color={colors.primary} />
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          </Panel>
        </View>
      </View>

      {/* Tabs Barang / Pengembalian / Perpanjangan / Audit */}
      <View className="bg-card border border-border rounded-2xl p-3.5 gap-3">
        <View className="flex-row flex-wrap gap-2">
          {(
            [
              { id: "items", label: `Barang (${loan.items.length})` },
              { id: "returns", label: `Pengembalian (${loan.returns?.length ?? 0})` },
              { id: "extensions", label: `Perpanjangan (${loan.extensions?.length ?? 0})` },
              { id: "audit", label: `Audit (${loan.auditLogs?.length ?? 0})` },
            ] as const
          ).map((t) => (
            <Pressable
              key={t.id}
              onPress={() => setTab(t.id)}
              className={cn(
                "px-3 py-1.5 rounded-xl border",
                tab === t.id ? "bg-primary border-primary" : "bg-panel border-border",
              )}
            >
              <Text className={cn("text-xs font-semibold", tab === t.id ? "text-primary-foreground" : "text-foreground")}>
                {t.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {tab === "items" ? (
          <View className="gap-2.5">
            {loan.items.map((it) => {
              const rem = Math.max(0, it.qtyBorrowed - it.qtyReturned - it.qtyLostDamaged);
              return (
                <View key={it.id} className="border border-border rounded-xl p-3 bg-panel/40 gap-2">
                  <View className="flex-row items-start justify-between gap-2">
                    <Text className="text-sm font-bold text-foreground flex-1 min-w-0">
                      {it.product?.name || "-"} {it.product?.brand ? `(${it.product.brand})` : ""}
                    </Text>
                    <View className="px-2 py-0.5 rounded-md bg-primary/10 shrink-0">
                      <Text className="text-[11px] font-mono font-bold text-primary">
                        {it.qtyBorrowed} {it.product?.unit || "unit"}
                      </Text>
                    </View>
                  </View>
                  <Text className="text-xs text-muted-foreground">
                    SKU: {it.product?.sku || "-"}
                    {it.serialNumber ? ` · SN: ${it.serialNumber}` : ""}
                    {` · ${it.warehouse?.name || loan.warehouse?.name || "-"}`}
                  </Text>
                  <View className="flex-row flex-wrap items-center gap-1.5 pt-0.5">
                    <View className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200">
                      <Text className="text-[11px] font-semibold text-emerald-700">Baik: {it.qtyReturned}</Text>
                    </View>
                    <View className="px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200">
                      <Text className="text-[11px] font-semibold text-rose-700">Rusak/Hilang: {it.qtyLostDamaged}</Text>
                    </View>
                    <View className="px-2 py-0.5 rounded-md bg-card border border-border">
                      <Text className="text-[11px] font-bold text-foreground">Sisa: {rem}</Text>
                    </View>
                  </View>
                  {it.notes ? <Text className="text-xs text-muted-foreground">Catatan: {it.notes}</Text> : null}
                </View>
              );
            })}
          </View>
        ) : null}

        {tab === "returns" ? (
          <View className="gap-2.5">
            {(loan.returns ?? []).length === 0 ? (
              <Text className="text-xs text-muted-foreground text-center py-6">
                Belum ada riwayat pengembalian barang.
              </Text>
            ) : (
              (loan.returns ?? []).map((ret) => (
                <View key={ret.id} className="border border-border rounded-xl p-3.5 bg-panel/40 gap-2">
                  <View className="flex-row flex-wrap items-center justify-between gap-2">
                    <Text className="text-xs font-bold text-primary">{ret.returnNumber}</Text>
                    <Text className="text-xs text-muted-foreground">
                      Tgl: {String(ret.returnDate).slice(0, 10)} · Diterima oleh: {ret.receivedBy?.name || "-"}
                    </Text>
                  </View>
                  {ret.items.map((ri) => (
                    <View key={ri.id} className="gap-0.5 pl-2 border-l-2 border-primary/40">
                      <Text className="text-xs font-semibold text-foreground">
                        {ri.lendingItem?.product?.name || "Barang"} — {ri.qtyReturned} {ri.lendingItem?.product?.unit || "unit"} (
                        {LENDING_CONDITION_META[ri.conditionStatus]?.label || ri.conditionStatus})
                      </Text>
                      {ri.damageNotes ? (
                        <Text className="text-xs text-rose-700">Catatan kerusakan: {ri.damageNotes}</Text>
                      ) : null}
                      {Array.isArray(ri.photoFileIds) && ri.photoFileIds.length > 0 ? (
                        <View className="flex-row flex-wrap gap-2 mt-1">
                          {ri.photoFileIds.map((pfid, idx) => (
                            <Pressable
                              key={pfid}
                              onPress={() => void Linking.openURL(authFileUrl(pfid))}
                              className="px-2 py-0.5 rounded bg-card border border-border flex-row items-center gap-1"
                            >
                              <Text className="text-[11px] text-primary font-medium">Foto Bukti #{idx + 1}</Text>
                              <ExternalLink size={11} color={colors.primary} />
                            </Pressable>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  ))}
                  {ret.remarks ? <Text className="text-xs text-muted-foreground">Catatan: {ret.remarks}</Text> : null}
                </View>
              ))
            )}
          </View>
        ) : null}

        {tab === "extensions" ? (
          <View className="gap-2.5">
            {(loan.extensions ?? []).length === 0 ? (
              <Text className="text-xs text-muted-foreground text-center py-6">
                Belum ada pengajuan perpanjangan waktu.
              </Text>
            ) : (
              (loan.extensions ?? []).map((ext) => (
                <View key={ext.id} className="border border-border rounded-xl p-3.5 bg-panel/40 gap-2">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs font-bold text-foreground">
                      {String(ext.previousDueDate).slice(0, 10)} → {String(ext.requestedDueDate).slice(0, 10)}
                    </Text>
                    <Text className="text-xs font-bold text-primary">{ext.status}</Text>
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
          <View className="gap-2">
            {(loan.auditLogs ?? []).map((log) => (
              <View key={log.id} className="border border-border rounded-xl p-3 bg-panel/40">
                <View className="flex-row flex-wrap items-center justify-between gap-2">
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
      </View>

      <LendingFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        initial={loan}
        onSaved={() => void loadDetail()}
      />
      <LendingHandoverDialog
        open={handoverOpen}
        onOpenChange={setHandoverOpen}
        loan={loan}
        onDone={() => void loadDetail()}
      />
      <LendingReturnDialog
        open={returnOpen}
        onOpenChange={setReturnOpen}
        loan={loan}
        onDone={() => void loadDetail()}
      />
      <LendingExtensionDialog
        open={extensionOpen}
        onOpenChange={setExtensionOpen}
        loan={loan}
        onDone={() => void loadDetail()}
      />
      <DocumentGeneratorModal
        open={docGenOpen}
        onOpenChange={setDocGenOpen}
        initialPayload={{
          docType: "serah-terima",
          docNumber: loan.loanNumber,
          dateText: String(loan.loanDate).slice(0, 10),
          city: companyProfile?.city || "Bekasi",
          showSerialColumn: true,
          projectName: loan.usageLocation || "",
          refPoLabel: "Jatuh Tempo Kembali",
          refPoNumber: String(loan.dueDate).slice(0, 10),
          intro: `Dengan ini, PIHAK PERTAMA menyerahkan barang pinjaman kepada PIHAK KEDUA untuk keperluan "${loan.purpose}" (Lokasi: ${loan.usageLocation}) dengan batas waktu pengembalian pada ${String(loan.dueDate).slice(0, 10)}, dengan rincian sebagai berikut:`,
          noteText: loan.handoverNotes || "",
          partyLeft: {
            company: companyProfile?.name || "CV. GHINA MULTI PRIMA",
            pic: loan.handoverBy?.name || user?.name || "Admin Gudang",
            title: "Admin Gudang / Petugas",
          },
          partyRight: {
            company: loan.borrowerOrg || loan.borrowerName,
            pic: loan.picName || loan.borrowerName,
            title: loan.borrowerType === "INTERNAL" ? "Karyawan / Peminjam" : "Peminjam Eksternal",
            phone: loan.picContact,
          },
          items: loan.items.map((it) => ({
            sku: it.product?.sku || "",
            description: `${it.product?.name || "Barang"}${it.product?.brand ? ` (${it.product.brand})` : ""}`,
            serialNumber: it.serialNumber || it.serialUnit?.sn || "",
            qty: it.qtyBorrowed,
            unit: it.product?.unit || "unit",
            condition: LENDING_CONDITION_META[it.conditionOut]?.label || "Baik",
            remark: it.notes || "",
          })),
          signatures: [
            {
              heading: "PIHAK PERTAMA",
              subtitle: "Yang Menyerahkan (Gudang)",
              name: loan.handoverBy?.name || "",
              title: "Admin Gudang",
              company: companyProfile?.name || "CV. GHINA MULTI PRIMA",
            },
            {
              heading: "MENYETUJUI",
              subtitle: "Approver",
              name: loan.approvedBy?.name || "",
              title: "Finance / Procurement",
              company: companyProfile?.name || "CV. GHINA MULTI PRIMA",
            },
            {
              heading: "PIHAK KEDUA",
              subtitle: "Yang Meminjam / Menerima",
              name: loan.picName || loan.borrowerName,
              title: loan.borrowerType === "INTERNAL" ? "Karyawan" : "PIC Peminjam",
              company: loan.borrowerOrg || loan.borrowerName,
            },
          ],
        }}
      />
    </ScrollView>
  );
}
