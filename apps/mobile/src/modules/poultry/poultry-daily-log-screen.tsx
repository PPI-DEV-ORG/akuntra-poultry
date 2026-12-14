import * as React from "react";
import { AppState, Platform, Pressable, View } from "react-native";
import {
  AlertTriangle,
  CheckSquare,
  ClipboardList,
  CloudOff,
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { number as fmtNum, tanggal } from "@/lib/format";
import { isNetworkError, poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import {
  enqueueOfflineDailyLog,
  flushOfflineDailyLogQueue,
  generateSyncKey,
  getOfflineDailyLogQueue,
  type OfflineDailyLogEntry,
} from "./offline-queue";
import { DEFAULT_CARE_CHECKLIST, num, todayWibIsoClient } from "./poultry-utils";
import type { CareChecklistItem, LpBatch, LpDailyFarmLog, LpInventorySnapshot } from "./types";

interface FeedRowDraft {
  id: string;
  session: "PAGI" | "SORE";
  fedAtTime: string;
  productId: number;
  inputUnit: "SAK" | "KG";
  inputQty: string;
}

export function PoultryDailyLogScreen() {
  const { toast } = useApp();
  const [batches, setBatches] = React.useState<LpBatch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = React.useState<number | null>(null);
  const [inventory, setInventory] = React.useState<LpInventorySnapshot | null>(null);
  const [logs, setLogs] = React.useState<LpDailyFarmLog[]>([]);
  const [queue, setQueue] = React.useState<OfflineDailyLogEntry[]>([]);
  const [syncing, setSyncing] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  // Form Harian Kandang
  const [logDate, setLogDate] = React.useState(todayWibIsoClient());
  const [s1GoodEggs, setS1GoodEggs] = React.useState("0");
  const [s1BrokenEggs, setS1BrokenEggs] = React.useState("0");
  const [s2GoodEggs, setS2GoodEggs] = React.useState("0");
  const [s2BrokenEggs, setS2BrokenEggs] = React.useState("0");
  const [mortalityCount, setMortalityCount] = React.useState("0");
  const [cullCount, setCullCount] = React.useState("0");
  const [sickCount, setSickCount] = React.useState("0");
  const [mortalityReason, setMortalityReason] = React.useState("");
  const [ovkCost, setOvkCost] = React.useState("0");
  const [ovkNotes, setOvkNotes] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [feedRows, setFeedRows] = React.useState<FeedRowDraft[]>([]);
  const [careChecklist, setCareChecklist] = React.useState<CareChecklistItem[]>(() =>
    DEFAULT_CARE_CHECKLIST.map((c) => ({ ...c })),
  );

  const loadData = React.useCallback(async () => {
    try {
      const [bRes, qRes] = await Promise.all([
        poultryApi.listBatches(),
        getOfflineDailyLogQueue(),
      ]);
      const active = (Array.isArray(bRes) ? bRes : []).filter((b: LpBatch) => b.status === "ACTIVE");
      setBatches(active);
      setQueue(qRes);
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
        setLogs(Array.isArray(logRes) ? logRes : []);
        setInventory(invRes);
      }
    } catch {
      const qRes = await getOfflineDailyLogQueue();
      setQueue(qRes);
    }
  }, [selectedBatchId]);

  const handleFlushQueue = React.useCallback(async (silent = false) => {
    setSyncing(true);
    try {
      const res = await flushOfflineDailyLogQueue();
      setQueue(res.remaining);
      if (res.syncedCount > 0) {
        toast(`${res.syncedCount} laporan offline berhasil disinkronkan ke server.`);
        void loadData();
      } else if (!silent && res.remaining.length > 0) {
        toast("Masih offline atau ada laporan dengan catatan validasi.");
      }
    } finally {
      setSyncing(false);
    }
  }, [loadData, toast]);

  React.useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadData]);

  // Auto-sync ketika online kembali (Web: online event, Native: AppState active)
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

  // Live Preview Metrik Kandang
  const livePop = selectedBatch?.livePopulation ?? 0;
  const totalGoodEggs = Math.max(0, Math.round(num(s1GoodEggs)) + Math.round(num(s2GoodEggs)));
  const totalTrays = Math.floor(totalGoodEggs / 30);
  const remainderEggs = totalGoodEggs % 30;
  const hdpPct = livePop > 0 ? (totalGoodEggs / livePop) * 100 : 0;

  const totalFeedKg = React.useMemo(() => {
    return feedRows.reduce((sum, row) => {
      const bal = feedBalances.find((f) => f.productId === row.productId);
      const wPerSak = Number(bal?.product?.weightPerUnitKg ?? 50) || 50;
      const qty = Math.max(0, num(row.inputQty));
      return sum + (row.inputUnit === "SAK" ? qty * wPerSak : qty);
    }, 0);
  }, [feedBalances, feedRows]);

  const feedGramPerBird = livePop > 0 ? (totalFeedKg * 1000) / livePop : 0;
  const feedOverAlert = feedGramPerBird > 130;
  const feedUnderAlert = feedGramPerBird > 0 && feedGramPerBird < 95;
  const mortalityAlert = Math.round(num(mortalityCount)) > 5;

  const addFeedRow = (session: "PAGI" | "SORE") => {
    const firstProd = feedBalances[0]?.productId ?? selectedBatch?.feedProductId ?? 0;
    if (!firstProd) {
      toast("Belum ada stok pakan di gudang batch ini. Lakukan penerimaan PO pakan dulu.");
      return;
    }
    setFeedRows((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random()}`,
        session,
        fedAtTime: session === "PAGI" ? "08:00" : "16:00",
        productId: firstProd,
        inputUnit: "SAK",
        inputQty: "1",
      },
    ]);
  };

  const toggleChecklist = (key: string) => {
    setCareChecklist((prev) =>
      prev.map((c) => (c.key === key ? { ...c, done: !c.done } : c)),
    );
  };

  const handleSubmit = async () => {
    if (!selectedBatch) {
      toast("Pilih batch kandang terlebih dahulu.");
      return;
    }
    const idempKey = generateSyncKey(selectedBatch.id, logDate);
    const payload: Record<string, any> = {
      batchId: selectedBatch.id,
      logDate,
      mortalityCount: Math.round(num(mortalityCount)),
      cullCount: Math.round(num(cullCount)),
      sickCount: Math.round(num(sickCount)),
      mortalityReason: mortalityReason.trim() || undefined,
      s1GoodEggs: Math.round(num(s1GoodEggs)),
      s1BrokenEggs: Math.round(num(s1BrokenEggs)),
      s2GoodEggs: Math.round(num(s2GoodEggs)),
      s2BrokenEggs: Math.round(num(s2BrokenEggs)),
      submittedSession: "BOTH",
      feedItems: feedRows
        .filter((r) => num(r.inputQty) > 0)
        .map((r) => ({
          session: r.session,
          fedAtTime: r.fedAtTime,
          productId: r.productId,
          inputUnit: r.inputUnit,
          inputQty: num(r.inputQty),
        })),
      careChecklist,
      ovkCost: num(ovkCost),
      ovkNotes: ovkNotes.trim() || undefined,
      notes: notes.trim() || undefined,
      syncIdempotencyKey: idempKey,
    };

    setSubmitting(true);
    try {
      const res = await poultryApi.upsertDailyLog(payload);
      toast(
        res?.warnings?.length
          ? `Tersimpan dengan peringatan: ${res.warnings[0]}`
          : "Laporan harian kandang berhasil disimpan.",
      );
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
        toast("Tersimpan lokal (offline). Akan disinkronkan otomatis saat sinyal kembali.");
      } else {
        toast(err?.message || "Gagal menyimpan laporan harian.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View className="gap-4 pb-8">
      <PageHeader
        title="Pencatatan Harian Kandang (2x/Hari)"
        subtitle="Input panen Sesi 10:00 & 16:00, pemberian pakan multi-SKU (Sak/Kg), kesehatan ayam & checklist perawatan."
        onRefresh={() => void loadData()}
      />

      {/* Banner Offline-First Queue */}
      {queue.length > 0 ? (
        <View className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex-row flex-wrap items-center justify-between gap-3">
          <View className="flex-row items-center gap-2.5 flex-1 min-w-[200px]">
            <CloudOff size={20} color="#F2B63C" />
            <View className="flex-1 min-w-0">
              <Text className="text-sm font-semibold text-foreground">
                {queue.length} laporan menunggu sinkronisasi offline
              </Text>
              <Text className="text-xs text-muted-foreground">
                {queue[0]?.lastError
                  ? `Catatan: ${queue[0].lastError}`
                  : "Data aman tersimpan di perangkat dan akan dikirim otomatis saat online."}
              </Text>
            </View>
          </View>
          <Button size="sm" disabled={syncing} onPress={() => void handleFlushQueue(false)}>
            <RefreshCw size={14} color="#FFFFFF" />
            <Text>{syncing ? "Menyinkronkan..." : "Sinkronkan Sekarang"}</Text>
          </Button>
        </View>
      ) : null}

      {/* Pilih Batch & Tanggal */}
      <Panel title="1. Pilih Kandang / Batch & Tanggal" icon={ClipboardList}>
        <View className="gap-3">
          <View className="flex-row flex-wrap gap-2">
            {batches.map((b) => (
              <Chip
                key={b.id}
                label={`${b.batchCode} · ${b.coopName} (${fmtNum(b.livePopulation)} ekor)`}
                active={selectedBatchId === b.id}
                onPress={() => setSelectedBatchId(b.id)}
              />
            ))}
          </View>
          <FormField label="Tanggal Pencatatan (WIB · YYYY-MM-DD)" required>
            <Input value={logDate} onChangeText={setLogDate} placeholder="2026-07-15" className="max-w-xs" />
          </FormField>
        </View>
      </Panel>

      {/* Panen Telur 2x Sehari */}
      <Panel
        title="2. Panen Telur 2x Sehari (Sesi 10:00 & 16:00)"
        subtitle={`Live: ${fmtNum(totalGoodEggs)} butir = ${totalTrays} Tray + ${remainderEggs} Butir · HDP ${hdpPct.toFixed(1)}%`}
      >
        <View className="gap-3">
          <View className="flex-row flex-wrap gap-3">
            <View className="flex-1 min-w-[150px] rounded-xl border border-border/70 bg-background/50 p-3 gap-2">
              <Text className="text-sm font-semibold text-primary">Sesi Pagi (10:00)</Text>
              <FormField label="Telur Utuh (Butir)">
                <Input value={s1GoodEggs} onChangeText={setS1GoodEggs} keyboardType="numeric" />
              </FormField>
              <FormField label="Telur Retak (Butir)">
                <Input value={s1BrokenEggs} onChangeText={setS1BrokenEggs} keyboardType="numeric" />
              </FormField>
            </View>
            <View className="flex-1 min-w-[150px] rounded-xl border border-border/70 bg-background/50 p-3 gap-2">
              <Text className="text-sm font-semibold text-primary">Sesi Sore (16:00)</Text>
              <FormField label="Telur Utuh (Butir)">
                <Input value={s2GoodEggs} onChangeText={setS2GoodEggs} keyboardType="numeric" />
              </FormField>
              <FormField label="Telur Retak (Butir)">
                <Input value={s2BrokenEggs} onChangeText={setS2BrokenEggs} keyboardType="numeric" />
              </FormField>
            </View>
          </View>
        </View>
      </Panel>

      {/* Pemberian Pakan Multi-SKU (Sak <-> Kg) + Stock Lock */}
      <Panel
        title="3. Pemberian Pakan dari Inventory (Sak ↔ Kg)"
        subtitle={`Total Pakan: ${totalFeedKg.toFixed(2)} Kg · ${feedGramPerBird.toFixed(1)} gr/ekor`}
        right={
          <View className="flex-row flex-wrap gap-2">
            <Button size="sm" variant="outline" onPress={() => addFeedRow("PAGI")}>
              <Plus size={14} />
              <Text>Pakan Pagi (08:00)</Text>
            </Button>
            <Button size="sm" variant="outline" onPress={() => addFeedRow("SORE")}>
              <Plus size={14} />
              <Text>Pakan Sore (16:00)</Text>
            </Button>
          </View>
        }
      >
        <View className="gap-3">
          {feedOverAlert ? (
            <View className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 flex-row items-center gap-2">
              <AlertTriangle size={16} color="#EF5350" />
              <Text className="text-xs font-medium text-red-500 flex-1">
                PERINGATAN: Konsumsi pakan {feedGramPerBird.toFixed(1)} gr/ekor melebihi batas 130 gr/ekor!
              </Text>
            </View>
          ) : feedUnderAlert ? (
            <View className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex-row items-center gap-2">
              <AlertTriangle size={16} color="#F2B63C" />
              <Text className="text-xs font-medium text-amber-600 flex-1">
                Konsumsi pakan rendah ({feedGramPerBird.toFixed(1)} gr/ekor &lt; 95 gr/ekor). Cek kesehatan ayam.
              </Text>
            </View>
          ) : null}

          {feedRows.length === 0 ? (
            <Text className="text-xs text-muted-foreground">
              Klik tombol + Pakan Pagi (08:00) atau + Pakan Sore (16:00) untuk memilih produk pakan dari inventory (mis. Dedek 5 Kg/Sak atau Layer 50 Kg/Sak).
            </Text>
          ) : (
            feedRows.map((row) => {
              const bal = feedBalances.find((f) => f.productId === row.productId);
              const wPerSak = Number(bal?.product?.weightPerUnitKg ?? 50) || 50;
              const calcKg = row.inputUnit === "SAK" ? num(row.inputQty) * wPerSak : num(row.inputQty);
              const availKg = Number(bal?.qtyKg ?? 0);
              const overStock = calcKg > availKg + 0.0001;

              return (
                <View
                  key={row.id}
                  className="rounded-xl border border-border/70 bg-background/50 p-3 gap-2"
                >
                  <View className="flex-row flex-wrap items-center justify-between gap-2">
                    <Text className="text-xs font-semibold text-primary">
                      Sesi {row.session} ({row.fedAtTime}) · Stok Tersedia: {availKg.toFixed(1)} Kg ({(availKg / wPerSak).toFixed(1)} Sak)
                    </Text>
                    <Button
                      size="sm"
                      variant="ghost"
                      onPress={() => setFeedRows((prev) => prev.filter((r) => r.id !== row.id))}
                    >
                      <Trash2 size={14} color="#EF5350" />
                    </Button>
                  </View>

                  <View className="flex-row flex-wrap gap-1.5">
                    {feedBalances.map((fb) => (
                      <Chip
                        key={fb.productId}
                        label={`${fb.product?.name ?? fb.productId} (${Number(fb.product?.weightPerUnitKg ?? 50)} Kg/Sak)`}
                        active={row.productId === fb.productId}
                        onPress={() =>
                          setFeedRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, productId: fb.productId } : r)),
                          )
                        }
                      />
                    ))}
                  </View>

                  <View className="flex-row flex-wrap items-end gap-2">
                    <View className="w-24">
                      <FormField label="Jam">
                        <Input
                          value={row.fedAtTime}
                          onChangeText={(v) =>
                            setFeedRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, fedAtTime: v } : r)),
                            )
                          }
                        />
                      </FormField>
                    </View>
                    <View className="w-28">
                      <FormField label="Jumlah">
                        <Input
                          value={row.inputQty}
                          onChangeText={(v) =>
                            setFeedRows((prev) =>
                              prev.map((r) => (r.id === row.id ? { ...r, inputQty: v } : r)),
                            )
                          }
                          keyboardType="decimal-pad"
                        />
                      </FormField>
                    </View>
                    <View className="flex-row gap-1.5 pb-1">
                      <Chip
                        label="SAK"
                        active={row.inputUnit === "SAK"}
                        onPress={() =>
                          setFeedRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, inputUnit: "SAK" } : r)),
                          )
                        }
                      />
                      <Chip
                        label="KG"
                        active={row.inputUnit === "KG"}
                        onPress={() =>
                          setFeedRows((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, inputUnit: "KG" } : r)),
                          )
                        }
                      />
                    </View>
                    <Text className={overStock ? "text-xs font-bold text-red-500 pb-2" : "text-xs text-muted-foreground pb-2"}>
                      = {calcKg.toFixed(2)} Kg {overStock ? "(Melebihi stok!)" : ""}
                    </Text>
                  </View>
                </View>
              );
            })
          )}
        </View>
      </Panel>

      {/* Kesehatan Ayam, Mortalitas & OVK */}
      <Panel title="4. Mortalitas, Ayam Sakit (Karantina) & Biaya OVK">
        <View className="gap-3">
          {mortalityAlert ? (
            <View className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 flex-row items-center gap-2">
              <AlertTriangle size={16} color="#EF5350" />
              <Text className="text-xs font-medium text-red-500 flex-1">
                ALERT: Mortalitas &gt; 5 ekor! Sistem akan mengirim notifikasi WA ke Supervisor/Owner saat disimpan.
              </Text>
            </View>
          ) : null}
          <View className="flex-row flex-wrap gap-3">
            <View className="flex-1 min-w-[110px]">
              <FormField label="Mati (Ekor)">
                <Input value={mortalityCount} onChangeText={setMortalityCount} keyboardType="numeric" />
              </FormField>
            </View>
            <View className="flex-1 min-w-[110px]">
              <FormField label="Afkir Harian (Ekor)">
                <Input value={cullCount} onChangeText={setCullCount} keyboardType="numeric" />
              </FormField>
            </View>
            <View className="flex-1 min-w-[110px]">
              <FormField label="Ayam Sakit / Karantina">
                <Input value={sickCount} onChangeText={setSickCount} keyboardType="numeric" />
              </FormField>
            </View>
            <View className="flex-1 min-w-[140px]">
              <FormField label="Biaya OVK / Vitamin (Rp)">
                <Input value={ovkCost} onChangeText={setOvkCost} keyboardType="numeric" />
              </FormField>
            </View>
          </View>
          <View className="flex-row flex-wrap gap-3">
            <View className="flex-1 min-w-[180px]">
              <FormField label="Indikasi / Penyebab Sakit atau Mati">
                <Input value={mortalityReason} onChangeText={setMortalityReason} placeholder="Contoh: Heat stress / ND / normal" />
              </FormField>
            </View>
            <View className="flex-1 min-w-[180px]">
              <FormField label="Catatan OVK / Kandang">
                <Input value={ovkNotes} onChangeText={setOvkNotes} placeholder="Contoh: Vitamin elektrolit air minum" />
              </FormField>
            </View>
          </View>
        </View>
      </Panel>

      {/* Checklist Perawatan Kandang Harian */}
      <Panel title="5. Checklist Perawatan Kandang Harian" subtitle="Tap untuk menandai pekerjaan rutin kandang selesai">
        <View className="gap-2">
          {careChecklist.map((item) => (
            <Pressable
              key={item.key}
              onPress={() => toggleChecklist(item.key)}
              className="flex-row items-center gap-3 rounded-xl border border-border/70 bg-background/50 p-3 min-h-[44px]"
            >
              {item.done ? (
                <CheckSquare size={20} color="#01A481" />
              ) : (
                <Square size={20} color="#647A8C" />
              )}
              <View className="flex-1 min-w-0">
                <Text className={item.done ? "text-sm font-semibold text-primary line-through" : "text-sm font-medium text-foreground"}>
                  {item.label}
                </Text>
                {item.time ? (
                  <Text className="text-xs text-muted-foreground">Jadwal: {item.time} WIB</Text>
                ) : null}
              </View>
            </Pressable>
          ))}
          <FormField label="Catatan Tambahan Harian">
            <Input value={notes} onChangeText={setNotes} placeholder="Kondisi kandang hari ini..." />
          </FormField>
          <View className="pt-2">
            <Button disabled={submitting} onPress={() => void handleSubmit()} className="min-h-[44px]">
              <Text>{submitting ? "Menyimpan..." : "Simpan Laporan Harian Kandang"}</Text>
            </Button>
          </View>
        </View>
      </Panel>

      {/* Riwayat Log Terakhir */}
      <Panel title="Riwayat Log Harian" subtitle={`${logs.length} log tercatat`}>
        {logs.length === 0 ? (
          <EmptyState title="Belum ada log harian" text="Isi form di atas untuk mencatat panen dan pakan hari ini." />
        ) : (
          <View className="gap-2">
            {logs.slice(0, 15).map((l) => (
              <View
                key={l.id}
                className="rounded-xl border border-border/70 bg-background/50 p-3 flex-row flex-wrap items-center justify-between gap-2"
              >
                <View className="flex-1 min-w-[200px]">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="text-sm font-semibold text-foreground">
                      {tanggal(l.logDate)} · W{l.ageWeeks}
                    </Text>
                    <StatusBadge status={l.status === "SORTED_LOCKED" ? "SELESAI" : "AKTIF"} />
                  </View>
                  <Text className="text-xs text-muted-foreground mt-0.5">
                    Telur: {fmtNum(l.totalGoodEggs)} btr ({l.totalTrays} Tray + {l.remainderEggs}) · HDP {Number(l.hdpPct).toFixed(1)}% · Pakan {Number(l.totalFeedKg).toFixed(1)} Kg ({Number(l.feedGramPerBird).toFixed(1)} gr/ekor)
                  </Text>
                  <Text className="text-xs text-muted-foreground">
                    Mati: {l.mortalityCount} · Sakit: {l.sickCount} · Populasi Akhir: {fmtNum(l.livePopulationEnd)}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </Panel>
    </View>
  );
}
