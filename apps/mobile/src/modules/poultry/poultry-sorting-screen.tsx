import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { AlertTriangle, Eye, Package, Scale } from "lucide-react-native";
import {
  EmptyState,
  FormField,
  KpiCard,
  KpiRow,
  PageHeader,
  Panel,
  StatusBadge,
} from "@/components/akuntra/basics";
import { DatePicker } from "@/components/akuntra/dialogs";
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
import { poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import {
  BigChoiceCard,
  PoultryPagination,
  PoultryStepBar,
  SummaryRow,
  WizardFooterNav,
  type WizardStepDef,
} from "./poultry-ui";
import {
  DEFAULT_POULTRY_UNIT_SETTINGS,
  formatEggIkatKg,
  formatEggStockUnits,
  formatSessionLabel,
  normalizeUnitSettings,
  num,
  type PoultryUnitSettings,
} from "./poultry-utils";
import type { LpDailyFarmLog, LpInventorySnapshot, LpWarehouseSorting } from "./types";

const SORTING_STEPS: WizardStepDef[] = [
  {
    title: "Pilih Laporan",
    hint: "Pilih laporan panen dari kandang yang siap ditimbang oleh petugas gudang.",
  },
  {
    title: "Timbang",
    hint: "Masukkan hasil timbangan telur Grade A dan Grade B dalam satuan Ikat (standar 1 Ikat = 15 Kg).",
  },
  {
    title: "Cek & Kunci",
    hint: "Periksa ulang angka timbangan. Setelah disimpan, stok telur masuk gudang dan pakan terpotong otomatis.",
  },
];

export function PoultrySortingScreen() {
  const { user, toast } = useApp();
  const canSeePrice = hasUserPermission(user, "poultry-sorting", "P");

  const [step, setStep] = React.useState(0);
  const [pendingLogs, setPendingLogs] = React.useState<LpDailyFarmLog[]>([]);
  const [sortings, setSortings] = React.useState<LpWarehouseSorting[]>([]);
  const [inventory, setInventory] = React.useState<LpInventorySnapshot | null>(null);
  const [selectedLogId, setSelectedLogId] = React.useState<number | null>(null);
  const [pendingPage, setPendingPage] = React.useState(1);
  const [pendingPageSize, setPendingPageSize] = React.useState(5);
  const [sortPage, setSortPage] = React.useState(1);
  const [sortPageSize, setSortPageSize] = React.useState(5);
  const [sortDateFilter, setSortDateFilter] = React.useState("");
  const [detailSorting, setDetailSorting] = React.useState<LpWarehouseSorting | null>(null);

  const filteredSortings = React.useMemo(() => {
    if (!sortDateFilter) return sortings;
    return sortings.filter((s) => String(s.sortingDate).slice(0, 10) === sortDateFilter);
  }, [sortDateFilter, sortings]);

  const [unitSettings, setUnitSettings] = React.useState<PoultryUnitSettings>(
    DEFAULT_POULTRY_UNIT_SETTINGS,
  );
  const [kgPerIkat, setKgPerIkat] = React.useState("15");
  const [estEggsPerIkat, setEstEggsPerIkat] = React.useState("240");
  const [gradeAIkat, setGradeAIkat] = React.useState("0");
  const [gradeBIkat, setGradeBIkat] = React.useState("0");
  const [crackedEggsCount, setCrackedEggsCount] = React.useState("0");
  const [manualAvgGramPerEgg, setManualAvgGramPerEgg] = React.useState("");
  const [closeWithoutEggs, setCloseWithoutEggs] = React.useState(false);
  const [notes, setNotes] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const loadAll = React.useCallback(async () => {
    try {
      const [logRes, sortRes, invRes, unitRes] = await Promise.all([
        poultryApi.listDailyLogs({ status: "SUBMITTED" }),
        poultryApi.listSortings(),
        poultryApi.getInventory(),
        poultryApi.getUnitSettings().catch(() => null),
      ]);
      if (unitRes) {
        const norm = normalizeUnitSettings(unitRes);
        setUnitSettings(norm);
        setKgPerIkat((prev) => (prev === "15" ? String(norm.kgPerIkat) : prev));
        setEstEggsPerIkat((prev) => (prev === "240" ? String(norm.eggsPerIkat) : prev));
      }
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
      toast(e?.message || "Gagal memuat data Gudang Sortir.", "danger");
    }
  }, [selectedLogId, toast]);

  React.useEffect(() => {
    const t = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  const selectedLog = pendingLogs.find((l) => l.id === selectedLogId) ?? null;

  // Hitungan Otomatis Timbangan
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

  const handleNext = () => {
    if (step === 0) {
      if (!selectedLog) {
        toast("Pilih dulu laporan kandang yang ingin ditimbang.", "warning");
        return;
      }
      setCloseWithoutEggs(selectedLog.totalGoodEggs === 0);
      setStep(1);
      return;
    }
    if (step === 1) {
      if (!closeWithoutEggs && aIkat + bIkat <= 0) {
        toast("Masukkan jumlah Ikat Grade A atau Grade B lebih dari 0, atau pilih mode Belum Ada Telur.", "warning");
        return;
      }
      setStep(2);
    }
  };

  const handleConfirm = async () => {
    if (!selectedLog) {
      toast("Pilih laporan kandang terlebih dahulu.", "warning");
      return;
    }
    setSubmitting(true);
    try {
      await poultryApi.confirmSorting({
        dailyLogId: selectedLog.id,
        kgPerIkat: kgFactor,
        gradeAIkat: aIkat,
        gradeBIkat: bIkat,
        crackedEggsCount: Math.max(0, Math.round(num(crackedEggsCount))),
        ...(num(manualAvgGramPerEgg) > 0
          ? { manualAvgGramPerEgg: num(manualAvgGramPerEgg) }
          : {}),
        closeWithoutEggs,
        notes: notes.trim() || undefined,
      });
      toast(
        closeWithoutEggs
          ? "Biaya harian ayam muda berhasil dikunci & stok pakan sudah dipotong."
          : "Timbangan berhasil disimpan! Stok telur masuk gudang & pakan otomatis terpotong.",
      );
      setStep(0);
      setGradeAIkat("0");
      setGradeBIkat("0");
      setCrackedEggsCount("0");
      setManualAvgGramPerEgg("");
      setNotes("");
      setCloseWithoutEggs(false);
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal menyimpan hasil timbangan gudang.", "danger");
    } finally {
      setSubmitting(false);
    }
  };

  const eggA = inventory?.eggs?.find((e) => e.gradeType === "GRADE_A");
  const eggB = inventory?.eggs?.find((e) => e.gradeType === "GRADE_B");

  return (
    <View className="gap-4 pb-8">
      <PageHeader
        title="Timbang & Sortir Telur Gudang"
        subtitle="Ikuti 3 langkah di bawah untuk menimbang hasil panen kandang dan memasukkannya ke stok gudang."
        onRefresh={() => void loadAll()}
      />

      {/* Ringkasan Saldo Gudang Saat Ini */}
      <KpiRow>
        <KpiCard
          label="Stok Telur Grade A"
          value={formatEggIkatKg(Number(eggA?.qtyIkat ?? 0), Number(eggA?.qtyKg ?? 0))}
          hint={`~${fmtNum(formatEggStockUnits(Number(eggA?.qtyIkat ?? 0), unitSettings).trays)} Tray / ${fmtNum(formatEggStockUnits(Number(eggA?.qtyIkat ?? 0), unitSettings).butir)} Btr${
            canSeePrice && eggA?.movingAvgHppPerKg
              ? ` • Modal ${rupiah(eggA.movingAvgHppPerKg)}/Kg`
              : ""
          }`}
          icon={Package}
          tone="success"
        />
        <KpiCard
          label="Stok Telur Grade B"
          value={formatEggIkatKg(Number(eggB?.qtyIkat ?? 0), Number(eggB?.qtyKg ?? 0))}
          hint={`~${fmtNum(formatEggStockUnits(Number(eggB?.qtyIkat ?? 0), unitSettings).trays)} Tray / ${fmtNum(formatEggStockUnits(Number(eggB?.qtyIkat ?? 0), unitSettings).butir)} Btr${
            canSeePrice && eggB?.movingAvgHppPerKg
              ? ` • Modal ${rupiah(eggB.movingAvgHppPerKg)}/Kg`
              : ""
          }`}
          icon={Package}
          tone="info"
        />
        <KpiCard
          label="Telur Pecah / Retak"
          value={`${fmtNum(inventory?.summary?.totalBrokenEggs ?? 0)} Butir`}
          hint={`~${fmtNum(Math.floor(Number(inventory?.summary?.totalBrokenEggs ?? 0) / unitSettings.eggsPerTray))} Tray · Dari batch aktif`}
          icon={AlertTriangle}
          tone="warning"
        />
        <KpiCard
          label="Sisa Pakan Gudang"
          value={`${Number(inventory?.summary?.totalFeedStockKg ?? 0).toFixed(1)} Kg`}
          hint={
            inventory?.summary?.daysOfFeedLeft != null
              ? `Cukup sekitar ${inventory.summary.daysOfFeedLeft} hari`
              : "Belum ada catatan pemakaian"
          }
          icon={Scale}
          tone="warning"
        />
      </KpiRow>

      {/* Wizard 3 Langkah Sortir Gudang */}
      {pendingLogs.length === 0 ? (
        <Panel title="Antrean Laporan dari Kandang">
          <EmptyState
            title="Semua laporan kandang sudah ditimbang"
            text="Belum ada laporan baru dari anak kandang. Jika sudah ada panen baru, tekan tombol Refresh di atas."
          />
        </Panel>
      ) : (
        <View className="gap-4">
          <PoultryStepBar steps={SORTING_STEPS} current={step} onStepPress={(idx) => setStep(idx)} />

          {/* LANGKAH 1: PILIH LAPORAN KANDANG */}
          {step === 0 ? (
            <Panel
              title="Langkah 1: Pilih Laporan Kandang"
              subtitle={`Ada ${pendingLogs.length} laporan menunggu ditimbang`}
            >
              <View className="gap-2.5">
                {pendingLogs
                  .slice((pendingPage - 1) * pendingPageSize, pendingPage * pendingPageSize)
                  .map((l) => (
                  <BigChoiceCard
                    key={l.id}
                    active={selectedLogId === l.id}
                    title={`${l.batch?.batchCode ?? `Batch #${l.batchId}`} — ${tanggal(l.logDate)} · ${formatSessionLabel(l.sessionCode)}`}
                    badge={`Umur ${l.ageWeeks} Mgg`}
                    subtitle={`Telur utuh: ${fmtNum(l.totalGoodEggs)} btr (${l.totalTrays} Tray + ${l.remainderEggs}) • Retak: ${fmtNum(l.totalBrokenEggs ?? 0)} btr • Pakan: ${Number(l.totalFeedKg).toFixed(1)} Kg`}
                    onPress={() => setSelectedLogId(l.id)}
                  />
                ))}
                <PoultryPagination
                  totalItems={pendingLogs.length}
                  page={pendingPage}
                  pageSize={pendingPageSize}
                  onPageChange={setPendingPage}
                  onPageSizeChange={setPendingPageSize}
                />
              </View>
            </Panel>
          ) : null}

          {/* LANGKAH 2: TIMBANG TELUR */}
          {step === 1 && selectedLog ? (
            <Panel
              title="Langkah 2: Masukkan Hasil Timbangan"
              subtitle={`${selectedLog.batch?.batchCode ?? ""} • ${tanggal(selectedLog.logDate)} • ${fmtNum(goodEggs)} butir dari kandang`}
            >
              <View className="gap-4">
                <FormField label="Apakah Ada Telur yang Ditimbang Hari Ini?">
                  <View className="gap-2">
                    <BigChoiceCard
                      active={!closeWithoutEggs}
                      title="Ada Telur — Timbang Grade A & B"
                      subtitle="Masukkan berat telur hasil sortir dalam satuan Ikat (1 Ikat = 15 Kg)."
                      onPress={() => setCloseWithoutEggs(false)}
                    />
                    <BigChoiceCard
                      active={closeWithoutEggs}
                      title="Belum Ada Telur (Ayam Masih Kecil)"
                      subtitle="Hanya mengunci pemakaian pakan & obat harian tanpa menambah stok telur."
                      onPress={() => setCloseWithoutEggs(true)}
                    />
                  </View>
                </FormField>

                {!closeWithoutEggs ? (
                  <View className="gap-3">
                    <View className="rounded-xl border border-border/80 bg-muted/40 p-3 gap-1">
                      <Text className="text-xs font-semibold uppercase text-muted-foreground">
                        Data Panen dari Kandang
                      </Text>
                      <Text className="text-sm text-foreground">
                        Telur Utuh: <Text className="font-bold text-primary">{fmtNum(goodEggs)} butir</Text> • Telur Retak:{" "}
                        <Text className="font-bold text-amber-600">{fmtNum(selectedLog.totalBrokenEggs ?? 0)} butir</Text>
                      </Text>
                    </View>

                    <View className="flex-col sm:flex-row gap-3">
                      <View className="flex-1">
                        <FormField label="Telur Grade A (Ikat)" required>
                          <Input
                            accessibilityLabel="Telur Grade A (Ikat)"
                            className="h-10 text-sm font-semibold"
                            value={gradeAIkat}
                            onChangeText={setGradeAIkat}
                            keyboardType="decimal-pad"
                          />
                        </FormField>
                      </View>
                      <View className="flex-1 min-w-[120px]">
                        <FormField label="Telur Grade B (Ikat)">
                          <Input
                            accessibilityLabel="Telur Grade B (Ikat)"
                            className="h-10 text-sm font-semibold"
                            value={gradeBIkat}
                            onChangeText={setGradeBIkat}
                            keyboardType="decimal-pad"
                          />
                        </FormField>
                      </View>
                      <View className="flex-1 min-w-[120px]">
                        <FormField label="Telur Retak (Butir)">
                          <Input
                            accessibilityLabel="Telur Retak (Butir)"
                            className="h-10 text-sm font-semibold"
                            value={crackedEggsCount}
                            onChangeText={setCrackedEggsCount}
                            keyboardType="numeric"
                            placeholder={String(selectedLog?.totalBrokenEggs ?? 0)}
                          />
                        </FormField>
                      </View>
                      <View className="w-full sm:w-32">
                        <FormField label="Berat Rata2 Manual (gr/btr)">
                          <Input
                            className="h-10 text-sm"
                            value={manualAvgGramPerEgg}
                            onChangeText={setManualAvgGramPerEgg}
                            keyboardType="decimal-pad"
                            placeholder="Otomatis"
                          />
                        </FormField>
                      </View>
                      <View className="w-full sm:w-28">
                        <FormField label="Kg / Ikat">
                          <Input
                            className="h-10 text-sm"
                            value={kgPerIkat}
                            onChangeText={setKgPerIkat}
                            keyboardType="decimal-pad"
                          />
                        </FormField>
                      </View>
                      <View className="w-full sm:w-32">
                        <FormField label="Est. Butir / Ikat">
                          <Input
                            className="h-10 text-sm"
                            value={estEggsPerIkat}
                            onChangeText={setEstEggsPerIkat}
                            keyboardType="numeric"
                          />
                        </FormField>
                      </View>
                    </View>

                    <View className="rounded-xl border border-primary/40 bg-primary/10 p-3 gap-0.5">
                      <Text className="text-xs font-semibold uppercase text-primary">
                        Hasil Hitungan Sementara
                      </Text>
                      <Text className="text-base font-bold text-foreground">
                        Total {(aIkat + bIkat).toFixed(2)} Ikat ({totalWeightKg.toFixed(1)} Kg)
                      </Text>
                      <Text className="text-xs text-muted-foreground">
                        Grade A: {gradeAKg.toFixed(1)} Kg • Grade B: {gradeBKg.toFixed(1)} Kg • Rata-rata{" "}
                        {avgGramPerEgg.toFixed(1)} gr/butir (~
                        {aIkat + bIkat > 0 && goodEggs > 0
                          ? fmtNum(Math.round(goodEggs / (aIkat + bIkat)))
                          : fmtNum(Math.round(num(estEggsPerIkat)))} btr/ikat)
                      </Text>
                      {num(estEggsPerIkat) > 0 && aIkat + bIkat > 0 ? (
                        <Text className="text-xs text-muted-foreground">
                          Perkiraan isi berdasar standar {fmtNum(Math.round(num(estEggsPerIkat)))} btr/ikat: ~
                          {fmtNum(Math.round((aIkat + bIkat) * num(estEggsPerIkat)))} butir
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ) : (
                  <View className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
                    <Text className="text-sm font-medium text-foreground">
                      Mode Belum Ada Telur aktif: stok pakan ({totalFeedKg.toFixed(1)} Kg) tetap dipotong dan dicatat sebagai biaya perawatan ayam muda.
                    </Text>
                  </View>
                )}

                <FormField label="Catatan Petugas Gudang (Opsional)">
                  <Input
                    className="h-10 text-sm"
                    value={notes}
                    onChangeText={setNotes}
                    placeholder="Contoh: Cangkang bagus, ukuran seragam"
                  />
                </FormField>
              </View>
            </Panel>
          ) : null}

          {/* LANGKAH 3: CEK ULANG & KUNCI */}
          {step === 2 && selectedLog ? (
            <View className="rounded-2xl border border-primary/40 bg-primary/5 p-4 gap-1">
              <Text className="text-base font-bold text-primary mb-2">
                Cek Dulu Sebelum Simpan ke Stok Gudang
              </Text>
              <SummaryRow
                label="Kelompok Ayam & Tanggal"
                value={`${selectedLog.batch?.batchCode ?? `#${selectedLog.batchId}`} • ${tanggal(selectedLog.logDate)}`}
                highlight
              />
              <SummaryRow
                label="Pakan yang Dipotong dari Gudang"
                value={`${totalFeedKg.toFixed(1)} Kg`}
              />
              {!closeWithoutEggs ? (
                <>
                  <SummaryRow
                    label="Masuk Stok Grade A"
                    value={`${aIkat.toFixed(2)} Ikat (${gradeAKg.toFixed(1)} Kg)`}
                    highlight
                  />
                  <SummaryRow
                    label="Masuk Stok Grade B"
                    value={`${bIkat.toFixed(2)} Ikat (${gradeBKg.toFixed(1)} Kg)`}
                  />
                  <SummaryRow
                    label="Total Telur Masuk Gudang"
                    value={`${(aIkat + bIkat).toFixed(2)} Ikat (${totalWeightKg.toFixed(1)} Kg)`}
                    highlight
                  />
                  <SummaryRow
                    label="Rata-rata Berat Telur"
                    value={`${avgGramPerEgg.toFixed(1)} gram / butir (FCR ${dailyFcr.toFixed(2)})`}
                  />
                </>
              ) : (
                <SummaryRow label="Mode" value="Kunci Biaya Tanpa Telur (Ayam Muda)" highlight />
              )}
              {notes.trim() ? <SummaryRow label="Catatan" value={notes.trim()} /> : null}
            </View>
          ) : null}

          <WizardFooterNav
            step={step}
            totalSteps={SORTING_STEPS.length}
            onBack={() => setStep((s) => Math.max(0, s - 1))}
            onNext={handleNext}
            onSubmit={() => void handleConfirm()}
            submitting={submitting}
            submitLabel={
              closeWithoutEggs
                ? "Kunci Biaya Harian"
                : "Simpan & Masuk Stok"
            }
          />
        </View>
      )}

      {/* Riwayat Timbangan Terakhir */}
      <Panel
        title="Riwayat Timbangan Terakhir"
        subtitle={`${filteredSortings.length} kali timbangan tercatat`}
        right={
          <View className="w-44">
            <DatePicker
              value={sortDateFilter}
              onChange={(v) => {
                setSortDateFilter(v);
                setSortPage(1);
              }}
              placeholder="Filter tanggal"
              clearable
              className="h-9"
            />
          </View>
        }
      >
        {filteredSortings.length === 0 ? (
          <EmptyState
            title={sortDateFilter ? "Tidak ada timbangan pada tanggal ini" : "Belum ada riwayat timbangan"}
            text={sortDateFilter ? "Coba pilih tanggal lain atau hapus filter tanggal." : "Hasil timbangan yang sudah dikunci akan muncul di sini."}
          />
        ) : (
          <View className="gap-2.5">
            {filteredSortings
              .slice((sortPage - 1) * sortPageSize, sortPage * sortPageSize)
              .map((s) => (
              <Pressable
                key={s.id}
                onPress={() => setDetailSorting(s)}
                className="rounded-xl border border-border/70 bg-card p-3.5 gap-1 active:bg-muted/40"
              >
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text className="text-base font-bold text-foreground shrink">
                    {s.batch?.batchCode ?? `#${s.batchId}`} • {tanggal(s.sortingDate)}
                    {s.dailyLog?.sessionCode ? ` · ${formatSessionLabel(s.dailyLog.sessionCode)}` : ""}
                  </Text>
                  <View className="flex-row flex-wrap items-center gap-2">
                    <StatusBadge status="SELESAI" />
                    <View className="flex-row items-center gap-1 rounded-md border border-border/80 px-2 py-0.5">
                      <Eye size={12} color="#64748B" />
                      <Text className="text-[11px] font-medium text-muted-foreground">Detail</Text>
                    </View>
                  </View>
                </View>
                <Text className="text-sm text-muted-foreground">
                  Grade A: {Number(s.gradeAIkat).toFixed(2)} Ikat ({Number(s.gradeAKg).toFixed(1)} Kg) • Grade B: {Number(s.gradeBIkat).toFixed(2)} Ikat ({Number(s.gradeBKg).toFixed(1)} Kg) • {Number(s.avgGramPerEgg).toFixed(1)} gr/butir
                </Text>
                {canSeePrice ? (
                  <Text className="text-xs font-semibold text-primary">
                    Modal Telur: {rupiah(s.lockedHppPerKg)}/Kg ({rupiah(s.lockedHppPerIkat)}/Ikat)
                  </Text>
                ) : null}
              </Pressable>
            ))}
            <PoultryPagination
              totalItems={filteredSortings.length}
              page={sortPage}
              pageSize={sortPageSize}
              onPageChange={setSortPage}
              onPageSizeChange={setSortPageSize}
            />
          </View>
        )}
      </Panel>

      {/* Dialog Detail Timbangan & Sortir */}
      <Dialog
        open={Boolean(detailSorting)}
        onOpenChange={(o) => !o && setDetailSorting(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Detail Timbangan — {detailSorting?.batch?.batchCode ?? `#${detailSorting?.batchId ?? ""}`}
            </DialogTitle>
            <DialogDescription>
              {detailSorting ? `${detailSorting.batch?.coopName ?? "-"} • ${tanggal(detailSorting.sortingDate)}` : ""}
            </DialogDescription>
          </DialogHeader>
          {detailSorting ? (
            <ScrollView className="max-h-[65vh]">
              <View className="gap-1 py-1">
                <SummaryRow
                  label="Gudang Penyimpanan"
                  value={detailSorting.warehouse?.name ?? `Gudang #${detailSorting.warehouseId}`}
                />
                {detailSorting.dailyLog ? (
                  <>
                    <SummaryRow
                      label="Tanggal & Umur Kandang"
                      value={`${tanggal(detailSorting.dailyLog.logDate)} (Minggu ${detailSorting.dailyLog.ageWeeks})`}
                    />
                    <SummaryRow
                      label="Telur Utuh dari Kandang"
                      value={`${fmtNum(detailSorting.dailyLog.totalGoodEggs)} butir (HDP ${Number(detailSorting.dailyLog.hdpPct).toFixed(1)}%)`}
                    />
                    <SummaryRow
                      label="Telur Retak dari Kandang"
                      value={`${fmtNum(detailSorting.dailyLog.totalBrokenEggs ?? 0)} butir`}
                    />
                    <SummaryRow
                      label="Pakan Terpakai"
                      value={`${Number(detailSorting.dailyLog.totalFeedKg).toFixed(1)} Kg`}
                    />
                  </>
                ) : null}
                <SummaryRow
                  label="Hasil Sortir Grade A"
                  value={`${Number(detailSorting.gradeAIkat).toFixed(2)} Ikat (${Number(detailSorting.gradeAKg).toFixed(1)} Kg)`}
                  highlight
                />
                <SummaryRow
                  label="Hasil Sortir Grade B"
                  value={`${Number(detailSorting.gradeBIkat).toFixed(2)} Ikat (${Number(detailSorting.gradeBKg).toFixed(1)} Kg)`}
                />
                <SummaryRow
                  label="Total Berat Telur"
                  value={`${Number(detailSorting.totalWeightKg).toFixed(1)} Kg (@ ${Number(detailSorting.kgPerIkat).toFixed(1)} Kg/Ikat)`}
                  highlight
                />
                <SummaryRow
                  label="Rata-rata Berat / Butir"
                  value={`${Number(detailSorting.avgGramPerEgg).toFixed(2)} gr/butir`}
                />
                <SummaryRow
                  label="FCR Harian"
                  value={Number(detailSorting.dailyFcr).toFixed(2)}
                />
                {canSeePrice ? (
                  <>
                    <SummaryRow
                      label="Biaya Pakan"
                      value={rupiah(detailSorting.feedCostTotal ?? 0)}
                    />
                    <SummaryRow
                      label="Biaya OVK / Vitamin"
                      value={rupiah(detailSorting.ovkCostApplied ?? 0)}
                    />
                    <SummaryRow
                      label="Amortisasi Ayam"
                      value={rupiah(detailSorting.amortCostApplied ?? 0)}
                    />
                    <SummaryRow
                      label="Total Biaya Produksi"
                      value={rupiah(detailSorting.totalProdCost ?? 0)}
                      highlight
                    />
                    <SummaryRow
                      label="HPP Terkunci per Kg"
                      value={`${rupiah(detailSorting.lockedHppPerKg ?? 0)} / Kg`}
                      highlight
                    />
                    <SummaryRow
                      label="HPP per Ikat / Butir"
                      value={`${rupiah(detailSorting.lockedHppPerIkat ?? 0)}/Ikat • ${rupiah(detailSorting.lockedHppPerEgg ?? 0)}/Butir`}
                    />
                  </>
                ) : null}
              </View>
            </ScrollView>
          ) : null}
          <DialogFooter>
            <Button size="sm" variant="outline" onPress={() => setDetailSorting(null)}>
              <Text>Tutup</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}
