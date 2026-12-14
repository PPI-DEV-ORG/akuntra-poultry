import * as React from "react";
import { View } from "react-native";
import { Package, Scale } from "lucide-react-native";
import {
  EmptyState,
  FormField,
  KpiCard,
  KpiRow,
  PageHeader,
  Panel,
  StatusBadge,
} from "@/components/akuntra/basics";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { hasUserPermission } from "@/constants/modules";
import { number as fmtNum, rupiah, tanggal } from "@/lib/format";
import { poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import {
  BigChoiceCard,
  PoultryStepBar,
  SummaryRow,
  WizardFooterNav,
  type WizardStepDef,
} from "./poultry-ui";
import { num } from "./poultry-utils";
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
          value={`${Number(eggA?.qtyIkat ?? 0).toFixed(2)} Ikat`}
          hint={`${Number(eggA?.qtyKg ?? 0).toFixed(1)} Kg${
            canSeePrice && eggA?.movingAvgHppPerKg
              ? ` • Modal ${rupiah(eggA.movingAvgHppPerKg)}/Kg`
              : ""
          }`}
          icon={Package}
          tone="success"
        />
        <KpiCard
          label="Stok Telur Grade B"
          value={`${Number(eggB?.qtyIkat ?? 0).toFixed(2)} Ikat`}
          hint={`${Number(eggB?.qtyKg ?? 0).toFixed(1)} Kg${
            canSeePrice && eggB?.movingAvgHppPerKg
              ? ` • Modal ${rupiah(eggB.movingAvgHppPerKg)}/Kg`
              : ""
          }`}
          icon={Package}
          tone="info"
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
                {pendingLogs.map((l) => (
                  <BigChoiceCard
                    key={l.id}
                    active={selectedLogId === l.id}
                    title={`${l.batch?.batchCode ?? `Batch #${l.batchId}`} — ${tanggal(l.logDate)}`}
                    badge={`Umur ${l.ageWeeks} Mgg`}
                    subtitle={`Telur utuh: ${fmtNum(l.totalGoodEggs)} butir (${l.totalTrays} Tray + ${l.remainderEggs}) • Pakan dipakai: ${Number(l.totalFeedKg).toFixed(1)} Kg`}
                    onPress={() => setSelectedLogId(l.id)}
                  />
                ))}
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
                      <View className="flex-1">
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
                      <View className="w-full sm:w-32">
                        <FormField label="Berat per Ikat (Kg)">
                          <Input
                            className="h-10 text-sm"
                            value={kgPerIkat}
                            onChangeText={setKgPerIkat}
                            keyboardType="decimal-pad"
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
                        Grade A: {gradeAKg.toFixed(1)} Kg • Grade B: {gradeBKg.toFixed(1)} Kg • Rata-rata {avgGramPerEgg.toFixed(1)} gram/butir
                      </Text>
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
        subtitle={`${sortings.length} kali timbangan tercatat`}
      >
        {sortings.length === 0 ? (
          <EmptyState
            title="Belum ada riwayat timbangan"
            text="Hasil timbangan yang sudah dikunci akan muncul di sini."
          />
        ) : (
          <View className="gap-2.5">
            {sortings.slice(0, 10).map((s) => (
              <View
                key={s.id}
                className="rounded-xl border border-border/70 bg-card p-3.5 gap-1"
              >
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <Text className="text-base font-bold text-foreground">
                    {s.batch?.batchCode ?? `#${s.batchId}`} • {tanggal(s.sortingDate)}
                  </Text>
                  <StatusBadge status="SELESAI" />
                </View>
                <Text className="text-sm text-muted-foreground">
                  Grade A: {Number(s.gradeAIkat).toFixed(2)} Ikat • Grade B: {Number(s.gradeBIkat).toFixed(2)} Ikat • {Number(s.avgGramPerEgg).toFixed(1)} gr/butir
                </Text>
                {canSeePrice ? (
                  <Text className="text-xs font-semibold text-primary">
                    Modal Telur: {rupiah(s.lockedHppPerKg)}/Kg ({rupiah(s.lockedHppPerIkat)}/Ikat)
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
