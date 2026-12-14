import * as React from "react";
import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import {
  CheckCircle2,
  ClipboardList,
  CloudOff,
  Egg,
  Package,
  AlertTriangle,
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
import { ROLE_LABEL, type Role } from "@/constants/modules";
import { number as fmtNum, tanggal } from "@/lib/format";
import { poultryApi } from "@/services/api";
import {
  getOfflineDailyLogQueue,
  type OfflineDailyLogEntry,
} from "@/modules/poultry/offline-queue";
import {
  formatPhaseLabel,
  todayWibIsoClient,
} from "@/modules/poultry/poultry-utils";
import type {
  LpBatch,
  LpDailyFarmLog,
  LpInventorySnapshot,
} from "@/modules/poultry/types";
import { DashboardGreeting } from "./dashboard-greeting";

interface KandangDashboardProps {
  user: any;
  isMobile: boolean;
}

/**
 * Dashboard khusus Anak Kandang (role KANDANG):
 * Fokus pada tugas harian kandang (panen 2x/hari, pakan, kesehatan & perawatan).
 * Bebas informasi harga, HPP, atau angka keuangan.
 */
export function KandangDashboard({ user, isMobile }: KandangDashboardProps) {
  const router = useRouter();
  const role = user.role as Role;
  const [batches, setBatches] = React.useState<LpBatch[]>([]);
  const [logs, setLogs] = React.useState<LpDailyFarmLog[]>([]);
  const [inventory, setInventory] = React.useState<LpInventorySnapshot | null>(null);
  const [offlineQueue, setOfflineQueue] = React.useState<OfflineDailyLogEntry[]>([]);
  const [loading, setLoading] = React.useState(true);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [bRes, lRes, invRes, qRes] = await Promise.all([
        poultryApi.listBatches().catch(() => []),
        poultryApi.listDailyLogs().catch(() => []),
        poultryApi.getInventory().catch(() => null),
        getOfflineDailyLogQueue().catch(() => []),
      ]);
      const active = (Array.isArray(bRes) ? bRes : []).filter(
        (b: LpBatch) => b.status === "ACTIVE",
      );
      setBatches(active);
      setLogs(Array.isArray(lRes) ? lRes : []);
      setInventory(invRes);
      setOfflineQueue(qRes);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(t);
  }, [loadData]);

  const todayIso = todayWibIsoClient();
  const totalLiveBirds = batches.reduce(
    (sum, b) => sum + Number(b.livePopulation || 0),
    0,
  );
  const reportedTodayBatchIds = new Set(
    logs
      .filter((l) => String(l.logDate || "").slice(0, 10) === todayIso)
      .map((l) => l.batchId),
  );
  const reportedCount = batches.filter((b) => reportedTodayBatchIds.has(b.id)).length;
  const feedStockKg = Number(inventory?.summary?.totalFeedStockKg ?? 0);
  const daysOfFeedLeft = inventory?.summary?.daysOfFeedLeft ?? null;

  return (
    <View className="gap-5 pb-8">
      <DashboardGreeting
        name={user.name}
        roleTitle={ROLE_LABEL[role] ?? "Anak Kandang"}
      />

      {/* Banner antrean offline bila ada laporan tersimpan di HP */}
      {offlineQueue.length > 0 ? (
        <Pressable
          onPress={() => router.push("/poultry/daily-logs" as any)}
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex-row items-center justify-between gap-3"
        >
          <View className="flex-row items-center gap-2.5 flex-1 min-w-0">
            <CloudOff size={18} color="#D97706" />
            <View className="flex-1 min-w-0">
              <Text className="text-sm font-semibold text-foreground">
                {offlineQueue.length} laporan offline menunggu dikirim
              </Text>
              <Text className="text-xs text-muted-foreground">
                Ketuk di sini untuk membuka halaman Panen & mengirim saat sinyal ada.
              </Text>
            </View>
          </View>
          <Button size="sm" onPress={() => router.push("/poultry/daily-logs" as any)}>
            <Text>Buka</Text>
          </Button>
        </Pressable>
      ) : null}

      {/* Tombol Aksi Utama Anak Kandang */}
      <View className="rounded-xl border border-primary/40 bg-primary/10 p-4 flex-row flex-wrap items-center justify-between gap-3">
        <View className="flex-1 min-w-[200px]">
          <Text className="text-sm font-bold text-foreground">
            Tugas Harian Kandang
          </Text>
          <Text className="text-xs text-muted-foreground mt-0.5">
            Catat panen telur pagi (10:00) & sore (16:00), pakan dari gudang, ayam mati, serta checklist perawatan kandang.
          </Text>
        </View>
        <Button size="sm" onPress={() => router.push("/poultry/daily-logs" as any)}>
          <ClipboardList size={15} color="#FFFFFF" />
          <Text>Catat Panen & Pakan</Text>
        </Button>
      </View>

      {/* KPI Operasional Kandang (Tanpa Harga/Keuangan) */}
      <KpiRow>
        <KpiCard
          label="Ayam Hidup Aktif"
          value={`${fmtNum(totalLiveBirds)} ekor`}
          hint={`${batches.length} kandang / kelompok aktif`}
          icon={Egg}
          tone="info"
          onPress={() => router.push("/poultry/daily-logs" as any)}
        />
        <KpiCard
          label="Laporan Hari Ini"
          value={`${reportedCount} / ${batches.length}`}
          hint={
            batches.length > 0 && reportedCount >= batches.length
              ? "Semua kandang sudah lapor"
              : "Belum semua kandang dicatat"
          }
          icon={CheckCircle2}
          tone={batches.length > 0 && reportedCount >= batches.length ? "success" : "warning"}
          onPress={() => router.push("/poultry/daily-logs" as any)}
        />
        <KpiCard
          label="Sisa Pakan di Gudang"
          value={`${fmtNum(Math.round(feedStockKg))} Kg`}
          hint={
            daysOfFeedLeft != null
              ? `Cukup sekitar ${daysOfFeedLeft} hari`
              : "Cek ketersediaan pakan"
          }
          icon={daysOfFeedLeft != null && daysOfFeedLeft <= 3 ? AlertTriangle : Package}
          tone={daysOfFeedLeft != null && daysOfFeedLeft <= 3 ? "danger" : "info"}
        />
      </KpiRow>

      {/* Grid Utama: Kandang Aktif & Riwayat Laporan Terakhir */}
      <View className={isMobile ? "gap-4" : "flex-row gap-4 items-start"}>
        <View className={isMobile ? "w-full" : "flex-1"}>
          <Panel
            title="Daftar Kandang / Kelompok Aktif"
            subtitle="Pilih kandang untuk mengisi laporan harian"
            icon={Egg}
          >
            {loading ? (
              <Text className="text-xs text-muted-foreground py-4">Memuat data kandang...</Text>
            ) : batches.length === 0 ? (
              <EmptyState
                title="Belum ada ayam aktif"
                text="Minta admin menambahkan kelompok ayam baru untuk memulai pencatatan."
              />
            ) : (
              <View className="gap-2.5">
                {batches.map((b) => {
                  const doneToday = reportedTodayBatchIds.has(b.id);
                  return (
                    <Pressable
                      key={b.id}
                      onPress={() => router.push("/poultry/daily-logs" as any)}
                      className="rounded-xl border border-border/80 bg-card p-3 gap-1.5"
                    >
                      <View className="flex-row flex-wrap items-center justify-between gap-2">
                        <Text className="text-sm font-bold text-foreground">
                          {b.coopName} · {b.batchCode}
                        </Text>
                        <Chip
                          active={doneToday}
                          label={doneToday ? "Sudah Lapor" : "Belum Lapor"}
                        />
                      </View>
                      <Text className="text-xs text-muted-foreground">
                        Umur {b.currentAgeWeeks ?? b.weekIntake} Minggu ({formatPhaseLabel(b.currentCyclePhase ?? "PEMBESARAN")}) · {fmtNum(b.livePopulation)} ekor hidup
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </Panel>
        </View>

        <View className={isMobile ? "w-full" : "flex-1"}>
          <Panel
            title="Laporan Kandang Terakhir"
            subtitle="Riwayat panen & pakan yang sudah dicatat"
            icon={ClipboardList}
            right={
              <Button variant="ghost" size="sm" onPress={() => router.push("/poultry/daily-logs" as any)}>
                <Text className="text-primary text-xs font-semibold">Input Baru</Text>
              </Button>
            }
          >
            {logs.length === 0 ? (
              <EmptyState
                title="Belum ada laporan harian"
                text="Laporan panen & pakan yang Anda simpan akan tampil di sini."
              />
            ) : (
              <View className="gap-2">
                {logs.slice(0, 6).map((l) => (
                  <View
                    key={l.id}
                    className="rounded-xl border border-border/70 bg-background/60 p-3 gap-1"
                  >
                    <View className="flex-row flex-wrap items-center justify-between gap-2">
                      <Text className="text-sm font-semibold text-foreground">
                        {l.batch?.coopName ?? l.batch?.batchCode ?? `Batch #${l.batchId}`} · {tanggal(l.logDate)}
                      </Text>
                      <StatusBadge status={l.status} />
                    </View>
                    <Text className="text-xs text-muted-foreground">
                      Telur: {fmtNum(l.totalGoodEggs)} btr ({l.totalTrays} tray) · Pakan: {fmtNum(Number(l.totalFeedKg))} Kg · Mati: {l.mortalityCount} ekor
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </Panel>
        </View>
      </View>
    </View>
  );
}
