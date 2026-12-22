import * as React from "react";
import { View, ScrollView, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { AlertTriangle, Clock, Download, FileSpreadsheet, PackageCheck, Plus, RefreshCw, ShieldAlert } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { KpiCard, KpiRow, PageHeader } from "@/components/akuntra/basics";
import { api, downloadLendingReport } from "@/services/api";
import { useApp } from "@/store/app-store";
import { useBreakpoint } from "@/hooks/use-breakpoint";
import { cn } from "@/lib/utils";
import {
  LENDING_STATUS_META,
  type LendingDashboardSummary,
  type LendingStatus,
  type LendingTransactionRecord,
} from "./types";
import { LendingFormDialog } from "./lending-form-dialog";

const STATUS_FILTERS: { value: string; label: string }[] = [
  { value: "ALL", label: "Semua" },
  { value: "PENDING_APPROVAL", label: "Menunggu" },
  { value: "APPROVED", label: "Siap Ambil" },
  { value: "ON_LOAN", label: "Dipinjam" },
  { value: "OVERDUE", label: "Terlambat" },
  { value: "PARTIALLY_RETURNED", label: "Kembali Sebagian" },
  { value: "RETURNED", label: "Selesai" },
  { value: "LOST_DAMAGED", label: "Rusak/Hilang" },
];

export function LendingScreen() {
  const router = useRouter();
  const { can, toast } = useApp();
  const { isMobile } = useBreakpoint();
  const [items, setItems] = React.useState<LendingTransactionRecord[]>([]);
  const [summary, setSummary] = React.useState<LendingDashboardSummary>({
    onLoanCount: 0,
    dueSoonCount: 0,
    overdueCount: 0,
    pendingApprovalCount: 0,
    lostDamagedCount: 0,
  });
  const [statusFilter, setStatusFilter] = React.useState("ALL");
  const [borrowerType, setBorrowerType] = React.useState("ALL");
  const [search, setSearch] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  const [formOpen, setFormOpen] = React.useState(false);
  const [editingLoan, setEditingLoan] = React.useState<LendingTransactionRecord | null>(null);

  const canExport = can("lending", "E");

  const buildQueryString = React.useCallback(() => {
    const params = new URLSearchParams();
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (borrowerType !== "ALL") params.set("borrowerType", borrowerType);
    if (search.trim()) params.set("search", search.trim());
    params.set("limit", "100");
    return params.toString();
  }, [statusFilter, borrowerType, search]);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQueryString();
      const [listRes, dashRes] = await Promise.all([
        api<{ items: LendingTransactionRecord[] }>("GET", `/lending?${qs}`),
        api<LendingDashboardSummary>("GET", "/lending/dashboard"),
      ]);
      setItems(listRes?.items ?? []);
      if (dashRes) setSummary(dashRes);
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Gagal memuat data peminjaman barang", "danger");
    } finally {
      setLoading(false);
    }
  }, [buildQueryString, toast]);

  React.useEffect(() => {
    let cancelled = false;
    const qs = buildQueryString();
    Promise.all([
      api<{ items: LendingTransactionRecord[] }>("GET", `/lending?${qs}`),
      api<LendingDashboardSummary>("GET", "/lending/dashboard"),
    ])
      .then(([listRes, dashRes]) => {
        if (cancelled) return;
        setItems(listRes?.items ?? []);
        if (dashRes) setSummary(dashRes);
      })
      .catch((e: unknown) => {
        if (!cancelled) toast((e as Error)?.message ?? "Gagal memuat data peminjaman barang", "danger");
      });
    return () => {
      cancelled = true;
    };
  }, [buildQueryString, toast]);

  async function handleExport(format: "pdf" | "excel") {
    try {
      await downloadLendingReport(format, buildQueryString());
      toast(`Laporan peminjaman (${format.toUpperCase()}) berhasil diunduh.`);
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Gagal mengekspor laporan", "danger");
    }
  }

  return (
    <ScrollView className="flex-1 bg-background" contentContainerStyle={{ padding: 16, gap: 16 }}>
      <PageHeader
        title="Peminjaman Barang"
        subtitle="Pencatatan, pelacakan, persetujuan, dan pengembalian barang inventaris (Internal & Eksternal)"
        action={
          <View className="flex-row flex-wrap gap-2">
            {canExport ? (
              <>
                <Button variant="outline" size="sm" onPress={() => void handleExport("excel")} className="flex-row items-center gap-1.5">
                  <FileSpreadsheet size={14} />
                  <Text className="text-xs">Excel</Text>
                </Button>
                <Button variant="outline" size="sm" onPress={() => void handleExport("pdf")} className="flex-row items-center gap-1.5">
                  <Download size={14} />
                  <Text className="text-xs">PDF</Text>
                </Button>
              </>
            ) : null}
            <Button
              size="sm"
              onPress={() => {
                setEditingLoan(null);
                setFormOpen(true);
              }}
              className="flex-row items-center gap-1.5"
            >
              <Plus size={14} color="#ffffff" />
              <Text className="text-xs font-semibold text-primary-foreground">Ajukan Peminjaman</Text>
            </Button>
          </View>
        }
      />

      {/* KPI Dashboard — memakai KpiRow & KpiCard standar Akuntra */}
      <KpiRow>
        <KpiCard
          label="Sedang Dipinjam"
          value={String(summary.onLoanCount)}
          hint="Transaksi aktif berjalan"
          tone="info"
          icon={PackageCheck}
          onPress={() => setStatusFilter("ON_LOAN")}
        />
        <KpiCard
          label="Dekat Jatuh Tempo"
          value={String(summary.dueSoonCount)}
          hint="Jatuh tempo dalam 3 hari"
          tone="warning"
          icon={Clock}
          onPress={() => setStatusFilter("ON_LOAN")}
        />
        <KpiCard
          label="Terlambat (Overdue)"
          value={String(summary.overdueCount)}
          hint="Melewati batas kembali"
          tone="danger"
          icon={AlertTriangle}
          onPress={() => setStatusFilter("OVERDUE")}
        />
        <KpiCard
          label="Rusak / Hilang"
          value={String(summary.lostDamagedCount)}
          hint="Perlu tindak lanjut"
          tone="danger"
          icon={ShieldAlert}
          onPress={() => setStatusFilter("LOST_DAMAGED")}
        />
      </KpiRow>

      {/* Filter Bar */}
      <View className="gap-2.5 bg-card border border-border rounded-xl p-3">
        <View className="flex-row flex-wrap items-center gap-2">
          <View className="flex-1 min-w-[200px]">
            <Input
              value={search}
              onChangeText={setSearch}
              placeholder="Cari nomor pinjam, peminjam, barang, atau SN..."
              onSubmitEditing={() => void loadData()}
            />
          </View>
          <View className="flex-row gap-1.5">
            {(["ALL", "INTERNAL", "EXTERNAL"] as const).map((t) => (
              <Pressable
                key={t}
                onPress={() => setBorrowerType(t)}
                className={cn(
                  "px-2.5 py-2 rounded-lg border",
                  borrowerType === t ? "bg-primary border-primary" : "bg-panel border-border",
                )}
              >
                <Text className={cn("text-xs font-semibold", borrowerType === t ? "text-primary-foreground" : "text-foreground")}>
                  {t === "ALL" ? "Semua Tipe" : t === "INTERNAL" ? "Internal" : "Eksternal"}
                </Text>
              </Pressable>
            ))}
          </View>
          <Button variant="outline" size="sm" onPress={() => void loadData()}>
            <RefreshCw size={14} />
          </Button>
        </View>

        <View className="flex-row flex-wrap gap-1.5 pt-0.5">
          {STATUS_FILTERS.map((f) => (
            <Pressable
              key={f.value}
              onPress={() => setStatusFilter(f.value)}
              className={cn(
                "px-2.5 py-1 rounded-full border",
                statusFilter === f.value ? "bg-primary border-primary" : "bg-panel border-border",
              )}
            >
              <Text
                className={cn(
                  "text-[11px] font-medium",
                  statusFilter === f.value ? "text-primary-foreground" : "text-foreground",
                )}
              >
                {f.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Daftar Transaksi */}
      {loading ? (
        <View className="py-12 items-center">
          <Text className="text-sm text-muted-foreground">Memuat daftar peminjaman...</Text>
        </View>
      ) : items.length === 0 ? (
        <View className="py-12 items-center bg-card border border-border rounded-xl">
          <Text className="text-sm font-semibold text-foreground">Belum ada transaksi peminjaman</Text>
          <Text className="text-xs text-muted-foreground mt-1">
            Klik &quot;Ajukan Peminjaman&quot; untuk mencatat peminjaman barang baru.
          </Text>
        </View>
      ) : (
        <View className="gap-2.5 pb-8">
          {items.map((row) => {
            const meta = LENDING_STATUS_META[row.status as LendingStatus] ?? {
              label: row.status,
              tone: "bg-slate-100 text-slate-700",
            };
            const totalQty = row.items.reduce((s, i) => s + i.qtyBorrowed, 0);
            const returnedQty = row.items.reduce((s, i) => s + i.qtyReturned + i.qtyLostDamaged, 0);
            return (
              <Pressable
                key={row.id}
                onPress={() => router.push(`/lending/${row.id}` as any)}
                className="bg-card border border-border rounded-xl p-3.5 gap-2"
              >
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <View className="flex-row items-center gap-2 flex-1 min-w-0">
                    <Text className="text-sm font-extrabold text-primary">{row.loanNumber}</Text>
                    <View className="px-2 py-0.5 rounded bg-panel">
                      <Text className="text-[10px] font-semibold text-muted-foreground">{row.borrowerType}</Text>
                    </View>
                  </View>
                  <View className={cn("px-2.5 py-0.5 rounded-full", meta.tone)}>
                    <Text className="text-[11px] font-semibold">{meta.label}</Text>
                  </View>
                </View>

                <View className={cn("gap-2", isMobile ? "flex-col" : "flex-row items-center justify-between")}>
                  <View className="flex-1 min-w-0">
                    <Text className="text-sm font-bold text-foreground" numberOfLines={1}>
                      {row.borrowerName}
                    </Text>
                    <Text className="text-xs text-muted-foreground" numberOfLines={2}>
                      {row.purpose} · Lokasi: {row.usageLocation}
                    </Text>
                  </View>
                  {isMobile ? (
                    <View className="bg-panel/60 rounded-lg px-2.5 py-1.5 gap-1">
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="text-[11px] text-muted-foreground">Gudang</Text>
                        <Text className="text-xs font-semibold text-foreground" numberOfLines={1}>
                          {row.warehouse?.name || "-"}
                        </Text>
                      </View>
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="text-[11px] text-muted-foreground">Jatuh Tempo</Text>
                        <Text className="text-xs font-bold text-foreground">
                          {String(row.dueDate).slice(0, 10)}
                        </Text>
                      </View>
                    </View>
                  ) : (
                    <View className="items-end shrink-0">
                      <Text className="text-xs text-muted-foreground">
                        Gudang: <Text className="font-semibold text-foreground">{row.warehouse?.name || "-"}</Text>
                      </Text>
                      <Text className="text-xs text-muted-foreground">
                        Jatuh Tempo: <Text className="font-bold text-foreground">{String(row.dueDate).slice(0, 10)}</Text>
                      </Text>
                    </View>
                  )}
                </View>

                <View className="flex-row flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-border/60">
                  <Text className="text-xs text-muted-foreground">
                    {row.items.length} jenis barang · Progress kembali: {returnedQty}/{totalQty}
                  </Text>
                  <Text className="text-xs font-semibold text-primary">Lihat Detail ›</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      <LendingFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        initial={editingLoan}
        onSaved={() => void loadData()}
      />
    </ScrollView>
  );
}
