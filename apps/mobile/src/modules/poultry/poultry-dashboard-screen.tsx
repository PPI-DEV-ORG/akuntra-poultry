import * as React from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Edit2,
  Egg,
  Eye,
  Package,
  Plus,
  Scale,
  Search,
  ShoppingBag,
  Trash2,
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
import { PoultryCoopTableSelect } from "@/components/akuntra/document-selects";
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
import { number as fmtNum, rupiah, tanggal } from "@/lib/format";
import { api, poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import { PoultryCoaMappingPanel } from "./poultry-coa-mapping-panel";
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
  formatPhaseLabel,
  formatThousands,
  normalizeUnitSettings,
  num,
  numMoney,
  previewBatchAmortization,
  todayWibIsoClient,
  type PoultryUnitSettings,
} from "./poultry-utils";
import type { LpBatch, LpCoop, LpInventorySnapshot, LpStrain } from "./types";

const SETUP_STEPS: WizardStepDef[] = [
  {
    title: "Kandang",
    hint: "Tentukan kode kelompok ayam, jenis ayam, lokasi kandang, dan tanggal ayam masuk.",
  },
  {
    title: "Jumlah & Harga",
    hint: "Masukkan jumlah ayam masuk, harga beli per ekor, serta cara bayarnya.",
  },
  {
    title: "Cek & Simpan",
    hint: "Periksa kembali semua data di bawah ini sebelum ayam resmi dicatat masuk kandang.",
  },
];

export function PoultryDashboardScreen() {
  const router = useRouter();
  const { isMobile } = useBreakpoint();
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
  const [loading, setLoading] = React.useState(true);
  const [batchQuery, setBatchQuery] = React.useState("");
  const [batchStatusFilter, setBatchStatusFilter] = React.useState<"ALL" | "ACTIVE" | "CLOSED">("ALL");
  const [batchDateFilter, setBatchDateFilter] = React.useState("");
  const [batchPage, setBatchPage] = React.useState(1);
  const [batchPageSize, setBatchPageSize] = React.useState(5);
  const [workflowOpen, setWorkflowOpen] = React.useState<boolean>(() => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      try {
        const saved = window.localStorage.getItem("akuntra_poultry_workflow_open");
        if (saved === "0" || saved === "false") return false;
      } catch {
        // ignore storage error
      }
    }
    return true;
  });

  React.useEffect(() => {
    if (Platform.OS !== "web") {
      AsyncStorage.getItem("akuntra_poultry_workflow_open")
        .then((saved) => {
          if (saved === "0" || saved === "false") setWorkflowOpen(false);
        })
        .catch(() => {});
    }
  }, []);

  const toggleWorkflowOpen = React.useCallback(() => {
    setWorkflowOpen((prev) => {
      const next = !prev;
      const val = next ? "1" : "0";
      if (Platform.OS === "web" && typeof window !== "undefined") {
        try {
          window.localStorage.setItem("akuntra_poultry_workflow_open", val);
        } catch {
          // ignore
        }
      } else {
        AsyncStorage.setItem("akuntra_poultry_workflow_open", val).catch(() => {});
      }
      return next;
    });
  }, []);

  // Dialog states
  const [setupOpen, setSetupOpen] = React.useState(false);
  const [setupStep, setSetupStep] = React.useState(0);
  const [showAdvancedWeeks, setShowAdvancedWeeks] = React.useState(false);
  const [showOpeningFeed, setShowOpeningFeed] = React.useState(false);
  const [suppliers, setSuppliers] = React.useState<{ id: number; name: string }[]>([]);
  const [unitSettings, setUnitSettings] = React.useState<PoultryUnitSettings>(
    DEFAULT_POULTRY_UNIT_SETTINGS,
  );
  const [supplierId, setSupplierId] = React.useState("");
  const [coopOpen, setCoopOpen] = React.useState(false);
  const [strainOpen, setStrainOpen] = React.useState(false);
  const [strains, setStrains] = React.useState<LpStrain[]>([]);
  const [editingStrainId, setEditingStrainId] = React.useState<number | null>(null);
  const [newStrainCode, setNewStrainCode] = React.useState("");
  const [newStrainName, setNewStrainName] = React.useState("");
  const [flockPrefix, setFlockPrefix] = React.useState("FLOCK-");
  const [flockDigits, setFlockDigits] = React.useState("4");
  const [flockNextNumber, setFlockNextNumber] = React.useState("1");
  const [coaOpen, setCoaOpen] = React.useState(false);
  const [scheduleBatch, setScheduleBatch] = React.useState<LpBatch | null>(null);
  const [depletionBatch, setDepletionBatch] = React.useState<LpBatch | null>(null);
  const [amortBatch, setAmortBatch] = React.useState<LpBatch | null>(null);
  const [detailBatch, setDetailBatch] = React.useState<LpBatch | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Form Setup Batch W13
  const [batchCode, setBatchCode] = React.useState("");
  const [strainId, setStrainId] = React.useState<number | null>(null);
  const [strainType, setStrainType] = React.useState("ISA Brown");
  const [coopName, setCoopName] = React.useState("Kandang Layer A");
  const [warehouseId, setWarehouseId] = React.useState("");
  const [feedProductId, setFeedProductId] = React.useState("");
  const [intakeDate, setIntakeDate] = React.useState(todayWibIsoClient());
  const [initPopulation, setInitPopulation] = React.useState("5000");
  const [pulletUnitCost, setPulletUnitCost] = React.useState("83.000");
  const [estSalvageBirds, setEstSalvageBirds] = React.useState("4571");
  const [estSalvagePrice, setEstSalvagePrice] = React.useState("35.000");
  const [dailyAmortOverride, setDailyAmortOverride] = React.useState("");
  const [weekAdaptStart, setWeekAdaptStart] = React.useState("17");
  const [weekAdaptEnd, setWeekAdaptEnd] = React.useState("23");
  const [weekPeakStart, setWeekPeakStart] = React.useState("24");
  const [weekPeakEnd, setWeekPeakEnd] = React.useState("110");
  const [acquisitionMode, setAcquisitionMode] = React.useState<"PAYABLE" | "CASH" | "OPENING_EQUITY">("PAYABLE");
  const [openingFeedKg, setOpeningFeedKg] = React.useState("0");
  const [openingFeedCostPerKg, setOpeningFeedCostPerKg] = React.useState("7.500");

  // Form Coop
  const [editingCoopId, setEditingCoopId] = React.useState<number | null>(null);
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
  const [depSalePrice, setDepSalePrice] = React.useState("25.000");
  const [depSettlement, setDepSettlement] = React.useState<"CASH" | "RECEIVABLE">("CASH");

  // Form Amortisasi Manual
  const [amortDate, setAmortDate] = React.useState(todayWibIsoClient());
  const [amortAmount, setAmortAmount] = React.useState("");
  const [amortNotes, setAmortNotes] = React.useState("");

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    try {
      const [bRes, cRes, invRes, whRes, prodRes, supRes, unitRes, stRes, fnRes] = await Promise.all([
        poultryApi.listBatches(),
        poultryApi.listCoops(),
        poultryApi.getInventory().catch(() => null),
        api<any>("GET", "/warehouses").catch(() => []),
        api<any>("GET", "/products?limit=200").catch(() => ({ items: [] })),
        api<any>("GET", "/suppliers?limit=100").catch(() => ({ items: [] })),
        poultryApi.getUnitSettings().catch(() => null),
        poultryApi.listStrains().catch(() => []),
        poultryApi.getFlockNumberSettings().catch(() => null),
      ]);
      if (unitRes) setUnitSettings(normalizeUnitSettings(unitRes));
      const sList = Array.isArray(stRes) ? stRes : [];
      setStrains(sList);
      if (!strainId && sList.length > 0) {
        setStrainId(sList[0].id);
        setStrainType(sList[0].name);
      }
      if (fnRes) {
        setFlockPrefix(fnRes.prefix || "FLOCK-");
        setFlockDigits(String(fnRes.digits || 4));
        setFlockNextNumber(String(fnRes.nextNumber || 1));
      }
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
      if (!feedProductId && feeds.length > 0) {
        setFeedProductId(String(feeds[0].id));
      }
      const supList = Array.isArray(supRes) ? supRes : supRes?.items ?? [];
      setSuppliers(supList);
    } catch (e: any) {
      toast(e?.message || "Gagal memuat data peternakan.", "danger");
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
        pulletUnitCost: Math.max(0, numMoney(pulletUnitCost)),
        estSalvageBirds: Math.max(0, Math.round(num(estSalvageBirds))),
        estSalvagePrice: Math.max(0, numMoney(estSalvagePrice)),
        weekPeakStart: Math.max(1, Math.round(num(weekPeakStart))),
        weekPeakEnd: Math.max(1, Math.round(num(weekPeakEnd))),
      }),
    [estSalvageBirds, estSalvagePrice, initPopulation, pulletUnitCost, weekPeakEnd, weekPeakStart],
  );

  const activeBatches = batches.filter((b) => b.status === "ACTIVE");
  const filteredBatches = React.useMemo(() => {
    const q = batchQuery.trim().toLowerCase();
    return batches.filter((b) => {
      if (batchStatusFilter !== "ALL" && b.status !== batchStatusFilter) return false;
      if (batchDateFilter && String(b.intakeDate).slice(0, 10) !== batchDateFilter) return false;
      if (!q) return true;
      return (
        b.batchCode.toLowerCase().includes(q) ||
        b.coopName.toLowerCase().includes(q) ||
        String(b.strainType ?? "").toLowerCase().includes(q)
      );
    });
  }, [batchDateFilter, batchQuery, batchStatusFilter, batches]);
  const totalLiveBirds = activeBatches.reduce((s, b) => s + Number(b.livePopulation || 0), 0);
  const totalDailyAmort = activeBatches.reduce((s, b) => s + Number(b.dailyAmortAmount || 0), 0);
  const eggAInv = inventory?.eggs?.find((e) => e.gradeType === "GRADE_A");
  const eggBInv = inventory?.eggs?.find((e) => e.gradeType === "GRADE_B");
  const eggAIkat = Number(eggAInv?.qtyIkat ?? 0);
  const eggBIkat = Number(eggBInv?.qtyIkat ?? 0);
  const eggAKg = Number(eggAInv?.qtyKg ?? 0);
  const eggBKg = Number(eggBInv?.qtyKg ?? 0);
  const daysOfFeedLeft = inventory?.summary?.daysOfFeedLeft ?? null;

  const openSetupWizard = () => {
    setSetupStep(0);
    setShowAdvancedWeeks(false);
    setSetupOpen(true);
  };

  const handleSetupNext = () => {
    if (setupStep === 0) {
      if (!batchCode.trim()) {
        toast("Isi dulu Kode Kelompok Ayam (contoh: BATCH-2026-01).", "warning");
        return;
      }
      if (!coopName.trim()) {
        toast("Pilih atau tulis Nama Kandang tempat ayam masuk.", "warning");
        return;
      }
      if (!warehouseId) {
        toast("Pilih Gudang Penyimpanan terlebih dahulu.", "warning");
        return;
      }
      if (!intakeDate.trim()) {
        toast("Isi Tanggal Ayam Masuk.", "warning");
        return;
      }
      setSetupStep(1);
      return;
    }
    if (setupStep === 1) {
      const pop = Math.round(num(initPopulation));
      const unitCost = numMoney(pulletUnitCost);
      if (pop <= 0) {
        toast("Jumlah ayam masuk harus lebih dari 0 ekor.", "warning");
        return;
      }
      if (unitCost <= 0) {
        toast("Harga beli per ekor harus lebih dari Rp 0.", "warning");
        return;
      }
      setSetupStep(2);
    }
  };

  const handleCreateBatch = async () => {
    if (!batchCode.trim() || !coopName.trim() || !warehouseId) {
      toast("Kode kelompok, nama kandang, dan gudang wajib diisi.", "warning");
      return;
    }
    setSubmitting(true);
    try {
      await poultryApi.createBatch({
        batchCode: batchCode.trim().toUpperCase(),
        ...(strainId ? { strainId } : {}),
        strainType: strainType.trim() || undefined,
        coopName: coopName.trim(),
        warehouseId: Number(warehouseId),
        feedProductId: feedProductId ? Number(feedProductId) : undefined,
        supplierId: supplierId ? Number(supplierId) : undefined,
        intakeDate,
        initPopulation: Math.round(num(initPopulation)),
        pulletUnitCost: numMoney(pulletUnitCost),
        estSalvageBirds: Math.round(num(estSalvageBirds)),
        estSalvagePrice: numMoney(estSalvagePrice),
        dailyAmortAmountOverride:
          numMoney(dailyAmortOverride) > 0 ? numMoney(dailyAmortOverride) : undefined,
        weekAdaptStart: Math.round(num(weekAdaptStart)),
        weekAdaptEnd: Math.round(num(weekAdaptEnd)),
        weekPeakStart: Math.round(num(weekPeakStart)),
        weekPeakEnd: Math.round(num(weekPeakEnd)),
        acquisitionMode,
        openingFeedKg: showOpeningFeed && num(openingFeedKg) > 0 ? num(openingFeedKg) : undefined,
        openingFeedCostPerKg:
          showOpeningFeed && numMoney(openingFeedCostPerKg) > 0
            ? numMoney(openingFeedCostPerKg)
            : undefined,
      });
      toast(`Ayam kelompok ${batchCode.trim().toUpperCase()} berhasil masuk kandang.`);
      setSetupOpen(false);
      setSetupStep(0);
      setBatchCode("");
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal menyimpan data ayam baru.", "danger");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateCoop = async () => {
    if (!newCoopCode.trim() || !newCoopName.trim()) {
      toast("Kode dan nama kandang wajib diisi.", "warning");
      return;
    }
    setSubmitting(true);
    try {
      if (editingCoopId) {
        await poultryApi.updateCoop(editingCoopId, {
          code: newCoopCode.trim().toUpperCase(),
          name: newCoopName.trim(),
          capacityBirds: Math.round(num(newCoopCap)) || 5000,
          warehouseId: warehouseId ? Number(warehouseId) : undefined,
        });
        toast("Data kandang berhasil diperbarui.");
      } else {
        await poultryApi.createCoop({
          code: newCoopCode.trim().toUpperCase(),
          name: newCoopName.trim(),
          capacityBirds: Math.round(num(newCoopCap)) || 5000,
          warehouseId: warehouseId ? Number(warehouseId) : undefined,
        });
        toast("Kandang baru berhasil ditambahkan.");
      }
      setEditingCoopId(null);
      setNewCoopCode("");
      setNewCoopName("");
      setNewCoopCap("5000");
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal menyimpan data kandang.", "danger");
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
      toast(`Jadwal umur ${scheduleBatch.batchCode} diperbarui.`);
      setScheduleBatch(null);
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal mengubah jadwal umur ayam.", "danger");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordDepletion = async () => {
    if (!depletionBatch) return;
    if (!depReason.trim()) {
      toast("Alasan kejadian sakit/wabah atau jual afkir wajib diisi.", "warning");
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
          ? { salePricePerBird: numMoney(depSalePrice), settlementMode: depSettlement }
          : {}),
      });
      toast("Kejadian pengurangan ayam berhasil dicatat & pembukuan diperbarui.");
      setDepletionBatch(null);
      setDepReason("");
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal mencatat pengurangan ayam.", "danger");
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualAmortize = async () => {
    if (!amortBatch) return;
    const nominal = numMoney(amortAmount);
    if (nominal <= 0) {
      toast("Nominal amortisasi harus lebih dari Rp 0.", "warning");
      return;
    }
    setSubmitting(true);
    try {
      const res = await poultryApi.amortizeBatch(amortBatch.id, {
        amortDate,
        amount: nominal,
        notes: amortNotes.trim() || undefined,
      });
      toast(`Amortisasi ${rupiah(res.appliedAmount ?? nominal)} berhasil dicatat & dijurnal.`);
      setAmortBatch(null);
      setAmortNotes("");
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal mencatat amortisasi manual.", "danger");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedWarehouseName =
    warehouses.find((w) => String(w.id) === warehouseId)?.name || "-";
  const acquisitionLabel =
    acquisitionMode === "PAYABLE"
      ? "Hutang ke Supplier (Bayar Nanti)"
      : acquisitionMode === "CASH"
        ? "Bayar Tunai / Transfer Langsung"
        : "Saldo Awal (Ayam Sudah Ada)";

  const dailyWorkflowCards = [
    {
      step: "1",
      title: "Catat Panen & Kasih Makan",
      desc: "Isi telur pagi/sore, pakan dari gudang, ayam mati, & perawatan kandang.",
      route: "/poultry/daily-logs",
      icon: ClipboardList,
    },
    {
      step: "2",
      title: "Timbang & Sortir Telur",
      desc: "Timbang Grade A & B di gudang (1 Ikat = 15 Kg) lalu kunci stok.",
      route: "/poultry/sorting",
      icon: Scale,
    },
    {
      step: "3",
      title: "Jual & Kirim Telur",
      desc: "Buat pesanan pembeli (PO) dan terbitkan surat jalan pengiriman.",
      route: "/poultry/sales",
      icon: ShoppingBag,
    },
    {
      step: "4",
      title: "Laporan & Tutup Siklus",
      desc: "Lihat untung-rugi kandang, unduh Excel, atau tutup ayam afkir.",
      route: "/poultry/analytics",
      icon: BarChart3,
    },
  ];

  return (
    <View className="gap-4 pb-8">
      <PageHeader
        title="Peternakan Ayam Petelur"
        subtitle="Pilih pekerjaan harian di bawah sesuai urutan agar tidak ada langkah yang terlewat."
        onRefresh={() => void loadAll()}
        action={
          <>
            {canCreateBatch ? (
              <>
                <Button size="sm" variant="outline" onPress={() => setCoopOpen(true)}>
                  <Plus size={14} />
                  <Text>Master Kandang</Text>
                </Button>
                <Button size="sm" variant="outline" onPress={() => setStrainOpen(true)}>
                  <Text>Master Strain & Flock</Text>
                </Button>
              </>
            ) : null}
            {canEditAccounting ? (
              <Button size="sm" variant="outline" onPress={() => setCoaOpen(true)}>
                <BookOpen size={14} />
                <Text>Atur Akun</Text>
              </Button>
            ) : null}
            {canCreateBatch ? (
              <Button size="sm" onPress={openSetupWizard}>
                <Plus size={14} color="#FFFFFF" />
                <Text>Tambah Ayam Baru</Text>
              </Button>
            ) : null}
          </>
        }
      />

      {/* 4 Kartu Alur Kerja Harian Bernomor Besar */}
      <Panel
        title="Mau Kerjakan Apa Hari Ini?"
        subtitle="Ikuti urutan 1 sampai 4 untuk kegiatan harian kandang dan gudang."
        pad={workflowOpen}
        right={
          <Button
            size="sm"
            variant="ghost"
            accessibilityLabel={workflowOpen ? "Tutup panduan harian" : "Buka panduan harian"}
            onPress={toggleWorkflowOpen}
            className="h-8 px-2"
          >
            {workflowOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            <Text className="text-xs">{workflowOpen ? "Tutup" : "Buka"}</Text>
          </Button>
        }
      >
        {workflowOpen ? (
          <View className={isMobile ? "gap-2.5" : "flex-row flex-wrap gap-3"}>
            {dailyWorkflowCards.map((item) => {
              const IconComp = item.icon;
              return (
                <Pressable
                  key={item.step}
                  onPress={() => router.push(item.route as any)}
                  className={
                    isMobile
                      ? "w-full rounded-xl border border-border/80 bg-background/60 p-3 gap-1.5"
                      : "min-w-[210px] flex-1 rounded-xl border border-border/80 bg-background/60 p-3 gap-1.5"
                  }
                >
                  <View className="flex-row items-center justify-between">
                    <View className="size-6 rounded-full bg-primary items-center justify-center">
                      <Text className="text-xs font-bold text-white">{item.step}</Text>
                    </View>
                    <IconComp size={16} color="#01A481" />
                  </View>
                  <Text className="text-sm font-semibold text-foreground">{item.title}</Text>
                  <Text className="text-xs text-muted-foreground leading-4">{item.desc}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </Panel>

      {/* Ringkasan Kondisi Kandang & Gudang */}
      <View className="gap-3">
        <KpiRow>
          <KpiCard
            label="Ayam Hidup Saat Ini"
            value={`${fmtNum(totalLiveBirds)} ekor`}
            hint={`${activeBatches.length} kelompok ayam aktif`}
            icon={Egg}
            tone="info"
          />
          <KpiCard
            label="Stok Pakan di Gudang"
            value={`${fmtNum(inventory?.summary?.totalFeedStockKg ?? 0)} Kg`}
            hint={
              daysOfFeedLeft != null
                ? `Cukup untuk sekitar ${daysOfFeedLeft} hari`
                : "Belum ada stok pakan"
            }
            icon={Package}
            tone={daysOfFeedLeft != null && daysOfFeedLeft <= 3 ? "danger" : "info"}
          />
          {canSeePrice ? (
            <KpiCard
              label="Biaya Susut Ayam / Hari"
              value={rupiah(totalDailyAmort)}
              hint="Otomatis masuk hitungan modal telur"
              icon={CalendarClock}
              tone="info"
            />
          ) : null}
        </KpiRow>
        <KpiRow>
          <KpiCard
            label="Stok Telur Grade A"
            value={formatEggIkatKg(eggAIkat, eggAKg)}
            hint={`~${fmtNum(formatEggStockUnits(eggAIkat, unitSettings).trays)} Tray / ${fmtNum(formatEggStockUnits(eggAIkat, unitSettings).butir)} Btr`}
            icon={Package}
            tone="success"
          />
          <KpiCard
            label="Stok Telur Grade B"
            value={formatEggIkatKg(eggBIkat, eggBKg)}
            hint={`~${fmtNum(formatEggStockUnits(eggBIkat, unitSettings).trays)} Tray / ${fmtNum(formatEggStockUnits(eggBIkat, unitSettings).butir)} Btr`}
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
        </KpiRow>
      </View>

      {/* Daftar Kelompok Ayam Aktif */}
      <Panel
        title="Daftar Kelompok Ayam di Kandang"
        subtitle="Klik tombol di tiap kandang untuk mencatat panen harian atau mengatur jadwal ayam."
      >
        {/* Search & Filter Status Batch */}
        <View className={isMobile ? "gap-2.5 mb-3" : "flex-row flex-wrap items-center justify-between gap-2.5 mb-3"}>
          <View className={isMobile ? "w-full flex-row items-center rounded-xl border border-border/80 bg-background px-3" : "flex-1 min-w-[220px] max-w-sm flex-row items-center rounded-xl border border-border/80 bg-background px-3"}>
            <Search size={15} color="#64748B" />
            <Input
              className="flex-1 h-9 border-0 bg-transparent text-sm px-2 min-w-0"
              placeholder="Cari kode batch, kandang, atau jenis..."
              value={batchQuery}
              onChangeText={(v) => {
                setBatchQuery(v);
                setBatchPage(1);
              }}
            />
          </View>
          <View className="w-full sm:w-44">
            <DatePicker
              value={batchDateFilter}
              onChange={(v) => {
                setBatchDateFilter(v);
                setBatchPage(1);
              }}
              placeholder="Filter tgl masuk"
              clearable
              className="h-9"
            />
          </View>
          <View className="flex-row flex-wrap gap-1.5">
            <Chip
              label={`Semua (${batches.length})`}
              active={batchStatusFilter === "ALL"}
              onPress={() => {
                setBatchStatusFilter("ALL");
                setBatchPage(1);
              }}
            />
            <Chip
              label={`Aktif (${activeBatches.length})`}
              active={batchStatusFilter === "ACTIVE"}
              onPress={() => {
                setBatchStatusFilter("ACTIVE");
                setBatchPage(1);
              }}
            />
            <Chip
              label={`Selesai (${batches.length - activeBatches.length})`}
              active={batchStatusFilter === "CLOSED"}
              onPress={() => {
                setBatchStatusFilter("CLOSED");
                setBatchPage(1);
              }}
            />
          </View>
        </View>

        {loading ? (
          <Text className="text-sm text-muted-foreground py-4">Sedang memuat data kandang...</Text>
        ) : batches.length === 0 ? (
          <EmptyState
            title="Belum ada kelompok ayam"
            text="Tekan tombol hijau 'Tambah Ayam Baru' di pojok kanan atas untuk memulai."
          />
        ) : filteredBatches.length === 0 ? (
          <EmptyState
            title="Batch tidak ditemukan"
            text="Coba ubah kata kunci pencarian atau filter status di atas."
          />
        ) : (
          <View className="gap-3">
            {filteredBatches
              .slice((batchPage - 1) * batchPageSize, batchPage * batchPageSize)
              .map((b) => (
              <View
                key={b.id}
                className="rounded-2xl border border-border/80 bg-card p-4 gap-3"
              >
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <View className="min-w-0 flex-1">
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text className="text-base font-bold text-foreground">{b.batchCode}</Text>
                      <StatusBadge status={b.status} />
                      <Chip
                        active
                        label={`Minggu ${b.currentAgeWeeks ?? b.weekIntake} • ${formatPhaseLabel(b.currentCyclePhase ?? "PEMBESARAN")}`}
                      />
                    </View>
                    <Text className="text-xs text-muted-foreground mt-1">
                      {b.coopName}
                      {b.strainType ? ` • Jenis ${b.strainType}` : ""} • Masuk {tanggal(b.intakeDate)}
                    </Text>
                  </View>
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => setDetailBatch(b)}
                    >
                      <Eye size={14} />
                      <Text>Detail</Text>
                    </Button>
                  </View>
                </View>

                <View className="flex-row flex-wrap gap-x-4 gap-y-2.5 border-t border-border/60 pt-2.5">
                  <View className={isMobile ? "w-[46%] min-w-0" : "min-w-[130px]"}>
                    <Text className="text-xs text-muted-foreground">Jumlah Ayam Hidup</Text>
                    <Text className="text-sm font-bold text-foreground">
                      {fmtNum(b.livePopulation)} ekor
                    </Text>
                    <Text className="text-xs text-muted-foreground">
                      dari awal {fmtNum(b.initPopulation)} ekor
                    </Text>
                  </View>

                  {canSeePrice ? (
                    <>
                      <View className={isMobile ? "w-[46%] min-w-0" : "min-w-[140px]"}>
                        <Text className="text-xs text-muted-foreground">Total Modal Beli Ayam</Text>
                        <Text className="text-sm font-bold text-foreground">
                          {rupiah(b.totalPulletCost ?? 0)}
                        </Text>
                        <Text className="text-xs text-muted-foreground">
                          Susut {rupiah(b.dailyAmortAmount)} / hr
                        </Text>
                      </View>
                      <View className={isMobile ? "w-[46%] min-w-0" : "min-w-[140px]"}>
                        <Text className="text-xs text-muted-foreground">Sudah Disusutkan</Text>
                        <Text className="text-sm font-bold text-foreground">
                          {rupiah(b.accumulatedAmort)}
                        </Text>
                      </View>
                    </>
                  ) : null}
                </View>

                {/* Tombol Aksi Proporsional (Penuh di Mobile, Inline di Desktop) */}
                {b.status === "ACTIVE" ? (
                  <View className={isMobile ? "gap-2 pt-1 w-full" : "flex-row flex-wrap gap-2 pt-1"}>
                    <Button
                      size="sm"
                      className={isMobile ? "w-full h-9" : ""}
                      onPress={() => router.push("/poultry/daily-logs" as any)}
                    >
                      <ClipboardList size={14} color="#FFFFFF" />
                      <Text>Catat Panen &amp; Pakan</Text>
                    </Button>
                    {canUpdateBatch || canApproveDepletion ? (
                      <View className={isMobile ? "flex-row gap-2 w-full" : "flex-row flex-wrap gap-2"}>
                        {canUpdateBatch ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className={isMobile ? "flex-1 h-auto min-h-[36px] py-1.5 px-2" : ""}
                            onPress={() => {
                              setScheduleBatch(b);
                              setEdAdaptStart(String(b.weekAdaptStart));
                              setEdAdaptEnd(String(b.weekAdaptEnd));
                              setEdPeakStart(String(b.weekPeakStart));
                              setEdPeakEnd(String(b.weekPeakEnd));
                              setEdReason("");
                            }}
                          >
                            <CalendarClock size={14} />
                            <Text className="text-xs sm:text-sm text-center shrink">Ubah Jadwal</Text>
                          </Button>
                        ) : null}
                        {canUpdateBatch ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className={isMobile ? "flex-1 h-auto min-h-[36px] py-1.5 px-2" : ""}
                            onPress={() => {
                              setAmortBatch(b);
                              setAmortDate(todayWibIsoClient());
                              const def = Math.round(Number(b.dailyAmortAmount || 0));
                              setAmortAmount(def > 0 ? formatThousands(def) : "");
                              setAmortNotes("");
                            }}
                          >
                            <CalendarClock size={14} />
                            <Text className="text-xs sm:text-sm text-center shrink">Amortisasi Manual</Text>
                          </Button>
                        ) : null}
                        {canApproveDepletion ? (
                          <Button
                            size="sm"
                            variant="outline"
                            className={isMobile ? "flex-1 h-auto min-h-[36px] py-1.5 px-2" : ""}
                            onPress={() => {
                              setDepletionBatch(b);
                              setDepDate(todayWibIsoClient());
                              setDepBirds("100");
                              setDepReason("");
                            }}
                          >
                            <AlertTriangle size={14} color="#D97706" />
                            <Text className="text-xs sm:text-sm text-center shrink">Sakit / Afkir</Text>
                          </Button>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ))}
            <PoultryPagination
              totalItems={filteredBatches.length}
              page={batchPage}
              pageSize={batchPageSize}
              onPageChange={setBatchPage}
              onPageSizeChange={setBatchPageSize}
            />
          </View>
        )}
      </Panel>

      {/* Dialog Wizard 3 Langkah: Tambah Ayam Baru */}
      <Dialog open={setupOpen} onOpenChange={setSetupOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Tambah Ayam Baru (Masuk Kandang)</DialogTitle>
            <DialogDescription>
              Ikuti 3 langkah singkat di bawah ini untuk mencatat ayam pullet baru masuk kandang.
            </DialogDescription>
          </DialogHeader>

          <ScrollView className="max-h-[70vh]">
            <View className="gap-4 py-2">
              <PoultryStepBar
                steps={SETUP_STEPS}
                current={setupStep}
                onStepPress={(idx) => setSetupStep(idx)}
              />

              {/* LANGKAH 1: KANDANG & TANGGAL */}
              {setupStep === 0 ? (
                <View className="gap-3">
                  <FormField label="Kode Kelompok Ayam (Wajib)">
                    <Input
                      className="h-10 text-sm"
                      placeholder="Contoh: BATCH-2026-01"
                      value={batchCode}
                      onChangeText={setBatchCode}
                    />
                  </FormField>

                  <FormField label="Jenis / Strain Ayam (dari Master Strain)">
                    <View className="flex-row flex-wrap gap-2 mb-2">
                      {(strains.length > 0
                        ? strains.filter((s) => s.status === "AKTIF")
                        : [
                            { id: 0, name: "ISA Brown" },
                            { id: 0, name: "Lohmann Brown" },
                            { id: 0, name: "Hy-Line Brown" },
                          ]
                      ).map((st) => (
                        <Chip
                          key={st.id || st.name}
                          active={strainId ? strainId === st.id : strainType === st.name}
                          label={st.name}
                          onPress={() => {
                            setStrainId(st.id || null);
                            setStrainType(st.name);
                          }}
                        />
                      ))}
                    </View>
                    <Input
                      className="h-10 text-sm"
                      placeholder="Atau ketik jenis ayam"
                      value={strainType}
                      onChangeText={(v) => {
                        setStrainId(null);
                        setStrainType(v);
                      }}
                    />
                  </FormField>

                  <FormField label="Lokasi Kandang (Wajib)">
                    {coops.length > 0 ? (
                      <View className="mb-2">
                        <PoultryCoopTableSelect
                          coops={coops}
                          activeBatches={activeBatches}
                          selectedName={coopName}
                          placeholder="Pilih kandang..."
                          title="Pilih Lokasi Kandang"
                          onSelect={(c) => setCoopName(c.name)}
                        />
                      </View>
                    ) : null}
                    <Input
                      className="h-10 text-sm"
                      placeholder="Atau ketik nama kandang (mis. Kandang Layer A)"
                      value={coopName}
                      onChangeText={setCoopName}
                    />
                    {coopName.trim() &&
                    activeBatches.some(
                      (b) => b.coopName.trim().toLowerCase() === coopName.trim().toLowerCase(),
                    ) ? (
                      <Text className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                        Peringatan: Kandang ini masih memiliki batch aktif. Pastikan memilih kandang yang kosong.
                      </Text>
                    ) : null}
                  </FormField>

                  <FormField label="Gudang Penyimpanan Telur & Pakan (Wajib)">
                    <View className="gap-2">
                      {warehouses.map((w) => (
                        <BigChoiceCard
                          key={w.id}
                          active={String(w.id) === warehouseId}
                          title={w.name}
                          onPress={() => setWarehouseId(String(w.id))}
                        />
                      ))}
                    </View>
                  </FormField>

                  <FormField label="Tanggal Ayam Masuk">
                    <DatePicker
                      value={intakeDate}
                      onChange={setIntakeDate}
                      placeholder="Pilih tanggal ayam masuk"
                    />
                  </FormField>
                </View>
              ) : null}

              {/* LANGKAH 2: JUMLAH & HARGA */}
              {setupStep === 1 ? (
                <View className="gap-3">
                  <View className="flex-col sm:flex-row gap-3">
                    <View className="flex-1">
                      <FormField label="Jumlah Ayam Masuk (Ekor)">
                        <Input
                          accessibilityLabel="Jumlah Ayam Masuk (Ekor)"
                          className="h-10 text-sm"
                          keyboardType="numeric"
                          value={initPopulation}
                          onChangeText={setInitPopulation}
                        />
                      </FormField>
                    </View>
                    <View className="flex-1">
                      <FormField label="Harga Beli per Ekor (Rp)">
                        <Input
                          accessibilityLabel="Harga Beli per Ekor (Rp)"
                          className="h-10 text-sm"
                          keyboardType="numeric"
                          value={pulletUnitCost}
                          onChangeText={(v) => setPulletUnitCost(formatThousands(v))}
                        />
                      </FormField>
                    </View>
                  </View>

                  <View className="flex-col sm:flex-row gap-3">
                    <View className="flex-1">
                      <FormField label="Perkiraan Ayam Tersisa saat Afkir (Ekor)">
                        <Input
                          accessibilityLabel="Perkiraan Ayam Tersisa saat Afkir (Ekor)"
                          className="h-10 text-sm"
                          keyboardType="numeric"
                          value={estSalvageBirds}
                          onChangeText={setEstSalvageBirds}
                        />
                      </FormField>
                    </View>
                    <View className="flex-1">
                      <FormField label="Perkiraan Harga Jual Ayam Afkir (Rp/Ekor)">
                        <Input
                          accessibilityLabel="Perkiraan Harga Jual Ayam Afkir (Rp/Ekor)"
                          className="h-10 text-sm"
                          keyboardType="numeric"
                          value={estSalvagePrice}
                          onChangeText={(v) => setEstSalvagePrice(formatThousands(v))}
                        />
                      </FormField>
                    </View>
                  </View>

                  <FormField
                    label="Amortisasi / Susut Harian (Rp/Hari, Opsional)"
                    hint={`Kosongkan untuk hitung otomatis (${rupiah(preview.dailyAmortAmount)}/hari). Isi manual jika punya nilai susut sendiri.`}
                  >
                    <Input
                      accessibilityLabel="Amortisasi Harian (Rp/Hari)"
                      className="h-10 text-sm"
                      keyboardType="numeric"
                      placeholder={formatThousands(Math.round(preview.dailyAmortAmount || 0))}
                      value={dailyAmortOverride}
                      onChangeText={(v) => setDailyAmortOverride(formatThousands(v))}
                    />
                  </FormField>

                  <FormField label="Cara Pembayaran Pembelian Ayam">
                    <View className="gap-2">
                      <BigChoiceCard
                        active={acquisitionMode === "PAYABLE"}
                        title="Hutang ke Supplier (Bayar Nanti)"
                        subtitle="Otomatis membuat Tagihan Masuk (InvoiceIn) agar bisa dibayar bagian keuangan."
                        onPress={() => setAcquisitionMode("PAYABLE")}
                      />
                      <BigChoiceCard
                        active={acquisitionMode === "CASH"}
                        title="Bayar Tunai / Transfer Langsung"
                        subtitle="Langsung memotong saldo Kas / Bank & tercatat lunas di daftar tagihan."
                        onPress={() => setAcquisitionMode("CASH")}
                      />
                      <BigChoiceCard
                        active={acquisitionMode === "OPENING_EQUITY"}
                        title="Saldo Awal (Ayam Sudah Ada Sebelumnya)"
                        subtitle="Gunakan ini bila ayam sudah ada di kandang sebelum pakai aplikasi."
                        onPress={() => setAcquisitionMode("OPENING_EQUITY")}
                      />
                    </View>
                  </FormField>

                  {acquisitionMode !== "OPENING_EQUITY" && suppliers.length > 0 ? (
                    <FormField label="Supplier / Pemasok Ayam (Opsional)">
                      <View className="flex-row flex-wrap gap-2">
                        <Chip
                          active={!supplierId}
                          label="Vendor Default"
                          onPress={() => setSupplierId("")}
                        />
                        {suppliers.slice(0, 12).map((sup) => (
                          <Chip
                            key={sup.id}
                            active={supplierId === String(sup.id)}
                            label={sup.name}
                            onPress={() => setSupplierId(String(sup.id))}
                          />
                        ))}
                      </View>
                    </FormField>
                  ) : null}

                  {/* Stok Pakan dari Inventory Gudang (Tidak Menambah Stok Baru) */}
                  {(() => {
                    const whFeeds = (inventory?.feeds ?? []).filter(
                      (f) =>
                        String(f.warehouseId) === warehouseId &&
                        f.product?.poultryItemType !== "OVK",
                    );
                    const totalWhFeedKg = whFeeds.reduce((s, f) => s + Number(f.qtyKg ?? 0), 0);
                    return (
                      <View className="rounded-xl border border-primary/30 bg-primary/5 p-3 gap-2">
                        <Text className="text-xs font-semibold uppercase text-primary">
                          Stok Pakan di Gudang Terpilih (Dari PO / Inventory)
                        </Text>
                        {whFeeds.length === 0 ? (
                          <Text className="text-xs text-muted-foreground">
                            Belum ada stok pakan di gudang ini. Buat PO Pakan & Penerimaan Barang, atau gunakan opsi Saldo Awal Pakan di bawah bila perlu.
                          </Text>
                        ) : (
                          <>
                            <Text className="text-xs text-foreground">
                              Total stok tersedia:{" "}
                              <Text className="font-bold">{fmtNum(Math.round(totalWhFeedKg))} Kg</Text>{" "}
                              (batch otomatis mengambil pakan & harga rata-rata dari stok ini).
                            </Text>
                            <View className="flex-row flex-wrap gap-2">
                              {whFeeds.map((f) => (
                                <Chip
                                  key={f.id}
                                  active={feedProductId === String(f.productId)}
                                  label={`${f.product?.name ?? `#${f.productId}`} (${fmtNum(Math.round(Number(f.qtyKg)))} Kg · ${rupiah(f.movingAvgCostPerKg ?? 0)}/Kg)`}
                                  onPress={() => setFeedProductId(String(f.productId))}
                                />
                              ))}
                            </View>
                          </>
                        )}

                        <Pressable
                          onPress={() => setShowOpeningFeed((prev) => !prev)}
                          className="flex-row items-center justify-between pt-1"
                        >
                          <Text className="text-xs font-medium text-muted-foreground underline">
                            {showOpeningFeed
                              ? "Sembunyikan input Saldo Awal Pakan"
                              : "+ Tambah Saldo Awal Pakan (hanya bila belum masuk dari PO)"}
                          </Text>
                        </Pressable>

                        {showOpeningFeed ? (
                          <View className="flex-col sm:flex-row gap-3 pt-1">
                            <View className="flex-1">
                              <FormField label="Stok Pakan Awal di Gudang (Kg)">
                                <Input
                                  accessibilityLabel="Stok Pakan Awal di Gudang (Kg)"
                                  className="h-10 text-sm"
                                  keyboardType="numeric"
                                  value={openingFeedKg}
                                  onChangeText={setOpeningFeedKg}
                                />
                              </FormField>
                            </View>
                            <View className="flex-1">
                              <FormField label="Harga Pakan Awal (Rp/Kg)">
                                <Input
                                  accessibilityLabel="Harga Pakan Awal (Rp/Kg)"
                                  className="h-10 text-sm"
                                  keyboardType="numeric"
                                  value={openingFeedCostPerKg}
                                  onChangeText={(v) => setOpeningFeedCostPerKg(formatThousands(v))}
                                />
                              </FormField>
                            </View>
                          </View>
                        ) : null}
                      </View>
                    );
                  })()}

                  {/* Pengaturan Lanjutan Tersembunyi (Umur Minggu) */}
                  <Pressable
                    onPress={() => setShowAdvancedWeeks((prev) => !prev)}
                    className="flex-row items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2.5"
                  >
                    <Text className="flex-1 text-xs sm:text-sm font-semibold text-foreground">
                      Pengaturan Jadwal Umur Minggu (Standar: Adaptasi W17–W24, Puncak W25–W110)
                    </Text>
                    {showAdvancedWeeks ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                  </Pressable>

                  {showAdvancedWeeks ? (
                    <View className="flex-row flex-wrap gap-3 rounded-xl border border-border/70 p-3">
                      <View className="flex-1 min-w-[110px]">
                        <FormField label="Mulai Adaptasi (Mgg)">
                          <Input
                            className="h-10 text-sm"
                            keyboardType="numeric"
                            value={weekAdaptStart}
                            onChangeText={setWeekAdaptStart}
                          />
                        </FormField>
                      </View>
                      <View className="flex-1 min-w-[110px]">
                        <FormField label="Akhir Adaptasi (Mgg)">
                          <Input
                            className="h-10 text-sm"
                            keyboardType="numeric"
                            value={weekAdaptEnd}
                            onChangeText={setWeekAdaptEnd}
                          />
                        </FormField>
                      </View>
                      <View className="flex-1 min-w-[110px]">
                        <FormField label="Mulai Puncak (Mgg)">
                          <Input
                            className="h-10 text-sm"
                            keyboardType="numeric"
                            value={weekPeakStart}
                            onChangeText={setWeekPeakStart}
                          />
                        </FormField>
                      </View>
                      <View className="flex-1 min-w-[110px]">
                        <FormField label="Akhir Afkir (Mgg)">
                          <Input
                            className="h-10 text-sm"
                            keyboardType="numeric"
                            value={weekPeakEnd}
                            onChangeText={setWeekPeakEnd}
                          />
                        </FormField>
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* LANGKAH 3: CEK DULU SEBELUM SIMPAN */}
              {setupStep === 2 ? (
                <View className="rounded-2xl border border-primary/40 bg-primary/5 p-4 gap-1">
                  <Text className="text-base font-bold text-primary mb-2">
                    Cek Dulu Sebelum Simpan
                  </Text>
                  <SummaryRow label="Kode Kelompok" value={batchCode.trim().toUpperCase()} highlight />
                  <SummaryRow label="Jenis Ayam" value={strainType || "-"} />
                  <SummaryRow label="Kandang" value={coopName} />
                  <SummaryRow label="Gudang" value={selectedWarehouseName} />
                  <SummaryRow label="Tanggal Masuk" value={intakeDate} />
                  <SummaryRow
                    label="Jumlah Ayam Masuk"
                    value={`${fmtNum(Math.round(num(initPopulation)))} ekor`}
                    highlight
                  />
                  <SummaryRow
                    label="Total Modal Beli Ayam"
                    value={rupiah(preview.totalPulletCost)}
                    highlight
                  />
                  <SummaryRow label="Perkiraan Nilai Jual Afkir" value={rupiah(preview.estSalvageValue)} />
                  <SummaryRow
                    label="Biaya Susut Ayam per Hari"
                    value={`${rupiah(numMoney(dailyAmortOverride) > 0 ? numMoney(dailyAmortOverride) : preview.dailyAmortAmount)} / hari (${preview.productiveDays} hari)`}
                  />
                  <SummaryRow label="Cara Pembayaran" value={acquisitionLabel} />
                  {showOpeningFeed && num(openingFeedKg) > 0 ? (
                    <SummaryRow
                      label="Stok Pakan Awal"
                      value={`${fmtNum(num(openingFeedKg))} Kg (${rupiah(numMoney(openingFeedCostPerKg))}/Kg)`}
                    />
                  ) : null}
                </View>
              ) : null}

              <WizardFooterNav
                step={setupStep}
                totalSteps={SETUP_STEPS.length}
                onBack={() => setSetupStep((s) => Math.max(0, s - 1))}
                onNext={handleSetupNext}
                onSubmit={() => void handleCreateBatch()}
                submitting={submitting}
                submitLabel="Simpan & Masukkan Ayam"
              />
            </View>
          </ScrollView>
        </DialogContent>
      </Dialog>

      {/* Dialog Master Data Kandang */}
      <Dialog open={coopOpen} onOpenChange={setCoopOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Master Data Kandang</DialogTitle>
            <DialogDescription>
              Kelola daftar kandang ayam layer, kode, serta kapasitas maksimal ekornya.
            </DialogDescription>
          </DialogHeader>
          <ScrollView
            className="flex-1 min-h-0 max-h-[52vh] sm:max-h-[68vh]"
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 16 }}
          >
            <View className="gap-4 py-2">
              <View className="rounded-xl border border-border/80 bg-muted/20 p-3 gap-2.5">
                <Text className="text-xs font-bold uppercase text-foreground">
                  {editingCoopId ? "Ubah Data Kandang" : "Tambah Kandang Baru"}
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  <View className="w-28">
                    <FormField label="Kode Kandang">
                      <Input
                        className="h-10 text-sm"
                        placeholder="KDG-A"
                        value={newCoopCode}
                        onChangeText={setNewCoopCode}
                      />
                    </FormField>
                  </View>
                  <View className="flex-1 min-w-[140px]">
                    <FormField label="Nama Kandang">
                      <Input
                        className="h-10 text-sm"
                        placeholder="Kandang Layer A"
                        value={newCoopName}
                        onChangeText={setNewCoopName}
                      />
                    </FormField>
                  </View>
                </View>
                <FormField label="Kapasitas Maksimal (Ekor)">
                  <Input
                    accessibilityLabel="Kapasitas Maksimal Kandang (Ekor)"
                    className="h-10 text-sm"
                    keyboardType="numeric"
                    value={newCoopCap}
                    onChangeText={setNewCoopCap}
                  />
                </FormField>
                <View className="flex-row gap-2">
                  <Button
                    size="sm"
                    className="flex-1"
                    disabled={submitting}
                    onPress={() => void handleCreateCoop()}
                  >
                    <Text>
                      {submitting
                        ? "Menyimpan..."
                        : editingCoopId
                          ? "Simpan Perubahan"
                          : "Tambah Kandang"}
                    </Text>
                  </Button>
                  {editingCoopId ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => {
                        setEditingCoopId(null);
                        setNewCoopCode("");
                        setNewCoopName("");
                        setNewCoopCap("5000");
                      }}
                    >
                      <Text>Batal</Text>
                    </Button>
                  ) : null}
                </View>
              </View>

              <View className="rounded-xl border border-border/80 bg-muted/20 p-3 gap-2">
                <Text className="text-xs font-bold uppercase text-foreground">
                  Daftar Kandang ({coops.length})
                </Text>
                {coops.length === 0 ? (
                  <Text className="text-xs text-muted-foreground">
                    Belum ada kandang terdaftar. Tambahkan kandang pertama di atas.
                  </Text>
                ) : (
                  <View className="gap-1.5">
                    {coops.map((c) => (
                      <View
                        key={c.id}
                        className="flex-row flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-card px-3 py-2"
                      >
                        <View className="flex-1 min-w-[140px]">
                          <Text className="text-xs font-semibold text-foreground">
                            {c.code} — {c.name}
                          </Text>
                          <Text className="text-[11px] text-muted-foreground">
                            Kapasitas: {c.capacityBirds.toLocaleString("id-ID")} ekor
                            {c._count?.batches ? ` · ${c._count.batches} riwayat batch` : ""}
                          </Text>
                        </View>
                        <View className="flex-row items-center gap-1.5">
                          <StatusBadge status={c.status} />
                          <Button
                            size="sm"
                            variant="ghost"
                            onPress={() => {
                              setEditingCoopId(c.id);
                              setNewCoopCode(c.code);
                              setNewCoopName(c.name);
                              setNewCoopCap(String(c.capacityBirds));
                            }}
                          >
                            <Edit2 size={13} color="#01A481" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onPress={async () => {
                              try {
                                await poultryApi.deleteCoop(c.id);
                                if (editingCoopId === c.id) {
                                  setEditingCoopId(null);
                                  setNewCoopCode("");
                                  setNewCoopName("");
                                  setNewCoopCap("5000");
                                }
                                toast(`Kandang ${c.name} dihapus.`);
                                void loadAll();
                              } catch (e: any) {
                                toast(e?.message || "Gagal menghapus kandang.", "danger");
                              }
                            }}
                          >
                            <Trash2 size={13} color="#DC2626" />
                          </Button>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            </View>
          </ScrollView>
          <DialogFooter>
            <Button size="sm" variant="outline" onPress={() => setCoopOpen(false)}>
              <Text>Tutup</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Atur Mapping COA */}
      <Dialog open={coaOpen} onOpenChange={setCoaOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Pengaturan Akun Pembukuan Peternakan</DialogTitle>
            <DialogDescription>
              Khusus bagian keuangan/admin untuk menyesuaikan kode akun pembukuan otomatis.
            </DialogDescription>
          </DialogHeader>
          <ScrollView className="max-h-[70vh]">
            <PoultryCoaMappingPanel />
          </ScrollView>
        </DialogContent>
      </Dialog>

      {/* Dialog Ubah Jadwal Umur Minggu */}
      <Dialog open={Boolean(scheduleBatch)} onOpenChange={(o) => !o && setScheduleBatch(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Ubah Jadwal Umur — {scheduleBatch?.batchCode}</DialogTitle>
            <DialogDescription>
              Sesuaikan minggu mulai bertelur puncak atau akhir afkir bila kondisi ayam berubah.
            </DialogDescription>
          </DialogHeader>
          <View className="gap-3 py-2">
            <View className="flex-row flex-wrap gap-3">
              <View className="flex-1 min-w-[110px]">
                <FormField label="Mulai Adaptasi (Mgg)">
                  <Input
                    className="h-10 text-sm"
                    keyboardType="numeric"
                    value={edAdaptStart}
                    onChangeText={setEdAdaptStart}
                  />
                </FormField>
              </View>
              <View className="flex-1 min-w-[110px]">
                <FormField label="Akhir Adaptasi (Mgg)">
                  <Input
                    className="h-10 text-sm"
                    keyboardType="numeric"
                    value={edAdaptEnd}
                    onChangeText={setEdAdaptEnd}
                  />
                </FormField>
              </View>
            </View>
            <View className="flex-row flex-wrap gap-3">
              <View className="flex-1 min-w-[110px]">
                <FormField label="Mulai Puncak (Mgg)">
                  <Input
                    className="h-10 text-sm"
                    keyboardType="numeric"
                    value={edPeakStart}
                    onChangeText={setEdPeakStart}
                  />
                </FormField>
              </View>
              <View className="flex-1 min-w-[110px]">
                <FormField label="Akhir Afkir (Mgg)">
                  <Input
                    className="h-10 text-sm"
                    keyboardType="numeric"
                    value={edPeakEnd}
                    onChangeText={setEdPeakEnd}
                  />
                </FormField>
              </View>
            </View>
            <FormField label="Alasan Perubahan">
              <Input
                className="h-10 text-sm"
                placeholder="Contoh: Ayam mulai bertelur lebih cepat"
                value={edReason}
                onChangeText={setEdReason}
              />
            </FormField>
          </View>
          <DialogFooter>
            <Button size="sm" variant="outline" onPress={() => setScheduleBatch(null)}>
              <Text>Batal</Text>
            </Button>
            <Button size="sm" disabled={submitting} onPress={() => void handleUpdateSchedule()}>
              <Text>{submitting ? "Menyimpan..." : "Simpan Jadwal"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Catat Amortisasi Manual */}
      <Dialog open={Boolean(amortBatch)} onOpenChange={(o) => !o && setAmortBatch(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Catat Amortisasi Manual — {amortBatch?.batchCode}</DialogTitle>
            <DialogDescription>
              Mencatat penyusutan nilai aset ayam sekarang juga (Dr 5202 / Cr 1511) tanpa menunggu tutup hari.
            </DialogDescription>
          </DialogHeader>
          <View className="gap-3 py-2">
            <FormField label="Tanggal Amortisasi" required>
              <DatePicker value={amortDate} onChange={setAmortDate} />
            </FormField>
            <FormField label="Nominal Penyusutan (Rp)" required>
              <Input
                accessibilityLabel="Nominal Amortisasi Manual (Rp)"
                className="h-10 text-sm font-semibold"
                keyboardType="numeric"
                value={amortAmount}
                onChangeText={(v) => setAmortAmount(formatThousands(v))}
              />
            </FormField>
            <FormField label="Catatan (Opsional)">
              <Input
                className="h-10 text-sm"
                placeholder="Contoh: Penyusutan manual harian / penyesuaian"
                value={amortNotes}
                onChangeText={setAmortNotes}
              />
            </FormField>
          </View>
          <DialogFooter>
            <Button size="sm" variant="outline" onPress={() => setAmortBatch(null)}>
              <Text>Batal</Text>
            </Button>
            <Button size="sm" disabled={submitting} onPress={() => void handleManualAmortize()}>
              <Text>{submitting ? "Menyimpan..." : "Simpan & Jurnal"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Kejadian Wabah / Jual Afkir Sebagian */}
      <Dialog open={Boolean(depletionBatch)} onOpenChange={(o) => !o && setDepletionBatch(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Catat Ayam Sakit / Jual Afkir — {depletionBatch?.batchCode}</DialogTitle>
            <DialogDescription>
              Gunakan ini bila banyak ayam mati karena sakit/wabah atau sebagian ayam dijual afkir lebih awal.
            </DialogDescription>
          </DialogHeader>
          <View className="gap-3 py-2">
            <FormField label="Pilih Jenis Kejadian">
              <View className="gap-2">
                <BigChoiceCard
                  active={depType === "ABNORMAL_MORTALITY"}
                  title="Kematian Massal / Sakit / Wabah"
                  subtitle="Ayam mati dalam jumlah besar dan tidak terjual."
                  onPress={() => setDepType("ABNORMAL_MORTALITY")}
                />
                <BigChoiceCard
                  active={depType === "PARTIAL_CULL_SALE"}
                  title="Jual Sebagian Ayam Afkir"
                  subtitle="Sebagian ayam yang kurang produktif dijual ke pembeli."
                  onPress={() => setDepType("PARTIAL_CULL_SALE")}
                />
              </View>
            </FormField>

            <View className="flex-row flex-wrap gap-3">
              <View className="flex-1 min-w-[160px]">
                <FormField label="Tanggal Kejadian">
                  <DatePicker
                    value={depDate}
                    onChange={setDepDate}
                    placeholder="Pilih tanggal kejadian"
                  />
                </FormField>
              </View>
              <View className="flex-1 min-w-[160px]">
                <FormField label="Jumlah Ayam (Ekor)">
                  <Input
                    className="h-10 text-sm"
                    keyboardType="numeric"
                    value={depBirds}
                    onChangeText={setDepBirds}
                  />
                </FormField>
              </View>
            </View>

            {depType === "PARTIAL_CULL_SALE" ? (
              <View className="gap-3">
                <FormField label="Harga Jual per Ekor (Rp)">
                  <Input
                    className="h-10 text-sm"
                    keyboardType="numeric"
                    value={depSalePrice}
                    onChangeText={(v) => setDepSalePrice(formatThousands(v))}
                  />
                </FormField>
                <FormField label="Cara Pembayaran Pembeli">
                  <View className="flex-row gap-2">
                    <Chip
                      active={depSettlement === "CASH"}
                      label="Tunai / Transfer"
                      onPress={() => setDepSettlement("CASH")}
                    />
                    <Chip
                      active={depSettlement === "RECEIVABLE"}
                      label="Piutang (Bayar Nanti)"
                      onPress={() => setDepSettlement("RECEIVABLE")}
                    />
                  </View>
                </FormField>
              </View>
            ) : null}

            <FormField label="Keterangan / Alasan (Wajib)">
              <Input
                className="h-10 text-sm"
                placeholder="Contoh: Terkena penyakit ND atau dijual ke pengepul"
                value={depReason}
                onChangeText={setDepReason}
              />
            </FormField>
          </View>
          <DialogFooter>
            <Button size="sm" variant="outline" onPress={() => setDepletionBatch(null)}>
              <Text>Batal</Text>
            </Button>
            <Button size="sm" disabled={submitting} onPress={() => void handleRecordDepletion()}>
              <Text>{submitting ? "Menyimpan..." : "Simpan Kejadian"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Detail Kelompok Ayam */}
      <Dialog open={Boolean(detailBatch)} onOpenChange={(o) => !o && setDetailBatch(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Detail Kelompok Ayam — {detailBatch?.batchCode}</DialogTitle>
            <DialogDescription>
              {detailBatch ? `${detailBatch.coopName} • ${detailBatch.strainType || "Layer"}` : ""}
            </DialogDescription>
          </DialogHeader>
          {detailBatch ? (
            <ScrollView className="max-h-[65vh]">
              <View className="gap-1 py-1">
                <SummaryRow label="Status Siklus" value={detailBatch.status} highlight />
                <SummaryRow
                  label="Umur & Fase Saat Ini"
                  value={`Minggu ${detailBatch.currentAgeWeeks ?? detailBatch.weekIntake} (${formatPhaseLabel(detailBatch.currentCyclePhase ?? "PEMBESARAN")})`}
                />
                <SummaryRow label="Tanggal Masuk" value={tanggal(detailBatch.intakeDate)} />
                <SummaryRow
                  label="Gudang Terkait"
                  value={detailBatch.warehouse?.name ?? `Gudang #${detailBatch.warehouseId}`}
                />
                {detailBatch.supplier?.name ? (
                  <SummaryRow label="Supplier Pullet" value={detailBatch.supplier.name} />
                ) : null}
                <SummaryRow
                  label="Populasi Awal / Hidup"
                  value={`${fmtNum(detailBatch.livePopulation)} / ${fmtNum(detailBatch.initPopulation)} ekor`}
                  highlight
                />
                <SummaryRow
                  label="Jadwal Minggu"
                  value={`Masuk W${detailBatch.weekIntake} • Adaptasi W${detailBatch.weekAdaptStart}–W${detailBatch.weekAdaptEnd} • Puncak W${detailBatch.weekPeakStart}–W${detailBatch.weekPeakEnd} (${detailBatch.productiveDays} hari)`}
                />
                {canSeePrice ? (
                  <>
                    <SummaryRow
                      label="Harga Beli per Ekor"
                      value={rupiah(detailBatch.pulletUnitCost ?? 0)}
                    />
                    <SummaryRow
                      label="Total Modal Beli Ayam"
                      value={rupiah(detailBatch.totalPulletCost ?? 0)}
                      highlight
                    />
                    <SummaryRow
                      label="Estimasi Sisa & Nilai Afkir"
                      value={`${fmtNum(detailBatch.estSalvageBirds)} ekor (${rupiah(detailBatch.estSalvageValue ?? 0)})`}
                    />
                    <SummaryRow
                      label="Amortisasi Harian"
                      value={`${rupiah(detailBatch.dailyAmortAmount ?? 0)} / hari`}
                    />
                    <SummaryRow
                      label="Sudah Disusutkan"
                      value={rupiah(detailBatch.accumulatedAmort ?? 0)}
                    />
                    <SummaryRow
                      label="Sisa Nilai Buku Aset"
                      value={rupiah(detailBatch.remainingBookValue ?? 0)}
                      highlight
                    />
                  </>
                ) : null}
                {detailBatch.notes ? <SummaryRow label="Catatan" value={detailBatch.notes} /> : null}
              </View>
            </ScrollView>
          ) : null}
          <DialogFooter>
            <Button size="sm" variant="outline" onPress={() => setDetailBatch(null)}>
              <Text>Tutup</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Master Strain Ayam & Pengaturan Nomor Flock */}
      <Dialog open={strainOpen} onOpenChange={setStrainOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Master Strain Ayam & Penomoran Flock</DialogTitle>
            <DialogDescription>
              Kelola daftar strain ayam layer dan format nomor urut batch/flock otomatis.
            </DialogDescription>
          </DialogHeader>
          <ScrollView
            className="flex-1 min-h-0 max-h-[52vh] sm:max-h-[68vh]"
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: 16 }}
          >
            <View className="gap-4 py-2">
              <View className="rounded-xl border border-border/80 bg-muted/20 p-3 gap-2">
                <Text className="text-xs font-bold uppercase text-foreground">
                  Format Nomor Flock / Batch Otomatis
                </Text>
                <View className="flex-row gap-2">
                  <View className="flex-1">
                    <FormField label="Prefix">
                      <Input value={flockPrefix} onChangeText={setFlockPrefix} placeholder="FLOCK-" />
                    </FormField>
                  </View>
                  <View className="w-20">
                    <FormField label="Digit">
                      <Input
                        value={flockDigits}
                        onChangeText={setFlockDigits}
                        keyboardType="numeric"
                      />
                    </FormField>
                  </View>
                  <View className="w-24">
                    <FormField label="No. Urut">
                      <Input
                        value={flockNextNumber}
                        onChangeText={setFlockNextNumber}
                        keyboardType="numeric"
                      />
                    </FormField>
                  </View>
                </View>
                <Button
                  size="sm"
                  variant="outline"
                  onPress={async () => {
                    try {
                      await poultryApi.updateFlockNumberSettings({
                        prefix: flockPrefix,
                        digits: Math.max(1, Math.round(num(flockDigits))),
                        nextNumber: Math.max(1, Math.round(num(flockNextNumber))),
                      });
                      toast("Format nomor flock berhasil disimpan.");
                    } catch (e: any) {
                      toast(e?.message || "Gagal menyimpan format nomor flock.", "danger");
                    }
                  }}
                >
                  <Text>Simpan Format Nomor Flock</Text>
                </Button>
              </View>

              <View className="rounded-xl border border-border/80 bg-muted/20 p-3 gap-2">
                <Text className="text-xs font-bold uppercase text-foreground">
                  Daftar Strain Ayam ({strains.length})
                </Text>
                <View className="flex-row gap-2">
                  <View className="w-28">
                    <FormField label="Kode Strain">
                      <Input
                        value={newStrainCode}
                        onChangeText={setNewStrainCode}
                        placeholder="ISA-BR"
                      />
                    </FormField>
                  </View>
                  <View className="flex-1">
                    <FormField label="Nama Strain">
                      <Input
                        value={newStrainName}
                        onChangeText={setNewStrainName}
                        placeholder="ISA Brown"
                      />
                    </FormField>
                  </View>
                </View>
                <View className="flex-row gap-2">
                  <Button
                    size="sm"
                    className="flex-1"
                    onPress={async () => {
                      if (!newStrainCode.trim() || !newStrainName.trim()) {
                        toast("Kode dan nama strain wajib diisi.", "warning");
                        return;
                      }
                      try {
                        if (editingStrainId) {
                          await poultryApi.updateStrain(editingStrainId, {
                            code: newStrainCode.trim(),
                            name: newStrainName.trim(),
                          });
                          toast("Strain ayam diperbarui.");
                        } else {
                          await poultryApi.createStrain({
                            code: newStrainCode.trim(),
                            name: newStrainName.trim(),
                          });
                          toast("Strain ayam baru ditambahkan.");
                        }
                        setEditingStrainId(null);
                        setNewStrainCode("");
                        setNewStrainName("");
                        void loadAll();
                      } catch (e: any) {
                        toast(e?.message || "Gagal menyimpan strain.", "danger");
                      }
                    }}
                  >
                    <Text>{editingStrainId ? "Simpan Perubahan" : "Tambah Strain"}</Text>
                  </Button>
                  {editingStrainId ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => {
                        setEditingStrainId(null);
                        setNewStrainCode("");
                        setNewStrainName("");
                      }}
                    >
                      <Text>Batal</Text>
                    </Button>
                  ) : null}
                </View>
                <View className="gap-1.5 mt-1">
                  {strains.map((s) => (
                    <View
                      key={s.id}
                      className="flex-row items-center justify-between gap-2 rounded-lg border border-border/60 bg-card px-3 py-2"
                    >
                      <Text className="flex-1 min-w-0 text-xs font-semibold text-foreground">
                        {s.code} — {s.name}
                      </Text>
                      <View className="flex-row items-center gap-1.5">
                        <StatusBadge status={s.status} />
                        <Button
                          size="sm"
                          variant="ghost"
                          onPress={() => {
                            setEditingStrainId(s.id);
                            setNewStrainCode(s.code);
                            setNewStrainName(s.name);
                          }}
                        >
                          <Edit2 size={13} color="#01A481" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onPress={async () => {
                            try {
                              await poultryApi.deleteStrain(s.id);
                              if (editingStrainId === s.id) {
                                setEditingStrainId(null);
                                setNewStrainCode("");
                                setNewStrainName("");
                              }
                              toast(`Strain ${s.name} dihapus.`);
                              void loadAll();
                            } catch (e: any) {
                              toast(e?.message || "Gagal menghapus strain.", "danger");
                            }
                          }}
                        >
                          <Trash2 size={13} color="#DC2626" />
                        </Button>
                      </View>
                    </View>
                  ))}
                </View>
              </View>
            </View>
          </ScrollView>
          <DialogFooter>
            <Button size="sm" variant="outline" onPress={() => setStrainOpen(false)}>
              <Text>Tutup</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}
