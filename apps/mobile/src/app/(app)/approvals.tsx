import * as React from "react";
import { View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { CircleCheck } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { EmptyState, PageHeader } from "@/components/akuntra/basics";
import { useApp } from "@/store/app-store";
import { DataTable, FilterBar } from "@/components/akuntra/data-table";
import { SearchableSelect } from "@/components/akuntra/dialogs";
import { CAN_APPROVE, Row, type Col } from "@/constants/modules";
import { rupiah, compareDesc } from "@/lib/format";

const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** Format timestamp ISO ke tanggal & jam WIB (UTC+7) hingga menit, mis. "18 Des 2026, 11:01". */
function formatSubmittedWib(iso?: string | null): string {
  if (!iso) return "-";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "-";
  const wib = new Date(t + 7 * 60 * 60 * 1000);
  const dd = String(wib.getUTCDate()).padStart(2, "0");
  const mon = MONTHS_ID[wib.getUTCMonth()] ?? "";
  const yyyy = wib.getUTCFullYear();
  const hh = String(wib.getUTCHours()).padStart(2, "0");
  const mm = String(wib.getUTCMinutes()).padStart(2, "0");
  return `${dd} ${mon} ${yyyy}, ${hh}:${mm}`;
}

const APPROVAL_COLUMNS: Col[] = [
  { key: "judul", label: "Dokumen / Pengajuan", primary: true, flex: 1.7 },
  { key: "jenis", label: "Jenis", flex: 0.9 },
  { key: "pengaju", label: "Pengaju", flex: 1.1 },
  { key: "displayNilai", label: "Nilai / Jumlah", flex: 1.1 },
  { key: "diajukanPada", label: "Diajukan (WIB)", flex: 1.3 },
  { key: "waktuTunggu", label: "Waktu Tunggu", flex: 0.9 },
  { key: "status", label: "Status", fmt: "status", flex: 0.9 },
];

export default function ApprovalsScreen() {
  const router = useRouter();
  const { approvals, refreshApprovals, decide, user, data } = useApp();
  const [q, setQ] = React.useState("");
  const [type, setType] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState<string>("Semua");
  const [userFilter, setUserFilter] = React.useState("");

  useFocusEffect(
    React.useCallback(() => {
      void refreshApprovals();
    }, [refreshApprovals]),
  );

  const role = user?.role;
  const userId = user?.id;
  const roleApprovals = React.useMemo(() => {
    return approvals.filter((a) => {
      if (role === "super_admin" || role === "admin") return true;
      if (a.canApprove === false) return false;
      if (a.requestedById && userId && String(a.requestedById) === String(userId)) {
        if (!(role === "finance" && (a.module === "supplier-pos" || a.module === "invoice-in"))) {
          return false;
        }
      }

      if (role === "finance") {
        if (a.module === "receiving") return false;
        if (Array.isArray(a.steps) && a.steps.length > 0) {
          const canFinanceAny =
            a.module === "surveys" ||
            a.module === "purchase-requests" ||
            a.module === "delivery-notes" ||
            a.module === "opname" ||
            a.module === "lending";
          if (a.status === "Menunggu") {
            const hasPendingForFinance = a.steps.some(
              (st: any) =>
                st.status === "MENUNGGU" &&
                (st.approverRole === "FINANCE" || canFinanceAny),
            );
            if (!hasPendingForFinance) return false;
          } else {
            const hasFinanceStep = a.steps.some(
              (st: any) => st.approverRole === "FINANCE" || canFinanceAny,
            );
            if (!hasFinanceStep) return false;
          }
        }
      } else if (role === "procurement") {
        if (!["opname", "receiving", "purchase-requests", "lending"].includes(a.module)) return false;
      } else if (role === "gudang") {
        if (!["receiving", "purchase-requests"].includes(a.module)) return false;
      }
      return true;
    });
  }, [approvals, role, userId]);

  const pendingCount = roleApprovals.filter((a) => a.status === "Menunggu").length;
  const types = Array.from(new Set(roleApprovals.map((a) => a.jenis)));
  const s = q.trim().toLowerCase();

  const resolvedApprovals = React.useMemo(
    () =>
      roleApprovals.map((a) => {
        let pengaju = a.pengaju;
        if (!pengaju || pengaju === "-") {
          const entity = (data[a.module] ?? []).find((r: Row) => String(r.id) === String(a.refId));
          if (entity) {
            pengaju =
              entity.pelapor ||
              entity.pembuat ||
              entity.creator ||
              entity.requester ||
              entity.sales ||
              entity.pj ||
              entity.pm ||
              "";
          }
        }
        return {
          ...a,
          pengaju: pengaju || "-",
          displayNilai:
            a.module === "opname"
              ? `${a.nilai} SKU selisih`
              : a.module === "lending"
                ? "-"
                : rupiah(a.nilai),
          diajukanPada: formatSubmittedWib(a.createdAt),
          waktuTunggu: a.jam >= 24 ? `${Math.round(a.jam / 24)} hari` : `${a.jam} jam`,
        };
      }),
    [roleApprovals, data],
  );

  const requesters = React.useMemo(
    () =>
      Array.from(new Set(resolvedApprovals.map((a) => a.pengaju).filter((n) => n && n !== "-"))).sort((a, b) =>
        a.localeCompare(b, "id"),
      ),
    [resolvedApprovals],
  );

  const list = resolvedApprovals
    .filter((a) => (statusFilter === "Semua" ? true : a.status === statusFilter))
    .filter((a) => !type || a.jenis === type)
    .filter((a) => !userFilter || a.pengaju === userFilter)
    .filter((a) => !s || `${a.judul} ${a.pengaju} ${a.jenis} ${a.status} ${a.diajukanPada}`.toLowerCase().includes(s))
    .sort(compareDesc);

  const can = CAN_APPROVE.includes(user!.role);

  return (
    <>
      <PageHeader
        title="Persetujuan"
        subtitle={`${pendingCount} menunggu | Total ${roleApprovals.length} pengajuan`}
        onRefresh={refreshApprovals}
      />
      <View className="flex-row items-center gap-1.5 mb-2">
        {["Semua", "Menunggu", "Disetujui", "Ditolak"].map((st) => (
          <Button
            key={st}
            size="sm"
            variant={statusFilter === st ? "default" : "outline"}
            className="h-7 px-2.5 text-xs"
            onPress={() => setStatusFilter(st)}
          >
            <Text className="text-xs">
              {st === "Menunggu" && pendingCount > 0 ? `${st} (${pendingCount})` : st}
            </Text>
          </Button>
        ))}
      </View>
      <FilterBar
        search={q}
        onSearch={setQ}
        placeholder="Cari pengajuan, nama, atau jenis..."
        statuses={types}
        status={type}
        onStatus={setType}
        right={
          requesters.length > 1 ? (
            <View className="w-full sm:w-52">
              <SearchableSelect
                value={userFilter || "Semua pengaju"}
                options={["Semua pengaju", ...requesters]}
                onChange={(v) => setUserFilter(v === "Semua pengaju" ? "" : v)}
                placeholder="Filter pengaju..."
              />
            </View>
          ) : undefined
        }
      />
      {list.length === 0 ? (
        <EmptyState icon={CircleCheck} title="Tidak ada data" text="Tidak ada dokumen persetujuan yang cocok dengan filter." />
      ) : (
        <DataTable
          columns={APPROVAL_COLUMNS}
          rows={list}
          pageSize={8}
          onRowPress={(r) => {
            if (!r.module) return;
            router.push(`/${r.module}/${r.refId}` as any);
          }}
          renderActions={(r) => (
            <View className="flex-row items-center gap-1.5">
              {r.status === "Disetujui" ? (
                <View className="bg-emerald-500/15 border border-emerald-500/30 rounded-md px-2 py-1">
                  <Text className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    ✓ Disetujui
                  </Text>
                </View>
              ) : r.status === "Ditolak" ? (
                <View className="bg-destructive/15 border border-destructive/30 rounded-md px-2 py-1">
                  <Text className="text-[11px] font-semibold text-destructive">
                    ✗ Ditolak
                  </Text>
                </View>
              ) : can ? (
                <>
                  <Button
                    size="sm"
                    className="h-7 px-2 bg-success hover:bg-success/90"
                    onPress={() => decide(r.id, "Disetujui")}
                  >
                    <Text className="text-[11px] font-bold text-white">Setujui</Text>
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 border-danger/60"
                    onPress={() => decide(r.id, "Ditolak", "Ditolak dari tabel")}
                  >
                    <Text className="text-[11px] font-medium text-danger">Tolak</Text>
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2"
                  onPress={() => {
                    if (!r.module) return;
                    router.push(`/${r.module}/${r.refId}` as any);
                  }}
                >
                  <Text className="text-primary text-[11px]">Buka</Text>
                </Button>
              )}
            </View>
          )}
        />
      )}
    </>
  );
}
