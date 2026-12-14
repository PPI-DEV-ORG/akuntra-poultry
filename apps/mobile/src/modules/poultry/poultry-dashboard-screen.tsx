import * as React from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CalendarClock,
  ClipboardList,
  Egg,
  Package,
  Plus,
  Scale,
  ShoppingBag,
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
import { api, poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import { PoultryCoaMappingPanel } from "./poultry-coa-mapping-panel";
import {
  formatPhaseLabel,
  num,
  previewBatchAmortization,
  todayWibIsoClient,
} from "./poultry-utils";
import type { LpBatch, LpCoop, LpInventorySnapshot } from "./types";

export function PoultryDashboardScreen() {
  const router = useRouter();
  const { user, toast } = useApp();
  const canCreateBatch = hasUserPermission(user, "poultry-batches", "C");
  const canUpdateBatch = hasUserPermission(user, "poultry-batches", "U");
  const canSeePrice = hasUserPermission(user, "poultry-batches", "P");
  const canApproveDepletion = hasUserPermission(user, "poultry-analytics", "V");
  const canEditAccounting = hasUserPermission(user, "accounting", "U");

  const [batches, setBatches] = React.useState<LpBatch[]>([]);
  const [coops, setCoops] = React.useState<LpCoop[]>([]);
  const [inventory, setInventory] = React.useState<LpInventorySnapshot | null>(null);
  const [warehouses, setWarehouses] = React.useState<{ id: number; name: string }[]>([]);
  const [feedProducts, setFeedProducts] = React.useState<{ id: number; sku: string; name: string }[]>([]);
  const [loading, setLoading] = React.useState(true);

  // Dialog states
  const [setupOpen, setSetupOpen] = React.useState(false);
  const [coopOpen, setCoopOpen] = React.useState(false);
  const [coaOpen, setCoaOpen] = React.useState(false);
  const [scheduleBatch, setScheduleBatch] = React.useState<LpBatch | null>(null);
  const [depletionBatch, setDepletionBatch] = React.useState<LpBatch | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Form Setup Batch W13
  const [batchCode, setBatchCode] = React.useState("");
  const [strainType, setStrainType] = React.useState("ISA Brown");
  const [coopName, setCoopName] = React.useState("Kandang Layer A");
  const [warehouseId, setWarehouseId] = React.useState("");
  const [feedProductId, setFeedProductId] = React.useState("");
  const [intakeDate, setIntakeDate] = React.useState(todayWibIsoClient());
  const [initPopulation, setInitPopulation] = React.useState("5000");
  const [pulletUnitCost, setPulletUnitCost] = React.useState("83000");
  const [estSalvageBirds, setEstSalvageBirds] = React.useState("4571");
  const [estSalvagePrice, setEstSalvagePrice] = React.useState("35000");
  const [weekAdaptStart, setWeekAdaptStart] = React.useState("17");
  const [weekAdaptEnd, setWeekAdaptEnd] = React.useState("24");
  const [weekPeakStart, setWeekPeakStart] = React.useState("25");
  const [weekPeakEnd, setWeekPeakEnd] = React.useState("110");
  const [acquisitionMode, setAcquisitionMode] = React.useState<"PAYABLE" | "CASH" | "OPENING_EQUITY">("PAYABLE");
  const [openingFeedKg, setOpeningFeedKg] = React.useState("0");
  const [openingFeedCostPerKg, setOpeningFeedCostPerKg] = React.useState("7500");

  // Form Coop
  const [newCoopCode, setNewCoopCode] = React.useState("");
  const [newCoopName, setNewCoopName] = React.useState("");
  const [newCoopCap, setNewCoopCap] = React.useState("5000");

  // Form Schedule
  const [edAdaptStart, setEdAdaptStart] = React.useState("17");
  const [edAdaptEnd, setEdAdaptEnd] = React.useState("24");
  const [edPeakStart, setEdPeakStart] = React.useState("25");
  const [edPeakEnd, setEdPeakEnd] = React.useState("110");
  const [edReason, setEdReason] = React.useState("");

  // Form Depletion (Addendum #6: Wabah / Afkir Parsial)
  const [depType, setDepType] = React.useState<"ABNORMAL_MORTALITY" | "PARTIAL_CULL_SALE">("ABNORMAL_MORTALITY");
  const [depDate, setDepDate] = React.useState(todayWibIsoClient());
  const [depBirds, setDepBirds] = React.useState("500");
  const [depReason, setDepReason] = React.useState("");
  const [depSalePrice, setDepSalePrice] = React.useState("25000");
  const [depSettlement, setDepSettlement] = React.useState<"CASH" | "RECEIVABLE">("CASH");

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    try {
      const [bRes, cRes, invRes, whRes, prodRes] = await Promise.all([
        poultryApi.listBatches(),
        poultryApi.listCoops(),
        poultryApi.getInventory().catch(() => null),
        api<any>("GET", "/warehouses").catch(() => []),
        api<any>("GET", "/products?limit=200").catch(() => ({ items: [] })),
      ]);
      setBatches(Array.isArray(bRes) ? bRes : []);
      setCoops(Array.isArray(cRes) ? cRes : []);
      setInventory(invRes);
      const whList = Array.isArray(whRes) ? whRes : whRes?.items ?? [];
      setWarehouses(whList);
      if (!warehouseId && whList.length > 0) {
        setWarehouseId(String(whList[0].id));
      }
      const pList = Array.isArray(prodRes) ? prodRes : prodRes?.items ?? [];
      const feeds = pList.filter((p: any) => String(p.poultryItemType || "").toUpperCase() === "FEED");
      setFeedProducts(feeds);
      if (!feedProductId && feeds.length > 0) {
        setFeedProductId(String(feeds[0].id));
      }
    } catch (e: any) {
      toast(e?.message || "Gagal memuat data Layer Poultry.");
    } finally {
      setLoading(false);
    }
  }, [feedProductId, toast, warehouseId]);

  React.useEffect(() => {
    const t = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  const preview = React.useMemo(
    () =>
      previewBatchAmortization({
        initPopulation: Math.max(0, Math.round(num(initPopulation))),
        pulletUnitCost: Math.max(0, num(pulletUnitCost)),
        estSalvageBirds: Math.max(0, Math.round(num(estSalvageBirds))),
        estSalvagePrice: Math.max(0, num(estSalvagePrice)),
        weekPeakStart: Math.max(1, Math.round(num(weekPeakStart))),
        weekPeakEnd: Math.max(1, Math.round(num(weekPeakEnd))),
      }),
    [estSalvageBirds, estSalvagePrice, initPopulation, pulletUnitCost, weekPeakEnd, weekPeakStart],
  );

  const activeBatches = batches.filter((b) => b.status === "ACTIVE");
  const totalLiveBirds = activeBatches.reduce((s, b) => s + Number(b.livePopulation || 0), 0);
  const totalDailyAmort = activeBatches.reduce((s, b) => s + Number(b.dailyAmortAmount || 0), 0);
  const eggAIkat = Number(inventory?.eggs?.find((e) => e.gradeType === "GRADE_A")?.qtyIkat ?? 0);
  const eggBIkat = Number(inventory?.eggs?.find((e) => e.gradeType === "GRADE_B")?.qtyIkat ?? 0);
  const daysOfFeedLeft = inventory?.summary?.daysOfFeedLeft ?? null;

  const handleCreateBatch = async () => {
    if (!batchCode.trim() || !coopName.trim() || !warehouseId) {
      toast("Kode batch, nama kandang, dan gudang wajib diisi.");
      return;
    }
    setSubmitting(true);
    try {
      await poultryApi.createBatch({
        batchCode: batchCode.trim().toUpperCase(),
        strainType: strainType.trim() || undefined,
        coopName: coopName.trim(),
        warehouseId: Number(warehouseId),
        feedProductId: feedProductId ? Number(feedProductId) : undefined,
        intakeDate,
        initPopulation: Math.round(num(initPopulation)),
        pulletUnitCost: num(pulletUnitCost),
        estSalvageBirds: Math.round(num(estSalvageBirds)),
        estSalvagePrice: num(estSalvagePrice),
        weekAdaptStart: Math.round(num(weekAdaptStart)),
        weekAdaptEnd: Math.round(num(weekAdaptEnd)),
        weekPeakStart: Math.round(num(weekPeakStart)),
        weekPeakEnd: Math.round(num(weekPeakEnd)),
        acquisitionMode,
        openingFeedKg: num(openingFeedKg) > 0 ? num(openingFeedKg) : undefined,
        openingFeedCostPerKg: num(openingFeedCostPerKg) > 0 ? num(openingFeedCostPerKg) : undefined,
      });
      toast(`Batch ${batchCode.trim().toUpperCase()} berhasil dibuat (EVT-01 diposting).`);
      setSetupOpen(false);
      setBatchCode("");
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal membuat batch pullet.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateCoop = async () => {
    if (!newCoopCode.trim() || !newCoopName.trim()) {
      toast("Kode dan nama kandang wajib diisi.");
      return;
    }
    setSubmitting(true);
    try {
      await poultryApi.createCoop({
        code: newCoopCode.trim().toUpperCase(),
        name: newCoopName.trim(),
        capacityBirds: Math.round(num(newCoopCap)) || 5000,
        warehouseId: warehouseId ? Number(warehouseId) : undefined,
      });
      toast("Kandang baru berhasil ditambahkan.");
      setCoopOpen(false);
      setNewCoopCode("");
      setNewCoopName("");
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal menambah kandang.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateSchedule = async () => {
    if (!scheduleBatch) return;
    setSubmitting(true);
    try {
      await poultryApi.updateSchedule(scheduleBatch.id, {
        weekAdaptStart: Math.round(num(edAdaptStart)),
        weekAdaptEnd: Math.round(num(edAdaptEnd)),
        weekPeakStart: Math.round(num(edPeakStart)),
        weekPeakEnd: Math.round(num(edPeakEnd)),
        reason: edReason.trim() || undefined,
      });
      toast(`Jadwal minggu ${scheduleBatch.batchCode} diperbarui.`);
      setScheduleBatch(null);
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal mengubah jadwal batch.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordDepletion = async () => {
    if (!depletionBatch) return;
    if (!depReason.trim()) {
      toast("Alasan kejadian wabah/afkir parsial wajib diisi.");
      return;
    }
    setSubmitting(true);
    try {
      await poultryApi.recordDepletionEvent(depletionBatch.id, {
        eventDate: depDate,
        eventType: depType,
        affectedBirds: Math.round(num(depBirds)),
        reason: depReason.trim(),
        ...(depType === "PARTIAL_CULL_SALE"
          ? { salePricePerBird: num(depSalePrice), settlementMode: depSettlement }
          : {}),
      });
      toast(`Kejadian ${depType} tercatat (EVT-06 diposting & amortisasi dihitung ulang).`);
      setDepletionBatch(null);
      setDepReason("");
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal mencatat deplesi aset biologis.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View className="gap-4 pb-8">
      <PageHeader
        title="Peternakan Ayam Layer (PSAK 69)"
        subtitle="Manajemen siklus W13–W110, amortisasi aset biologis, stok telur & pakan terintegrasi GL."
        onRefresh={() => void loadAll()}
        action={
          <View className="flex-row flex-wrap gap-2">
            {canCreateBatch ? (
              <Button size="sm" variant="outline" onPress={() => setCoopOpen(true)}>
                <Plus size={15} />
                <Text>Kandang</Text>
              </Button>
            ) : null}
            {canEditAccounting ? (
              <Button size="sm" variant="outline" onPress={() => setCoaOpen(true)}>
                <BookOpen size={15} />
                <Text>Mapping COA</Text>
              </Button>
            ) : null}
            {canCreateBatch ? (
              <Button size="sm" onPress={() => setSetupOpen(true)}>
                <Plus size={15} color="#FFFFFF" />
                <Text>Setup Batch Pullet (W13)</Text>
              </Button>
            ) : null}
          </View>
        }
      />

      {/* Shortcut Alur 5 Tahap */}
      <View className="flex-row flex-wrap gap-2">
        <Button size="sm" variant="outline" onPress={() => router.push("/poultry/daily-logs" as any)}>
          <ClipboardList size={15} />
          <Text>2. Panen Kandang (2x/Hr)</Text>
        </Button>
        <Button size="sm" variant="outline" onPress={() => router.push("/poultry/sorting" as any)}>
          <Scale size={15} />
          <Text>3. Gudang Sortir & HPP</Text>
        </Button>
        <Button size="sm" variant="outline" onPress={() => router.push("/poultry/sales" as any)}>
          <ShoppingBag size={15} />
          <Text>4. PO & SJ Parsial B2B</Text>
        </Button>
        <Button size="sm" variant="outline" onPress={() => router.push("/poultry/analytics" as any)}>
          <BarChart3 size={15} />
          <Text>5. Analitik & Afkir W110</Text>
        </Button>
      </View>

      {/* KPI Strip Real-Time */}
      <KpiRow>
        <KpiCard
          label="Batch Aktif / Populasi"
          value={`${activeBatches.length} Batch`}
          hint={`${fmtNum(totalLiveBirds)} ekor hidup`}
          icon={Egg}
          tone="info"
        />
        {canSeePrice ? (
          <KpiCard
            label="Amortisasi Harian Aktif"
            value={rupiah(totalDailyAmort)}
            hint="Berlaku pada fase Puncak (W25–W110)"
            icon={CalendarClock}
            tone="info"
          />
        ) : null}
        <KpiCard
          label="Stok Telur Gudang"
          value={`${(eggAIkat + eggBIkat).toFixed(2)} Ikat`}
          hint={`Grade A: ${eggAIkat.toFixed(2)} | Grade B: ${eggBIkat.toFixed(2)}`}
          icon={Package}
          tone="success"
        />
        <KpiCard
          label="Est. Hari Stok Pakan"
          value={daysOfFeedLeft != null ? `${daysOfFeedLeft} Hari` : "-"}
          hint={`Stok: ${Number(inventory?.summary?.totalFeedStockKg ?? 0).toFixed(1)} Kg`}
          icon={AlertTriangle}
          tone={daysOfFeedLeft != null && daysOfFeedLeft < 7 ? "danger" : "warning"}
        />
      </KpiRow>

      {/* Daftar Batch */}
      <Panel
        title="Daftar Batch Pullet & Aset Biologis"
        subtitle={loading ? "Memuat batch..." : `${batches.length} batch terdaftar`}
        icon={Egg}
      >
        {batches.length === 0 && !loading ? (
          <EmptyState
            title="Belum ada Batch Pullet"
            text="Klik tombol 'Setup Batch Pullet (W13)' untuk memulai siklus produksi dan menjurnal EVT-01."
          />
        ) : (
          <View className="gap-3">
            {batches.map((b) => (
              <View
                key={b.id}
                className="rounded-xl border border-border/80 bg-background/50 p-4 gap-3"
              >
                <View className="flex-row flex-wrap items-start justify-between gap-2">
                  <View className="flex-1 min-w-[200px]">
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text className="text-base font-bold text-foreground">{b.batchCode}</Text>
                      <StatusBadge status={b.status === "ACTIVE" ? "AKTIF" : "SELESAI"} />
                      {b.strainType ? (
                        <Text className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary font-medium">
                          {b.strainType}
                        </Text>
                      ) : null}
                    </View>
                    <Text className="text-xs text-muted-foreground mt-1">
                      {b.coopName} · Gudang: {b.warehouse?.name ?? "-"} · Masuk: {tanggal(b.intakeDate)}
                    </Text>
                  </View>
                  <View className="flex-row flex-wrap gap-2">
                    {b.status === "ACTIVE" && canUpdateBatch ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onPress={() => {
                          setScheduleBatch(b);
                          setEdAdaptStart(String(b.weekAdaptStart));
                          setEdAdaptEnd(String(b.weekAdaptEnd));
                          setEdPeakStart(String(b.weekPeakStart));
                          setEdPeakEnd(String(b.weekPeakEnd));
                          setEdReason("");
                        }}
                      >
                        <Text>Ubah Jadwal</Text>
                      </Button>
                    ) : null}
                    {b.status === "ACTIVE" && canApproveDepletion ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onPress={() => {
                          setDepletionBatch(b);
                          setDepBirds("100");
                          setDepReason("");
                        }}
                      >
                        <Text>Wabah / Afkir Parsial</Text>
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => router.push(`/poultry/analytics?batchId=${b.id}` as any)}
                    >
                      <Text>Analitik</Text>
                    </Button>
                  </View>
                </View>

                <View className="flex-row flex-wrap gap-4 border-t border-border/60 pt-3">
                  <View className="min-w-[120px]">
                    <Text className="text-[11px] uppercase text-muted-foreground">Umur / Fase</Text>
                    <Text className="text-sm font-semibold text-foreground">
                      W{b.currentAgeWeeks ?? b.weekIntake} · {formatPhaseLabel(b.currentCyclePhase)}
                    </Text>
                  </View>
                  <View className="min-w-[120px]">
                    <Text className="text-[11px] uppercase text-muted-foreground">Populasi Hidup</Text>
                    <Text className="text-sm font-semibold text-foreground">
                      {fmtNum(b.livePopulation)} / {fmtNum(b.initPopulation)} ekor
                    </Text>
                  </View>
                  <View className="min-w-[140px]">
                    <Text className="text-[11px] uppercase text-muted-foreground">Jadwal Minggu</Text>
                    <Text className="text-sm font-semibold text-foreground">
                      Adapt W{b.weekAdaptStart}–W{b.weekAdaptEnd} · Puncak W{b.weekPeakStart}–W{b.weekPeakEnd} ({b.productiveDays} hr)
                    </Text>
                  </View>
                  {canSeePrice ? (
                    <>
                      <View className="min-w-[130px]">
                        <Text className="text-[11px] uppercase text-muted-foreground">Amortisasi / Hr</Text>
                        <Text className="text-sm font-semibold text-primary">
                          {rupiah(b.dailyAmortAmount)}
                        </Text>
                      </View>
                      <View className="min-w-[130px]">
                        <Text className="text-[11px] uppercase text-muted-foreground">Nilai Buku Aset</Text>
                        <Text className="text-sm font-semibold text-foreground">
                          {rupiah(b.remainingBookValue ?? b.totalPulletCost)}
                        </Text>
                      </View>
                    </>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        )}
      </Panel>

      {/* Master Kandang Ringkas */}
      <Panel title="Master Kandang" subtitle={`${coops.length} kandang terdaftar`}>
        <View className="flex-row flex-wrap gap-2">
          {coops.map((c) => (
            <View
              key={c.id}
              className="rounded-xl border border-border/70 bg-background/60 px-3 py-2 min-w-[180px]"
            >
              <Text className="text-sm font-semibold text-foreground">
                {c.code} — {c.name}
              </Text>
              <Text className="text-xs text-muted-foreground">
                Kapasitas {fmtNum(c.capacityBirds)} ekor · {c.warehouse?.name ?? "Belum link gudang"}
              </Text>
            </View>
          ))}
        </View>
      </Panel>

      {/* Dialog 1: Setup Batch Pullet (W13) */}
      <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Setup Batch Pullet Baru (W13 — EVT-01)</DialogTitle>
            <DialogDescription>
              Kapitalisasi aset biologis (1510) dengan durasi produktif inklusif (W25–W110 = 602 hari).
            </DialogDescription>
          </DialogHeader>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View className="gap-3 py-2">
              <View className="flex-row flex-wrap gap-3">
                <View className="flex-1 min-w-[180px]">
                  <FormField label="Kode Batch" required>
                    <Input value={batchCode} onChangeText={setBatchCode} placeholder="BATCH-2026-A1" />
                  </FormField>
                </View>
                <View className="flex-1 min-w-[180px]">
                  <FormField label="Strain Bibit">
                    <Input value={strainType} onChangeText={setStrainType} placeholder="ISA Brown / Lohmann" />
                  </FormField>
                </View>
              </View>

              <View className="flex-row flex-wrap gap-3">
                <View className="flex-1 min-w-[180px]">
                  <FormField label="Nama Kandang" required>
                    <Input value={coopName} onChangeText={setCoopName} placeholder="Kandang Layer A" />
                  </FormField>
                </View>
                <View className="flex-1 min-w-[180px]">
                  <FormField label="Tanggal Masuk (YYYY-MM-DD)" required>
                    <Input value={intakeDate} onChangeText={setIntakeDate} placeholder="2026-03-01" />
                  </FormField>
                </View>
              </View>

              <FormField label="Gudang Penyimpanan Pakan & Telur" required>
                <View className="flex-row flex-wrap gap-2">
                  {warehouses.map((w) => (
                    <Chip
                      key={w.id}
                      label={w.name}
                      active={warehouseId === String(w.id)}
                      onPress={() => setWarehouseId(String(w.id))}
                    />
                  ))}
                </View>
              </FormField>

              {feedProducts.length > 0 ? (
                <FormField label="Produk Pakan Default">
                  <View className="flex-row flex-wrap gap-2">
                    {feedProducts.map((p) => (
                      <Chip
                        key={p.id}
                        label={`${p.sku} — ${p.name}`}
                        active={feedProductId === String(p.id)}
                        onPress={() => setFeedProductId(String(p.id))}
                      />
                    ))}
                  </View>
                </FormField>
              ) : null}

              <View className="flex-row flex-wrap gap-3">
                <View className="flex-1 min-w-[140px]">
                  <FormField label="Populasi Awal (Ekor)" required>
                    <Input value={initPopulation} onChangeText={setInitPopulation} keyboardType="numeric" />
                  </FormField>
                </View>
                <View className="flex-1 min-w-[140px]">
                  <FormField label="Harga Beli / Ekor (Rp)" required>
                    <Input value={pulletUnitCost} onChangeText={setPulletUnitCost} keyboardType="numeric" />
                  </FormField>
                </View>
              </View>

              <View className="flex-row flex-wrap gap-3">
                <View className="flex-1 min-w-[140px]">
                  <FormField label="Est. Ekor Afkir (W110)" required>
                    <Input value={estSalvageBirds} onChangeText={setEstSalvageBirds} keyboardType="numeric" />
                  </FormField>
                </View>
                <View className="flex-1 min-w-[140px]">
                  <FormField label="Est. Harga Afkir / Ekor (Rp)" required>
                    <Input value={estSalvagePrice} onChangeText={setEstSalvagePrice} keyboardType="numeric" />
                  </FormField>
                </View>
              </View>

              <View className="flex-row flex-wrap gap-2">
                <View className="flex-1 min-w-[80px]">
                  <FormField label="Adapt Mulai (W)">
                    <Input value={weekAdaptStart} onChangeText={setWeekAdaptStart} keyboardType="numeric" />
                  </FormField>
                </View>
                <View className="flex-1 min-w-[80px]">
                  <FormField label="Adapt Akhir (W)">
                    <Input value={weekAdaptEnd} onChangeText={setWeekAdaptEnd} keyboardType="numeric" />
                  </FormField>
                </View>
                <View className="flex-1 min-w-[80px]">
                  <FormField label="Puncak Mulai (W)">
                    <Input value={weekPeakStart} onChangeText={setWeekPeakStart} keyboardType="numeric" />
                  </FormField>
                </View>
                <View className="flex-1 min-w-[80px]">
                  <FormField label="Puncak Akhir (W)">
                    <Input value={weekPeakEnd} onChangeText={setWeekPeakEnd} keyboardType="numeric" />
                  </FormField>
                </View>
              </View>

              <FormField label="Sumber Perolehan (Kredit EVT-01)">
                <View className="flex-row flex-wrap gap-2">
                  {(["PAYABLE", "CASH", "OPENING_EQUITY"] as const).map((m) => (
                    <Chip
                      key={m}
                      label={m === "PAYABLE" ? "Hutang Usaha (AP)" : m === "CASH" ? "Kas / Bank" : "Saldo Awal Ekuitas"}
                      active={acquisitionMode === m}
                      onPress={() => setAcquisitionMode(m)}
                    />
                  ))}
                </View>
              </FormField>

              <View className="flex-row flex-wrap gap-3">
                <View className="flex-1 min-w-[140px]">
                  <FormField label="Saldo Awal Pakan (Kg, opsional)">
                    <Input value={openingFeedKg} onChangeText={setOpeningFeedKg} keyboardType="decimal-pad" />
                  </FormField>
                </View>
                <View className="flex-1 min-w-[140px]">
                  <FormField label="Harga Pakan / Kg (Rp)">
                    <Input value={openingFeedCostPerKg} onChangeText={setOpeningFeedCostPerKg} keyboardType="numeric" />
                  </FormField>
                </View>
              </View>

              {/* Live Preview 602 Hari */}
              <View className="rounded-xl border border-primary/40 bg-primary/10 p-3 gap-1">
                <Text className="text-xs font-semibold text-primary">Live Preview Amortisasi PSAK 69</Text>
                <Text className="text-xs text-foreground">
                  Modal Pullet: {rupiah(preview.totalPulletCost)} · Est. Nilai Afkir: {rupiah(preview.estSalvageValue)}
                </Text>
                <Text className="text-xs text-foreground">
                  Dasar Penyusutan: {rupiah(preview.depreciableBase)} ÷ {preview.productiveDays} hari ({preview.productiveWeeks} mgg)
                </Text>
                <Text className="text-sm font-bold text-primary">
                  Amortisasi Harian: {rupiah(preview.dailyAmortAmount)} / hari
                </Text>
              </View>
            </View>
          </ScrollView>
          <DialogFooter>
            <Button variant="outline" onPress={() => setSetupOpen(false)}>
              <Text>Batal</Text>
            </Button>
            <Button disabled={submitting} onPress={() => void handleCreateBatch()}>
              <Text>{submitting ? "Menyimpan..." : "Simpan & Posting EVT-01"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 2: Tambah Kandang */}
      <Dialog open={coopOpen} onOpenChange={setCoopOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah Master Kandang</DialogTitle>
          </DialogHeader>
          <View className="gap-3 py-2">
            <FormField label="Kode Kandang" required>
              <Input value={newCoopCode} onChangeText={setNewCoopCode} placeholder="KANDANG-B" />
            </FormField>
            <FormField label="Nama Kandang" required>
              <Input value={newCoopName} onChangeText={setNewCoopName} placeholder="Kandang Layer B" />
            </FormField>
            <FormField label="Kapasitas (Ekor)">
              <Input value={newCoopCap} onChangeText={setNewCoopCap} keyboardType="numeric" />
            </FormField>
          </View>
          <DialogFooter>
            <Button variant="outline" onPress={() => setCoopOpen(false)}>
              <Text>Batal</Text>
            </Button>
            <Button disabled={submitting} onPress={() => void handleCreateCoop()}>
              <Text>Simpan</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 3: Ubah Jadwal Minggu */}
      <Dialog open={Boolean(scheduleBatch)} onOpenChange={(v) => !v && setScheduleBatch(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ubah Jadwal Minggu — {scheduleBatch?.batchCode}</DialogTitle>
            <DialogDescription>
              Sisa amortisasi harian otomatis dihitung ulang untuk sisa hari produktif.
            </DialogDescription>
          </DialogHeader>
          <View className="gap-3 py-2">
            <View className="flex-row gap-2">
              <View className="flex-1">
                <FormField label="Adapt Mulai (W)">
                  <Input value={edAdaptStart} onChangeText={setEdAdaptStart} keyboardType="numeric" />
                </FormField>
              </View>
              <View className="flex-1">
                <FormField label="Adapt Akhir (W)">
                  <Input value={edAdaptEnd} onChangeText={setEdAdaptEnd} keyboardType="numeric" />
                </FormField>
              </View>
            </View>
            <View className="flex-row gap-2">
              <View className="flex-1">
                <FormField label="Puncak Mulai (W)">
                  <Input value={edPeakStart} onChangeText={setEdPeakStart} keyboardType="numeric" />
                </FormField>
              </View>
              <View className="flex-1">
                <FormField label="Puncak Akhir (W)">
                  <Input value={edPeakEnd} onChangeText={setEdPeakEnd} keyboardType="numeric" />
                </FormField>
              </View>
            </View>
            <FormField label="Alasan Perubahan">
              <Input value={edReason} onChangeText={setEdReason} placeholder="Contoh: Perpanjangan masa produksi s/d W115" />
            </FormField>
          </View>
          <DialogFooter>
            <Button variant="outline" onPress={() => setScheduleBatch(null)}>
              <Text>Batal</Text>
            </Button>
            <Button disabled={submitting} onPress={() => void handleUpdateSchedule()}>
              <Text>{submitting ? "Menyimpan..." : "Simpan Jadwal"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 4: Wabah / Afkir Parsial (Addendum #6 — EVT-06) */}
      <Dialog open={Boolean(depletionBatch)} onOpenChange={(v) => !v && setDepletionBatch(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Catat Wabah / Afkir Parsial — {depletionBatch?.batchCode}</DialogTitle>
            <DialogDescription>
              Menghapus proporsional Aset Biologis (1510) & Akum. Amortisasi (1511) via EVT-06 serta menghitung ulang amortisasi harian.
            </DialogDescription>
          </DialogHeader>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View className="gap-3 py-2">
              <FormField label="Jenis Kejadian">
                <View className="flex-row flex-wrap gap-2">
                  <Chip
                    label="Mortalitas Wabah (Write-Off)"
                    active={depType === "ABNORMAL_MORTALITY"}
                    onPress={() => setDepType("ABNORMAL_MORTALITY")}
                  />
                  <Chip
                    label="Afkir Parsial (Dijual)"
                    active={depType === "PARTIAL_CULL_SALE"}
                    onPress={() => setDepType("PARTIAL_CULL_SALE")}
                  />
                </View>
              </FormField>
              <View className="flex-row gap-2">
                <View className="flex-1">
                  <FormField label="Tanggal (YYYY-MM-DD)" required>
                    <Input value={depDate} onChangeText={setDepDate} />
                  </FormField>
                </View>
                <View className="flex-1">
                  <FormField label="Jumlah Ekor" required>
                    <Input value={depBirds} onChangeText={setDepBirds} keyboardType="numeric" />
                  </FormField>
                </View>
              </View>
              <FormField label="Penyebab / Keterangan" required>
                <Input value={depReason} onChangeText={setDepReason} placeholder="Contoh: Wabah ND / Afkir ayam sakit" />
              </FormField>
              {depType === "PARTIAL_CULL_SALE" ? (
                <>
                  <FormField label="Harga Jual / Ekor (Rp)" required>
                    <Input value={depSalePrice} onChangeText={setDepSalePrice} keyboardType="numeric" />
                  </FormField>
                  <FormField label="Penyelesaian Pembayaran">
                    <View className="flex-row gap-2">
                      <Chip label="Tunai / Bank" active={depSettlement === "CASH"} onPress={() => setDepSettlement("CASH")} />
                      <Chip label="Piutang (Auto InvoiceOut)" active={depSettlement === "RECEIVABLE"} onPress={() => setDepSettlement("RECEIVABLE")} />
                    </View>
                  </FormField>
                </>
              ) : null}
            </View>
          </ScrollView>
          <DialogFooter>
            <Button variant="outline" onPress={() => setDepletionBatch(null)}>
              <Text>Batal</Text>
            </Button>
            <Button disabled={submitting} onPress={() => void handleRecordDepletion()}>
              <Text>{submitting ? "Memproses..." : "Posting EVT-06"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog 5: Mapping COA Poultry */}
      <Dialog open={coaOpen} onOpenChange={setCoaOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Mapping Akun COA — Layer Poultry</DialogTitle>
            <DialogDescription>
              Sesuaikan kode akun PSAK 69 sesuai Bagan Akun perusahaan Anda.
            </DialogDescription>
          </DialogHeader>
          <PoultryCoaMappingPanel compact />
          <DialogFooter>
            <Button variant="outline" onPress={() => setCoaOpen(false)}>
              <Text>Tutup</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}
