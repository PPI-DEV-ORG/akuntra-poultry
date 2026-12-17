import * as React from "react";
import { AppState, Platform, Pressable, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import {
  AlertTriangle,
  CheckSquare,
  CloudOff,
  Eye,
  Plus,
  RefreshCw,
  Square,
  Trash2,
} from "lucide-react-native";
import {
  Chip,
  EmptyState,
  FormField,
  PageHeader,
  Panel,
  StatusBadge,
} from "@/components/akuntra/basics";
import { DatePicker } from "@/components/akuntra/dialogs";
import { PoultryBatchTableSelect } from "@/components/akuntra/document-selects";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { hasUserPermission } from "@/constants/modules";
import { number as fmtNum, rupiah, tanggal } from "@/lib/format";
import { isNetworkError, poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import {
  enqueueOfflineDailyLog,
  flushOfflineDailyLogQueue,
  generateSyncKey,
  getOfflineDailyLogContextCache,
  getOfflineDailyLogQueue,
  saveOfflineDailyLogContextCache,
  type OfflineDailyLogEntry,
} from "./offline-queue";
import {
  PoultryPagination,
  PoultryStepBar,
  SummaryRow,
  WizardFooterNav,
  type WizardStepDef,
} from "./poultry-ui";
import {
  DEFAULT_CARE_CHECKLIST,
  DEFAULT_POULTRY_UNIT_SETTINGS,
  formatSessionLabel,
  formatThousands,
  normalizeUnitSettings,
  num,
  numMoney,
  todayWibIsoClient,
  type PoultryUnitSettings,
} from "./poultry-utils";
import type { CareChecklistItem, LpBatch, LpDailyFarmLog, LpInventorySnapshot } from "./types";

interface FeedRowDraft {
  id: string;
  session: "PAGI" | "SORE";
  fedAtTime: string;
  productId: number;
  inputUnit: "SAK" | "KG";
  inputQty: string;
  weightPerSak: string;
}

const DAILY_STEPS: WizardStepDef[] = [
  {
    title: "Kandang",
    hint: "Pilih kandang yang mau dicatat hari ini, lalu pastikan tanggalnya sudah benar.",
  },
  {
    title: "Telur",
    hint: "Masukkan jumlah telur utuh dan retak dari panen pagi (10:00) dan sore (16:00). Jika ayam belum bertelur, biarkan 0.",
  },
  {
    title: "Pakan",
    hint: "Tekan tombol tambah pakan pagi/sore sesuai yang diambil dari gudang. Sistem otomatis mengecek sisa stok.",
  },
  {
    title: "Perawatan",
    hint: "Catat ayam mati/sakit, centang pekerjaan perawatan kandang, lalu cek ringkasan sebelum disimpan.",
  },
];

export function PoultryDailyLogScreen() {
  const router = useRouter();
  const { user, toast } = useApp();
  const [step, setStep] = React.useState(0);
  const [batches, setBatches] = React.useState<LpBatch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = React.useState<number | null>(null);
  const [logPage, setLogPage] = React.useState(1);
  const [logPageSize, setLogPageSize] = React.useState(5);
  const [inventory, setInventory] = React.useState<LpInventorySnapshot | null>(null);
  const [logs, setLogs] = React.useState<LpDailyFarmLog[]>([]);
  const [queue, setQueue] = React.useState<OfflineDailyLogEntry[]>([]);
  const [usingOfflineCache, setUsingOfflineCache] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);
  const [detailLog, setDetailLog] = React.useState<LpDailyFarmLog | null>(null);
  const canSeePrice = hasUserPermission(user, "poultry-batches", "P");

  // Form Harian Kandang
  const [logDate, setLogDate] = React.useState(todayWibIsoClient());
  const [manualSessionCode, setManualSessionCode] = React.useState<"S1" | "S2" | null>(null);
  const [s1GoodEggs, setS1GoodEggs] = React.useState("0");
  const [s1BrokenEggs, setS1BrokenEggs] = React.useState("0");
  const [s2GoodEggs, setS2GoodEggs] = React.useState("0");
  const [s2BrokenEggs, setS2BrokenEggs] = React.useState("0");
  const [mortalityCount, setMortalityCount] = React.useState("0");
  const [cullCount, setCullCount] = React.useState("0");
  const [sickCount, setSickCount] = React.useState("0");
  const [mortalityReason, setMortalityReason] = React.useState("");
  const [ovkMode, setOvkMode] = React.useState<"INVENTORY" | "CASH">("INVENTORY");
  const [ovkProductId, setOvkProductId] = React.useState<number | null>(null);
  const [ovkQty, setOvkQty] = React.useState("");
  const [ovkCost, setOvkCost] = React.useState("0");
  const [ovkNotes, setOvkNotes] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [feedRows, setFeedRows] = React.useState<FeedRowDraft[]>([]);
  const [unitSettings, setUnitSettings] = React.useState<PoultryUnitSettings>(
    DEFAULT_POULTRY_UNIT_SETTINGS,
  );
  const [careChecklist, setCareChecklist] = React.useState<CareChecklistItem[]>(() =>
    DEFAULT_CARE_CHECKLIST.map((c) => ({ ...c })),
  );

  const loadData = React.useCallback(async () => {
    try {
      const [bRes, qRes, unitRes] = await Promise.all([
        poultryApi.listBatches(),
        getOfflineDailyLogQueue(),
        poultryApi.getUnitSettings().catch(() => null),
      ]);
      if (unitRes) {
        setUnitSettings(normalizeUnitSettings(unitRes));
      }
      const active = (Array.isArray(bRes) ? bRes : []).filter((b: LpBatch) => b.status === "ACTIVE");
      setBatches(active);
      setQueue(qRes);
      setUsingOfflineCache(false);
      const targetBatchId = selectedBatchId ?? active[0]?.id ?? null;
      if (targetBatchId && !selectedBatchId) {
        setSelectedBatchId(targetBatchId);
      }
      if (targetBatchId) {
        const targetBatch = active.find((b: LpBatch) => b.id === targetBatchId);
        const [logRes, invRes] = await Promise.all([
          poultryApi.listDailyLogs({ batchId: targetBatchId }),
          poultryApi.getInventory(targetBatch?.warehouseId).catch(() => null),
        ]);
        const logList = Array.isArray(logRes) ? logRes : [];
        setLogs(logList);
        setInventory(invRes);
        await saveOfflineDailyLogContextCache({
          batches: active,
          warehouseId: targetBatch?.warehouseId,
          inventory: invRes,
          batchId: targetBatchId,
          logs: logList,
        });
      } else {
        await saveOfflineDailyLogContextCache({ batches: active });
      }
    } catch {
      const [qRes, cached] = await Promise.all([
        getOfflineDailyLogQueue(),
        getOfflineDailyLogContextCache(),
      ]);
      setQueue(qRes);
      if (cached && cached.batches.length > 0) {
        setUsingOfflineCache(true);
        setBatches(cached.batches);
        const targetBatchId = selectedBatchId ?? cached.batches[0]?.id ?? null;
        if (targetBatchId && !selectedBatchId) {
          setSelectedBatchId(targetBatchId);
        }
        if (targetBatchId) {
          const targetBatch = cached.batches.find((b) => b.id === targetBatchId);
          const whKey = targetBatch?.warehouseId ? String(targetBatch.warehouseId) : "";
          setInventory(whKey ? (cached.inventoriesByWarehouse[whKey] ?? null) : null);
          setLogs(cached.logsByBatch[String(targetBatchId)] ?? []);
        }
      }
    }
  }, [selectedBatchId]);

  const handleFlushQueue = React.useCallback(
    async (silent = false) => {
      setSyncing(true);
      try {
        const res = await flushOfflineDailyLogQueue();
        setQueue(res.remaining);
        if (res.syncedCount > 0) {
          toast(`${res.syncedCount} laporan offline berhasil dikirim ke server.`);
          void loadData();
        } else if (!silent && res.remaining.length > 0) {
          toast("Belum tersambung internet atau ada laporan yang perlu dicek.", "warning");
        }
      } finally {
        setSyncing(false);
      }
    },
    [loadData, toast],
  );

  React.useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadData]);

  // Auto-sync ketika sinyal kembali
  React.useEffect(() => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const onOnline = () => void handleFlushQueue(true);
      window.addEventListener("online", onOnline);
      return () => window.removeEventListener("online", onOnline);
    }
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void handleFlushQueue(true);
    });
    return () => sub.remove();
  }, [handleFlushQueue]);

  const selectedBatch = batches.find((b) => b.id === selectedBatchId) ?? null;
  const feedBalances = React.useMemo(
    () => (inventory?.feeds ?? []).filter((f) => f.product?.poultryItemType !== "OVK"),
    [inventory],
  );
  const ovkBalances = React.useMemo(
    () => (inventory?.feeds ?? []).filter((f) => f.product?.poultryItemType === "OVK"),
    [inventory],
  );
  const selectedOvkBal = ovkBalances.find((f) => f.productId === ovkProductId) ?? null;
  const estimatedOvkCost = React.useMemo(() => {
    if (ovkMode !== "INVENTORY" || !selectedOvkBal) return numMoney(ovkCost);
    const qty = Math.max(0, num(ovkQty));
    return Math.round(qty * Number(selectedOvkBal.movingAvgCostPerKg ?? 0));
  }, [ovkCost, ovkMode, ovkQty, selectedOvkBal]);

  // Status sesi Pagi (S1) & Sore (S2) pada batch & tanggal terpilih
  const logsForDate = React.useMemo(
    () =>
      logs.filter(
        (l) =>
          l.batchId === selectedBatchId &&
          String(l.logDate).slice(0, 10) === logDate,
      ),
    [logDate, logs, selectedBatchId],
  );
  const s1LogForDate = logsForDate.find((l) => l.sessionCode === "S1" || l.sessionCode === "FULL");
  const s2LogForDate = logsForDate.find((l) => l.sessionCode === "S2" || l.sessionCode === "FULL");
  const recommendedSession: "S1" | "S2" = s1LogForDate && !s2LogForDate ? "S2" : "S1";
  const sessionCode: "S1" | "S2" = manualSessionCode ?? recommendedSession;

  // Hitungan Otomatis Real-Time sesuai sesi aktif
  const livePop = selectedBatch?.livePopulation ?? 0;
  const totalGoodEggs =
    sessionCode === "S1"
      ? Math.max(0, Math.round(num(s1GoodEggs)))
      : Math.max(0, Math.round(num(s2GoodEggs)));
  const totalBrokenEggs =
    sessionCode === "S1"
      ? Math.max(0, Math.round(num(s1BrokenEggs)))
      : Math.max(0, Math.round(num(s2BrokenEggs)));
  const totalTrays = Math.floor(totalGoodEggs / unitSettings.eggsPerTray);
  const remainderEggs = totalGoodEggs % unitSettings.eggsPerTray;
  const hdpPct = livePop > 0 ? (totalGoodEggs / livePop) * 100 : 0;

  const totalFeedKg = React.useMemo(() => {
    return feedRows.reduce((sum, row) => {
      const bal = feedBalances.find((f) => f.productId === row.productId);
      const wPerSak = Math.max(0.1, num(row.weightPerSak) || Number(bal?.product?.weightPerUnitKg ?? 50) || 50);
      const qty = Math.max(0, num(row.inputQty));
      return sum + (row.inputUnit === "SAK" ? qty * wPerSak : qty);
    }, 0);
  }, [feedBalances, feedRows]);

  const feedGramPerBird = livePop > 0 ? (totalFeedKg * 1000) / livePop : 0;
  const feedOverAlert = feedGramPerBird > 130;
  const feedUnderAlert = feedGramPerBird > 0 && feedGramPerBird < 95;
  const mortalityAlert = Math.round(num(mortalityCount)) > 5;
  const checkedCareCount = careChecklist.filter((c) => c.done).length;

  const addFeedRow = (session: "PAGI" | "SORE") => {
    const firstBal = feedBalances[0];
    const firstProd = firstBal?.productId ?? selectedBatch?.feedProductId ?? 0;
    if (!firstProd) {
      toast("Stok pakan di gudang masih kosong. Terima kiriman pakan dulu di menu Penerimaan Barang.", "warning");
      return;
    }
    const defWeight = String(Number(firstBal?.product?.weightPerUnitKg ?? 50) || 50);
    setFeedRows((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random()}`,
        session,
        fedAtTime: session === "PAGI" ? "08:00" : "16:00",
        productId: firstProd,
        inputUnit: "SAK",
        inputQty: "1",
        weightPerSak: defWeight,
      },
    ]);
  };

  const toggleChecklist = (key: string) => {
    setCareChecklist((prev) =>
      prev.map((c) => (c.key === key ? { ...c, done: !c.done } : c)),
    );
  };

  const handleNext = () => {
    if (step === 0) {
      if (!selectedBatch) {
        toast("Pilih dulu kandang yang mau dicatat.", "warning");
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(logDate.trim())) {
        toast("Format tanggal harus TTTT-BB-HH (contoh: 2026-07-15).", "warning");
        return;
      }
      setStep(1);
      return;
    }

    if (step === 1) {
      if (
        num(s1GoodEggs) < 0 ||
        num(s1BrokenEggs) < 0 ||
        num(s2GoodEggs) < 0 ||
        num(s2BrokenEggs) < 0
      ) {
        toast("Jumlah telur tidak boleh minus.", "warning");
        return;
      }
      setStep(2);
      return;
    }

    if (step === 2) {
      // Validasi agar pemakaian pakan tidak melebihi stok gudang
      const usedPerSku = new Map<number, number>();
      for (const row of feedRows) {
        const bal = feedBalances.find((f) => f.productId === row.productId);
        const wPerSak = Math.max(0.1, num(row.weightPerSak) || Number(bal?.product?.weightPerUnitKg ?? 50) || 50);
        const qty = Math.max(0, num(row.inputQty));
        const kg = row.inputUnit === "SAK" ? qty * wPerSak : qty;
        usedPerSku.set(row.productId, (usedPerSku.get(row.productId) ?? 0) + kg);
      }
      for (const [prodId, usedKg] of usedPerSku.entries()) {
        const bal = feedBalances.find((f) => f.productId === prodId);
        if (bal && usedKg > Number(bal.qtyKg) + 0.0001) {
          const nama = bal.product?.name || `Pakan #${prodId}`;
          toast(
            `Stok ${nama} di gudang tinggal ${fmtNum(Number(bal.qtyKg))} Kg, tidak cukup untuk ${fmtNum(usedKg)} Kg.`,
            "warning",
          );
          return;
        }
      }
      setStep(3);
    }
  };

  const handleSubmit = async () => {
    if (!selectedBatch) {
      toast("Pilih kandang terlebih dahulu.", "warning");
      return;
    }
    if (ovkMode === "INVENTORY" && selectedOvkBal && num(ovkQty) > Number(selectedOvkBal.qtyKg) + 0.0001) {
      toast(
        `Stok ${selectedOvkBal.product?.name ?? "OVK"} di gudang tinggal ${fmtNum(Number(selectedOvkBal.qtyKg))} ${selectedOvkBal.product?.unit ?? "Kg"}.`,
        "warning",
      );
      return;
    }
    const activeSessionLog = sessionCode === "S1" ? s1LogForDate : s2LogForDate;
    if (activeSessionLog?.status === "SORTED_LOCKED") {
      toast(
        `Laporan ${formatSessionLabel(sessionCode)} tanggal ${logDate} sudah ditimbang & dikunci oleh Gudang.`,
        "warning",
      );
      return;
    }
    const idempKey = generateSyncKey(selectedBatch.id, logDate, sessionCode);
    const payload: Record<string, any> = {
      batchId: selectedBatch.id,
      logDate,
      sessionCode,
      mortalityCount: Math.round(num(mortalityCount)),
      cullCount: Math.round(num(cullCount)),
      sickCount: Math.round(num(sickCount)),
      mortalityReason: mortalityReason.trim() || undefined,
      s1GoodEggs: sessionCode === "S1" ? Math.round(num(s1GoodEggs)) : 0,
      s1BrokenEggs: sessionCode === "S1" ? Math.round(num(s1BrokenEggs)) : 0,
      s2GoodEggs: sessionCode === "S2" ? Math.round(num(s2GoodEggs)) : 0,
      s2BrokenEggs: sessionCode === "S2" ? Math.round(num(s2BrokenEggs)) : 0,
      submittedSession: sessionCode,
      feedItems: feedRows
        .filter((r) => num(r.inputQty) > 0)
        .map((r) => ({
          session: r.session,
          fedAtTime: r.fedAtTime,
          productId: r.productId,
          inputUnit: r.inputUnit,
          inputQty: num(r.inputQty),
          ...(r.inputUnit === "SAK" && num(r.weightPerSak) > 0
            ? { weightPerUnitKg: num(r.weightPerSak) }
            : {}),
        })),
      careChecklist,
      ...(ovkMode === "INVENTORY" && ovkProductId && num(ovkQty) > 0
        ? {
            ovkProductId,
            ovkQty: num(ovkQty),
            ovkCost: estimatedOvkCost,
            ovkNotes: selectedOvkBal?.product?.name || ovkNotes.trim() || undefined,
          }
        : {
            ovkCost: numMoney(ovkCost),
            ovkNotes: ovkNotes.trim() || undefined,
          }),
      notes: notes.trim() || undefined,
      syncIdempotencyKey: idempKey,
    };

    setSubmitting(true);
    try {
      const res = await poultryApi.upsertDailyLog(payload);
      toast(
        res?.warnings?.length
          ? `Laporan tersimpan. Catatan: ${res.warnings[0]}`
          : "Laporan harian kandang berhasil disimpan!",
      );
      setStep(0);
      setManualSessionCode(null);
      setFeedRows([]);
      setS1GoodEggs("0");
      setS1BrokenEggs("0");
      setS2GoodEggs("0");
      setS2BrokenEggs("0");
      setMortalityCount("0");
      setCullCount("0");
      setSickCount("0");
      setMortalityReason("");
      setOvkProductId(null);
      setOvkQty("");
      setOvkCost("0");
      setOvkNotes("");
      setNotes("");
      void loadData();
    } catch (err: any) {
      if (isNetworkError(err)) {
        const nextQ = await enqueueOfflineDailyLog({
          idempotencyKey: idempKey,
          createdAt: new Date().toISOString(),
          batchLabel: selectedBatch.batchCode,
          logDate,
          payload,
        });
        setQueue(nextQ);
        toast("Tidak ada sinyal. Laporan disimpan di HP dan akan terkirim otomatis saat sinyal ada.", "warning");
        setStep(0);
      } else {
        toast(err?.message || "Gagal menyimpan laporan harian.", "danger");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View className="gap-4 pb-8">
      <PageHeader
        title="Catat Panen, Pakan & Perawatan Kandang"
        subtitle="Ikuti 4 langkah mudah di bawah ini. Bisa dipakai walau sinyal di kandang sedang susah."
        onRefresh={() => void loadData()}
      />

      {/* Banner Mode Offline Cache */}
      {usingOfflineCache ? (
        <View className="rounded-2xl border border-border/80 bg-muted/60 p-3 flex-row items-center gap-2.5">
          <CloudOff size={18} color="#64748B" />
          <Text className="text-xs text-muted-foreground flex-1">
            Mode Offline aktif — memakai daftar kandang &amp; stok pakan terakhir tersimpan di perangkat. Input tetap bisa diisi dan akan dikirim otomatis saat internet kembali.
          </Text>
        </View>
      ) : null}

      {/* Banner Offline-First Queue */}
      {queue.length > 0 ? (
        <View className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex-row flex-wrap items-center justify-between gap-3">
          <View className="flex-row items-center gap-2.5 flex-1 min-w-[200px]">
            <CloudOff size={22} color="#F2B63C" />
            <View className="flex-1 min-w-0">
              <Text className="text-base font-bold text-foreground">
                {queue.length} laporan tersimpan di HP (belum terkirim)
              </Text>
              <Text className="text-xs text-muted-foreground">
                {queue[0]?.lastError
                  ? `Catatan: ${queue[0].lastError}`
                  : "Data aman. Akan terkirim otomatis saat internet tersambung."}
              </Text>
            </View>
          </View>
          <Button size="sm" disabled={syncing} onPress={() => void handleFlushQueue(false)}>
            <RefreshCw size={14} color="#FFFFFF" />
            <Text>{syncing ? "Mengirim..." : "Kirim Sekarang"}</Text>
          </Button>
        </View>
      ) : null}

      {/* Stepper 4 Langkah */}
      <PoultryStepBar steps={DAILY_STEPS} current={step} onStepPress={(idx) => setStep(idx)} />

      {/* LANGKAH 1: PILIH KANDANG & TANGGAL */}
      {step === 0 ? (
        <Panel title="Langkah 1: Pilih Kandang & Tanggal">
          <View className="gap-3.5">
            {batches.length === 0 ? (
              <EmptyState
                title="Belum ada kelompok ayam aktif"
                text="Minta admin menambahkan ayam baru terlebih dahulu di menu Peternakan."
              />
            ) : (
              <View className="flex-col sm:flex-row gap-3">
                <View className="flex-1">
                  <FormField label="Pilih Kandang / Batch Ayam" required>
                    <PoultryBatchTableSelect
                      batches={batches}
                      selectedId={selectedBatchId}
                      placeholder="Pilih kandang / batch..."
                      title="Pilih Kandang & Batch Ayam"
                      onSelect={(b) => {
                        setSelectedBatchId(b.id);
                        setManualSessionCode(null);
                      }}
                    />
                  </FormField>
                </View>

                <View className="sm:w-56">
                  <FormField label="Tanggal Laporan" required>
                    <DatePicker
                      value={logDate}
                      onChange={(d) => {
                        setLogDate(d);
                        setManualSessionCode(null);
                      }}
                      placeholder="Pilih tanggal laporan"
                    />
                  </FormField>
                </View>
              </View>
            )}

            {selectedBatch ? (
              <>
                <View className="rounded-xl border border-primary/30 bg-primary/5 px-3 py-2 flex-row flex-wrap items-center justify-between gap-2">
                  <Text className="text-xs font-semibold text-foreground">
                    {selectedBatch.coopName} · {selectedBatch.batchCode}
                  </Text>
                  <Text className="text-xs text-muted-foreground">
                    Umur {selectedBatch.currentAgeWeeks ?? selectedBatch.weekIntake} Minggu · Ayam hidup:{" "}
                    <Text className="font-semibold text-primary">
                      {fmtNum(selectedBatch.livePopulation)} ekor
                    </Text>
                  </Text>
                </View>

                <FormField label="Pilih Sesi Laporan (Pagi & Sore Disimpan Terpisah)" required>
                  <View className="flex-col sm:flex-row gap-2.5">
                    <Pressable
                      onPress={() => setManualSessionCode("S1")}
                      className={`flex-1 rounded-xl border p-3 gap-1 ${
                        sessionCode === "S1"
                          ? "border-primary bg-primary/10"
                          : "border-border/80 bg-background/60"
                      }`}
                    >
                      <View className="flex-row items-center justify-between gap-2">
                        <Text
                          className={`text-sm font-bold ${
                            sessionCode === "S1" ? "text-primary" : "text-foreground"
                          }`}
                        >
                          Sesi Pagi (10:00)
                        </Text>
                        <StatusBadge
                          status={
                            s1LogForDate
                              ? s1LogForDate.status === "SORTED_LOCKED"
                                ? "SELESAI"
                                : "SUBMITTED"
                              : "BELUM"
                          }
                        />
                      </View>
                      <Text className="text-xs text-muted-foreground">
                        {s1LogForDate
                          ? s1LogForDate.status === "SORTED_LOCKED"
                            ? "Sudah ditimbang & dikunci gudang"
                            : "Sudah diisi (bisa diperbarui sebelum ditimbang)"
                          : "Belum diisi hari ini"}
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => setManualSessionCode("S2")}
                      className={`flex-1 rounded-xl border p-3 gap-1 ${
                        sessionCode === "S2"
                          ? "border-primary bg-primary/10"
                          : "border-border/80 bg-background/60"
                      }`}
                    >
                      <View className="flex-row items-center justify-between gap-2">
                        <Text
                          className={`text-sm font-bold ${
                            sessionCode === "S2" ? "text-primary" : "text-foreground"
                          }`}
                        >
                          Sesi Sore (16:00)
                        </Text>
                        <StatusBadge
                          status={
                            s2LogForDate
                              ? s2LogForDate.status === "SORTED_LOCKED"
                                ? "SELESAI"
                                : "SUBMITTED"
                              : "BELUM"
                          }
                        />
                      </View>
                      <Text className="text-xs text-muted-foreground">
                        {s2LogForDate
                          ? s2LogForDate.status === "SORTED_LOCKED"
                            ? "Sudah ditimbang & dikunci gudang"
                            : "Sudah diisi (bisa diperbarui sebelum ditimbang)"
                          : "Belum diisi hari ini"}
                      </Text>
                    </Pressable>
                  </View>
                </FormField>
              </>
            ) : null}
          </View>
        </Panel>
      ) : null}

      {/* LANGKAH 2: AMBIL TELUR SESUAI SESI TERPILIH */}
      {step === 1 ? (
        <Panel
          title={`Langkah 2: Catat Hasil Panen Telur — ${formatSessionLabel(sessionCode)}`}
          subtitle={`Kandang: ${selectedBatch?.coopName ?? "-"} (${fmtNum(livePop)} ekor hidup)`}
        >
          <View className="gap-4">
            {sessionCode === "S1" ? (
              <View className="rounded-2xl border border-border/80 bg-background/60 p-3.5 gap-3">
                <Text className="text-base font-bold text-primary">Panen Pagi (Jam 10:00)</Text>
                <View className="flex-col sm:flex-row gap-3">
                  <View className="flex-1">
                    <FormField label="Telur Utuh / Bagus (Butir)">
                      <Input
                        accessibilityLabel="Telur Utuh Pagi (Butir)"
                        className="h-10 text-sm font-semibold"
                        value={s1GoodEggs}
                        onChangeText={setS1GoodEggs}
                        keyboardType="numeric"
                      />
                    </FormField>
                  </View>
                  <View className="flex-1">
                    <FormField label="Telur Retak / Pecah (Butir)">
                      <Input
                        accessibilityLabel="Telur Retak Pagi (Butir)"
                        className="h-10 text-sm"
                        value={s1BrokenEggs}
                        onChangeText={setS1BrokenEggs}
                        keyboardType="numeric"
                      />
                    </FormField>
                  </View>
                </View>
              </View>
            ) : (
              <View className="rounded-2xl border border-border/80 bg-background/60 p-3.5 gap-3">
                <Text className="text-base font-bold text-primary">Panen Sore (Jam 16:00)</Text>
                <View className="flex-col sm:flex-row gap-3">
                  <View className="flex-1">
                    <FormField label="Telur Utuh / Bagus (Butir)">
                      <Input
                        accessibilityLabel="Telur Utuh Sore (Butir)"
                        className="h-10 text-sm font-semibold"
                        value={s2GoodEggs}
                        onChangeText={setS2GoodEggs}
                        keyboardType="numeric"
                      />
                    </FormField>
                  </View>
                  <View className="flex-1">
                    <FormField label="Telur Retak / Pecah (Butir)">
                      <Input
                        accessibilityLabel="Telur Retak Sore (Butir)"
                        className="h-10 text-sm"
                        value={s2BrokenEggs}
                        onChangeText={setS2BrokenEggs}
                        keyboardType="numeric"
                      />
                    </FormField>
                  </View>
                </View>
              </View>
            )}

            {/* Ringkasan Telur: Dipisah antara Telur Utuh dan Telur Retak */}
            <View className="flex-col sm:flex-row gap-3">
              <View className="flex-1 rounded-xl border border-primary/40 bg-primary/10 p-3 gap-0.5">
                <Text className="text-xs font-semibold text-primary uppercase">
                  Total Telur Utuh
                </Text>
                <Text className="text-base font-bold text-foreground">
                  {fmtNum(totalGoodEggs)} Butir ({totalTrays} Tray + {remainderEggs} Butir)
                </Text>
                <Text className="text-xs text-muted-foreground">
                  Sekitar {hdpPct.toFixed(1)}% ayam bertelur hari ini
                </Text>
              </View>
              <View className="flex-1 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 gap-0.5">
                <Text className="text-xs font-semibold text-amber-700 dark:text-amber-400 uppercase">
                  Total Telur Retak
                </Text>
                <Text className="text-base font-bold text-foreground">
                  {fmtNum(totalBrokenEggs)} Butir
                </Text>
                <Text className="text-xs text-muted-foreground">
                  Total keseluruhan panen: {fmtNum(totalGoodEggs + totalBrokenEggs)} butir
                </Text>
              </View>
            </View>
          </View>
        </Panel>
      ) : null}

      {/* LANGKAH 3: KASIH MAKAN AYAM (PAKAN DARI GUDANG) */}
      {step === 2 ? (
        <Panel
          title="Langkah 3: Kasih Makan Ayam (Ambil dari Gudang)"
          subtitle="Stok pakan akan otomatis berkurang saat gudang selesai menimbang."
        >
          <View className="gap-4">
            {/* Info Stok Gudang Saat Ini */}
            <View className="rounded-2xl border border-border/80 bg-muted/40 p-3.5 gap-2">
              <Text className="text-sm font-bold text-foreground">Sisa Stok Pakan di Gudang:</Text>
              {feedBalances.length === 0 ? (
                <Text className="text-sm text-muted-foreground">
                  Belum ada stok pakan di gudang ini.
                </Text>
              ) : (
                <View className="flex-row flex-wrap gap-2">
                  {feedBalances.map((f) => {
                    const wSak = Number(f.product?.weightPerUnitKg ?? 50) || 50;
                    const estSak = Number(f.qtyKg) / wSak;
                    return (
                      <View
                        key={f.id}
                        className="rounded-xl border border-border bg-card px-3 py-2"
                      >
                        <Text className="text-sm font-bold text-foreground">
                          {f.product?.name || `Pakan #${f.productId}`}
                        </Text>
                        <Text className="text-xs text-primary font-semibold">
                          Sisa {fmtNum(Number(f.qtyKg))} Kg (sekitar {estSak.toFixed(1)} Sak @ {wSak} Kg)
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Tombol Tambah Pakan Pagi / Sore */}
            <View className="flex-col sm:flex-row gap-2">
              <Button size="sm" variant="outline" className="h-auto min-h-[38px] py-2" onPress={() => addFeedRow("PAGI")}>
                <Plus size={14} />
                <Text>Tambah Pakan Pagi (08:00)</Text>
              </Button>
              <Button size="sm" variant="outline" className="h-auto min-h-[38px] py-2" onPress={() => addFeedRow("SORE")}>
                <Plus size={14} />
                <Text>Tambah Pakan Sore (16:00)</Text>
              </Button>
            </View>

            {/* Daftar Baris Pakan */}
            {feedRows.length === 0 ? (
              <View className="rounded-xl border border-dashed border-border p-4">
                <Text className="text-sm text-muted-foreground text-center">
                  Tekan tombol di atas untuk mencatat pakan pagi atau sore yang diberikan ke ayam.
                </Text>
              </View>
            ) : (
              <View className="gap-3">
                {feedRows.map((row) => {
                  const bal = feedBalances.find((f) => f.productId === row.productId);
                  const wPerSak = Math.max(0.1, num(row.weightPerSak) || Number(bal?.product?.weightPerUnitKg ?? 50) || 50);
                  const qtyNum = Math.max(0, num(row.inputQty));
                  const rowKg = row.inputUnit === "SAK" ? qtyNum * wPerSak : qtyNum;
                  const overStock = bal ? rowKg > Number(bal.qtyKg) + 0.0001 : false;

                  return (
                    <View
                      key={row.id}
                      className={`rounded-2xl border p-4 gap-3 ${
                        overStock
                          ? "border-destructive bg-destructive/10"
                          : "border-border/80 bg-card"
                      }`}
                    >
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="text-base font-bold text-primary">
                          Pakan {row.session === "PAGI" ? "Pagi" : "Sore"} (Jam {row.fedAtTime})
                        </Text>
                        <Button
                          size="sm"
                          variant="ghost"
                          onPress={() => setFeedRows((prev) => prev.filter((r) => r.id !== row.id))}
                        >
                          <Trash2 size={16} color="#DC2626" />
                          <Text className="text-xs text-destructive">Hapus</Text>
                        </Button>
                      </View>

                      <FormField label="Pilih Jenis Pakan">
                        <View className="flex-row flex-wrap gap-2">
                          {feedBalances.map((f) => (
                            <Chip
                              key={f.productId}
                              active={row.productId === f.productId}
                              label={f.product?.name || `Pakan #${f.productId}`}
                              onPress={() =>
                                setFeedRows((prev) =>
                                  prev.map((r) =>
                                    r.id === row.id
                                      ? {
                                          ...r,
                                          productId: f.productId,
                                          weightPerSak: String(Number(f.product?.weightPerUnitKg ?? 50) || 50),
                                        }
                                      : r,
                                  ),
                                )
                              }
                            />
                          ))}
                        </View>
                      </FormField>

                      <View className="flex-col sm:flex-row sm:items-end gap-3">
                        <View className="sm:w-auto">
                          <FormField label="Satuan">
                            <View className="flex-row flex-wrap gap-2">
                              <Chip
                                active={row.inputUnit === "SAK"}
                                label={`SAK (${wPerSak} Kg)`}
                                onPress={() =>
                                  setFeedRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id ? { ...r, inputUnit: "SAK" } : r,
                                    ),
                                  )
                                }
                              />
                              <Chip
                                active={row.inputUnit === "KG"}
                                label="KG"
                                onPress={() =>
                                  setFeedRows((prev) =>
                                    prev.map((r) =>
                                      r.id === row.id ? { ...r, inputUnit: "KG" } : r,
                                    ),
                                  )
                                }
                              />
                            </View>
                          </FormField>
                        </View>

                        <View className="flex-1">
                          <FormField label={`Jumlah (${row.inputUnit})`}>
                            <Input
                              accessibilityLabel={`Jumlah Pakan ${row.inputUnit}`}
                              className="h-10 text-sm font-semibold"
                              keyboardType="numeric"
                              value={row.inputQty}
                              onChangeText={(val) =>
                                setFeedRows((prev) =>
                                  prev.map((r) => (r.id === row.id ? { ...r, inputQty: val } : r)),
                                )
                              }
                            />
                          </FormField>
                        </View>
                        {row.inputUnit === "SAK" ? (
                          <View className="w-full sm:w-32">
                            <FormField label="Berat / Sak (Kg)">
                              <Input
                                accessibilityLabel="Berat per Sak (Kg)"
                                className="h-10 text-sm"
                                keyboardType="decimal-pad"
                                value={row.weightPerSak}
                                onChangeText={(val) =>
                                  setFeedRows((prev) =>
                                    prev.map((r) => (r.id === row.id ? { ...r, weightPerSak: val } : r)),
                                  )
                                }
                              />
                            </FormField>
                          </View>
                        ) : null}
                      </View>

                      <Text className={overStock ? "text-sm font-bold text-destructive" : "text-sm font-semibold text-foreground"}>
                        = {fmtNum(rowKg)} Kg {overStock ? "(Melebihi sisa stok di gudang!)" : ""}
                      </Text>
                    </View>
                  );
                })}
              </View>
            )}

            {/* Ringkasan Takaran Pakan */}
            <View className="rounded-2xl border border-border/80 bg-background/60 p-4 gap-1">
              <Text className="text-base font-bold text-foreground">
                Total Pakan Hari Ini: {fmtNum(totalFeedKg)} Kg ({feedGramPerBird.toFixed(1)} gram / ekor)
              </Text>
              {feedOverAlert ? (
                <View className="flex-row items-center gap-2 mt-1">
                  <AlertTriangle size={16} color="#D97706" />
                  <Text className="text-sm text-amber-600 font-semibold flex-1">
                    Pakan terlihat lebih banyak dari standar (di atas 130 gram/ekor). Cek kembali takarannya.
                  </Text>
                </View>
              ) : null}
              {feedUnderAlert ? (
                <View className="flex-row items-center gap-2 mt-1">
                  <AlertTriangle size={16} color="#D97706" />
                  <Text className="text-sm text-amber-600 font-semibold flex-1">
                    Pakan terlihat lebih sedikit dari standar (di bawah 95 gram/ekor).
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        </Panel>
      ) : null}

      {/* LANGKAH 4: KESEHATAN, PERAWATAN & RINGKASAN SIMPAN */}
      {step === 3 ? (
        <View className="gap-4">
          <Panel title="Langkah 4A: Kondisi Ayam & Obat/Vitamin">
            <View className="gap-3">
              <View className="flex-col sm:flex-row gap-3">
                <View className="flex-1">
                  <FormField label="Ayam Mati (Ekor)">
                    <Input
                      className="h-10 text-sm"
                      keyboardType="numeric"
                      value={mortalityCount}
                      onChangeText={setMortalityCount}
                    />
                  </FormField>
                </View>
                <View className="flex-1">
                  <FormField label="Ayam Afkir (Ekor)">
                    <Input
                      className="h-10 text-sm"
                      keyboardType="numeric"
                      value={cullCount}
                      onChangeText={setCullCount}
                    />
                  </FormField>
                </View>
                <View className="flex-1">
                  <FormField label="Ayam Sakit (Ekor)">
                    <Input
                      className="h-10 text-sm"
                      keyboardType="numeric"
                      value={sickCount}
                      onChangeText={setSickCount}
                    />
                  </FormField>
                </View>
              </View>

              {mortalityAlert || Math.round(num(sickCount)) > 0 ? (
                <View className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 gap-2">
                  <View className="flex-row items-center gap-2">
                    <AlertTriangle size={18} color="#DC2626" />
                    <Text className="text-sm font-semibold text-destructive flex-1">
                      {mortalityAlert
                        ? "Ayam mati lebih dari 5 ekor! Peringatan otomatis dikirim, segera catat kehilangan aset (EVT-06) bila di luar batas wajar."
                        : "Ada ayam sakit tercatat. Bila ayam mati karena sakit atau dijual afkir darurat, tindak lanjuti di menu Peternakan."}
                    </Text>
                  </View>
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() => router.push("/poultry" as any)}
                  >
                    <Text className="text-xs font-semibold text-destructive">
                      Urus Ayam Sakit / Penghapusan Aset →
                    </Text>
                  </Button>
                </View>
              ) : null}

              <FormField label="Penyebab Ayam Mati / Sakit (Bila Ada)">
                <Input
                  className="h-10 text-sm"
                  placeholder="Contoh: Cuaca panas, lemas, atau kosongkan bila normal"
                  value={mortalityReason}
                  onChangeText={setMortalityReason}
                />
              </FormField>

              <View className="rounded-xl border border-border/80 bg-background/60 p-3 gap-3">
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text className="text-sm font-semibold text-foreground">
                    Obat / Vitamin (OVK)
                  </Text>
                  <View className="flex-row gap-1.5">
                    <Chip
                      active={ovkMode === "INVENTORY"}
                      label="Dari Stok Gudang"
                      onPress={() => setOvkMode("INVENTORY")}
                    />
                    <Chip
                      active={ovkMode === "CASH"}
                      label="Beli Langsung (Kas)"
                      onPress={() => setOvkMode("CASH")}
                    />
                  </View>
                </View>

                {ovkMode === "INVENTORY" ? (
                  <View className="gap-2.5">
                    {ovkBalances.length === 0 ? (
                      <Text className="text-xs text-muted-foreground">
                        Belum ada stok vitamin/OVK di gudang ini. Buat PO & Penerimaan Barang dulu, atau pilih mode &quot;Beli Langsung (Kas)&quot;.
                      </Text>
                    ) : (
                      <>
                        <FormField label="Pilih Vitamin / Obat dari Inventory Gudang">
                          <View className="flex-row flex-wrap gap-2">
                            <Chip
                              active={ovkProductId === null}
                              label="Tidak Pakai Vitamin"
                              onPress={() => {
                                setOvkProductId(null);
                                setOvkQty("");
                              }}
                            />
                            {ovkBalances.map((ovk) => (
                              <Chip
                                key={ovk.id}
                                active={ovkProductId === ovk.productId}
                                label={`${ovk.product?.name ?? `#${ovk.productId}`} (Stok: ${Number(ovk.qtyKg).toFixed(1)} ${ovk.product?.unit ?? "Kg"}${canSeePrice && ovk.movingAvgCostPerKg ? ` · ${rupiah(ovk.movingAvgCostPerKg)}` : ""})`}
                                onPress={() => setOvkProductId(ovk.productId)}
                              />
                            ))}
                          </View>
                        </FormField>

                        {selectedOvkBal ? (
                          <View className="flex-col sm:flex-row gap-3 items-start sm:items-end">
                            <View className="flex-1 w-full">
                              <FormField
                                label={`Jumlah Dipakai (${selectedOvkBal.product?.unit ?? "Kg"})`}
                              >
                                <Input
                                  accessibilityLabel="Jumlah Pemakaian Vitamin"
                                  className="h-10 text-sm font-semibold"
                                  keyboardType="decimal-pad"
                                  placeholder="Contoh: 1"
                                  value={ovkQty}
                                  onChangeText={setOvkQty}
                                />
                              </FormField>
                            </View>
                            {canSeePrice ? (
                              <View className="rounded-lg bg-primary/10 px-3 py-2">
                                <Text className="text-[11px] text-muted-foreground">
                                  Biaya Otomatis (Harga Inventory)
                                </Text>
                                <Text className="text-sm font-bold text-primary">
                                  {rupiah(estimatedOvkCost)}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        ) : null}
                      </>
                    )}
                  </View>
                ) : (
                  <View className="flex-col sm:flex-row gap-3">
                    <View className="flex-1">
                      <FormField label="Biaya Obat / Vitamin Hari Ini (Rp)">
                        <Input
                          className="h-10 text-sm"
                          keyboardType="numeric"
                          value={ovkCost}
                          onChangeText={(v) => setOvkCost(formatThousands(v))}
                        />
                      </FormField>
                    </View>
                    <View className="flex-1">
                      <FormField label="Nama Obat / Vitamin (Opsional)">
                        <Input
                          className="h-10 text-sm"
                          placeholder="Contoh: Vita Stress"
                          value={ovkNotes}
                          onChangeText={setOvkNotes}
                        />
                      </FormField>
                    </View>
                  </View>
                )}
              </View>
            </View>
          </Panel>

          <Panel
            title="Langkah 4B: Centang Perawatan Kandang Hari Ini"
            subtitle={`Sudah dicentang: ${checkedCareCount} dari ${careChecklist.length} tugas`}
          >
            <View className="gap-2.5">
              {careChecklist.map((item) => (
                <Pressable
                  key={item.key}
                  onPress={() => toggleChecklist(item.key)}
                  className={`rounded-xl border px-3 py-2.5 flex-row items-center gap-2.5 ${
                    item.done
                      ? "border-primary bg-primary/10"
                      : "border-border/80 bg-background/60"
                  }`}
                >
                  {item.done ? (
                    <CheckSquare size={18} color="#01A481" />
                  ) : (
                    <Square size={18} color="#64748B" />
                  )}
                  <Text
                    className={
                      item.done
                        ? "text-sm font-semibold text-primary flex-1"
                        : "text-sm text-foreground flex-1"
                    }
                  >
                    {item.label}
                  </Text>
                </Pressable>
              ))}

              <FormField label="Catatan Tambahan (Opsional)">
                <Input
                  className="h-10 text-sm"
                  placeholder="Tulis catatan bila ada hal penting di kandang"
                  value={notes}
                  onChangeText={setNotes}
                />
              </FormField>
            </View>
          </Panel>

          {/* Ringkasan Cek Dulu Sebelum Simpan */}
          <View className="rounded-2xl border border-primary/40 bg-primary/5 p-4 gap-1">
            <Text className="text-base font-bold text-primary mb-2">
              Cek Dulu Sebelum Simpan
            </Text>
            <SummaryRow
              label="Kandang & Tanggal"
              value={`${selectedBatch?.coopName ?? "-"} • ${logDate}`}
              highlight
            />
            <SummaryRow
              label="Total Telur Utuh"
              value={`${fmtNum(totalGoodEggs)} butir (${totalTrays} Tray + ${remainderEggs} Butir)`}
              highlight
            />
            <SummaryRow label="Telur Retak" value={`${fmtNum(totalBrokenEggs)} butir`} />
            <SummaryRow
              label="Total Pakan Diberikan"
              value={`${fmtNum(totalFeedKg)} Kg (${feedGramPerBird.toFixed(1)} gr/ekor)`}
              highlight
            />
            <SummaryRow
              label="Ayam Mati / Afkir / Sakit"
              value={`${Math.round(num(mortalityCount))} mati • ${Math.round(num(cullCount))} afkir • ${Math.round(num(sickCount))} sakit`}
            />
            <SummaryRow
              label="Perawatan Kandang"
              value={`${checkedCareCount} dari ${careChecklist.length} pekerjaan selesai`}
            />
          </View>
        </View>
      ) : null}

      {/* Tombol Kembali / Lanjut / Simpan Besar */}
      <WizardFooterNav
        step={step}
        totalSteps={DAILY_STEPS.length}
        onBack={() => setStep((s) => Math.max(0, s - 1))}
        onNext={handleNext}
        onSubmit={() => void handleSubmit()}
        submitting={submitting}
        submitLabel="Simpan Laporan Hari Ini"
      />

      {/* Riwayat Laporan Terakhir */}
      <Panel
        title="Riwayat Laporan Kandang Terakhir"
        subtitle="Laporan berstatus SUBMITTED siap ditimbang oleh petugas gudang."
      >
        {logs.length === 0 ? (
          <EmptyState
            title="Belum ada laporan harian"
            text="Laporan yang sudah disimpan untuk kandang ini akan tampil di sini."
          />
        ) : (
          <View className="gap-2.5">
            {logs
              .slice((logPage - 1) * logPageSize, logPage * logPageSize)
              .map((l) => (
              <Pressable
                key={l.id}
                onPress={() => setDetailLog(l)}
                className="rounded-xl border border-border/70 bg-card p-3.5 flex-row flex-wrap items-center justify-between gap-2 active:bg-muted/40"
              >
                <View className="min-w-0 flex-1">
                  <View className="flex-row flex-wrap items-center justify-between gap-2">
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text className="text-base font-bold text-foreground">
                        {tanggal(l.logDate)} · {formatSessionLabel(l.sessionCode)}
                      </Text>
                      <StatusBadge status={l.status} />
                    </View>
                    <View className="flex-row items-center gap-1 rounded-md border border-border/80 px-2 py-0.5">
                      <Eye size={12} color="#64748B" />
                      <Text className="text-[11px] font-medium text-muted-foreground">Detail</Text>
                    </View>
                  </View>
                  <View className="flex-row flex-wrap gap-2 mt-1.5">
                    <View className="rounded-lg bg-primary/10 px-2.5 py-1">
                      <Text className="text-xs font-semibold text-primary">
                        Telur Utuh: {fmtNum(l.totalGoodEggs)} btr ({l.totalTrays} Tray + {l.remainderEggs})
                      </Text>
                    </View>
                    <View className="rounded-lg bg-amber-500/10 px-2.5 py-1">
                      <Text className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                        Telur Retak: {fmtNum(l.totalBrokenEggs)} btr
                      </Text>
                    </View>
                  </View>
                  <Text className="text-sm text-muted-foreground mt-1">
                    Pakan: {fmtNum(Number(l.totalFeedKg))} Kg • Mati: {l.mortalityCount} ekor
                  </Text>
                </View>
              </Pressable>
            ))}
            <PoultryPagination
              totalItems={logs.length}
              page={logPage}
              pageSize={logPageSize}
              onPageChange={setLogPage}
              onPageSizeChange={setLogPageSize}
            />
          </View>
        )}
      </Panel>

      {/* Dialog Detail Laporan Harian Kandang */}
      <Dialog open={Boolean(detailLog)} onOpenChange={(o) => !o && setDetailLog(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Detail Laporan Kandang — {detailLog ? tanggal(detailLog.logDate) : ""}
            </DialogTitle>
            <DialogDescription>
              {detailLog
                ? `${detailLog.batch?.coopName ?? selectedBatch?.coopName ?? "-"} · Umur ${detailLog.ageWeeks} Minggu · Status ${detailLog.status}`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {detailLog ? (
            <ScrollView className="max-h-[68vh]">
              <View className="gap-3 py-1">
                <View className="gap-1">
                  <SummaryRow
                    label="Panen Pagi (10:00)"
                    value={`${fmtNum(detailLog.s1GoodEggs)} utuh · ${fmtNum(detailLog.s1BrokenEggs)} retak`}
                  />
                  <SummaryRow
                    label="Panen Sore (16:00)"
                    value={`${fmtNum(detailLog.s2GoodEggs)} utuh · ${fmtNum(detailLog.s2BrokenEggs)} retak`}
                  />
                  <SummaryRow
                    label="Total Telur Utuh"
                    value={`${fmtNum(detailLog.totalGoodEggs)} butir (${detailLog.totalTrays} Tray + ${detailLog.remainderEggs} btr)`}
                    highlight
                  />
                  <SummaryRow
                    label="Total Telur Retak"
                    value={`${fmtNum(detailLog.totalBrokenEggs)} butir`}
                  />
                  <SummaryRow
                    label="Persentase Bertelur (HDP)"
                    value={`${Number(detailLog.hdpPct).toFixed(1)}%`}
                  />
                  <SummaryRow
                    label="Populasi Awal / Akhir"
                    value={`${fmtNum(detailLog.livePopulationStart)} → ${fmtNum(detailLog.livePopulationEnd)} ekor`}
                  />
                  <SummaryRow
                    label="Ayam Mati / Afkir / Sakit"
                    value={`Mati ${detailLog.mortalityCount} · Afkir ${detailLog.cullCount} · Sakit ${detailLog.sickCount} ekor`}
                  />
                  {detailLog.mortalityReason ? (
                    <SummaryRow label="Alasan / Keterangan Mati" value={detailLog.mortalityReason} />
                  ) : null}
                  <SummaryRow
                    label="Total Pakan Diberikan"
                    value={`${fmtNum(Number(detailLog.totalFeedKg))} Kg (${Number(detailLog.feedGramPerBird).toFixed(1)} gr/ekor)`}
                    highlight
                  />
                  {canSeePrice && Number(detailLog.ovkCost ?? 0) > 0 ? (
                    <SummaryRow label="Biaya OVK / Vitamin" value={rupiah(detailLog.ovkCost ?? 0)} />
                  ) : null}
                  {detailLog.ovkNotes ? (
                    <SummaryRow label="Nama Obat / Vitamin" value={detailLog.ovkNotes} />
                  ) : null}
                  {detailLog.notes ? <SummaryRow label="Catatan" value={detailLog.notes} /> : null}
                </View>

                <View className="rounded-xl border border-border/70 bg-muted/30 p-3 gap-2">
                  <Text className="text-xs font-bold uppercase text-foreground">
                    Jadwal & Takaran Pakan ({detailLog.feedItems?.length ?? 0} sesi)
                  </Text>
                  {detailLog.feedItems && detailLog.feedItems.length > 0 ? (
                    detailLog.feedItems.map((fi, idx) => (
                      <View
                        key={fi.id ?? idx}
                        className="flex-row flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-1.5"
                      >
                        <Text className="text-xs font-medium text-foreground">
                          {fi.session === "PAGI" || fi.session === "S1" ? "Pagi" : "Sore"}
                          {fi.fedAtTime ? ` (${fi.fedAtTime})` : ""} ·{" "}
                          {fi.product?.name ?? `Pakan #${fi.productId}`}
                        </Text>
                        <Text className="text-xs font-semibold text-primary">
                          {Number(fi.inputQty)} {fi.inputUnit} ({fmtNum(Number(fi.qtyKg ?? 0))} Kg)
                        </Text>
                      </View>
                    ))
                  ) : (
                    <Text className="text-xs text-muted-foreground">
                      Pagi: {fmtNum(Number(detailLog.s1FeedKg))} Kg · Sore: {fmtNum(Number(detailLog.s2FeedKg))} Kg
                    </Text>
                  )}
                </View>

                {Array.isArray(detailLog.careChecklist) && detailLog.careChecklist.length > 0 ? (
                  <View className="rounded-xl border border-border/70 bg-muted/30 p-3 gap-1.5">
                    <Text className="text-xs font-bold uppercase text-foreground">
                      Perawatan Kandang ({detailLog.careChecklist.filter((c) => c.done).length}/{detailLog.careChecklist.length} selesai)
                    </Text>
                    {detailLog.careChecklist.map((c) => (
                      <Text key={c.key} className="text-xs text-foreground">
                        {c.done ? "✓" : "○"} {c.label}
                        {c.time ? ` (${c.time})` : ""}
                      </Text>
                    ))}
                  </View>
                ) : null}
              </View>
            </ScrollView>
          ) : null}
          <DialogFooter>
            <Button size="sm" variant="outline" onPress={() => setDetailLog(null)}>
              <Text>Tutup</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}
