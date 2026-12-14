import * as React from "react";
import { ScrollView, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { BarChart3, Download, Flag } from "lucide-react-native";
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
import { number as fmtNum, rupiah } from "@/lib/format";
import { poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import { formatPhaseLabel, num, todayWibIsoClient } from "./poultry-utils";
import type { LpBatch, LpBatchAnalytics } from "./types";

export function PoultryAnalyticsScreen() {
  const params = useLocalSearchParams<{ batchId?: string }>();
  const { user, toast } = useApp();
  const canExport = hasUserPermission(user, "poultry-analytics", "E");
  const canCloseAfkir = hasUserPermission(user, "poultry-analytics", "V");
  const canSeePrice = hasUserPermission(user, "poultry-analytics", "P");

  const [batches, setBatches] = React.useState<LpBatch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = React.useState<number | null>(
    params.batchId ? Number(params.batchId) : null,
  );
  const [analytics, setAnalytics] = React.useState<LpBatchAnalytics | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [exporting, setExporting] = React.useState(false);

  // Modal Afkir Final W110
  const [afkirOpen, setAfkirOpen] = React.useState(false);
  const [disposalDate, setDisposalDate] = React.useState(todayWibIsoClient());
  const [buyerName, setBuyerName] = React.useState("Pengepul Ayam Afkir");
  const [actualBirdsSold, setActualBirdsSold] = React.useState("0");
  const [actualPricePerBird, setActualPricePerBird] = React.useState("36500");
  const [settlementMode, setSettlementMode] = React.useState<"CASH" | "RECEIVABLE">("CASH");
  const [afkirNotes, setAfkirNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const loadBatchesAndAnalytics = React.useCallback(async () => {
    setLoading(true);
    try {
      const bRes = await poultryApi.listBatches();
      const list = Array.isArray(bRes) ? bRes : [];
      setBatches(list);
      const targetId = selectedBatchId ?? list[0]?.id ?? null;
      if (targetId && !selectedBatchId) setSelectedBatchId(targetId);
      if (targetId) {
        const aRes = await poultryApi.getBatchAnalytics(targetId);
        setAnalytics(aRes);
        setActualBirdsSold(String(aRes?.batch?.livePopulation ?? 0));
      } else {
        setAnalytics(null);
      }
    } catch (e: any) {
      toast(e?.message || "Gagal memuat analitik batch.");
    } finally {
      setLoading(false);
    }
  }, [selectedBatchId, toast]);

  React.useEffect(() => {
    const t = setTimeout(() => {
      void loadBatchesAndAnalytics();
    }, 0);
    return () => clearTimeout(t);
  }, [loadBatchesAndAnalytics]);

  const handleExportExcel = async () => {
    if (!analytics) return;
    setExporting(true);
    try {
      await poultryApi.exportBatchExcel(analytics.batch.id, analytics.batch.batchCode);
      toast("File Excel Laporan 1 Siklus berhasil diunduh.");
    } catch (e: any) {
      toast(e?.message || "Gagal mengekspor Excel.");
    } finally {
      setExporting(false);
    }
  };

  const handleCloseAfkir = async () => {
    if (!analytics) return;
    if (!buyerName.trim()) {
      toast("Nama pembeli afkir wajib diisi.");
      return;
    }
    setSubmitting(true);
    try {
      await poultryApi.closeAfkir(analytics.batch.id, {
        disposalDate,
        buyerName: buyerName.trim(),
        actualBirdsSold: Math.round(num(actualBirdsSold)),
        actualPricePerBird: num(actualPricePerBird),
        settlementMode,
        notes: afkirNotes.trim() || undefined,
      });
      toast(`Siklus ${analytics.batch.batchCode} ditutup (EVT-05 diposting, saldo 1510 & 1511 = Rp 0).`);
      setAfkirOpen(false);
      void loadBatchesAndAnalytics();
    } catch (e: any) {
      toast(e?.message || "Gagal menutup siklus Afkir.");
    } finally {
      setSubmitting(false);
    }
  };

  const estRevenue = Math.round(num(actualBirdsSold) * num(actualPricePerBird));
  const remBookVal = Number(analytics?.kpi?.remainingBookValue ?? 0);
  const estGainLoss = estRevenue - remBookVal;

  return (
    <View className="gap-4 pb-8">
      <PageHeader
        title="Analitik Performa & Penutupan Afkir (W110)"
        subtitle="Rapor KPI teknis (HDP%, FCR, gr/Butir), rekap mingguan W13–W110, Laba Rugi 1 Siklus & Export Excel."
        onRefresh={() => void loadBatchesAndAnalytics()}
        action={
          <View className="flex-row flex-wrap gap-2">
            {canExport && analytics ? (
              <Button size="sm" variant="outline" disabled={exporting} onPress={() => void handleExportExcel()}>
                <Download size={15} />
                <Text>{exporting ? "Mengekspor..." : "Export Excel 1 Siklus"}</Text>
              </Button>
            ) : null}
            {canCloseAfkir && analytics?.batch.status === "ACTIVE" ? (
              <Button size="sm" onPress={() => setAfkirOpen(true)}>
                <Flag size={15} color="#FFFFFF" />
                <Text>Eksekusi Afkir W110</Text>
              </Button>
            ) : null}
          </View>
        }
      />

      {/* Pilih Batch */}
      <View className="flex-row flex-wrap gap-2">
        {batches.map((b) => (
          <Chip
            key={b.id}
            label={`${b.batchCode} (${b.status === "ACTIVE" ? `W${b.currentAgeWeeks ?? b.weekIntake}` : "CLOSED"})`}
            active={selectedBatchId === b.id}
            onPress={() => setSelectedBatchId(b.id)}
          />
        ))}
      </View>

      {!analytics && !loading ? (
        <EmptyState title="Belum ada Batch Poultry" text="Buat batch pullet di menu Dashboard Poultry terlebih dahulu." />
      ) : analytics ? (
        <>
          <KpiRow>
            <KpiCard
              label="Rata-Rata HDP%"
              value={`${analytics.kpi.avgHdpPct.toFixed(1)}%`}
              hint="Standar Puncak: 90%–94%"
              icon={BarChart3}
              tone="info"
            />
            <KpiCard
              label="FCR & Gram/Butir"
              value={`${analytics.kpi.avgFcr.toFixed(2)}`}
              hint={`${analytics.kpi.avgGramPerEgg.toFixed(2)} gr/butir (Prima > 60 gr)`}
              icon={BarChart3}
              tone="info"
            />
            <KpiCard
              label="Survival Rate"
              value={`${analytics.kpi.survivalRatePct.toFixed(1)}%`}
              hint={`${fmtNum(analytics.batch.livePopulation)} / ${fmtNum(analytics.batch.initPopulation)} ekor · ${formatPhaseLabel(analytics.kpi.currentCyclePhase)}`}
              icon={BarChart3}
              tone="success"
            />
            {canSeePrice ? (
              <KpiCard
                label="HPP Terbaru / Kg"
                value={rupiah(analytics.kpi.latestHppPerKg)}
                hint={`Per Ikat: ${rupiah(analytics.kpi.latestHppPerIkat)} · Nilai Buku: ${rupiah(analytics.kpi.remainingBookValue)}`}
                icon={BarChart3}
                tone="warning"
              />
            ) : null}
          </KpiRow>

          {/* Laporan Laba Rugi 1 Siklus */}
          {analytics.profitAndLoss ? (
            <Panel title="Laporan Laba Rugi 1 Siklus Batch" subtitle={`Status Batch: ${analytics.batch.status}`}>
              <View className="gap-2">
                {[
                  ["Penjualan Telur (Grade A & B)", analytics.profitAndLoss.totalEggSalesRevenue],
                  ["HPP Telur Terjual (5110)", -analytics.profitAndLoss.totalEggCogs],
                  ["Beban Pembesaran Tanpa Telur (W13–W16)", -analytics.profitAndLoss.growingPeriodCost],
                  ["Laba Kotor Telur", analytics.profitAndLoss.grossEggProfit, true],
                  ["Laba / (Rugi) Afkir Final W110", analytics.profitAndLoss.finalAfkirGainLoss],
                  ["Laba / (Rugi) Afkir Parsial (EVT-06)", analytics.profitAndLoss.partialCullGainLoss],
                  ["Kerugian Mortalitas Abnormal / Wabah (7204)", -analytics.profitAndLoss.mortalityWriteOffLoss],
                  ["LABA BERSIH 1 SIKLUS", analytics.profitAndLoss.netCycleProfit, true],
                ].map(([label, val, bold]) => (
                  <View
                    key={String(label)}
                    className="flex-row items-center justify-between border-b border-border/50 py-1.5"
                  >
                    <Text className={bold ? "text-sm font-bold text-foreground" : "text-sm text-muted-foreground"}>
                      {String(label)}
                    </Text>
                    <Text
                      className={
                        bold
                          ? "text-sm font-bold text-primary"
                          : Number(val) < 0
                            ? "text-sm font-medium text-red-500"
                            : "text-sm font-medium text-foreground"
                      }
                    >
                      {rupiah(Number(val))}
                    </Text>
                  </View>
                ))}
              </View>
            </Panel>
          ) : null}

          {/* Rekap Mingguan W13–W110 */}
          <Panel
            title="Rekap Performa Mingguan (W13–W110)"
            subtitle={`${analytics.weeklyRollup.length} minggu tercatat`}
          >
            {analytics.weeklyRollup.length === 0 ? (
              <EmptyState title="Belum ada data mingguan" text="Catat log harian kandang & sortir gudang untuk melihat tren mingguan." />
            ) : (
              <View className="gap-2">
                {analytics.weeklyRollup.map((w) => (
                  <View
                    key={w.week}
                    className="rounded-xl border border-border/70 bg-background/50 p-3 flex-row flex-wrap items-center justify-between gap-2"
                  >
                    <View className="min-w-[140px]">
                      <View className="flex-row items-center gap-2">
                        <Text className="text-sm font-bold text-foreground">W{w.week}</Text>
                        <StatusBadge status={w.phase === "PEAK_PRODUCTIVE" ? "AKTIF" : "DRAFT"} />
                      </View>
                      <Text className="text-xs text-muted-foreground">
                        Pop: {fmtNum(w.endPopulation)} · Mati: {w.mortality} · {w.daysLogged} hr
                      </Text>
                    </View>
                    <View className="flex-row flex-wrap gap-3">
                      <Text className="text-xs text-foreground">HDP: {w.avgHdpPct.toFixed(1)}%</Text>
                      <Text className="text-xs text-foreground">Telur: {w.eggWeightKg.toFixed(1)} Kg</Text>
                      <Text className="text-xs text-foreground">FCR: {w.fcr.toFixed(2)}</Text>
                      {canSeePrice && w.hppPerKg ? (
                        <Text className="text-xs font-semibold text-primary">HPP: {rupiah(w.hppPerKg)}/Kg</Text>
                      ) : null}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </Panel>
        </>
      ) : null}

      {/* Modal Eksekusi Afkir W110 (EVT-05) */}
      <Dialog open={afkirOpen} onOpenChange={setAfkirOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Eksekusi Afkir Final W110 — {analytics?.batch.batchCode}</DialogTitle>
            <DialogDescription>
              Menutup batch (status CLOSED) dan memposting EVT-05 agar saldo Aset Biologis (1510) & Akum. Amortisasi (1511) menjadi tepat Rp 0.
            </DialogDescription>
          </DialogHeader>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View className="gap-3 py-2">
              <FormField label="Tanggal Afkir (YYYY-MM-DD)" required>
                <Input value={disposalDate} onChangeText={setDisposalDate} />
              </FormField>
              <FormField label="Nama Pembeli / Pengepul" required>
                <Input value={buyerName} onChangeText={setBuyerName} />
              </FormField>
              <View className="flex-row gap-2">
                <View className="flex-1">
                  <FormField label="Jumlah Ekor Terjual" required>
                    <Input value={actualBirdsSold} onChangeText={setActualBirdsSold} keyboardType="numeric" />
                  </FormField>
                </View>
                <View className="flex-1">
                  <FormField label="Harga Jual / Ekor (Rp)" required>
                    <Input value={actualPricePerBird} onChangeText={setActualPricePerBird} keyboardType="numeric" />
                  </FormField>
                </View>
              </View>
              <FormField label="Metode Pembayaran">
                <View className="flex-row gap-2">
                  <Chip label="Tunai / Bank" active={settlementMode === "CASH"} onPress={() => setSettlementMode("CASH")} />
                  <Chip label="Piutang (Auto InvoiceOut)" active={settlementMode === "RECEIVABLE"} onPress={() => setSettlementMode("RECEIVABLE")} />
                </View>
              </FormField>
              <FormField label="Catatan Penutupan">
                <Input value={afkirNotes} onChangeText={setAfkirNotes} placeholder="Opsional..." />
              </FormField>
              <View className="rounded-xl border border-primary/40 bg-primary/10 p-3 gap-1">
                <Text className="text-xs font-semibold text-primary">Live Preview EVT-05 (Penutupan Siklus)</Text>
                <Text className="text-xs text-foreground">
                  Hasil Jual Afkir: {rupiah(estRevenue)} · Nilai Buku Sisa: {rupiah(remBookVal)}
                </Text>
                <Text className={estGainLoss >= 0 ? "text-sm font-bold text-primary" : "text-sm font-bold text-red-500"}>
                  {estGainLoss >= 0 ? "Laba" : "Rugi"} Pelepasan Aset Biologis: {rupiah(estGainLoss)}
                </Text>
              </View>
            </View>
          </ScrollView>
          <DialogFooter>
            <Button variant="outline" onPress={() => setAfkirOpen(false)}>
              <Text>Batal</Text>
            </Button>
            <Button disabled={submitting} onPress={() => void handleCloseAfkir()}>
              <Text>{submitting ? "Memproses..." : "Tutup Siklus & Posting EVT-05"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}
