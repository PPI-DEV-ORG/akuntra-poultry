import * as React from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { AlertTriangle, Eye, Package, Plus, Receipt, ShoppingBag, Truck } from "lucide-react-native";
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
import { DatePicker, SearchableSelect } from "@/components/akuntra/dialogs";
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
import {
  BigChoiceCard,
  PoultryPagination,
  PoultryStepBar,
  SummaryRow,
  WizardFooterNav,
  type WizardStepDef,
} from "./poultry-ui";
import {
  addDaysIsoClient,
  DEFAULT_POULTRY_UNIT_SETTINGS,
  formatEggIkatKg,
  formatEggStockUnits,
  formatThousands,
  normalizeUnitSettings,
  num,
  numMoney,
  todayWibIsoClient,
  type PoultryUnitSettings,
} from "./poultry-utils";
import type { LpDeliveryNote, LpInventorySnapshot, LpSalesOrder } from "./types";

const PO_STEPS: WizardStepDef[] = [
  {
    title: "Pembeli & Tempo",
    hint: "Pilih nama pembeli telur, tanggal pesanan, batas waktu ambil (maks 10 hari), dan batas bayar (maks 7 hari).",
  },
  {
    title: "Jumlah & Cek",
    hint: "Isi jumlah Ikat dan harga per Kg untuk Grade A / Grade B, lalu periksa kembali sebelum disimpan.",
  },
];

const SJ_STEPS: WizardStepDef[] = [
  {
    title: "Barang Dikirim",
    hint: "Pilih gudang asal, jenis telur (Grade A atau B), dan berapa Ikat yang naik ke truk pengiriman.",
  },
  {
    title: "Cek & Terbitkan",
    hint: "Periksa ulang berat (Kg), tanggal jatuh tempo bayar, dan total tagihan sebelum Surat Jalan diterbitkan.",
  },
];

export function PoultrySalesScreen() {
  const router = useRouter();
  const { user, toast } = useApp();
  const canCreatePo = hasUserPermission(user, "poultry-sales", "U");
  const canCreateSj = hasUserPermission(user, "poultry-sales", "C");
  const canSeePrice = hasUserPermission(user, "poultry-sales", "P");

  const [orders, setOrders] = React.useState<LpSalesOrder[]>([]);
  const [deliveries, setDeliveries] = React.useState<LpDeliveryNote[]>([]);
  const [poPage, setPoPage] = React.useState(1);
  const [poPageSize, setPoPageSize] = React.useState(5);
  const [dnPage, setDnPage] = React.useState(1);
  const [dnPageSize, setDnPageSize] = React.useState(5);
  const [poDateFilter, setPoDateFilter] = React.useState("");
  const [dnDateFilter, setDnDateFilter] = React.useState("");
  const [detailPo, setDetailPo] = React.useState<LpSalesOrder | null>(null);
  const [detailDn, setDetailDn] = React.useState<LpDeliveryNote | null>(null);

  const filteredOrders = React.useMemo(() => {
    if (!poDateFilter) return orders;
    return orders.filter((po) => String(po.poDate).slice(0, 10) === poDateFilter);
  }, [orders, poDateFilter]);

  const filteredDeliveries = React.useMemo(() => {
    if (!dnDateFilter) return deliveries;
    return deliveries.filter((dn) => String(dn.sjDate).slice(0, 10) === dnDateFilter);
  }, [deliveries, dnDateFilter]);
  const [customers, setCustomers] = React.useState<{ id: number; name: string }[]>([]);
  const [warehouses, setWarehouses] = React.useState<{ id: number; name: string }[]>([]);
  const [extraEggProducts, setExtraEggProducts] = React.useState<
    { id: number; name: string; unit: string; price: number }[]
  >([]);
  const [inventory, setInventory] = React.useState<LpInventorySnapshot | null>(null);
  const [unitSettings, setUnitSettings] = React.useState<PoultryUnitSettings>(
    DEFAULT_POULTRY_UNIT_SETTINGS,
  );

  const [poOpen, setPoOpen] = React.useState(false);
  const [poStep, setPoStep] = React.useState(0);
  const [sjPo, setSjPo] = React.useState<LpSalesOrder | null>(null);
  const [sjStep, setSjStep] = React.useState(0);
  const [submitting, setSubmitting] = React.useState(false);

  // Form Pesanan Pembeli (PO)
  const [customerId, setCustomerId] = React.useState("");
  const [poDate, setPoDate] = React.useState(todayWibIsoClient());
  const [pickupWindowDays, setPickupWindowDays] = React.useState("10");
  const [paymentTermDays, setPaymentTermDays] = React.useState("7");
  const [poUnit, setPoUnit] = React.useState<"IKAT" | "BUTIR">("IKAT");
  const [contractedA, setContractedA] = React.useState("1");
  const [priceA, setPriceA] = React.useState("28.000");
  const [contractedB, setContractedB] = React.useState("1");
  const [priceB, setPriceB] = React.useState("24.000");
  const [poNotes, setPoNotes] = React.useState("");
  const [ppnRate, setPpnRate] = React.useState("0");
  const [contractedCracked, setContractedCracked] = React.useState("0");
  const [crackedUnitMode, setCrackedUnitMode] = React.useState<"BUTIR" | "KG">("BUTIR");
  const [priceCracked, setPriceCracked] = React.useState("1.000");
  const [customerReceivables, setCustomerReceivables] = React.useState<any[]>([]);
  const [creditWarning, setCreditWarning] = React.useState<any | null>(null);

  // Form Kirim Telur (Surat Jalan Parsial Multi-Grade)
  const [sjWarehouseId, setSjWarehouseId] = React.useState("");
  const [sjDate, setSjDate] = React.useState(todayWibIsoClient());
  const [sjUnit, setSjUnit] = React.useState<"IKAT" | "BUTIR">("IKAT");
  const [sjQtyA, setSjQtyA] = React.useState("10");
  const [sjQtyB, setSjQtyB] = React.useState("0");
  const [sjQtyCracked, setSjQtyCracked] = React.useState("0");
  const [sjExtraProdId, setSjExtraProdId] = React.useState<string>("");
  const [sjExtraQty, setSjExtraQty] = React.useState("0");
  const [sjExtraPrice, setSjExtraPrice] = React.useState("30.000");
  const [sjNotes, setSjNotes] = React.useState("");

  const loadAll = React.useCallback(async () => {
    try {
      const [poRes, dnRes, custRes, whRes, invRes, unitRes, prodRes, recRes] = await Promise.all([
        poultryApi.listSalesOrders(),
        poultryApi.listDeliveryNotes(),
        api<any>("GET", "/customers?limit=100").catch(() => []),
        api<any>("GET", "/warehouses").catch(() => []),
        poultryApi.getInventory().catch(() => null),
        poultryApi.getUnitSettings().catch(() => null),
        api<any>("GET", "/products?limit=200").catch(() => ({ items: [] })),
        poultryApi.getCustomerReceivables().catch(() => []),
      ]);
      setOrders(Array.isArray(poRes) ? poRes : []);
      setDeliveries(Array.isArray(dnRes) ? dnRes : []);
      setInventory(invRes);
      setCustomerReceivables(Array.isArray(recRes) ? recRes : []);
      if (unitRes) setUnitSettings(normalizeUnitSettings(unitRes));
      const cList = Array.isArray(custRes) ? custRes : custRes?.items ?? [];
      setCustomers(cList);
      if (!customerId && cList.length > 0) {
        const samba = cList.find((c: any) => String(c.name || "").toLowerCase().includes("samba"));
        setCustomerId(String((samba ?? cList[0]).id));
      }
      const wList = Array.isArray(whRes) ? whRes : whRes?.items ?? [];
      setWarehouses(wList);
      if (!sjWarehouseId && wList.length > 0) setSjWarehouseId(String(wList[0].id));
      const pList = Array.isArray(prodRes) ? prodRes : prodRes?.items ?? [];
      const extraEggs = pList
        .filter(
          (p: any) =>
            p.poultryItemType === "EGG_OTHER" ||
            (String(p.name || "").toLowerCase().includes("telur") &&
              p.poultryItemType !== "EGG_A" &&
              p.poultryItemType !== "EGG_B" &&
              p.sku !== "TELUR-GRADE-A" &&
              p.sku !== "TELUR-GRADE-B"),
        )
        .map((p: any) => ({
          id: Number(p.id),
          name: String(p.name),
          unit: String(p.unit || "ikat"),
          price: Number(p.price ?? p.hargaJual ?? p.purchasePrice ?? 0),
        }));
      setExtraEggProducts(extraEggs);
    } catch (e: any) {
      toast(e?.message || "Gagal memuat data Penjualan Telur.", "danger");
    }
  }, [customerId, sjWarehouseId, toast]);

  React.useEffect(() => {
    const t = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  const openPoWizard = () => {
    setPoStep(0);
    setPoOpen(true);
  };

  const openSjWizard = (po: LpSalesOrder) => {
    setSjPo(po);
    setSjStep(0);
    setSjUnit("IKAT");
    const remA = Number(po.remainingGradeAIkat ?? 0);
    const remB = Number(po.remainingGradeBIkat ?? 0);
    setSjQtyA(remA > 0 ? String(Math.min(10, remA)) : "0");
    setSjQtyB(remA <= 0 && remB > 0 ? String(Math.min(10, remB)) : "0");
    setSjExtraProdId("");
    setSjExtraQty("0");
    setSjDate(todayWibIsoClient());
    setSjNotes("");
  };

  const handlePoNext = () => {
    if (!customerId) {
      toast("Pilih dulu nama pembeli telurnya.", "warning");
      return;
    }
    const term = Math.round(num(paymentTermDays));
    if (term < 0 || term > 7) {
      toast("Batas bayar maksimal 7 hari (isi antara 0 sampai 7).", "warning");
      return;
    }
    const win = Math.round(num(pickupWindowDays));
    if (win < 1 || win > 10) {
      toast("Batas waktu ambil maksimal 10 hari (isi antara 1 sampai 10).", "warning");
      return;
    }
    setPoStep(1);
  };

  React.useEffect(() => {
    const cid = sjPo?.customerId ?? (customerId ? Number(customerId) : null);
    if (!cid) {
      const t = setTimeout(() => setCreditWarning(null), 0);
      return () => clearTimeout(t);
    }
    let alive = true;
    poultryApi
      .getCustomerCreditSummary(cid)
      .then((res) => {
        if (!alive) return;
        setCreditWarning(res);
        if (!sjPo && res?.paymentTermDays != null && res.paymentTermDays <= 7) {
          setPaymentTermDays(String(res.paymentTermDays));
        }
      })
      .catch(() => {
        if (alive) setCreditWarning(null);
      });
    return () => {
      alive = false;
    };
  }, [customerId, sjPo]);

  const poAIkat = poUnit === "BUTIR" ? num(contractedA) / unitSettings.eggsPerIkat : num(contractedA);
  const poBIkat = poUnit === "BUTIR" ? num(contractedB) / unitSettings.eggsPerIkat : num(contractedB);
  const poCrackedQty = num(contractedCracked);

  const handleCreatePo = async () => {
    if (!customerId) {
      toast("Pilih pembeli terlebih dahulu.", "warning");
      return;
    }
    if (poAIkat + poBIkat + poCrackedQty <= 0) {
      toast("Isi jumlah Grade A, Grade B, atau Telur Retak lebih dari 0.", "warning");
      return;
    }
    setSubmitting(true);
    try {
      await poultryApi.createSalesOrder({
        customerId: Number(customerId),
        poDate,
        pickupWindowDays: Math.round(num(pickupWindowDays)) || 10,
        paymentTermDays: Math.round(num(paymentTermDays)),
        contractedGradeAIkat: Number(poAIkat.toFixed(4)),
        priceGradeAPerKg: numMoney(priceA),
        contractedGradeBIkat: Number(poBIkat.toFixed(4)),
        priceGradeBPerKg: numMoney(priceB),
        ...(poCrackedQty > 0
          ? {
              contractedCrackedQty: poCrackedQty,
              crackedUnitMode,
              priceCrackedPerUnit: numMoney(priceCracked),
            }
          : {}),
        ppnRate: num(ppnRate),
        notes: poNotes.trim() || undefined,
      });
      toast("Pesanan pembeli (PO) berhasil dibuat.");
      setPoOpen(false);
      setPoStep(0);
      setPoNotes("");
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal membuat pesanan pembeli.", "danger");
    } finally {
      setSubmitting(false);
    }
  };

  const sjAIkatEff = sjUnit === "BUTIR" ? num(sjQtyA) / unitSettings.eggsPerIkat : num(sjQtyA);
  const sjBIkatEff = sjUnit === "BUTIR" ? num(sjQtyB) / unitSettings.eggsPerIkat : num(sjQtyB);
  const sjCrackedEff = Math.max(0, num(sjQtyCracked));
  const sjExtraQtyNum = Math.max(0, num(sjExtraQty));

  const handleSjNext = () => {
    if (!sjWarehouseId) {
      toast("Pilih gudang tempat telur diambil.", "warning");
      return;
    }
    if (sjAIkatEff <= 0 && sjBIkatEff <= 0 && sjCrackedEff <= 0 && (!sjExtraProdId || sjExtraQtyNum <= 0)) {
      toast("Jumlah telur Grade A, Grade B, Telur Retak, atau produk lain harus lebih dari 0.", "warning");
      return;
    }
    setSjStep(1);
  };

  const handleCreateSj = async () => {
    if (!sjPo || !sjWarehouseId) return;
    setSubmitting(true);
    try {
      const items: { gradeType: "GRADE_A" | "GRADE_B" | "CRACKED"; qtyIkat?: number; qtyButir?: number; qtyKg?: number }[] = [];
      if (sjAIkatEff > 0) items.push({ gradeType: "GRADE_A", qtyIkat: Number(sjAIkatEff.toFixed(4)) });
      if (sjBIkatEff > 0) items.push({ gradeType: "GRADE_B", qtyIkat: Number(sjBIkatEff.toFixed(4)) });
      if (sjCrackedEff > 0) {
        items.push(
          (sjPo as any).crackedUnitMode === "KG"
            ? { gradeType: "CRACKED", qtyKg: sjCrackedEff }
            : { gradeType: "CRACKED", qtyButir: Math.round(sjCrackedEff) },
        );
      }
      const extraItems =
        sjExtraProdId && sjExtraQtyNum > 0
          ? [{ productId: Number(sjExtraProdId), qty: sjExtraQtyNum, pricePerUnit: numMoney(sjExtraPrice) }]
          : undefined;
      await poultryApi.createDeliveryNote({
        salesOrderId: sjPo.id,
        warehouseId: Number(sjWarehouseId),
        sjDate,
        items,
        ...(extraItems ? { extraItems } : {}),
        kgPerIkat: unitSettings.kgPerIkat,
        notes: sjNotes.trim() || undefined,
      });
      toast("Surat Jalan & Faktur Tagihan (Tanpa PPN / 0%) berhasil diterbitkan!");
      setSjPo(null);
      setSjStep(0);
      setSjNotes("");
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal menerbitkan Surat Jalan.", "danger");
    } finally {
      setSubmitting(false);
    }
  };

  const selectedCustomerName =
    customers.find((c) => String(c.id) === customerId)?.name || "-";
  const selectedSjWarehouseName =
    warehouses.find((w) => String(w.id) === sjWarehouseId)?.name || "-";

  const totalEggAIkat = (inventory?.eggs ?? [])
    .filter((e) => e.gradeType === "GRADE_A")
    .reduce((s, e) => s + Number(e.qtyIkat ?? 0), 0);
  const totalEggAKg = (inventory?.eggs ?? [])
    .filter((e) => e.gradeType === "GRADE_A")
    .reduce((s, e) => s + Number(e.qtyKg ?? 0), 0);
  const totalEggBIkat = (inventory?.eggs ?? [])
    .filter((e) => e.gradeType === "GRADE_B")
    .reduce((s, e) => s + Number(e.qtyIkat ?? 0), 0);
  const totalEggBKg = (inventory?.eggs ?? [])
    .filter((e) => e.gradeType === "GRADE_B")
    .reduce((s, e) => s + Number(e.qtyKg ?? 0), 0);
  const sjWhEggA = inventory?.eggs?.find(
    (e) => String(e.warehouseId) === sjWarehouseId && e.gradeType === "GRADE_A",
  );
  const sjWhEggB = inventory?.eggs?.find(
    (e) => String(e.warehouseId) === sjWarehouseId && e.gradeType === "GRADE_B",
  );

  const poEstValue = Math.round(
    poAIkat * 15 * numMoney(priceA) + poBIkat * 15 * numMoney(priceB),
  );
  const sjQtyAKg = sjAIkatEff * unitSettings.kgPerIkat;
  const sjQtyBKg = sjBIkatEff * unitSettings.kgPerIkat;
  const sjQtyKg = sjQtyAKg + sjQtyBKg;
  const sjEstTotal = Math.round(
    sjQtyAKg * Number(sjPo?.priceGradeAPerKg ?? 0) +
      sjQtyBKg * Number(sjPo?.priceGradeBPerKg ?? 0) +
      (sjExtraProdId && sjExtraQtyNum > 0 ? sjExtraQtyNum * numMoney(sjExtraPrice) : 0),
  );
  const sjDuePreview = sjPo ? addDaysIsoClient(sjDate, sjPo.paymentTermDays) : "";

  return (
    <View className="gap-4 pb-8">
      <PageHeader
        title="Penjualan & Pengiriman Telur"
        subtitle="Catat pesanan pembeli (batas ambil 10 hari) lalu kirim bertahap dengan Surat Jalan (tempo maks 7 hari, PPN 0%)."
        onRefresh={() => void loadAll()}
        action={
          canCreatePo ? (
            <Button size="sm" onPress={openPoWizard}>
              <Plus size={14} color="#FFFFFF" />
              <Text>Buat SO</Text>
            </Button>
          ) : null
        }
      />

      {/* Stok Telur di Inventory Gudang */}
      <KpiRow>
        <KpiCard
          label="Stok Telur Grade A (Inventory)"
          value={formatEggIkatKg(totalEggAIkat, totalEggAKg)}
          hint={`~${fmtNum(formatEggStockUnits(totalEggAIkat, unitSettings).trays)} Tray / ${fmtNum(formatEggStockUnits(totalEggAIkat, unitSettings).butir)} Butir`}
          icon={Package}
          tone="success"
        />
        <KpiCard
          label="Stok Telur Grade B (Inventory)"
          value={formatEggIkatKg(totalEggBIkat, totalEggBKg)}
          hint={`~${fmtNum(formatEggStockUnits(totalEggBIkat, unitSettings).trays)} Tray / ${fmtNum(formatEggStockUnits(totalEggBIkat, unitSettings).butir)} Butir`}
          icon={Package}
          tone="info"
        />
      </KpiRow>

      {/* Daftar SO Penjualan Telur */}
      <Panel
        title="Daftar SO Penjualan Telur"
        subtitle={`${filteredOrders.length} SO tercatat`}
        icon={ShoppingBag}
        right={
          <View className="w-44">
            <DatePicker
              value={poDateFilter}
              onChange={(v) => {
                setPoDateFilter(v);
                setPoPage(1);
              }}
              placeholder="Filter tgl pesan"
              clearable
              className="h-9"
            />
          </View>
        }
      >
        {filteredOrders.length === 0 ? (
          <EmptyState
            title={poDateFilter ? "Tidak ada PO pada tanggal ini" : "Belum ada pesanan pembeli"}
            text={poDateFilter ? "Coba pilih tanggal lain atau hapus filter." : "Tekan tombol hijau 'Buat Pesanan Pembeli' di atas untuk mencatat kontrak pengambilan telur."}
          />
        ) : (
          <View className="gap-3">
            {filteredOrders
              .slice((poPage - 1) * poPageSize, poPage * poPageSize)
              .map((po) => (
              <View
                key={po.id}
                className="rounded-2xl border border-border/80 bg-card p-4 gap-3"
              >
                <View className="flex-col md:flex-row md:items-start md:justify-between gap-3">
                  <View className="w-full md:flex-1 md:min-w-0">
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text className="text-base font-bold text-foreground">{po.poNumber}</Text>
                      <StatusBadge
                        status={
                          po.status === "COMPLETED"
                            ? "SELESAI"
                            : po.isExpired
                              ? "DITOLAK"
                              : "AKTIF"
                        }
                      />
                    </View>
                    <Text className="text-sm font-semibold text-foreground mt-1">
                      Pembeli: {po.customer?.name ?? "-"}
                    </Text>
                    <Text className="text-xs text-muted-foreground mt-0.5">
                      Tanggal Pesan: {tanggal(po.poDate)} • Batas Ambil: {tanggal(po.maxPickupDate)} • Batas Bayar: {po.paymentTermDays} hari setelah kirim
                    </Text>
                  </View>

                  <View className="w-full md:w-auto flex-row flex-wrap items-center gap-2">
                    <Button size="sm" variant="outline" onPress={() => setDetailPo(po)}>
                      <Eye size={14} className="text-foreground" />
                      <Text>Detail</Text>
                    </Button>
                    {canCreateSj && (po.status === "OPEN" || po.status === "PARTIAL") && !po.isExpired ? (
                      <Button size="sm" onPress={() => openSjWizard(po)}>
                        <Truck size={14} className="text-foreground" />
                        <Text>Kirim Telur (Surat Jalan)</Text>
                      </Button>
                    ) : null}
                  </View>
                </View>

                <View className="flex-row flex-wrap gap-4 border-t border-border/60 pt-2.5">
                  <Text className="text-sm text-foreground">
                    Grade A: <Text className="font-bold">{Number(po.deliveredGradeAIkat).toFixed(2)}</Text> /{" "}
                    {Number(po.contractedGradeAIkat).toFixed(2)} Ikat
                    {canSeePrice && po.priceGradeAPerKg ? ` (@ ${rupiah(po.priceGradeAPerKg)}/Kg)` : ""}
                  </Text>
                  <Text className="text-sm text-foreground">
                    Grade B: <Text className="font-bold">{Number(po.deliveredGradeBIkat).toFixed(2)}</Text> /{" "}
                    {Number(po.contractedGradeBIkat).toFixed(2)} Ikat
                    {canSeePrice && po.priceGradeBPerKg ? ` (@ ${rupiah(po.priceGradeBPerKg)}/Kg)` : ""}
                  </Text>
                </View>
              </View>
            ))}
            <PoultryPagination
              totalItems={filteredOrders.length}
              page={poPage}
              pageSize={poPageSize}
              onPageChange={setPoPage}
              onPageSizeChange={setPoPageSize}
            />
          </View>
        )}
      </Panel>

      {/* Daftar Surat Jalan & Tagihan */}
      <Panel
        title="Riwayat Pengiriman (Surat Jalan) & Status Bayar"
        subtitle={`${filteredDeliveries.length} pengiriman tercatat`}
        icon={Truck}
        right={
          <View className="w-44">
            <DatePicker
              value={dnDateFilter}
              onChange={(v) => {
                setDnDateFilter(v);
                setDnPage(1);
              }}
              placeholder="Filter tgl kirim"
              clearable
              className="h-9"
            />
          </View>
        }
      >
        {filteredDeliveries.length === 0 ? (
          <EmptyState
            title={dnDateFilter ? "Tidak ada pengiriman pada tanggal ini" : "Belum ada pengiriman telur"}
            text={dnDateFilter ? "Coba pilih tanggal lain atau hapus filter." : "Tekan tombol 'Kirim Telur (Surat Jalan)' pada salah satu pesanan pembeli di atas."}
          />
        ) : (
          <View className="gap-2.5">
            {filteredDeliveries
              .slice((dnPage - 1) * dnPageSize, dnPage * dnPageSize)
              .map((dn) => (
              <View
                key={dn.id}
                className="rounded-xl border border-border/70 bg-card p-3.5 flex-col md:flex-row md:items-center md:justify-between gap-3"
              >
                <View className="w-full md:flex-1 md:min-w-0">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="text-base font-bold text-foreground">{dn.sjNumber}</Text>
                    <StatusBadge
                      status={
                        dn.arStatus === "PAID"
                          ? "LUNAS"
                          : dn.arStatus === "PARTIAL"
                            ? "SEBAGIAN"
                            : "BELUM_LUNAS"
                      }
                    />
                  </View>
                  <Text className="text-sm text-foreground mt-0.5">
                    {dn.salesOrder?.customer?.name ?? "-"} • {dn.gradeType === "GRADE_A" ? "Grade A" : "Grade B"}:{" "}
                    {Number(dn.qtyIkat).toFixed(2)} Ikat ({Number(dn.qtyKg).toFixed(1)} Kg)
                  </Text>
                  <Text className="text-xs text-muted-foreground mt-0.5">
                    Kirim: {tanggal(dn.sjDate)} • Batas Bayar: {tanggal(dn.dueDate)}
                    {canSeePrice && dn.totalInvoiceAmount
                      ? ` • Tagihan: ${rupiah(dn.totalInvoiceAmount)} (Tanpa PPN / 0%)`
                      : ""}
                  </Text>
                </View>
                <View className="w-full md:w-auto flex-row flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onPress={() => setDetailDn(dn)}>
                    <Eye size={14} className="text-foreground" />
                    <Text>Detail</Text>
                  </Button>
                  {dn.invoiceOut ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => router.push(`/invoices/${dn.invoiceOut!.id}` as any)}
                    >
                      <Receipt size={14} className="text-foreground" />
                      <Text>Lihat Faktur</Text>
                    </Button>
                  ) : null}
                  {(dn as any).deliveryNoteId ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => router.push(`/delivery-notes/${(dn as any).deliveryNoteId}` as any)}
                    >
                      <Truck size={14} className="text-foreground" />
                      <Text>Lihat Surat Jalan</Text>
                    </Button>
                  ) : null}
                </View>
              </View>
            ))}
            <PoultryPagination
              totalItems={filteredDeliveries.length}
              page={dnPage}
              pageSize={dnPageSize}
              onPageChange={setDnPage}
              onPageSizeChange={setDnPageSize}
            />
          </View>
        )}
      </Panel>

      {/* Laporan Piutang per Customer */}
      {canSeePrice && customerReceivables.length > 0 ? (
        <Panel
          title="Laporan Piutang per Pelanggan (AR)"
          subtitle="Pantau sisa tagihan, faktur jatuh tempo, limit utang, dan TOP setiap pelanggan."
        >
          <View className="gap-2">
            {customerReceivables.map((c) => (
              <View
                key={c.customerId}
                className="rounded-xl border border-border/80 bg-background/60 p-3 flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
              >
                <View className="flex-1 min-w-0">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="text-sm font-bold text-foreground">{c.name}</Text>
                    <StatusBadge
                      status={
                        c.overdueCount > 0
                          ? "OVERDUE"
                          : c.outstanding > 0
                            ? "BELUM_LUNAS"
                            : "LUNAS"
                      }
                    />
                  </View>
                  <Text className="text-xs text-muted-foreground mt-0.5">
                    TOP {c.paymentTermDays} hr
                    {c.creditLimit != null ? ` · Limit: ${rupiah(c.creditLimit)}` : ""}
                    {` · Total Tagihan: ${rupiah(c.totalInvoiced)} · Dibayar: ${rupiah(c.totalPaid)}`}
                  </Text>
                </View>
                <View className="items-start sm:items-end">
                  <Text className="text-xs font-bold text-foreground">
                    Sisa Piutang: {rupiah(c.outstanding)}
                  </Text>
                  {c.overdueAmount > 0 ? (
                    <Text className="text-[11px] font-semibold text-destructive">
                      Jatuh Tempo ({c.overdueCount} faktur): {rupiah(c.overdueAmount)}
                    </Text>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        </Panel>
      ) : null}

      {/* Dialog Wizard 2 Langkah: Buat Pesanan Pembeli (PO) */}
      <Dialog open={poOpen} onOpenChange={setPoOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Buat SO Penjualan Telur</DialogTitle>
            <DialogDescription>
              Ikuti 2 langkah singkat untuk membuat Sales Order (SO) penjualan telur.
            </DialogDescription>
          </DialogHeader>
          <ScrollView className="max-h-[70vh]" keyboardShouldPersistTaps="handled">
            <View className="gap-4 py-2">
              <PoultryStepBar steps={PO_STEPS} current={poStep} onStepPress={(idx) => setPoStep(idx)} />

              {poStep === 0 ? (
                <View className="gap-3">
                  <FormField label="Pilih Pembeli Telur (Wajib)" required>
                    <SearchableSelect
                      value={selectedCustomerName === "-" ? "" : selectedCustomerName}
                      onChange={(label) => {
                        const found = customers.find((c) => c.name === label);
                        if (found) setCustomerId(String(found.id));
                      }}
                      options={customers.map((c) => c.name)}
                      placeholder="Pilih pelanggan..."
                    />
                  </FormField>

                  <View className="flex-col sm:flex-row gap-3">
                    <View className="flex-1">
                      <FormField label="Tanggal Pesan" required>
                        <DatePicker
                          value={poDate}
                          onChange={setPoDate}
                          placeholder="Pilih tanggal pesan"
                        />
                      </FormField>
                    </View>
                    <View className="flex-1">
                      <FormField label="Batas Ambil (Maks 10 Hr)">
                        <Input
                          accessibilityLabel="Batas Ambil (Maks 10 Hr)"
                          className="h-10 text-sm"
                          value={pickupWindowDays}
                          onChangeText={setPickupWindowDays}
                          keyboardType="numeric"
                        />
                      </FormField>
                    </View>
                    <View className="flex-1">
                      <FormField label="Batas Bayar (0–7 Hr)" required>
                        <Input
                          accessibilityLabel="Batas Bayar (0-7 Hr)"
                          className="h-10 text-sm"
                          value={paymentTermDays}
                          onChangeText={setPaymentTermDays}
                          keyboardType="numeric"
                        />
                      </FormField>
                    </View>
                  </View>
                </View>
              ) : null}

              {poStep === 1 ? (
                <View className="gap-3">
                  <View className="rounded-xl border border-primary/30 bg-primary/5 p-3 gap-1">
                    <Text className="text-xs font-semibold uppercase text-primary">
                      Stok Telur di Inventory Gudang
                    </Text>
                    <Text className="text-xs text-foreground">
                      Grade A: <Text className="font-bold">{formatEggIkatKg(totalEggAIkat, totalEggAKg)}</Text> · Grade B:{" "}
                      <Text className="font-bold">{formatEggIkatKg(totalEggBIkat, totalEggBKg)}</Text>
                    </Text>
                  </View>

                  <FormField label="Satuan Input Pesanan">
                    <View className="flex-row flex-wrap gap-2">
                      <Chip
                        active={poUnit === "IKAT"}
                        label="IKAT (1 Ikat = 15 Kg)"
                        onPress={() => setPoUnit("IKAT")}
                      />
                      <Chip
                        active={poUnit === "BUTIR"}
                        label="BUTIR (~240 Butir / Ikat)"
                        onPress={() => setPoUnit("BUTIR")}
                      />
                    </View>
                  </FormField>

                  <View className="flex-col sm:flex-row gap-3">
                    <View className="flex-1">
                      <FormField label={poUnit === "BUTIR" ? "Jumlah Grade A (Butir)" : "Jumlah Grade A (Ikat)"}>
                        <Input
                          accessibilityLabel="Jumlah Grade A (Ikat)"
                          className="h-10 text-sm font-semibold"
                          value={contractedA}
                          onChangeText={setContractedA}
                          keyboardType="decimal-pad"
                        />
                      </FormField>
                      {poUnit === "BUTIR" ? (
                        <Text className="text-[11px] text-primary mt-1">
                          ≈ {poAIkat.toFixed(2)} Ikat ({formatEggStockUnits(poAIkat).trays} Tray · {(poAIkat * 15).toFixed(1)} Kg)
                        </Text>
                      ) : null}
                      {poAIkat > totalEggAIkat + 0.0001 ? (
                        <Text className="text-[11px] font-semibold text-amber-600 mt-1">
                          Peringatan: melebihi stok Grade A di gudang ({totalEggAIkat.toFixed(2)} Ikat).
                        </Text>
                      ) : null}
                    </View>
                    <View className="flex-1">
                      <FormField label="Harga Grade A / Kg (Rp)">
                        <Input
                          accessibilityLabel="Harga Grade A / Kg (Rp)"
                          className="h-10 text-sm"
                          value={priceA}
                          onChangeText={(v) => setPriceA(formatThousands(v))}
                          keyboardType="numeric"
                        />
                      </FormField>
                    </View>
                  </View>

                  <View className="flex-col sm:flex-row gap-3">
                    <View className="flex-1">
                      <FormField label={poUnit === "BUTIR" ? "Jumlah Grade B (Butir)" : "Jumlah Grade B (Ikat)"}>
                        <Input
                          accessibilityLabel="Jumlah Grade B (Ikat)"
                          className="h-10 text-sm font-semibold"
                          value={contractedB}
                          onChangeText={setContractedB}
                          keyboardType="decimal-pad"
                        />
                      </FormField>
                      {poUnit === "BUTIR" ? (
                        <Text className="text-[11px] text-primary mt-1">
                          ≈ {poBIkat.toFixed(2)} Ikat ({formatEggStockUnits(poBIkat).trays} Tray · {(poBIkat * 15).toFixed(1)} Kg)
                        </Text>
                      ) : null}
                      {poBIkat > totalEggBIkat + 0.0001 ? (
                        <Text className="text-[11px] font-semibold text-amber-600 mt-1">
                          Peringatan: melebihi stok Grade B di gudang ({totalEggBIkat.toFixed(2)} Ikat).
                        </Text>
                      ) : null}
                    </View>
                    <View className="flex-1">
                      <FormField label="Harga Grade B / Kg (Rp)">
                        <Input
                          accessibilityLabel="Harga Grade B / Kg (Rp)"
                          className="h-10 text-sm"
                          value={priceB}
                          onChangeText={(v) => setPriceB(formatThousands(v))}
                          keyboardType="numeric"
                        />
                      </FormField>
                    </View>
                  </View>

                  {creditWarning?.hasUnpaid ? (
                    <View className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 flex-row items-start gap-2">
                      <AlertTriangle size={16} color="#D97706" />
                      <View className="flex-1">
                        <Text className="text-xs font-bold text-amber-800 dark:text-amber-300">
                          Peringatan Piutang Pelanggan ({creditWarning.customerName})
                        </Text>
                        <Text className="text-[11px] text-amber-700 dark:text-amber-400">
                          Masih ada {creditWarning.unpaidCount} faktur belum lunas sebesar {rupiah(creditWarning.outstandingAmount)}
                          {creditWarning.overdueCount > 0 ? ` (${creditWarning.overdueCount} faktur jatuh tempo: ${rupiah(creditWarning.overdueAmount)})` : ""}
                          {creditWarning.exceedsCreditLimit ? " — MELEBIHI LIMIT UTANG!" : ""}
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  <FormField label="Pilihan Pajak (PPN)">
                    <View className="flex-row flex-wrap gap-1.5">
                      {[
                        { label: "Bebas PPN (0%)", val: "0" },
                        { label: "PPN 11%", val: "11" },
                        { label: "PPN 12%", val: "12" },
                      ].map((p) => (
                        <Chip
                          key={p.val}
                          active={ppnRate === p.val}
                          label={p.label}
                          onPress={() => setPpnRate(p.val)}
                        />
                      ))}
                    </View>
                  </FormField>

                  <View className="rounded-xl border border-border/80 bg-background/60 p-3 gap-2">
                    <Text className="text-xs font-semibold text-foreground">
                      Telur Retak / Pecah (Opsional)
                    </Text>
                    <View className="flex-row flex-wrap gap-1.5">
                      <Chip
                        active={crackedUnitMode === "BUTIR"}
                        label="Satuan: BUTIR"
                        onPress={() => setCrackedUnitMode("BUTIR")}
                      />
                      <Chip
                        active={crackedUnitMode === "KG"}
                        label="Satuan: KG"
                        onPress={() => setCrackedUnitMode("KG")}
                      />
                    </View>
                    <View className="flex-col sm:flex-row gap-2">
                      <View className="flex-1">
                        <FormField label={`Jumlah Retak (${crackedUnitMode})`}>
                          <Input
                            className="h-9 text-sm"
                            value={contractedCracked}
                            onChangeText={setContractedCracked}
                            keyboardType="decimal-pad"
                          />
                        </FormField>
                      </View>
                      <View className="flex-1">
                        <FormField label={`Harga / ${crackedUnitMode} (Rp)`}>
                          <Input
                            className="h-9 text-sm"
                            value={priceCracked}
                            onChangeText={(v) => setPriceCracked(formatThousands(v))}
                            keyboardType="numeric"
                          />
                        </FormField>
                      </View>
                    </View>
                  </View>

                  <FormField label="Catatan Pesanan (Opsional)">
                    <Input
                      className="h-10 text-sm"
                      value={poNotes}
                      onChangeText={setPoNotes}
                      placeholder="Contoh: Diambil bertahap 3x seminggu"
                    />
                  </FormField>

                  <View className="rounded-2xl border border-primary/40 bg-primary/5 p-4 gap-1">
                    <Text className="text-base font-bold text-primary mb-1">
                      Cek Dulu Sebelum Simpan
                    </Text>
                    <SummaryRow label="Pembeli" value={selectedCustomerName} highlight />
                    <SummaryRow
                      label="Batas Ambil & Bayar"
                      value={`Maks ${pickupWindowDays} hari ambil • Bayar ${paymentTermDays} hari setelah kirim`}
                    />
                    <SummaryRow
                      label="Total Pesanan"
                      value={`Grade A: ${contractedA} Ikat • Grade B: ${contractedB} Ikat`}
                    />
                    <SummaryRow
                      label="Perkiraan Nilai Pesanan (PPN 0%)"
                      value={rupiah(poEstValue)}
                      highlight
                    />
                  </View>
                </View>
              ) : null}

              <WizardFooterNav
                step={poStep}
                totalSteps={PO_STEPS.length}
                onBack={() => setPoStep(0)}
                onNext={handlePoNext}
                onSubmit={() => void handleCreatePo()}
                submitting={submitting}
                submitLabel="Simpan SO"
              />
            </View>
          </ScrollView>
        </DialogContent>
      </Dialog>

      {/* Dialog Wizard 2 Langkah: Kirim Telur (Surat Jalan Parsial) */}
      <Dialog open={Boolean(sjPo)} onOpenChange={(o) => !o && setSjPo(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Kirim Telur (Surat Jalan) — {sjPo?.poNumber}</DialogTitle>
            <DialogDescription>
              Stok telur gudang otomatis berkurang dan faktur tagihan (Tanpa PPN / 0%) langsung dibuat.
            </DialogDescription>
          </DialogHeader>
          <ScrollView className="max-h-[70vh]" keyboardShouldPersistTaps="handled">
            <View className="gap-4 py-2">
              <PoultryStepBar steps={SJ_STEPS} current={sjStep} onStepPress={(idx) => setSjStep(idx)} />

              {sjStep === 0 && sjPo ? (
                <View className="gap-3">
                  {creditWarning?.hasUnpaid ? (
                    <View className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 flex-row items-start gap-2">
                      <AlertTriangle size={16} color="#D97706" />
                      <View className="flex-1">
                        <Text className="text-xs font-bold text-amber-800 dark:text-amber-300">
                          Peringatan: Pelanggan masih punya utang belum lunas!
                        </Text>
                        <Text className="text-[11px] text-amber-700 dark:text-amber-400">
                          {creditWarning.unpaidCount} faktur belum lunas ({rupiah(creditWarning.outstandingAmount)})
                          {creditWarning.overdueCount > 0 ? ` · ${creditWarning.overdueCount} jatuh tempo` : ""}
                          {creditWarning.exceedsCreditLimit ? " · Melebihi limit kredit" : ""}
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  <FormField label="Diambil dari Gudang Mana?" required>
                    <View className="gap-2">
                      {warehouses.map((w) => (
                        <BigChoiceCard
                          key={w.id}
                          active={sjWarehouseId === String(w.id)}
                          title={w.name}
                          onPress={() => setSjWarehouseId(String(w.id))}
                        />
                      ))}
                    </View>
                  </FormField>

                  <FormField label="Satuan Pengiriman">
                    <View className="flex-row flex-wrap gap-2">
                      <Chip
                        active={sjUnit === "IKAT"}
                        label={`IKAT (${unitSettings.kgPerIkat} Kg)`}
                        onPress={() => setSjUnit("IKAT")}
                      />
                      <Chip
                        active={sjUnit === "BUTIR"}
                        label={`BUTIR (~${unitSettings.eggsPerIkat} Btr/Ikat)`}
                        onPress={() => setSjUnit("BUTIR")}
                      />
                    </View>
                  </FormField>

                  <View className="flex-col sm:flex-row gap-3">
                    <View className="flex-1">
                      <FormField
                        label={`Kirim Grade A (${sjUnit === "BUTIR" ? "Butir" : "Ikat"})`}
                        hint={`Sisa SO: ${Number(sjPo.remainingGradeAIkat ?? 0).toFixed(2)} Ikat · Stok: ${formatEggIkatKg(Number(sjWhEggA?.qtyIkat ?? 0), Number(sjWhEggA?.qtyKg ?? 0))}`}
                      >
                        <Input
                          accessibilityLabel="Jumlah Dikirim Grade A"
                          className="h-10 text-sm font-semibold"
                          value={sjQtyA}
                          onChangeText={setSjQtyA}
                          keyboardType="decimal-pad"
                        />
                      </FormField>
                    </View>
                    <View className="flex-1">
                      <FormField
                        label={`Kirim Grade B (${sjUnit === "BUTIR" ? "Butir" : "Ikat"})`}
                        hint={`Sisa SO: ${Number(sjPo.remainingGradeBIkat ?? 0).toFixed(2)} Ikat · Stok: ${formatEggIkatKg(Number(sjWhEggB?.qtyIkat ?? 0), Number(sjWhEggB?.qtyKg ?? 0))}`}
                      >
                        <Input
                          accessibilityLabel="Jumlah Dikirim Grade B"
                          className="h-10 text-sm font-semibold"
                          value={sjQtyB}
                          onChangeText={setSjQtyB}
                          keyboardType="decimal-pad"
                        />
                      </FormField>
                    </View>
                  </View>

                  {Number((sjPo as any).contractedCrackedQty ?? 0) > 0 ? (
                    <FormField
                      label={`Kirim Telur Retak (${(sjPo as any).crackedUnitMode || "BUTIR"})`}
                      hint={`Sisa SO: ${Math.max(0, Number((sjPo as any).contractedCrackedQty ?? 0) - Number((sjPo as any).deliveredCrackedQty ?? 0))}`}
                    >
                      <Input
                        className="h-10 text-sm font-semibold"
                        value={sjQtyCracked}
                        onChangeText={setSjQtyCracked}
                        keyboardType="decimal-pad"
                      />
                    </FormField>
                  ) : null}

                  {extraEggProducts.length > 0 ? (
                    <View className="rounded-xl border border-border/80 bg-muted/30 p-3 gap-2">
                      <Text className="text-xs font-semibold text-foreground">
                        Produk Telur Tambahan (Opsional — mis. Telur Omega)
                      </Text>
                      <View className="flex-row flex-wrap gap-1.5">
                        <Chip
                          active={!sjExtraProdId}
                          label="Tidak Ada"
                          onPress={() => {
                            setSjExtraProdId("");
                            setSjExtraQty("0");
                          }}
                        />
                        {extraEggProducts.map((ep) => (
                          <Chip
                            key={ep.id}
                            active={sjExtraProdId === String(ep.id)}
                            label={`${ep.name} (${ep.unit})`}
                            onPress={() => {
                              setSjExtraProdId(String(ep.id));
                              if (ep.price > 0) setSjExtraPrice(formatThousands(ep.price));
                            }}
                          />
                        ))}
                      </View>
                      {sjExtraProdId ? (
                        <View className="flex-row gap-2.5">
                          <View className="flex-1">
                            <FormField label="Jumlah">
                              <Input
                                className="h-9 text-sm"
                                keyboardType="decimal-pad"
                                value={sjExtraQty}
                                onChangeText={setSjExtraQty}
                              />
                            </FormField>
                          </View>
                          <View className="flex-1">
                            <FormField label="Harga / Satuan (Rp)">
                              <Input
                                className="h-9 text-sm"
                                keyboardType="numeric"
                                value={sjExtraPrice}
                                onChangeText={(v) => setSjExtraPrice(formatThousands(v))}
                              />
                            </FormField>
                          </View>
                        </View>
                      ) : null}
                    </View>
                  ) : null}

                  <FormField label="Tanggal Kirim" required>
                    <DatePicker
                      value={sjDate}
                      onChange={setSjDate}
                      placeholder="Pilih tanggal kirim"
                    />
                  </FormField>

                  <FormField label="Catatan Pengiriman / Supir (Opsional)">
                    <Input
                      className="h-10 text-sm"
                      value={sjNotes}
                      onChangeText={setSjNotes}
                      placeholder="Contoh: Truk B 1234 XY - Pak Budi"
                    />
                  </FormField>
                </View>
              ) : null}

              {sjStep === 1 && sjPo ? (
                <View className="rounded-2xl border border-primary/40 bg-primary/5 p-4 gap-1">
                  <Text className="text-base font-bold text-primary mb-2">
                    Cek Dulu Sebelum Terbitkan Surat Jalan
                  </Text>
                  <SummaryRow label="Pembeli" value={sjPo.customer?.name ?? "-"} highlight />
                  <SummaryRow label="Nomor SO" value={sjPo.poNumber} />
                  <SummaryRow label="Gudang Asal" value={selectedSjWarehouseName} />
                  <SummaryRow
                    label="Jenis & Jumlah"
                    value={[
                      sjAIkatEff > 0 ? `Grade A: ${sjAIkatEff.toFixed(2)} Ikat (${sjQtyAKg.toFixed(1)} Kg)` : null,
                      sjBIkatEff > 0 ? `Grade B: ${sjBIkatEff.toFixed(2)} Ikat (${sjQtyBKg.toFixed(1)} Kg)` : null,
                      sjExtraProdId && sjExtraQtyNum > 0
                        ? `${extraEggProducts.find((e) => String(e.id) === sjExtraProdId)?.name ?? "Produk Lain"}: ${sjExtraQtyNum}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(" • ")}
                    highlight
                  />
                  <SummaryRow label="Tanggal Kirim" value={sjDate} />
                  <SummaryRow label="Batas Bayar (Jatuh Tempo)" value={sjDuePreview} highlight />
                  {canSeePrice ? (
                    <SummaryRow
                      label="Total Tagihan (Tanpa PPN / 0%)"
                      value={rupiah(sjEstTotal)}
                      highlight
                    />
                  ) : null}
                  {sjNotes.trim() ? <SummaryRow label="Catatan" value={sjNotes.trim()} /> : null}
                </View>
              ) : null}

              <WizardFooterNav
                step={sjStep}
                totalSteps={SJ_STEPS.length}
                onBack={() => setSjStep(0)}
                onNext={handleSjNext}
                onSubmit={() => void handleCreateSj()}
                submitting={submitting}
                submitLabel="Terbitkan Surat Jalan & Faktur"
              />
            </View>
          </ScrollView>
        </DialogContent>
      </Dialog>

      {/* Dialog Detail Pesanan Pembeli (PO) */}
      <Dialog open={Boolean(detailPo)} onOpenChange={(o) => !o && setDetailPo(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Detail Pesanan Pembeli — {detailPo?.poNumber}</DialogTitle>
            <DialogDescription>{detailPo?.customer?.name ?? "-"}</DialogDescription>
          </DialogHeader>
          {detailPo ? (
            <ScrollView className="max-h-[65vh]">
              <View className="gap-1 py-1">
                <SummaryRow label="Status PO" value={detailPo.status} highlight />
                <SummaryRow label="Tanggal Pesanan" value={tanggal(detailPo.poDate)} />
                <SummaryRow
                  label="Batas Waktu Ambil"
                  value={`${tanggal(detailPo.maxPickupDate)} (maks ${detailPo.pickupWindowDays} hari)`}
                />
                <SummaryRow
                  label="Batas Pembayaran"
                  value={`${detailPo.paymentTermDays} hari setelah Surat Jalan`}
                />
                <SummaryRow
                  label="Grade A (Dikirim / Kontrak)"
                  value={`${Number(detailPo.deliveredGradeAIkat).toFixed(2)} / ${Number(detailPo.contractedGradeAIkat).toFixed(2)} Ikat`}
                  highlight
                />
                {canSeePrice && detailPo.priceGradeAPerKg ? (
                  <SummaryRow
                    label="Harga Kontrak Grade A"
                    value={`${rupiah(detailPo.priceGradeAPerKg)} / Kg`}
                  />
                ) : null}
                <SummaryRow
                  label="Grade B (Dikirim / Kontrak)"
                  value={`${Number(detailPo.deliveredGradeBIkat).toFixed(2)} / ${Number(detailPo.contractedGradeBIkat).toFixed(2)} Ikat`}
                />
                {canSeePrice && detailPo.priceGradeBPerKg ? (
                  <SummaryRow
                    label="Harga Kontrak Grade B"
                    value={`${rupiah(detailPo.priceGradeBPerKg)} / Kg`}
                  />
                ) : null}
                {detailPo.notes ? <SummaryRow label="Catatan" value={detailPo.notes} /> : null}
              </View>
            </ScrollView>
          ) : null}
          <DialogFooter>
            <Button size="sm" variant="outline" onPress={() => setDetailPo(null)}>
              <Text>Tutup</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Detail Surat Jalan (SJ) */}
      <Dialog open={Boolean(detailDn)} onOpenChange={(o) => !o && setDetailDn(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Detail Surat Jalan — {detailDn?.sjNumber}</DialogTitle>
            <DialogDescription>
              {detailDn ? `${detailDn.salesOrder?.customer?.name ?? "-"} · PO ${detailDn.salesOrder?.poNumber ?? "-"}` : ""}
            </DialogDescription>
          </DialogHeader>
          {detailDn ? (
            <ScrollView className="max-h-[65vh]">
              <View className="gap-1 py-1">
                <SummaryRow label="Status Pembayaran" value={detailDn.arStatus} highlight />
                <SummaryRow
                  label="Gudang Pengirim"
                  value={detailDn.warehouse?.name ?? `Gudang #${detailDn.warehouseId}`}
                />
                <SummaryRow label="Tanggal Kirim" value={tanggal(detailDn.sjDate)} />
                <SummaryRow label="Jatuh Tempo Bayar" value={tanggal(detailDn.dueDate)} highlight />
                <SummaryRow
                  label="Jenis & Jumlah Telur"
                  value={`${detailDn.gradeType === "GRADE_A" ? "Grade A" : "Grade B"} · ${Number(detailDn.qtyIkat).toFixed(2)} Ikat (${Number(detailDn.qtyKg).toFixed(1)} Kg)`}
                  highlight
                />
                {canSeePrice ? (
                  <>
                    <SummaryRow
                      label="Harga Jual / Kg"
                      value={rupiah(detailDn.unitPriceKg ?? 0)}
                    />
                    <SummaryRow
                      label="Total Tagihan (PPN 0%)"
                      value={rupiah(detailDn.totalInvoiceAmount ?? 0)}
                      highlight
                    />
                    {detailDn.cogsAmount !== undefined ? (
                      <SummaryRow label="HPP Penjualan" value={rupiah(detailDn.cogsAmount)} />
                    ) : null}
                    {detailDn.grossProfit !== undefined ? (
                      <SummaryRow label="Laba Kotor" value={rupiah(detailDn.grossProfit)} />
                    ) : null}
                  </>
                ) : null}
                {detailDn.invoiceOut?.number ? (
                  <SummaryRow label="Nomor Faktur" value={detailDn.invoiceOut.number} />
                ) : null}
              </View>
            </ScrollView>
          ) : null}
          <DialogFooter>
            <Button size="sm" variant="outline" onPress={() => setDetailDn(null)}>
              <Text>Tutup</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}
