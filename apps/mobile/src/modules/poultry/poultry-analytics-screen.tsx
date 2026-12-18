import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Download,
  Egg,
  Eye,
  FileSpreadsheet,
  FileText,
  Flag,
  Package,
  Scale,
} from "lucide-react-native";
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
import { useBreakpoint } from "@/hooks/use-breakpoint";
import { number as fmtNum, rupiah } from "@/lib/format";
import { poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import { PoultryPagination, SummaryRow } from "./poultry-ui";
import {
  formatEggIkatKg,
  formatPhaseLabel,
  formatThousands,
  num,
  numMoney,
  todayWibIsoClient,
} from "./poultry-utils";
import type { LpBatch, LpBatchAnalytics } from "./types";

function describeFcr(fcr: number): string {
  if (fcr <= 0) return "Belum ada data timbangan telur";
  if (fcr <= 2.15) return "Standar Ideal Layer: 2,00 – 2,15 (Sangat Efisien)";
  if (fcr <= 2.35) return "Cukup Efisien (pantau takaran pakan)";
  return "Di atas standar (> 2,35 · perlu evaluasi pakan)";
}

function describeEggWeight(gr: number): string {
  if (gr <= 0) return "Belum ada data timbangan telur";
  if (gr >= 60) return "Kategori Telur Jumbo / Grade A Prima";
  if (gr >= 55) return "Kategori Telur Standar / Grade A";
  return "Kategori Telur Kecil (< 55 gr/butir)";
}

function describeFeedPerBird(gr: number): string {
  if (gr <= 0) return "Belum ada data pemberian pakan";
  if (gr > 130) return "Batas Waspada: > 130 gr/ekor (Melebihi standar)";
  if (gr < 95) return "Di bawah standar (< 95 gr/ekor)";
  return "Batas Waspada: > 130 gr/ekor (Aman)";
}

export function PoultryAnalyticsScreen() {
  const params = useLocalSearchParams<{ batchId?: string }>();
  const { isMobile } = useBreakpoint();
  const { user, toast } = useApp();
  const canExport = hasUserPermission(user, "poultry-analytics", "E");
  const canCloseAfkir = hasUserPermission(user, "poultry-analytics", "V");
  const canSeePrice = hasUserPermission(user, "poultry-analytics", "P");

  const [batches, setBatches] = React.useState<LpBatch[]>([]);
  const [selectedBatchId, setSelectedBatchId] = React.useState<number | null>(
    params.batchId ? Number(params.batchId) : 0,
  );
  const [analytics, setAnalytics] = React.useState<LpBatchAnalytics | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [exportingFormat, setExportingFormat] = React.useState<"pdf" | "excel" | null>(null);
  const [previewOpen, setPreviewOpen] = React.useState(false);

  // Form Inline + Konfirmasi Afkir Final W110
  const [confirmAfkirOpen, setConfirmAfkirOpen] = React.useState(false);
  const [disposalDate, setDisposalDate] = React.useState(todayWibIsoClient());
  const [buyerName, setBuyerName] = React.useState("Pengepul Ayam Afkir");
  const [actualBirdsSold, setActualBirdsSold] = React.useState("0");
  const [actualPricePerBird, setActualPricePerBird] = React.useState("36.500");
  const [settlementMode, setSettlementMode] = React.useState<"CASH" | "RECEIVABLE">("CASH");
  const [afkirNotes, setAfkirNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [weekDateFilter, setWeekDateFilter] = React.useState("");
  const [weekPage, setWeekPage] = React.useState(1);
  const [weekPageSize, setWeekPageSize] = React.useState(10);
  const [detailWeek, setDetailWeek] = React.useState<LpBatchAnalytics["weeklyRollup"][number] | null>(null);

  const loadBatchesAndAnalytics = React.useCallback(async () => {
    setLoading(true);
    try {
      const bRes = await poultryApi.listBatches();
      const list = Array.isArray(bRes) ? bRes : [];
      setBatches(list);
      const targetId = selectedBatchId !== null ? selectedBatchId : (list[0]?.id ?? null);
      if (targetId !== null && selectedBatchId === null) setSelectedBatchId(targetId);
      if (targetId === 0) {
        const ovRes = await poultryApi.getOverviewAnalytics("ACTIVE");
        setAnalytics(ovRes);
      } else if (targetId) {
        const aRes = await poultryApi.getBatchAnalytics(targetId);
        setAnalytics(aRes);
        setActualBirdsSold(String(aRes?.batch?.livePopulation ?? 0));
      } else {
        setAnalytics(null);
      }
    } catch (e: any) {
      toast(e?.message || "Gagal memuat analitik batch.", "danger");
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

  const handleExport = async (format: "pdf" | "excel") => {
    if (!analytics) return;
    setExportingFormat(format);
    try {
      if (format === "pdf") {
        await poultryApi.exportBatchPdf(analytics.batch.id, analytics.batch.batchCode);
        toast("File PDF Laporan 1 Siklus berhasil diunduh.");
      } else {
        await poultryApi.exportBatchExcel(analytics.batch.id, analytics.batch.batchCode);
        toast("File Excel Laporan 1 Siklus berhasil diunduh.");
      }
    } catch (e: any) {
      toast(e?.message || `Gagal mengekspor ${format.toUpperCase()}.`, "danger");
    } finally {
      setExportingFormat(null);
    }
  };

  const handleRequestAfkirConfirm = () => {
    if (!analytics) return;
    if (!buyerName.trim()) {
      toast("Nama pembeli / pengepul afkir wajib diisi.", "warning");
      return;
    }
    if (Math.round(num(actualBirdsSold)) <= 0) {
      toast("Jumlah ayam hidup yang dijual afkir harus lebih dari 0.", "warning");
      return;
    }
    setConfirmAfkirOpen(true);
  };

  const handleCloseAfkir = async () => {
    if (!analytics) return;
    setSubmitting(true);
    try {
      await poultryApi.closeAfkir(analytics.batch.id, {
        disposalDate,
        buyerName: buyerName.trim(),
        actualBirdsSold: Math.round(num(actualBirdsSold)),
        actualPricePerBird: numMoney(actualPricePerBird),
        settlementMode,
        notes: afkirNotes.trim() || undefined,
      });
      toast(`Siklus ${analytics.batch.batchCode} resmi ditutup & saldo aset ayam dinolkan.`);
      setConfirmAfkirOpen(false);
      void loadBatchesAndAnalytics();
    } catch (e: any) {
      toast(e?.message || "Gagal menutup siklus Afkir.", "danger");
    } finally {
      setSubmitting(false);
    }
  };

  const depletionPct = analytics
    ? Math.max(0, 100 - Number(analytics.kpi.survivalRatePct ?? 100))
    : 0;
  const estRevenue = Math.round(num(actualBirdsSold) * numMoney(actualPricePerBird));
  const remBookVal = Number(analytics?.kpi?.remainingBookValue ?? 0);
  const estGainLoss = estRevenue - remBookVal;

  const fallbackPhaseSummary = analytics
    ? [
        {
          phase: "GROWING",
          label: "Pullet Masuk & Adaptasi Awal",
          weekRange: `W${analytics.batch.weekIntake} – W${Math.max(analytics.batch.weekIntake, analytics.batch.weekAdaptStart - 1)}`,
          amortActive: false,
          amortNote: canSeePrice ? "Rp 0 (Belum Bertelur)" : "Belum Aktif",
          avgHdpPct: 0,
        },
        {
          phase: "ADAPTATION",
          label: "Masa Adaptasi Bertelur",
          weekRange: `W${analytics.batch.weekAdaptStart} – W${analytics.batch.weekAdaptEnd}`,
          amortActive: false,
          amortNote: canSeePrice ? "Rp 0 (Sesuai Kebijakan)" : "Belum Aktif",
          avgHdpPct: 0,
        },
        {
          phase: "PEAK_PRODUCTIVE",
          label: "Masa Puncak & Produktif",
          weekRange: `W${analytics.batch.weekPeakStart} – W${analytics.batch.weekPeakEnd}`,
          amortActive: true,
          amortNote: canSeePrice
            ? `${rupiah(analytics.kpi.dailyAmortAmount ?? 0)} / hari`
            : "Aktif",
          avgHdpPct: analytics.kpi.avgHdpPct,
        },
      ]
    : [];
  const phaseRows =
    analytics?.phaseSummary && analytics.phaseSummary.length > 0
      ? analytics.phaseSummary
      : fallbackPhaseSummary;

  const selectedBatchObj = batches.find((b) => b.id === selectedBatchId) ?? null;

  return (
    <View className="gap-4 pb-8">
      <PageHeader
        title="Laporan & Analitik Siklus Batch"
        subtitle="Rapor performa teknis kandang, stok gudang, laba rugi 1 siklus, ekspor Excel, dan penutupan afkir W110."
        onRefresh={() => void loadBatchesAndAnalytics()}
        action={
          canExport && analytics ? (
            <Button
              size="sm"
              variant="outline"
              onPress={() => setPreviewOpen(true)}
            >
              <Download size={14} />
              <Text>Export Laporan</Text>
            </Button>
          ) : null
        }
      />

      {/* Filter Pilih Batch (Dropdown Select dengan Default Semua Flock Gabungan) */}
      <View className="rounded-xl border border-border/80 bg-card p-3 flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <View className={isMobile ? "w-full min-w-0" : "w-80"}>
          <FormField label="Pilih Batch Ayam">
            <PoultryBatchTableSelect
              batches={batches}
              selectedId={selectedBatchId}
              includeAllOption
              allOptionLabel="Semua Flock (Gabungan)"
              onSelectAll={() => setSelectedBatchId(0)}
              placeholder="Pilih batch ayam..."
              title="Pilih Batch Ayam"
              onSelect={(b) => setSelectedBatchId(b.id)}
            />
          </FormField>
        </View>
        {selectedBatchId === 0 ? (
          <View className="w-full sm:flex-1 min-w-0 flex-row items-center gap-2">
            <StatusBadge status="ACTIVE" />
            <Text className="flex-1 min-w-0 text-xs text-muted-foreground leading-4">
              Gabungan {(analytics as any)?.batchCount ?? batches.filter((b) => b.status === "ACTIVE").length} flock aktif ·{" "}
              {fmtNum(analytics?.batch?.livePopulation ?? 0)} ekor hidup
            </Text>
          </View>
        ) : selectedBatchObj ? (
          <View className="w-full sm:flex-1 min-w-0 flex-row items-center gap-2">
            <StatusBadge status={selectedBatchObj.status} />
            <Text className="flex-1 min-w-0 text-xs text-muted-foreground leading-4">
              {selectedBatchObj.coopName}
              {selectedBatchObj.strainType ? ` · ${selectedBatchObj.strainType}` : ""} ·{" "}
              {fmtNum(selectedBatchObj.livePopulation)} / {fmtNum(selectedBatchObj.initPopulation)} ekor
            </Text>
          </View>
        ) : null}
      </View>

      {!analytics && !loading ? (
        <EmptyState
          title="Belum ada Batch Poultry"
          text="Buat kelompok ayam baru di menu Peternakan terlebih dahulu."
        />
      ) : analytics ? (
        <>
          {/* Top 5 KPI Ringkasan Lengkap (Style Akuntra) */}
          <KpiRow>
            <KpiCard
              label="Status & Umur Batch"
              value={`Minggu ${analytics.kpi.currentAgeWeeks}`}
              hint={`${formatPhaseLabel(analytics.kpi.currentCyclePhase)} · ${fmtNum(analytics.batch.livePopulation)} / ${fmtNum(analytics.batch.initPopulation)} ekor`}
              icon={Egg}
              tone="info"
            />
            {canSeePrice ? (
              <KpiCard
                label="Amortisasi Ayam / Hari"
                value={rupiah(analytics.kpi.dailyAmortAmount ?? 0)}
                hint={`Aktif W${analytics.batch.weekPeakStart}–W${analytics.batch.weekPeakEnd} (${analytics.batch.productiveDays} Hr)`}
                icon={CalendarClock}
                tone="info"
              />
            ) : null}
            <KpiCard
              label="Performa FCR & gr/Butir"
              value={`FCR ${analytics.kpi.avgFcr.toFixed(2)} | ${analytics.kpi.avgGramPerEgg.toFixed(1)} gr`}
              hint={`Pakan: ${analytics.kpi.avgFeedGramPerBird.toFixed(1)} gr/ekor · HDP: ${analytics.kpi.avgHdpPct.toFixed(1)}%`}
              icon={Activity}
              tone="success"
            />
            {canSeePrice ? (
              <KpiCard
                label="HPP Terkunci (Kg / Ikat / Btr)"
                value={`${rupiah(analytics.kpi.latestHppPerKg ?? 0)} / Kg`}
                hint={`${rupiah(analytics.kpi.latestHppPerIkat ?? 0)}/Ikat · ${rupiah(analytics.kpi.latestHppPerEgg ?? 0)}/Btr`}
                icon={Scale}
                tone="warning"
              />
            ) : null}
          </KpiRow>
          <KpiRow>
            <KpiCard
              label="Stok Telur Grade A"
              value={formatEggIkatKg(
                Number(analytics.kpi.eggStockGradeAKg ?? 0) / 15,
                Number(analytics.kpi.eggStockGradeAKg ?? 0),
              )}
              hint="Siap kirim dari gudang"
              icon={Package}
              tone="success"
            />
            <KpiCard
              label="Stok Telur Grade B"
              value={formatEggIkatKg(
                Number(analytics.kpi.eggStockGradeBKg ?? 0) / 15,
                Number(analytics.kpi.eggStockGradeBKg ?? 0),
              )}
              hint={
                canSeePrice
                  ? `Piutang: ${rupiah(analytics.kpi.arOutstanding ?? 0)}`
                  : "Siap kirim dari gudang"
              }
              icon={Package}
              tone="info"
            />
            <KpiCard
              label="Telur Pecah / Retak"
              value={`${fmtNum(analytics.kpi.totalBrokenEggs ?? 0)} Butir`}
              hint={`Total panen utuh: ${fmtNum(analytics.kpi.totalGoodEggs ?? 0)} Butir`}
              icon={AlertTriangle}
              tone="warning"
            />
          </KpiRow>

          {/* Grid 2 Kolom: Rapor KPI Teknis & 3 Fase (Kiri) + Penutupan Siklus Afkir W110 (Kanan) */}
          <View className={isMobile ? "gap-4" : "flex-row gap-4 items-start"}>
            {/* Kiri: Rapor Performa Teknis & Ringkasan 3 Fase */}
            <View className={isMobile ? "w-full" : "flex-1"}>
              <Panel
                title="Rapor Performa Teknis Batch (KPI Layer)"
                subtitle={`${analytics.batch.batchCode} · ${analytics.batch.coopName}`}
                icon={BarChart3}
              >
                <View className="gap-4">
                  {/* 4 Kartu KPI Teknis (Grid 2x2 proporsional) */}
                  <View className="gap-2.5">
                    <View className={isMobile ? "gap-2.5" : "flex-row gap-2.5"}>
                      <View className="flex-1 rounded-xl border border-border/70 bg-background/60 p-3.5 gap-1">
                        <Text className="text-[11px] font-semibold uppercase text-muted-foreground">
                          Feed Conversion Ratio (FCR)
                        </Text>
                        <Text className="text-lg font-bold text-primary">
                          {analytics.kpi.avgFcr.toFixed(2)}
                        </Text>
                        <Text className="text-xs text-muted-foreground leading-4">
                          {describeFcr(analytics.kpi.avgFcr)}
                        </Text>
                      </View>

                      <View className="flex-1 rounded-xl border border-border/70 bg-background/60 p-3.5 gap-1">
                        <Text className="text-[11px] font-semibold uppercase text-muted-foreground">
                          Berat Rata-Rata per Butir
                        </Text>
                        <Text className="text-lg font-bold text-foreground">
                          {analytics.kpi.avgGramPerEgg.toFixed(2)} gram
                        </Text>
                        <Text className="text-xs text-muted-foreground leading-4">
                          {describeEggWeight(analytics.kpi.avgGramPerEgg)}
                        </Text>
                      </View>
                    </View>

                    <View className={isMobile ? "gap-2.5" : "flex-row gap-2.5"}>
                      <View className="flex-1 rounded-xl border border-border/70 bg-background/60 p-3.5 gap-1">
                        <Text className="text-[11px] font-semibold uppercase text-muted-foreground">
                          Konsumsi Pakan / Ekor
                        </Text>
                        <Text
                          className={
                            analytics.kpi.avgFeedGramPerBird > 130
                              ? "text-lg font-bold text-destructive"
                              : "text-lg font-bold text-foreground"
                          }
                        >
                          {analytics.kpi.avgFeedGramPerBird.toFixed(1)} gr/ekor
                        </Text>
                        <Text className="text-xs text-muted-foreground leading-4">
                          {describeFeedPerBird(analytics.kpi.avgFeedGramPerBird)}
                        </Text>
                      </View>

                      <View className="flex-1 rounded-xl border border-border/70 bg-background/60 p-3.5 gap-1">
                        <Text className="text-[11px] font-semibold uppercase text-muted-foreground">
                          Hen-Day Production (HDP%)
                        </Text>
                        <Text className="text-lg font-bold text-primary">
                          {analytics.kpi.avgHdpPct.toFixed(1)}%
                        </Text>
                        <Text className="text-xs text-muted-foreground leading-4">
                          Deplesi (Mati) Kumulatif: {depletionPct.toFixed(1)}% ({fmtNum(analytics.kpi.totalMortality)} ekor)
                        </Text>
                      </View>
                    </View>
                  </View>

                  {/* Ringkasan 3 Fase Siklus Batch (Card di Mobile, Tabel 4 Kolom di Desktop) */}
                  {isMobile ? (
                    <View className="gap-2">
                      {phaseRows.map((p) => {
                        const isCurrent = analytics.kpi.currentCyclePhase === p.phase;
                        return (
                          <View
                            key={p.phase}
                            className={`rounded-xl border p-3 gap-1 ${
                              isCurrent
                                ? "border-primary/40 bg-primary/10"
                                : "border-border/70 bg-background/60"
                            }`}
                          >
                            <View className="flex-row items-center justify-between gap-2">
                              <Text
                                className={
                                  isCurrent
                                    ? "flex-1 text-xs font-bold text-primary"
                                    : "flex-1 text-xs font-semibold text-foreground"
                                }
                              >
                                {p.label}
                              </Text>
                              <Text className="text-[11px] font-medium text-muted-foreground shrink-0">
                                {p.weekRange}
                              </Text>
                            </View>
                            <View className="flex-row items-center justify-between gap-2 pt-0.5">
                              <Text className="flex-1 text-xs text-muted-foreground">
                                Susut: {p.amortNote}
                              </Text>
                              <Text className="text-xs font-bold text-foreground shrink-0">
                                HDP {p.avgHdpPct.toFixed(1)}%
                              </Text>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  ) : (
                    <View className="rounded-xl border border-border/70 overflow-hidden">
                      <View className="flex-row bg-muted/60 px-3 py-2 border-b border-border/70">
                        <Text className="flex-[1.5] text-[11px] font-semibold text-muted-foreground">
                          Fase Siklus Batch
                        </Text>
                        <Text className="w-20 text-[11px] font-semibold text-muted-foreground">
                          Minggu
                        </Text>
                        <Text className="flex-1 text-[11px] font-semibold text-muted-foreground">
                          Status Amortisasi
                        </Text>
                        <Text className="w-16 text-right text-[11px] font-semibold text-muted-foreground">
                          Avg HDP
                        </Text>
                      </View>
                      {phaseRows.map((p) => {
                        const isCurrent = analytics.kpi.currentCyclePhase === p.phase;
                        return (
                          <View
                            key={p.phase}
                            className={`flex-row items-center px-3 py-2.5 border-b border-border/50 last:border-b-0 ${
                              isCurrent ? "bg-primary/10" : "bg-card"
                            }`}
                          >
                            <Text
                              className={
                                isCurrent
                                  ? "flex-[1.5] text-xs font-bold text-primary pr-2"
                                  : "flex-[1.5] text-xs font-medium text-foreground pr-2"
                              }
                            >
                              {p.label}
                            </Text>
                            <Text className="w-20 text-xs text-muted-foreground">
                              {p.weekRange}
                            </Text>
                            <Text
                              className={
                                p.amortActive
                                  ? "flex-1 text-xs font-semibold text-foreground pr-2"
                                  : "flex-1 text-xs text-muted-foreground pr-2"
                              }
                            >
                              {p.amortNote}
                            </Text>
                            <Text className="w-16 text-right text-xs font-bold text-foreground">
                              {p.avgHdpPct.toFixed(1)}%
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              </Panel>
            </View>

            {/* Kanan: Panel Penutupan Siklus Afkir W110 */}
            {canCloseAfkir || analytics.batch.status === "CLOSED" ? (
              <View className={isMobile ? "w-full" : "flex-1"}>
                <Panel
                  title={`Penutupan Siklus: Ayam Afkir (W${analytics.batch.weekPeakEnd})`}
                  subtitle={
                    analytics.batch.status === "CLOSED"
                      ? "Siklus batch ini sudah resmi ditutup"
                      : "Jual seluruh sisa ayam produktif & nolkan saldo aset biologis"
                  }
                  icon={Flag}
                >
                  {analytics.batch.status === "CLOSED" ? (
                    <View className="rounded-xl border border-primary/40 bg-primary/10 p-3.5 gap-2">
                      <View className="flex-row items-center gap-2">
                        <CheckCircle2 size={16} color="#01A481" />
                        <Text className="text-sm font-bold text-primary">
                          Batch {analytics.batch.batchCode} Sudah Ditutup (CLOSED)
                        </Text>
                      </View>
                      <Text className="text-xs text-muted-foreground">
                        Saldo Aset Biologis (1510) dan Akumulasi Amortisasi (1511) untuk batch ini sudah dinolkan ke Rp 0.
                      </Text>
                      {analytics.profitAndLoss ? (
                        <View className="border-t border-border/60 pt-2 gap-1">
                          <View className="flex-row justify-between">
                            <Text className="text-xs text-muted-foreground">Hasil Jual Afkir Final</Text>
                            <Text className="text-xs font-semibold text-foreground">
                              {rupiah(analytics.profitAndLoss.finalAfkirRevenue)}
                            </Text>
                          </View>
                          <View className="flex-row justify-between">
                            <Text className="text-xs text-muted-foreground">Laba / (Rugi) Afkir Final</Text>
                            <Text className="text-xs font-bold text-primary">
                              {rupiah(analytics.profitAndLoss.finalAfkirGainLoss)}
                            </Text>
                          </View>
                        </View>
                      ) : null}
                    </View>
                  ) : (
                    <View className="gap-3">
                      <View className="rounded-xl border border-border/70 bg-muted/40 p-3">
                        <Text className="text-xs text-muted-foreground leading-4">
                          Sistem otomatis membandingkan hasil jual aktual ayam afkir dengan nilai buku sisa aset di neraca, lalu mencatat Laba/Rugi Pelepasan Aset Biologis dan menolkan saldo batch.
                        </Text>
                      </View>

                      <View className="flex-col sm:flex-row gap-2.5">
                        <View className="flex-1">
                          <FormField label="Sisa Ayam Hidup (Ekor)" required>
                            <Input
                              accessibilityLabel="Sisa Ayam Hidup Afkir (Ekor)"
                              className="h-10 text-sm"
                              value={actualBirdsSold}
                              onChangeText={setActualBirdsSold}
                              keyboardType="numeric"
                            />
                          </FormField>
                        </View>
                        <View className="flex-1">
                          <FormField label="Harga Jual Afkir / Ekor (Rp)" required>
                            <Input
                              accessibilityLabel="Harga Jual Afkir / Ekor (Rp)"
                              className="h-10 text-sm"
                              value={actualPricePerBird}
                              onChangeText={(v) => setActualPricePerBird(formatThousands(v))}
                              keyboardType="numeric"
                            />
                          </FormField>
                        </View>
                      </View>

                      <View className="flex-col sm:flex-row gap-2.5">
                        <View className="flex-1">
                          <FormField label="Tanggal Afkir" required>
                            <DatePicker
                              value={disposalDate}
                              onChange={setDisposalDate}
                              placeholder="Pilih tanggal afkir"
                            />
                          </FormField>
                        </View>
                        <View className="flex-1">
                          <FormField label="Pembeli / Pengepul" required>
                            <Input
                              accessibilityLabel="Pembeli / Pengepul Afkir"
                              className="h-10 text-sm"
                              value={buyerName}
                              onChangeText={setBuyerName}
                            />
                          </FormField>
                        </View>
                      </View>

                      <FormField label="Metode Pembayaran">
                        <View className="flex-row flex-wrap gap-2">
                          <Chip
                            label="Tunai / Transfer"
                            active={settlementMode === "CASH"}
                            onPress={() => setSettlementMode("CASH")}
                          />
                          <Chip
                            label="Piutang (Auto Faktur)"
                            active={settlementMode === "RECEIVABLE"}
                            onPress={() => setSettlementMode("RECEIVABLE")}
                          />
                        </View>
                      </FormField>

                      {/* Tabel Komponen Penutupan Buku W110 */}
                      {canSeePrice ? (
                        <View className="rounded-xl border border-border/70 overflow-hidden">
                          <View className="flex-row justify-between gap-2 bg-muted/60 px-3 py-2 border-b border-border/70">
                            <Text className="flex-1 min-w-0 text-[11px] font-semibold text-muted-foreground">
                              Komponen Penutupan Buku W{analytics.batch.weekPeakEnd}
                            </Text>
                            <Text className="shrink-0 text-[11px] font-semibold text-muted-foreground">
                              Nilai (Rp)
                            </Text>
                          </View>
                          <View className="flex-row items-center justify-between gap-2 px-3 py-2 border-b border-border/50 bg-card">
                            <Text className="flex-1 min-w-0 text-xs text-muted-foreground">
                              Nilai Buku Sisa Aset Ayam
                            </Text>
                            <Text className="shrink-0 text-right text-xs font-semibold text-foreground">
                              {rupiah(remBookVal)}
                            </Text>
                          </View>
                          <View className="flex-row items-center justify-between gap-2 px-3 py-2 border-b border-border/50 bg-card">
                            <Text className="flex-1 min-w-0 text-xs text-muted-foreground">
                              Hasil Penjualan Ayam Afkir
                            </Text>
                            <Text className="shrink-0 text-right text-xs font-semibold text-foreground">
                              {rupiah(estRevenue)}
                            </Text>
                          </View>
                          <View className="flex-row items-center justify-between gap-2 px-3 py-2.5 bg-primary/10">
                            <Text className="flex-1 min-w-0 text-xs font-bold text-foreground">
                              Selisih Untung / (Rugi) Afkir
                            </Text>
                            <Text
                              className={
                                estGainLoss >= 0
                                  ? "shrink-0 text-right text-xs font-bold text-primary"
                                  : "shrink-0 text-right text-xs font-bold text-destructive"
                              }
                            >
                              {estGainLoss >= 0 ? "+" : ""}
                              {rupiah(estGainLoss)}
                            </Text>
                          </View>
                        </View>
                      ) : null}

                      <Button
                        size="sm"
                        className="h-auto min-h-[38px] w-full py-2 px-3"
                        disabled={submitting}
                        onPress={handleRequestAfkirConfirm}
                      >
                        <Flag size={14} color="#FFFFFF" />
                        <Text className="text-center shrink">
                          Eksekusi Afkir &amp; Tutup Siklus
                        </Text>
                      </Button>
                    </View>
                  )}
                </Panel>
              </View>
            ) : null}
          </View>

          {/* Laporan Laba Rugi 1 Siklus */}
          {analytics.profitAndLoss ? (
            <Panel
              title="Laporan Laba Rugi 1 Siklus Batch"
              subtitle={`Status Batch: ${analytics.batch.status}`}
            >
              <View className="gap-1.5">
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
                    className="flex-row items-center justify-between gap-3 border-b border-border/50 py-1.5"
                  >
                    <Text
                      className={
                        bold
                          ? "flex-1 min-w-0 text-sm font-bold text-foreground"
                          : "flex-1 min-w-0 text-xs text-muted-foreground"
                      }
                    >
                      {String(label)}
                    </Text>
                    <Text
                      className={
                        bold
                          ? "shrink-0 text-right text-sm font-bold text-primary"
                          : Number(val) < 0
                            ? "shrink-0 text-right text-xs font-medium text-destructive"
                            : "shrink-0 text-right text-xs font-medium text-foreground"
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
            right={
              <View className="w-44">
                <DatePicker
                  value={weekDateFilter}
                  onChange={(v) => {
                    setWeekDateFilter(v);
                    setWeekPage(1);
                  }}
                  placeholder="Cari tgl minggu"
                  clearable
                  className="h-9"
                />
              </View>
            }
          >
            {(() => {
              const filteredWeekly = !weekDateFilter
                ? analytics.weeklyRollup
                : analytics.weeklyRollup.filter((w) => {
                    const intakeIso = String(analytics.batch.intakeDate).slice(0, 10);
                    const diffDays = Math.floor(
                      (Date.parse(`${weekDateFilter}T00:00:00Z`) -
                        Date.parse(`${intakeIso}T00:00:00Z`)) /
                        86_400_000,
                    );
                    if (diffDays < 0) return false;
                    const targetWeek = analytics.batch.weekIntake + Math.floor(diffDays / 7);
                    return w.week === targetWeek;
                  });
              if (filteredWeekly.length === 0) {
                return (
                  <EmptyState
                    title={weekDateFilter ? "Tidak ada data minggu pada tanggal tersebut" : "Belum ada data mingguan"}
                    text={weekDateFilter ? "Coba pilih tanggal lain atau hapus filter tanggal." : "Catat laporan harian kandang & timbang sortir gudang untuk melihat tren mingguan."}
                  />
                );
              }
              return (
                <View className="gap-2">
                  {filteredWeekly
                    .slice((weekPage - 1) * weekPageSize, weekPage * weekPageSize)
                    .map((w) => (
                    <Pressable
                      key={w.week}
                      onPress={() => setDetailWeek(w)}
                      className="rounded-xl border border-border/70 bg-background/50 p-3 flex-col sm:flex-row sm:items-center justify-between gap-2 active:bg-muted/40"
                    >
                      <View className="min-w-0 flex-1">
                        <View className="flex-row flex-wrap items-center gap-2">
                          <Text className="text-sm font-bold text-foreground">W{w.week}</Text>
                          <Text className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                            {formatPhaseLabel(w.phase)}
                          </Text>
                        </View>
                        <Text className="text-xs text-muted-foreground mt-0.5">
                          Pop: {fmtNum(w.endPopulation)} · Mati: {w.mortality} · {w.daysLogged} hr
                        </Text>
                      </View>
                      <View className="flex-row flex-wrap items-center gap-3">
                        <Text className="text-xs text-foreground">HDP: {w.avgHdpPct.toFixed(1)}%</Text>
                        <Text className="text-xs text-foreground">
                          Telur: {w.eggWeightKg.toFixed(1)} Kg
                        </Text>
                        <Text className="text-xs text-foreground">FCR: {w.fcr.toFixed(2)}</Text>
                        {canSeePrice && w.hppPerKg ? (
                          <Text className="text-xs font-semibold text-primary">
                            HPP: {rupiah(w.hppPerKg)}/Kg
                          </Text>
                        ) : null}
                        <View className="flex-row items-center gap-1 rounded-md border border-border/80 px-2 py-0.5">
                          <Eye size={12} color="#64748B" />
                          <Text className="text-[11px] font-medium text-muted-foreground">Detail</Text>
                        </View>
                      </View>
                    </Pressable>
                  ))}
                  <PoultryPagination
                    totalItems={filteredWeekly.length}
                    page={weekPage}
                    pageSize={weekPageSize}
                    onPageChange={setWeekPage}
                    onPageSizeChange={setWeekPageSize}
                  />
                </View>
              );
            })()}
          </Panel>
        </>
      ) : null}

      {/* Dialog Konfirmasi Sebelum Eksekusi Afkir W110 */}
      <Dialog open={confirmAfkirOpen} onOpenChange={setConfirmAfkirOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Konfirmasi Penutupan Siklus — {analytics?.batch.batchCode}</DialogTitle>
            <DialogDescription>
              Tindakan ini akan menutup batch secara permanen (status CLOSED) dan menolkan saldo Aset Biologis (1510) serta Akumulasi Amortisasi (1511).
            </DialogDescription>
          </DialogHeader>
          <View className="gap-2 py-2">
            <FormField label="Catatan Penutupan (Opsional)">
              <Input
                className="h-10 text-sm"
                value={afkirNotes}
                onChangeText={setAfkirNotes}
                placeholder="Contoh: Dijual seluruhnya ke pengepul"
              />
            </FormField>
            <View className="rounded-xl border border-border/70 bg-muted/40 p-3 gap-1">
              <Text className="text-xs text-foreground">
                Pembeli: <Text className="font-semibold">{buyerName}</Text> ({settlementMode === "CASH" ? "Tunai" : "Piutang"})
              </Text>
              <Text className="text-xs text-foreground">
                Terjual: <Text className="font-semibold">{fmtNum(Math.round(num(actualBirdsSold)))} ekor</Text> @ {rupiah(num(actualPricePerBird))} ={" "}
                <Text className="font-bold text-primary">{rupiah(estRevenue)}</Text>
              </Text>
              {canSeePrice ? (
                <Text className="text-xs font-semibold text-foreground">
                  Estimasi {estGainLoss >= 0 ? "Laba" : "Rugi"} Afkir: {rupiah(estGainLoss)}
                </Text>
              ) : null}
            </View>
          </View>
          <DialogFooter>
            <Button
              size="sm"
              variant="outline"
              onPress={() => setConfirmAfkirOpen(false)}
            >
              <Text>Batal</Text>
            </Button>
            <Button
              size="sm"
              disabled={submitting}
              onPress={() => void handleCloseAfkir()}
            >
              <Text>{submitting ? "Memproses..." : "Ya, Tutup Siklus Sekarang"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Detail Performa Mingguan */}
      <Dialog open={Boolean(detailWeek)} onOpenChange={(o) => !o && setDetailWeek(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Detail Performa Minggu {detailWeek?.week ?? ""} — {analytics?.batch.batchCode ?? ""}
            </DialogTitle>
            <DialogDescription>
              {detailWeek ? `${formatPhaseLabel(detailWeek.phase)} • ${detailWeek.daysLogged} hari tercatat` : ""}
            </DialogDescription>
          </DialogHeader>
          {detailWeek ? (
            <ScrollView className="max-h-[65vh]">
              <View className="gap-1 py-1">
                <SummaryRow
                  label="Populasi Akhir Minggu"
                  value={`${fmtNum(detailWeek.endPopulation)} ekor`}
                  highlight
                />
                <SummaryRow
                  label="Mortalitas (Mati)"
                  value={`${fmtNum(detailWeek.mortality)} ekor`}
                />
                <SummaryRow
                  label="Telur Utuh / Retak"
                  value={`${fmtNum(detailWeek.goodEggs)} utuh · ${fmtNum(detailWeek.brokenEggs)} retak`}
                />
                <SummaryRow
                  label="Total Berat Telur"
                  value={`${detailWeek.eggWeightKg.toFixed(1)} Kg`}
                  highlight
                />
                <SummaryRow
                  label="Rata-rata Berat / Butir"
                  value={`${detailWeek.gramPerEgg.toFixed(2)} gr/butir`}
                />
                <SummaryRow
                  label="Rata-rata HDP%"
                  value={`${detailWeek.avgHdpPct.toFixed(1)}%`}
                />
                <SummaryRow
                  label="Total Pakan Terpakai"
                  value={`${detailWeek.feedKg.toFixed(1)} Kg`}
                />
                <SummaryRow
                  label="Feed Conversion Ratio (FCR)"
                  value={detailWeek.fcr.toFixed(2)}
                  highlight
                />
                {canSeePrice ? (
                  <>
                    <SummaryRow label="Biaya Pakan" value={rupiah(detailWeek.feedCost ?? 0)} />
                    <SummaryRow label="Biaya Amortisasi" value={rupiah(detailWeek.amortCost ?? 0)} />
                    <SummaryRow label="Biaya OVK / Vitamin" value={rupiah(detailWeek.ovkCost ?? 0)} />
                    <SummaryRow
                      label="Total Biaya Produksi"
                      value={rupiah(detailWeek.totalProdCost ?? 0)}
                      highlight
                    />
                    <SummaryRow
                      label="Rata-rata HPP / Kg"
                      value={detailWeek.hppPerKg ? `${rupiah(detailWeek.hppPerKg)} / Kg` : "-"}
                      highlight
                    />
                  </>
                ) : null}
              </View>
            </ScrollView>
          ) : null}
          <DialogFooter>
            <Button size="sm" variant="outline" onPress={() => setDetailWeek(null)}>
              <Text>Tutup</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Preview Laporan Sebelum Download PDF / Excel */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="w-[95vw] sm:w-[92vw] md:w-[880px] lg:w-[960px] max-w-5xl z-[60]">
          <DialogHeader>
            <DialogTitle>
              Preview Laporan 1 Siklus — {analytics?.batch.batchCode ?? ""}
            </DialogTitle>
            <DialogDescription>
              Periksa ringkasan laporan di bawah ini sebelum mengunduh ke format PDF atau Excel.
            </DialogDescription>
          </DialogHeader>
          {analytics ? (
            <ScrollView className="max-h-[65vh]">
              <View className="gap-4 py-1">
                {/* Kop & Info Batch */}
                <View className="rounded-xl border border-primary/40 bg-primary/5 p-3.5 gap-1">
                  <Text className="text-sm font-bold text-primary">
                    LAPORAN ANALITIK &amp; LABA RUGI 1 SIKLUS LAYER POULTRY
                  </Text>
                  <Text className="text-xs text-foreground">
                    {analytics.batch.batchCode} • {analytics.batch.coopName} •{" "}
                    {analytics.batch.strainType || "Layer"} • Status: {analytics.batch.status}
                  </Text>
                  <Text className="text-[11px] text-muted-foreground">
                    Umur W{analytics.kpi.currentAgeWeeks} ({formatPhaseLabel(analytics.kpi.currentCyclePhase)}) • Populasi: {fmtNum(analytics.batch.livePopulation)} / {fmtNum(analytics.batch.initPopulation)} ekor (Survival {analytics.kpi.survivalRatePct}%)
                  </Text>
                </View>

                {/* Ringkasan KPI */}
                <View className="rounded-xl border border-border/80 bg-card p-3 gap-1">
                  <Text className="text-xs font-bold uppercase text-foreground mb-1">
                    Ringkasan KPI Performa
                  </Text>
                  <SummaryRow label="Rata-Rata HDP%" value={`${analytics.kpi.avgHdpPct}%`} />
                  <SummaryRow label="Rata-Rata FCR" value={String(analytics.kpi.avgFcr)} />
                  <SummaryRow
                    label="Rata-Rata Berat / Butir"
                    value={`${analytics.kpi.avgGramPerEgg} gram`}
                  />
                  <SummaryRow
                    label="Stok Telur di Gudang"
                    value={`${(
                      (Number(analytics.kpi.eggStockGradeAKg ?? 0) +
                        Number(analytics.kpi.eggStockGradeBKg ?? 0)) /
                      15
                    ).toFixed(1)} Ikat (${(
                      Number(analytics.kpi.eggStockGradeAKg ?? 0) +
                      Number(analytics.kpi.eggStockGradeBKg ?? 0)
                    ).toFixed(1)} Kg)`}
                  />
                  <SummaryRow
                    label="Stok Pakan di Gudang"
                    value={`${fmtNum(analytics.kpi.totalFeedStockKg)} Kg`}
                  />
                  {canSeePrice ? (
                    <SummaryRow
                      label="HPP Terkunci Terakhir"
                      value={`${rupiah(analytics.kpi.latestHppPerKg)}/Kg (${rupiah(analytics.kpi.latestHppPerIkat)}/Ikat)`}
                      highlight
                    />
                  ) : null}
                </View>

                {/* Rapor 3 Fase */}
                <View className="rounded-xl border border-border/80 bg-card p-3 gap-2">
                  <Text className="text-xs font-bold uppercase text-foreground">
                    Rapor Performa per Fase Siklus
                  </Text>
                  {phaseRows.map((p) => (
                    <View
                      key={p.phase}
                      className="flex-row flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-1.5"
                    >
                      <Text className="text-xs font-semibold text-foreground">
                        {p.label} ({p.weekRange})
                      </Text>
                      <Text className="text-xs text-muted-foreground">
                        {p.amortNote} · HDP {p.avgHdpPct.toFixed(1)}%
                      </Text>
                    </View>
                  ))}
                </View>

                {/* Laba Rugi 1 Siklus */}
                {analytics.profitAndLoss ? (
                  <View className="rounded-xl border border-border/80 bg-card p-3 gap-1">
                    <Text className="text-xs font-bold uppercase text-foreground mb-1">
                      Laporan Laba Rugi 1 Siklus
                    </Text>
                    <SummaryRow
                      label="Penjualan Telur (Grade A & B)"
                      value={rupiah(analytics.profitAndLoss.totalEggSalesRevenue)}
                    />
                    <SummaryRow
                      label="HPP Telur Terjual (5110)"
                      value={rupiah(-analytics.profitAndLoss.totalEggCogs)}
                    />
                    <SummaryRow
                      label="Beban Pembesaran (W13–W16)"
                      value={rupiah(-analytics.profitAndLoss.growingPeriodCost)}
                    />
                    <SummaryRow
                      label="Laba Kotor Telur"
                      value={rupiah(analytics.profitAndLoss.grossEggProfit)}
                      highlight
                    />
                    <SummaryRow
                      label="Laba / (Rugi) Afkir Final & Parsial"
                      value={rupiah(
                        analytics.profitAndLoss.finalAfkirGainLoss +
                          analytics.profitAndLoss.partialCullGainLoss,
                      )}
                    />
                    <SummaryRow
                      label="Kerugian Mortalitas Abnormal"
                      value={rupiah(-analytics.profitAndLoss.mortalityWriteOffLoss)}
                    />
                    <SummaryRow
                      label="LABA BERSIH 1 SIKLUS"
                      value={rupiah(analytics.profitAndLoss.netCycleProfit)}
                      highlight
                    />
                  </View>
                ) : null}
              </View>
            </ScrollView>
          ) : null}
          <DialogFooter className="flex-row flex-wrap justify-end gap-2">
            <Button size="sm" variant="outline" onPress={() => setPreviewOpen(false)}>
              <Text>Tutup</Text>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={exportingFormat !== null}
              onPress={() => void handleExport("pdf")}
            >
              <FileText size={14} color="#EF5350" />
              <Text>{exportingFormat === "pdf" ? "Mengunduh PDF..." : "Download PDF"}</Text>
            </Button>
            <Button
              size="sm"
              disabled={exportingFormat !== null}
              onPress={() => void handleExport("excel")}
            >
              <FileSpreadsheet size={14} color="#FFFFFF" />
              <Text>{exportingFormat === "excel" ? "Mengunduh Excel..." : "Download Excel"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}
