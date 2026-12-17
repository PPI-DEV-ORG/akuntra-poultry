import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import {
  AlertTriangle,
  CalendarClock,
  ClipboardList,
  Egg,
  Package,
  Scale,
} from "lucide-react-native";
import {
  Chip,
  EmptyState,
  KpiCard,
  KpiRow,
  Panel,
  StatusBadge,
} from "@/components/akuntra/basics";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { hasUserPermission } from "@/constants/modules";
import { number as fmtNum, rupiah, tanggal } from "@/lib/format";
import { poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import {
  DEFAULT_POULTRY_UNIT_SETTINGS,
  formatEggIkatKg,
  formatEggStockUnits,
  formatPhaseLabel,
  formatSessionLabel,
  normalizeUnitSettings,
  type PoultryUnitSettings,
} from "@/modules/poultry/poultry-utils";
import type {
  LpBatch,
  LpDailyFarmLog,
  LpInventorySnapshot,
} from "@/modules/poultry/types";

interface PoultryOverviewSectionProps {
  isMobile: boolean;
  /** Jika true, sembunyikan KPI strip (mis. untuk tampilan ringkas) */
  compact?: boolean;
}

/**
 * Ringkasan Peternakan Layer Poultry untuk Dashboard Admin, Bos, Finance, dan Gudang.
 * Menampilkan Batch Aktif, Laporan Kandang Terbaru, serta Stok Telur & Pakan.
 */
export function PoultryOverviewSection({
  isMobile,
  compact = false,
}: PoultryOverviewSectionProps) {
  const router = useRouter();
  const { user } = useApp();
  const canSeePrice = hasUserPermission(user, "poultry-batches", "P");
  const canSort = hasUserPermission(user, "poultry-sorting", "C");

  const [batches, setBatches] = React.useState<LpBatch[]>([]);
  const [logs, setLogs] = React.useState<LpDailyFarmLog[]>([]);
  const [inventory, setInventory] = React.useState<LpInventorySnapshot | null>(null);
  const [unitSettings, setUnitSettings] = React.useState<PoultryUnitSettings>(
    DEFAULT_POULTRY_UNIT_SETTINGS,
  );
  const [loading, setLoading] = React.useState(true);

  React.useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      void Promise.all([
        poultryApi.listBatches().catch(() => []),
        poultryApi.listDailyLogs().catch(() => []),
        poultryApi.getInventory().catch(() => null),
        poultryApi.getUnitSettings().catch(() => null),
      ])
        .then(([bRes, lRes, invRes, unitRes]) => {
          if (!alive) return;
          setBatches(Array.isArray(bRes) ? bRes : []);
          setLogs(Array.isArray(lRes) ? lRes : []);
          setInventory(invRes);
          if (unitRes) setUnitSettings(normalizeUnitSettings(unitRes));
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }, 0);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, []);

  const activeBatches = batches.filter((b) => b.status === "ACTIVE");
  const totalLiveBirds = activeBatches.reduce(
    (s, b) => s + Number(b.livePopulation || 0),
    0,
  );
  const totalDailyAmort = activeBatches.reduce(
    (s, b) => s + Number(b.dailyAmortAmount || 0),
    0,
  );
  const eggA = inventory?.eggs?.find((e) => e.gradeType === "GRADE_A");
  const eggB = inventory?.eggs?.find((e) => e.gradeType === "GRADE_B");
  const eggAIkat = Number(eggA?.qtyIkat ?? 0);
  const eggBIkat = Number(eggB?.qtyIkat ?? 0);
  const eggAKg = Number(eggA?.qtyKg ?? 0);
  const eggBKg = Number(eggB?.qtyKg ?? 0);
  const totalFeedKg = Number(inventory?.summary?.totalFeedStockKg ?? 0);
  const totalBrokenEggs = Number(inventory?.summary?.totalBrokenEggs ?? 0);
  const daysOfFeedLeft = inventory?.summary?.daysOfFeedLeft ?? null;
  const pendingSortingCount = logs.filter((l) => l.status === "SUBMITTED").length;

  return (
    <View className="gap-4">
      {!compact ? (
        <View className="gap-3">
          <KpiRow>
            <KpiCard
              label="Batch & Ayam Aktif"
              value={`${activeBatches.length} Batch`}
              hint={`${fmtNum(totalLiveBirds)} ekor hidup`}
              icon={Egg}
              tone="info"
              onPress={() => router.push("/poultry" as any)}
            />
            <KpiCard
              label="Stok Pakan Gudang"
              value={`${fmtNum(Math.round(totalFeedKg))} Kg`}
              hint={
                daysOfFeedLeft != null
                  ? `Cukup sekitar ${daysOfFeedLeft} hari`
                  : "Belum ada estimasi hari"
              }
              icon={daysOfFeedLeft != null && daysOfFeedLeft <= 3 ? AlertTriangle : Package}
              tone={daysOfFeedLeft != null && daysOfFeedLeft <= 3 ? "danger" : "info"}
              onPress={() => router.push("/poultry/sorting" as any)}
            />
            {canSeePrice ? (
              <KpiCard
                label="Biaya Susut Ayam / Hr"
                value={rupiah(totalDailyAmort)}
                hint={`${pendingSortingCount} laporan siap ditimbang`}
                icon={CalendarClock}
                tone={pendingSortingCount > 0 ? "warning" : "info"}
                onPress={() => router.push("/poultry/analytics" as any)}
              />
            ) : (
              <KpiCard
                label="Menunggu Ditimbang"
                value={`${pendingSortingCount} Laporan`}
                hint="Laporan kandang siap sortir gudang"
                icon={Scale}
                tone={pendingSortingCount > 0 ? "warning" : "info"}
                onPress={() => router.push("/poultry/sorting" as any)}
              />
            )}
          </KpiRow>
          <KpiRow>
            <KpiCard
              label="Stok Telur Grade A"
              value={formatEggIkatKg(eggAIkat, eggAKg)}
              hint={`~${fmtNum(formatEggStockUnits(eggAIkat, unitSettings).trays)} Tray (${fmtNum(formatEggStockUnits(eggAIkat, unitSettings).butir)} Btr)`}
              icon={Package}
              tone="success"
              onPress={() => router.push("/poultry/sorting" as any)}
            />
            <KpiCard
              label="Stok Telur Grade B"
              value={formatEggIkatKg(eggBIkat, eggBKg)}
              hint={`~${fmtNum(formatEggStockUnits(eggBIkat, unitSettings).trays)} Tray (${fmtNum(formatEggStockUnits(eggBIkat, unitSettings).butir)} Btr)`}
              icon={Package}
              tone="info"
              onPress={() => router.push("/poultry/sorting" as any)}
            />
            <KpiCard
              label="Telur Pecah / Retak"
              value={`${fmtNum(totalBrokenEggs)} Butir`}
              hint={`~${fmtNum(Math.floor(totalBrokenEggs / unitSettings.eggsPerTray))} Tray · Dari batch aktif`}
              icon={AlertTriangle}
              tone="warning"
              onPress={() => router.push("/poultry/daily-logs" as any)}
            />
          </KpiRow>
        </View>
      ) : null}

      <View className={isMobile ? "gap-4" : "flex-row gap-4 items-start"}>
        {/* Panel 1: Ringkasan Batch Aktif */}
        <View className={isMobile ? "w-full" : "flex-1"}>
          <Panel
            title="Batch & Kandang Aktif"
            subtitle="Status kelompok ayam yang sedang berjalan"
            icon={Egg}
            right={
              <Button variant="ghost" size="sm" onPress={() => router.push("/poultry" as any)}>
                <Text className="text-primary text-xs font-semibold">Kelola Batch</Text>
              </Button>
            }
          >
            {loading ? (
              <Text className="text-xs text-muted-foreground py-4">Memuat data batch...</Text>
            ) : activeBatches.length === 0 ? (
              <EmptyState
                title="Belum ada batch aktif"
                text="Tambahkan kelompok ayam baru di menu Peternakan untuk memulai."
              />
            ) : (
              <ScrollView
                nestedScrollEnabled
                showsVerticalScrollIndicator
                style={{ maxHeight: 360 }}
                contentContainerStyle={{ gap: 10, paddingRight: 4 }}
              >
                {activeBatches.map((b) => (
                  <Pressable
                    key={b.id}
                    onPress={() => router.push("/poultry" as any)}
                    className="rounded-xl border border-border/70 bg-background/60 p-3 gap-1"
                  >
                    <View className="flex-row flex-wrap items-center justify-between gap-2">
                      <Text className="text-sm font-bold text-foreground">
                        {b.batchCode} · {b.coopName}
                      </Text>
                      <Chip
                        active
                        label={`W${b.currentAgeWeeks ?? b.weekIntake} · ${formatPhaseLabel(b.currentCyclePhase ?? "PEMBESARAN")}`}
                      />
                    </View>
                    <Text className="text-xs text-muted-foreground">
                      Populasi: {fmtNum(b.livePopulation)} / {fmtNum(b.initPopulation)} ekor
                      {canSeePrice && b.dailyAmortAmount
                        ? ` · Susut ${rupiah(b.dailyAmortAmount)}/hr`
                        : ""}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </Panel>
        </View>

        {/* Panel 2: Laporan Harian Kandang Terbaru */}
        <View className={isMobile ? "w-full" : "flex-1"}>
          <Panel
            title="Laporan Kandang Terbaru"
            subtitle="Panen telur, pakan terpakai & mortalitas harian"
            icon={ClipboardList}
            right={
              <Button
                variant="ghost"
                size="sm"
                onPress={() =>
                  router.push((canSort && pendingSortingCount > 0 ? "/poultry/sorting" : "/poultry/daily-logs") as any)
                }
              >
                <Text className="text-primary text-xs font-semibold">
                  {canSort && pendingSortingCount > 0
                    ? `Timbang (${pendingSortingCount})`
                    : "Lihat Semua"}
                </Text>
              </Button>
            }
          >
            {loading ? (
              <Text className="text-xs text-muted-foreground py-4">Memuat laporan kandang...</Text>
            ) : logs.length === 0 ? (
              <EmptyState
                title="Belum ada laporan kandang"
                text="Laporan harian dari anak kandang akan tampil otomatis di sini."
              />
            ) : (
              <ScrollView
                nestedScrollEnabled
                showsVerticalScrollIndicator
                style={{ maxHeight: 360 }}
                contentContainerStyle={{ gap: 8, paddingRight: 4 }}
              >
                {logs.slice(0, 30).map((l) => (
                  <Pressable
                    key={l.id}
                    onPress={() =>
                      router.push((l.status === "SUBMITTED" && canSort ? "/poultry/sorting" : "/poultry/daily-logs") as any)
                    }
                    className="rounded-xl border border-border/70 bg-background/60 p-3 gap-1"
                  >
                    <View className="flex-row flex-wrap items-center justify-between gap-2">
                      <Text className="text-sm font-semibold text-foreground">
                        {l.batch?.batchCode ?? `Batch #${l.batchId}`} · {tanggal(l.logDate)} ({formatSessionLabel(l.sessionCode)})
                      </Text>
                      <StatusBadge status={l.status} />
                    </View>
                    <View className="flex-row flex-wrap gap-2 mt-1">
                      <View className="rounded-lg bg-primary/10 px-2.5 py-1">
                        <Text className="text-xs font-semibold text-primary">
                          Utuh: {fmtNum(l.totalGoodEggs)} btr ({l.totalTrays} tray)
                        </Text>
                      </View>
                      <View className="rounded-lg bg-amber-500/10 px-2.5 py-1">
                        <Text className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                          Retak: {fmtNum(l.totalBrokenEggs ?? 0)} btr
                        </Text>
                      </View>
                    </View>
                    <Text className="text-xs text-muted-foreground mt-0.5">
                      Pakan: {fmtNum(Number(l.totalFeedKg))} Kg · Mati: {l.mortalityCount} ekor
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </Panel>
        </View>
      </View>
    </View>
  );
}
