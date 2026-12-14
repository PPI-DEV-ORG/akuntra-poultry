import * as React from "react";
import { View } from "react-native";
import { Lock, Package, Scale } from "lucide-react-native";
import {
  Chip,
  EmptyState,
  FormField,
  KpiCard,
  KpiRow,
  PageHeader,
  Panel,
  StatusBadge,
} from "@/components/akuntra/basics";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { hasUserPermission } from "@/constants/modules";
import { number as fmtNum, rupiah, tanggal } from "@/lib/format";
import { poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import { num } from "./poultry-utils";
import type { LpDailyFarmLog, LpInventorySnapshot, LpWarehouseSorting } from "./types";

export function PoultrySortingScreen() {
  const { user, toast } = useApp();
  const canSeePrice = hasUserPermission(user, "poultry-sorting", "P");

  const [pendingLogs, setPendingLogs] = React.useState<LpDailyFarmLog[]>([]);
  const [sortings, setSortings] = React.useState<LpWarehouseSorting[]>([]);
  const [inventory, setInventory] = React.useState<LpInventorySnapshot | null>(null);
  const [selectedLogId, setSelectedLogId] = React.useState<number | null>(null);

  const [kgPerIkat, setKgPerIkat] = React.useState("15");
  const [gradeAIkat, setGradeAIkat] = React.useState("0");
  const [gradeBIkat, setGradeBIkat] = React.useState("0");
  const [closeWithoutEggs, setCloseWithoutEggs] = React.useState(false);
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const loadAll = React.useCallback(async () => {
    try {
      const [logRes, sortRes, invRes] = await Promise.all([
        poultryApi.listDailyLogs({ status: "SUBMITTED" }),
        poultryApi.listSortings(),
        poultryApi.getInventory(),
      ]);
      const pList = Array.isArray(logRes) ? logRes : [];
      setPendingLogs(pList);
      setSortings(Array.isArray(sortRes) ? sortRes : []);
      setInventory(invRes);
      if (pList.length > 0 && !pList.some((l: LpDailyFarmLog) => l.id === selectedLogId)) {
        setSelectedLogId(pList[0].id);
      } else if (pList.length === 0) {
        setSelectedLogId(null);
      }
    } catch (e: any) {
      toast(e?.message || "Gagal memuat data Gudang Sortir.");
    }
  }, [selectedLogId, toast]);

  React.useEffect(() => {
    const t = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  const selectedLog = pendingLogs.find((l) => l.id === selectedLogId) ?? null;

  // Live Preview Timbang & FCR
  const kgFactor = Math.max(0.1, num(kgPerIkat) || 15);
  const aIkat = closeWithoutEggs ? 0 : Math.max(0, num(gradeAIkat));
  const bIkat = closeWithoutEggs ? 0 : Math.max(0, num(gradeBIkat));
  const gradeAKg = aIkat * kgFactor;
  const gradeBKg = bIkat * kgFactor;
  const totalWeightKg = gradeAKg + gradeBKg;
  const goodEggs = selectedLog?.totalGoodEggs ?? 0;
  const totalFeedKg = Number(selectedLog?.totalFeedKg ?? 0);
  const avgGramPerEgg = goodEggs > 0 && totalWeightKg > 0 ? (totalWeightKg * 1000) / goodEggs : 0;
  const dailyFcr = totalWeightKg > 0 ? totalFeedKg / totalWeightKg : 0;

  const handleConfirm = async () => {
    if (!selectedLog) {
      toast("Pilih log harian kandang yang akan ditimbang.");
      return;
    }
    setSubmitting(true);
    try {
      await poultryApi.confirmSorting({
        dailyLogId: selectedLog.id,
        kgPerIkat: kgFactor,
        gradeAIkat: aIkat,
        gradeBIkat: bIkat,
        closeWithoutEggs,
        notes: notes.trim() || undefined,
      });
      toast(
        closeWithoutEggs
          ? "Biaya harian fase pembesaran dikunci (EVT-02 diposting)."
          : "Sortir gudang & HPP berhasil dikunci (EVT-02 & EVT-03 diposting).",
      );
      setGradeAIkat("0");
      setGradeBIkat("0");
      setNotes("");
      setCloseWithoutEggs(false);
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal mengunci sortir & HPP.");
    } finally {
      setSubmitting(false);
    }
  };

  const eggA = inventory?.eggs?.find((e) => e.gradeType === "GRADE_A");
  const eggB = inventory?.eggs?.find((e) => e.gradeType === "GRADE_B");

  return (
    <View className="gap-4 pb-8">
      <PageHeader
        title="Gudang Sortir & Kunci HPP Harian"
        subtitle="Timbang Grade A & B (1 Ikat = 15 Kg), hitung real-time FCR & gr/Butir, potong stok pakan & tambah stok telur."
        onRefresh={() => void loadAll()}
      />

      {/* Ringkasan Saldo Gudang */}
      <KpiRow>
        <KpiCard
          label="Stok Telur Grade A"
          value={`${Number(eggA?.qtyIkat ?? 0).toFixed(2)} Ikat`}
          hint={`${Number(eggA?.qtyKg ?? 0).toFixed(1)} Kg${canSeePrice && eggA?.movingAvgHppPerKg ? ` · Avg ${rupiah(eggA.movingAvgHppPerKg)}/Kg` : ""}`}
          icon={Package}
          tone="success"
        />
        <KpiCard
          label="Stok Telur Grade B"
          value={`${Number(eggB?.qtyIkat ?? 0).toFixed(2)} Ikat`}
          hint={`${Number(eggB?.qtyKg ?? 0).toFixed(1)} Kg${canSeePrice && eggB?.movingAvgHppPerKg ? ` · Avg ${rupiah(eggB.movingAvgHppPerKg)}/Kg` : ""}`}
          icon={Package}
          tone="info"
        />
        <KpiCard
          label="Saldo Pakan Gudang"
          value={`${Number(inventory?.summary?.totalFeedStockKg ?? 0).toFixed(1)} Kg`}
          hint={
            inventory?.summary?.daysOfFeedLeft != null
              ? `Cukup ±${inventory.summary.daysOfFeedLeft} hari`
              : "Belum ada rata-rata konsumsi"
          }
          icon={Scale}
          tone="warning"
        />
      </KpiRow>

      {/* Antrean Log Harian Siap Timbang */}
      <Panel
        title="Antrean Panen Siap Timbang (SUBMITTED)"
        subtitle={`${pendingLogs.length} log menunggu konfirmasi gudang`}
        icon={Scale}
      >
        {pendingLogs.length === 0 ? (
          <EmptyState
            title="Tidak ada antrean panen"
            text="Semua log harian kandang sudah dikunci, atau tunggu input dari Anak Kandang di menu Panen Kandang."
          />
        ) : (
          <View className="gap-4">
            <View className="flex-row flex-wrap gap-2">
              {pendingLogs.map((l) => (
                <Chip
                  key={l.id}
                  label={`${l.batch?.batchCode ?? `#${l.batchId}`} · ${tanggal(l.logDate)} (W${l.ageWeeks} · ${fmtNum(l.totalGoodEggs)} btr)`}
                  active={selectedLogId === l.id}
                  onPress={() => setSelectedLogId(l.id)}
                />
              ))}
            </View>

            {selectedLog ? (
              <View className="rounded-xl border border-border/80 bg-background/50 p-4 gap-3">
                <Text className="text-sm font-semibold text-foreground">
                  {selectedLog.batch?.batchCode} · {tanggal(selectedLog.logDate)} · Umur W{selectedLog.ageWeeks} ({selectedLog.cyclePhase})
                </Text>
                <Text className="text-xs text-muted-foreground">
                  Telur Utuh: {fmtNum(selectedLog.totalGoodEggs)} btr ({selectedLog.totalTrays} Tray + {selectedLog.remainderEggs}) · Pakan Terpakai: {Number(selectedLog.totalFeedKg).toFixed(2)} Kg
                </Text>

                <View className="flex-row flex-wrap gap-2">
                  <Chip
                    label="Timbang Telur (Grade A / B)"
                    active={!closeWithoutEggs}
                    onPress={() => setCloseWithoutEggs(false)}
                  />
                  <Chip
                    label="Tutup Biaya Tanpa Telur (Fase W13–W16)"
                    active={closeWithoutEggs}
                    onPress={() => setCloseWithoutEggs(true)}
                  />
                </View>

                {!closeWithoutEggs ? (
                  <View className="flex-row flex-wrap gap-3">
                    <View className="flex-1 min-w-[120px]">
                      <FormField label="Grade A (Ikat)" required>
                        <Input value={gradeAIkat} onChangeText={setGradeAIkat} keyboardType="decimal-pad" />
                      </FormField>
                    </View>
                    <View className="flex-1 min-w-[120px]">
                      <FormField label="Grade B (Ikat)">
                        <Input value={gradeBIkat} onChangeText={setGradeBIkat} keyboardType="decimal-pad" />
                      </FormField>
                    </View>
                    <View className="w-28">
                      <FormField label="Kg / Ikat">
                        <Input value={kgPerIkat} onChangeText={setKgPerIkat} keyboardType="decimal-pad" />
                      </FormField>
                    </View>
                  </View>
                ) : null}

                <FormField label="Catatan Gudang Sortir">
                  <Input value={notes} onChangeText={setNotes} placeholder="Opsional..." />
                </FormField>

                {/* Live Preview KPI Sortir */}
                {!closeWithoutEggs ? (
                  <View className="rounded-xl border border-primary/40 bg-primary/10 p-3 gap-1">
                    <Text className="text-xs font-semibold text-primary">Live Preview Timbangan & KPI</Text>
                    <Text className="text-xs text-foreground">
                      Grade A: {gradeAKg.toFixed(2)} Kg · Grade B: {gradeBKg.toFixed(2)} Kg · Total: {totalWeightKg.toFixed(2)} Kg ({(aIkat + bIkat).toFixed(2)} Ikat)
                    </Text>
                    <Text className="text-sm font-bold text-primary">
                      Gram/Butir: {avgGramPerEgg.toFixed(2)} gr · FCR Harian: {dailyFcr.toFixed(2)}
                    </Text>
                  </View>
                ) : (
                  <View className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                    <Text className="text-xs text-foreground">
                      Mode Fase Pembesaran (0 Telur): Pakan ({totalFeedKg.toFixed(2)} Kg) & OVK akan dijurnal langsung sebagai beban periode (EVT-02) tanpa menambah stok telur.
                    </Text>
                  </View>
                )}

                <Button disabled={submitting} onPress={() => void handleConfirm()} className="min-h-[44px]">
                  <Lock size={15} color="#FFFFFF" />
                  <Text>
                    {submitting
                      ? "Mengunci..."
                      : closeWithoutEggs
                        ? "Kunci Biaya Harian (EVT-02)"
                        : "Kunci HPP & Masuk Stok Gudang (EVT-02 & EVT-03)"}
                  </Text>
                </Button>
              </View>
            ) : null}
          </View>
        )}
      </Panel>

      {/* Riwayat Sortir Terkunci */}
      <Panel title="Riwayat Sortir & HPP Terkunci" subtitle={`${sortings.length} transaksi`}>
        {sortings.length === 0 ? (
          <EmptyState title="Belum ada riwayat sortir" text="Konfirmasi timbangan di atas untuk mengunci HPP harian." />
        ) : (
          <View className="gap-2">
            {sortings.slice(0, 20).map((s) => (
              <View
                key={s.id}
                className="rounded-xl border border-border/70 bg-background/50 p-3 gap-1"
              >
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text className="text-sm font-semibold text-foreground">
                    {s.batch?.batchCode ?? `#${s.batchId}`} · {tanggal(s.sortingDate)} (W{s.dailyLog?.ageWeeks ?? "-"})
                  </Text>
                  <StatusBadge status="SELESAI" />
                </View>
                <Text className="text-xs text-muted-foreground">
                  Grade A: {Number(s.gradeAIkat).toFixed(2)} Ikat ({Number(s.gradeAKg).toFixed(1)} Kg) · Grade B: {Number(s.gradeBIkat).toFixed(2)} Ikat ({Number(s.gradeBKg).toFixed(1)} Kg) · FCR: {Number(s.dailyFcr).toFixed(2)} · {Number(s.avgGramPerEgg).toFixed(2)} gr/btr
                </Text>
                {canSeePrice ? (
                  <Text className="text-xs font-medium text-primary">
                    HPP Terkunci: {rupiah(s.lockedHppPerKg)}/Kg · {rupiah(s.lockedHppPerIkat)}/Ikat · {rupiah(s.lockedHppPerEgg)}/Btr (Total {rupiah(s.totalProdCost)})
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </Panel>
    </View>
  );
}
