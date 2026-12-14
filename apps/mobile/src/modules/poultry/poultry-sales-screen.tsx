import * as React from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { Plus, Receipt, ShoppingBag, Truck } from "lucide-react-native";
import {
  Chip,
  EmptyState,
  FormField,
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
import { rupiah, tanggal } from "@/lib/format";
import { api, poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import { addDaysIsoClient, num, todayWibIsoClient } from "./poultry-utils";
import type { LpDeliveryNote, LpSalesOrder } from "./types";

export function PoultrySalesScreen() {
  const router = useRouter();
  const { user, toast } = useApp();
  const canCreatePo = hasUserPermission(user, "poultry-sales", "U"); // Sales/Finance/Admin/Bos
  const canCreateSj = hasUserPermission(user, "poultry-sales", "C"); // termasuk Gudang
  const canSeePrice = hasUserPermission(user, "poultry-sales", "P");

  const [orders, setOrders] = React.useState<LpSalesOrder[]>([]);
  const [deliveries, setDeliveries] = React.useState<LpDeliveryNote[]>([]);
  const [customers, setCustomers] = React.useState<{ id: number; name: string }[]>([]);
  const [warehouses, setWarehouses] = React.useState<{ id: number; name: string }[]>([]);

  const [poOpen, setPoOpen] = React.useState(false);
  const [sjPo, setSjPo] = React.useState<LpSalesOrder | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  // Form PO Nota Induk
  const [customerId, setCustomerId] = React.useState("");
  const [poDate, setPoDate] = React.useState(todayWibIsoClient());
  const [pickupWindowDays, setPickupWindowDays] = React.useState("10");
  const [paymentTermDays, setPaymentTermDays] = React.useState("7");
  const [contractedA, setContractedA] = React.useState("50");
  const [priceA, setPriceA] = React.useState("28000");
  const [contractedB, setContractedB] = React.useState("10");
  const [priceB, setPriceB] = React.useState("24000");
  const [poNotes, setPoNotes] = React.useState("");

  // Form SJ Parsial
  const [sjWarehouseId, setSjWarehouseId] = React.useState("");
  const [sjDate, setSjDate] = React.useState(todayWibIsoClient());
  const [sjGrade, setSjGrade] = React.useState<"GRADE_A" | "GRADE_B">("GRADE_A");
  const [sjQtyIkat, setSjQtyIkat] = React.useState("10");
  const [sjNotes, setSjNotes] = React.useState("");

  const loadAll = React.useCallback(async () => {
    try {
      const [poRes, dnRes, custRes, whRes] = await Promise.all([
        poultryApi.listSalesOrders(),
        poultryApi.listDeliveryNotes(),
        api<any>("GET", "/customers?limit=100").catch(() => []),
        api<any>("GET", "/warehouses").catch(() => []),
      ]);
      setOrders(Array.isArray(poRes) ? poRes : []);
      setDeliveries(Array.isArray(dnRes) ? dnRes : []);
      const cList = Array.isArray(custRes) ? custRes : custRes?.items ?? [];
      setCustomers(cList);
      if (!customerId && cList.length > 0) setCustomerId(String(cList[0].id));
      const wList = Array.isArray(whRes) ? whRes : whRes?.items ?? [];
      setWarehouses(wList);
      if (!sjWarehouseId && wList.length > 0) setSjWarehouseId(String(wList[0].id));
    } catch (e: any) {
      toast(e?.message || "Gagal memuat data Penjualan B2B.");
    }
  }, [customerId, sjWarehouseId, toast]);

  React.useEffect(() => {
    const t = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(t);
  }, [loadAll]);

  const handleCreatePo = async () => {
    if (!customerId) {
      toast("Pilih pelanggan (off-taker) terlebih dahulu.");
      return;
    }
    const term = Math.round(num(paymentTermDays));
    if (term < 0 || term > 7) {
      toast("Tempo pembayaran PO maksimal 7 hari (0 s/d 7 hari).");
      return;
    }
    setSubmitting(true);
    try {
      await poultryApi.createSalesOrder({
        customerId: Number(customerId),
        poDate,
        pickupWindowDays: Math.round(num(pickupWindowDays)) || 10,
        paymentTermDays: term,
        contractedGradeAIkat: num(contractedA),
        priceGradeAPerKg: num(priceA),
        contractedGradeBIkat: num(contractedB),
        priceGradeBPerKg: num(priceB),
        notes: poNotes.trim() || undefined,
      });
      toast("Nota Induk PO B2B berhasil dibuat.");
      setPoOpen(false);
      setPoNotes("");
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal membuat Nota Induk PO.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSj = async () => {
    if (!sjPo || !sjWarehouseId) return;
    setSubmitting(true);
    try {
      await poultryApi.createDeliveryNote({
        salesOrderId: sjPo.id,
        warehouseId: Number(sjWarehouseId),
        sjDate,
        gradeType: sjGrade,
        qtyIkat: num(sjQtyIkat),
        kgPerIkat: 15,
        notes: sjNotes.trim() || undefined,
      });
      toast("Surat Jalan Parsial & InvoiceOut (PPN 0%) berhasil diterbitkan (EVT-04).");
      setSjPo(null);
      setSjNotes("");
      void loadAll();
    } catch (e: any) {
      toast(e?.message || "Gagal menerbitkan Surat Jalan Parsial.");
    } finally {
      setSubmitting(false);
    }
  };

  const sjQtyKg = num(sjQtyIkat) * 15;
  const sjUnitPrice = sjPo
    ? sjGrade === "GRADE_A"
      ? Number(sjPo.priceGradeAPerKg ?? 0)
      : Number(sjPo.priceGradeBPerKg ?? 0)
    : 0;
  const sjEstTotal = Math.round(sjQtyKg * sjUnitPrice);
  const sjDuePreview = sjPo ? addDaysIsoClient(sjDate, sjPo.paymentTermDays) : "";

  return (
    <View className="gap-4 pb-8">
      <PageHeader
        title="Penjualan B2B — Nota Induk PO & SJ Parsial"
        subtitle="Kontrak multi-customer & Grade A/B (window ambil maks 10 hr, tempo maks 7 hr dari tanggal SJ, PPN telur 0%)."
        onRefresh={() => void loadAll()}
        action={
          canCreatePo ? (
            <Button size="sm" onPress={() => setPoOpen(true)}>
              <Plus size={15} color="#FFFFFF" />
              <Text>Buat Nota Induk PO</Text>
            </Button>
          ) : null
        }
      />

      {/* Daftar Nota Induk PO */}
      <Panel title="Nota Induk PO B2B" subtitle={`${orders.length} kontrak PO`} icon={ShoppingBag}>
        {orders.length === 0 ? (
          <EmptyState title="Belum ada Nota Induk PO" text="Klik 'Buat Nota Induk PO' untuk membuka kontrak pengambilan telur." />
        ) : (
          <View className="gap-3">
            {orders.map((po) => (
              <View
                key={po.id}
                className="rounded-xl border border-border/80 bg-background/50 p-4 gap-2"
              >
                <View className="flex-row flex-wrap items-start justify-between gap-2">
                  <View className="flex-1 min-w-[200px]">
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text className="text-sm font-bold text-foreground">{po.poNumber}</Text>
                      <StatusBadge status={po.status === "COMPLETED" ? "SELESAI" : po.isExpired ? "DITOLAK" : "AKTIF"} />
                    </View>
                    <Text className="text-xs text-muted-foreground mt-0.5">
                      {po.customer?.name ?? "-"} · Tgl PO: {tanggal(po.poDate)} · Batas Ambil: {tanggal(po.maxPickupDate)} (Tempo {po.paymentTermDays} hr dari SJ)
                    </Text>
                  </View>
                  {canCreateSj && (po.status === "OPEN" || po.status === "PARTIAL") && !po.isExpired ? (
                    <Button
                      size="sm"
                      onPress={() => {
                        setSjPo(po);
                        setSjGrade(Number(po.remainingGradeAIkat ?? 0) > 0 ? "GRADE_A" : "GRADE_B");
                        setSjQtyIkat("10");
                      }}
                    >
                      <Truck size={14} color="#FFFFFF" />
                      <Text>Terbit SJ Parsial</Text>
                    </Button>
                  ) : null}
                </View>

                <View className="flex-row flex-wrap gap-4 border-t border-border/60 pt-2">
                  <Text className="text-xs text-foreground">
                    Grade A: {Number(po.deliveredGradeAIkat).toFixed(2)} / {Number(po.contractedGradeAIkat).toFixed(2)} Ikat
                    {canSeePrice && po.priceGradeAPerKg ? ` (@ ${rupiah(po.priceGradeAPerKg)}/Kg)` : ""}
                  </Text>
                  <Text className="text-xs text-foreground">
                    Grade B: {Number(po.deliveredGradeBIkat).toFixed(2)} / {Number(po.contractedGradeBIkat).toFixed(2)} Ikat
                    {canSeePrice && po.priceGradeBPerKg ? ` (@ ${rupiah(po.priceGradeBPerKg)}/Kg)` : ""}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </Panel>

      {/* Daftar Surat Jalan Parsial & Status InvoiceOut */}
      <Panel title="Surat Jalan Parsial & Faktur AR (InvoiceOut)" subtitle={`${deliveries.length} pengiriman`} icon={Truck}>
        {deliveries.length === 0 ? (
          <EmptyState title="Belum ada Surat Jalan Parsial" text="Terbitkan SJ Parsial dari Nota Induk PO aktif." />
        ) : (
          <View className="gap-2">
            {deliveries.slice(0, 25).map((dn) => (
              <View
                key={dn.id}
                className="rounded-xl border border-border/70 bg-background/50 p-3 flex-row flex-wrap items-center justify-between gap-2"
              >
                <View className="flex-1 min-w-[200px]">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <Text className="text-sm font-semibold text-foreground">{dn.sjNumber}</Text>
                    <StatusBadge
                      status={dn.arStatus === "PAID" ? "LUNAS" : dn.arStatus === "PARTIAL" ? "SEBAGIAN" : "BELUM_LUNAS"}
                    />
                  </View>
                  <Text className="text-xs text-muted-foreground mt-0.5">
                    {dn.salesOrder?.poNumber} · {dn.salesOrder?.customer?.name ?? "-"} · {dn.gradeType === "GRADE_A" ? "Grade A" : "Grade B"}: {Number(dn.qtyIkat).toFixed(2)} Ikat ({Number(dn.qtyKg).toFixed(1)} Kg)
                  </Text>
                  <Text className="text-xs text-muted-foreground">
                    SJ: {tanggal(dn.sjDate)} · Jatuh Tempo: {tanggal(dn.dueDate)}
                    {canSeePrice && dn.totalInvoiceAmount ? ` · Tagihan: ${rupiah(dn.totalInvoiceAmount)} (PPN 0%)` : ""}
                  </Text>
                </View>
                {dn.invoiceOut ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() => router.push("/invoices" as any)}
                  >
                    <Receipt size={14} />
                    <Text>{dn.invoiceOut.number}</Text>
                  </Button>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </Panel>

      {/* Dialog Buat PO Nota Induk */}
      <Dialog open={poOpen} onOpenChange={setPoOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Buat Nota Induk PO B2B</DialogTitle>
            <DialogDescription>
              Batas pengambilan otomatis +10 hari; tempo pembayaran maksimal 7 hari dari tanggal SJ keluar.
            </DialogDescription>
          </DialogHeader>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View className="gap-3 py-2">
              <FormField label="Pelanggan (Off-Taker)" required>
                <View className="flex-row flex-wrap gap-2">
                  {customers.slice(0, 15).map((c) => (
                    <Chip
                      key={c.id}
                      label={c.name}
                      active={customerId === String(c.id)}
                      onPress={() => setCustomerId(String(c.id))}
                    />
                  ))}
                </View>
              </FormField>

              <View className="flex-row flex-wrap gap-2">
                <View className="flex-1 min-w-[130px]">
                  <FormField label="Tanggal PO (YYYY-MM-DD)" required>
                    <Input value={poDate} onChangeText={setPoDate} />
                  </FormField>
                </View>
                <View className="w-28">
                  <FormField label="Window (Hr)">
                    <Input value={pickupWindowDays} onChangeText={setPickupWindowDays} keyboardType="numeric" />
                  </FormField>
                </View>
                <View className="w-28">
                  <FormField label="Tempo (0–7 Hr)" required>
                    <Input value={paymentTermDays} onChangeText={setPaymentTermDays} keyboardType="numeric" />
                  </FormField>
                </View>
              </View>

              <View className="flex-row flex-wrap gap-2">
                <View className="flex-1 min-w-[130px]">
                  <FormField label="Kuota Grade A (Ikat)">
                    <Input value={contractedA} onChangeText={setContractedA} keyboardType="decimal-pad" />
                  </FormField>
                </View>
                <View className="flex-1 min-w-[130px]">
                  <FormField label="Harga Grade A / Kg (Rp)">
                    <Input value={priceA} onChangeText={setPriceA} keyboardType="numeric" />
                  </FormField>
                </View>
              </View>

              <View className="flex-row flex-wrap gap-2">
                <View className="flex-1 min-w-[130px]">
                  <FormField label="Kuota Grade B (Ikat)">
                    <Input value={contractedB} onChangeText={setContractedB} keyboardType="decimal-pad" />
                  </FormField>
                </View>
                <View className="flex-1 min-w-[130px]">
                  <FormField label="Harga Grade B / Kg (Rp)">
                    <Input value={priceB} onChangeText={setPriceB} keyboardType="numeric" />
                  </FormField>
                </View>
              </View>

              <FormField label="Catatan PO">
                <Input value={poNotes} onChangeText={setPoNotes} placeholder="Opsional..." />
              </FormField>

              <View className="rounded-xl border border-primary/40 bg-primary/10 p-3">
                <Text className="text-xs text-foreground">
                  Batas Ambil Otomatis: {addDaysIsoClient(poDate, Math.round(num(pickupWindowDays)) || 10)} · PPN Telur Segar: 0%
                </Text>
              </View>
            </View>
          </ScrollView>
          <DialogFooter>
            <Button variant="outline" onPress={() => setPoOpen(false)}>
              <Text>Batal</Text>
            </Button>
            <Button disabled={submitting} onPress={() => void handleCreatePo()}>
              <Text>{submitting ? "Menyimpan..." : "Simpan PO"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Terbit SJ Parsial */}
      <Dialog open={Boolean(sjPo)} onOpenChange={(v) => !v && setSjPo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Terbit Surat Jalan Parsial — {sjPo?.poNumber}</DialogTitle>
            <DialogDescription>
              Otomatis potong stok telur, membuat InvoiceOut (PPN 0%), dan posting EVT-04 dalam 1 transaksi.
            </DialogDescription>
          </DialogHeader>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View className="gap-3 py-2">
              <FormField label="Gudang Pengiriman" required>
                <View className="flex-row flex-wrap gap-2">
                  {warehouses.map((w) => (
                    <Chip
                      key={w.id}
                      label={w.name}
                      active={sjWarehouseId === String(w.id)}
                      onPress={() => setSjWarehouseId(String(w.id))}
                    />
                  ))}
                </View>
              </FormField>

              <FormField label="Grade Telur">
                <View className="flex-row gap-2">
                  <Chip
                    label={`Grade A (sisa ${Number(sjPo?.remainingGradeAIkat ?? 0).toFixed(2)} Ikat)`}
                    active={sjGrade === "GRADE_A"}
                    onPress={() => setSjGrade("GRADE_A")}
                  />
                  <Chip
                    label={`Grade B (sisa ${Number(sjPo?.remainingGradeBIkat ?? 0).toFixed(2)} Ikat)`}
                    active={sjGrade === "GRADE_B"}
                    onPress={() => setSjGrade("GRADE_B")}
                  />
                </View>
              </FormField>

              <View className="flex-row gap-2">
                <View className="flex-1">
                  <FormField label="Tanggal SJ (YYYY-MM-DD)" required>
                    <Input value={sjDate} onChangeText={setSjDate} />
                  </FormField>
                </View>
                <View className="flex-1">
                  <FormField label="Jumlah Ikat (@ 15 Kg)" required>
                    <Input value={sjQtyIkat} onChangeText={setSjQtyIkat} keyboardType="decimal-pad" />
                  </FormField>
                </View>
              </View>

              <FormField label="Catatan Pengiriman">
                <Input value={sjNotes} onChangeText={setSjNotes} placeholder="No. Polisi / Sopir..." />
              </FormField>

              <View className="rounded-xl border border-primary/40 bg-primary/10 p-3 gap-1">
                <Text className="text-xs text-foreground">
                  Total Berat: {sjQtyKg.toFixed(2)} Kg · Jatuh Tempo Piutang: {sjDuePreview}
                </Text>
                {canSeePrice ? (
                  <Text className="text-sm font-bold text-primary">
                    Nilai Tagihan (PPN 0%): {rupiah(sjEstTotal)}
                  </Text>
                ) : null}
              </View>
            </View>
          </ScrollView>
          <DialogFooter>
            <Button variant="outline" onPress={() => setSjPo(null)}>
              <Text>Batal</Text>
            </Button>
            <Button disabled={submitting} onPress={() => void handleCreateSj()}>
              <Text>{submitting ? "Memproses..." : "Terbit SJ & Posting EVT-04"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}
