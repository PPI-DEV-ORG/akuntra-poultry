import * as React from "react";
import { View, Pressable, Platform } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Plus,
  Minus,
  Pencil,
  Trash2,
  Upload,
  FileSpreadsheet,
  RotateCcw,
  Circle,
  Users,
  CalendarDays,
  Package,
  ListChecks,
  FolderOpen,
  Wallet,
  Truck,
} from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { Text } from "@/components/ui/text";
import { PageHeader, Panel, Chip, EmptyState, Timeline, FormField } from "@/components/akuntra/basics";
import { ConfirmDialog, FormDialog } from "@/components/akuntra/dialogs";
import { ProductSelect } from "@/components/akuntra/product-select";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { DocumentViewerList } from "@/components/akuntra/document-viewer";
import { useApp } from "@/store/app-store";
import { api } from "@/services/api";
import { adaptRow, toLabel } from "@/services/adapters";
import { MODULES, type Row } from "@/constants/modules";
import { colors } from "@/tokens";
import { cn } from "@/lib/utils";
import { rupiah, tanggal } from "@/lib/format";
import { ProjectExtras, useProjectExpenses } from "@/modules/project/project-extras";
import { ProjectWalletCard } from "@/modules/cash-advance/project-wallet-card";
import { TaskDetailDialog } from "@/modules/task/task-detail-dialog";
import { CreateTaskDialog } from "@/modules/task/create-task-dialog";
import { CompleteTaskDialog } from "@/modules/task/complete-task-dialog";
import {
  TaskBoardView,
  TaskViewToggle,
  taskProgressForStatus,
  type TaskViewMode,
} from "@/modules/task/task-board-view";

const TABS = ["Ringkasan", "Tugas", "Barang", "Dokumen", "Biaya", "Riwayat"] as const;

type TabKey = typeof TABS[number];

/** Sisa hari sampai tanggal target (negatif = terlambat). */
function daysUntil(date: string): number {
  return Math.ceil((new Date(date).getTime() - Date.now()) / 86_400_000);
}

export default function ProjectDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { data, user, addRow, setStatus, patchRow, deleteRow, history, loadHistory, toast, reload, refreshModule, can, isPackageEnabled } = useApp();
  const hasSupplyChain = isPackageEnabled("supply_chain");
  const hasFinance = isPackageEnabled("finance");
  const hasCrm = isPackageEnabled("crm");
  const canViewFinancials = can("projects", "P");
  const canViewCostsTab = hasFinance && (canViewFinancials || can("projects", "U"));
  const visibleTabs = React.useMemo(
    () =>
      TABS.filter((t) => {
        if (t === "Barang" && !hasSupplyChain) return false;
        if (t === "Biaya" && !canViewCostsTab) return false;
        return true;
      }),
    [hasSupplyChain, canViewCostsTab],
  );

  const [activeTab, setActiveTab] = React.useState<TabKey>("Ringkasan");
  const [taskModalOpen, setTaskModalOpen] = React.useState(false);
  const [taskDefaultParentId, setTaskDefaultParentId] = React.useState<string | number | null>(null);
  const [reqModalOpen, setReqModalOpen] = React.useState(false);
  const [reqProduct, setReqProduct] = React.useState<Row | null>(null);
  const [reqQty, setReqQty] = React.useState("1");
  const [reqSaving, setReqSaving] = React.useState(false);
  const [returnModalOpen, setReturnModalOpen] = React.useState(false);
  const [editProjectOpen, setEditProjectOpen] = React.useState(false);
  const [deleteProjectOpen, setDeleteProjectOpen] = React.useState(false);
  const [requirements, setRequirements] = React.useState<any[]>([]);
  const [detailTask, setDetailTask] = React.useState<Row | null>(null);
  const [completeTask, setCompleteTask] = React.useState<Row | null>(null);
  const [taskView, setTaskView] = React.useState<TaskViewMode>("daftar");
  const [progressEditOpen, setProgressEditOpen] = React.useState(false);

  React.useEffect(() => {
    if (id) {
      void loadHistory("projects", id);
    }
  }, [id, loadHistory]);

  const storeProject = data.projects.find((p) => String(p.id) === String(id));
  const [remoteDetail, setRemoteDetail] = React.useState<Row | null>(null);
  const loadProjectDetail = React.useCallback(async () => {
    if (!id) return;
    try {
      const raw = await api<any>("GET", `/projects/${id}`);
      if (raw) setRemoteDetail(adaptRow("projects", raw));
    } catch {
      // Abaikan error sementara; tetap tampilkan data dari store
    }
  }, [id]);

  React.useEffect(() => {
    if (!id) return;
    let active = true;
    api<any>("GET", `/projects/${id}`)
      .then((raw) => {
        if (active && raw) setRemoteDetail(adaptRow("projects", raw));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [
    id,
    storeProject?.boqFileId,
    storeProject?.prdFileId,
    storeProject?.bahpFileId,
    storeProject?.bastFileId,
    storeProject?.doFileId,
    storeProject?.progres,
    storeProject?.status,
    storeProject?.tim,
    storeProject?.pm,
    storeProject?.nama,
  ]);
  const baseProject = storeProject ?? remoteDetail;
  const project = baseProject
    ? {
        ...baseProject,
        ...(remoteDetail ?? {}),
        prdFileId: remoteDetail?.prdFileId ?? storeProject?.prdFileId ?? null,
        bahpFileId: remoteDetail?.bahpFileId ?? storeProject?.bahpFileId ?? null,
        bastFileId: remoteDetail?.bastFileId ?? storeProject?.bastFileId ?? null,
        doFileId: remoteDetail?.doFileId ?? storeProject?.doFileId ?? null,
        boqFileId: remoteDetail?.boqFileId ?? storeProject?.boqFileId ?? null,
        nama: String(remoteDetail?.nama || remoteDetail?.name || baseProject.nama || baseProject.name || ""),
        name: String(remoteDetail?.name || remoteDetail?.nama || baseProject.name || baseProject.nama || ""),
        status: remoteDetail?.status || baseProject.status || (baseProject.status ? toLabel("projects", baseProject.status) : "Berjalan"),
        pembayaran: remoteDetail?.pembayaran || (remoteDetail?.paymentStatus ? toLabel("paymentStatus", remoteDetail.paymentStatus) : null) || baseProject.pembayaran || (baseProject.paymentStatus ? toLabel("paymentStatus", baseProject.paymentStatus) : "Belum lunas"),
        paymentStatus: remoteDetail?.paymentStatus || remoteDetail?.pembayaran || baseProject.paymentStatus || baseProject.pembayaran || "Belum lunas",
        jenis: remoteDetail?.jenis || baseProject.jenis || (baseProject.type ? toLabel("projectType", baseProject.type) : "Customer"),
        type: remoteDetail?.type || baseProject.type || remoteDetail?.jenis || baseProject.jenis || "CUSTOMER",
        customer: typeof (remoteDetail?.customer ?? baseProject.customer) === "object"
          ? ((remoteDetail?.customer ?? baseProject.customer)?.name || (remoteDetail?.customer ?? baseProject.customer)?.nama || "-")
          : String(remoteDetail?.customer || baseProject.customer || "-"),
        progres: (remoteDetail?.status === "Selesai" || baseProject.status === "Selesai" || String(remoteDetail?.status || baseProject.status).toUpperCase() === "SELESAI")
          ? 100
          : (remoteDetail?.progres ?? baseProject.progres ?? remoteDetail?.progress ?? baseProject.progress ?? 0),
        progress: (remoteDetail?.status === "Selesai" || baseProject.status === "Selesai" || String(remoteDetail?.status || baseProject.status).toUpperCase() === "SELESAI")
          ? 100
          : (remoteDetail?.progress ?? baseProject.progress ?? remoteDetail?.progres ?? baseProject.progres ?? 0),
        quotationId: remoteDetail?.quotationId ?? baseProject.quotationId ?? remoteDetail?.quotationid ?? baseProject.quotationid ?? (remoteDetail?.quotation?.id ? String(remoteDetail.quotation.id) : (baseProject.quotation?.id ? String(baseProject.quotation.id) : null)),
        quotationid: remoteDetail?.quotationid ?? baseProject.quotationid ?? remoteDetail?.quotationId ?? baseProject.quotationId ?? (remoteDetail?.quotation?.id ? String(remoteDetail.quotation.id) : (baseProject.quotation?.id ? String(baseProject.quotation.id) : null)),
        stages: remoteDetail?.stages ?? baseProject.stages ?? null,
        boqFile: remoteDetail?.boqFile ?? baseProject.boqFile ?? null,
        prdFile: remoteDetail?.prdFile ?? baseProject.prdFile ?? null,
        bahpFile: remoteDetail?.bahpFile ?? baseProject.bahpFile ?? null,
        bastFile: remoteDetail?.bastFile ?? baseProject.bastFile ?? null,
        doFile: remoteDetail?.doFile ?? baseProject.doFile ?? null,
        _invoices: remoteDetail?._invoices ?? (baseProject as any)?._invoices ?? [],
      }
    : undefined;
  const currentProgress = project
    ? (project.status === "Selesai" || String(project.status).toUpperCase() === "SELESAI" ? 100 : (Number(project.progres ?? project.progress) || 0))
    : 0;
  const [liveProgress, setLiveProgress] = React.useState<number>(currentProgress);
  const [prevProgress, setPrevProgress] = React.useState<number>(currentProgress);
  const [savingProgress, setSavingProgress] = React.useState(false);

  if (prevProgress !== currentProgress) {
    setPrevProgress(currentProgress);
    setLiveProgress(currentProgress);
  }

  const loadRequirements = React.useCallback(async () => {
    if (!id) return;
    try {
      const res = await api<any>("GET", `/projects/${id}/requirements`);
      const list = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
      setRequirements(list);
    } catch {}
  }, [id]);

  React.useEffect(() => {
    if (!id) return;
    let active = true;
    api<any>("GET", `/projects/${id}/requirements`)
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
        setRequirements(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id]);

  const projectExpenses = useProjectExpenses(project?.id, project?.nama);

  // Laba-rugi, harga jual & nilai kontrak: Finance / pimpinan (hak P di Proyek) — PM cukup melihat biaya proyek
  if (!project) {
    return (
      <EmptyState
        title="Proyek tidak ditemukan"
        text="Data proyek tidak tersedia atau telah dihapus."
        actionLabel="Kembali ke daftar proyek"
        onAction={() => router.replace("/projects")}
      />
    );
  }

  const pName = project.nama || project.name || "";
  const tasks = data.tasks.filter(
    (t) =>
      String(t.projectId) === String(project.id) ||
      String(t.project) === String(project.id) ||
      (pName && t.project === pName)
  );
  const expenses = data.expenses.filter(
    (e) => (pName && e.project === pName) || String(e.projectId) === String(project.id)
  );
  const deliveryNotes = data["delivery-notes"].filter(
    (dn) => (pName && dn.project === pName) || String(dn.projectId) === String(project.id)
  );
  const projectRequests = (data["purchase-requests"] ?? []).filter(
    (pr: any) =>
      String(pr.projectId) === String(project.id) ||
      (pName && pr.project === pName) ||
      String(pr.project) === String(project.id)
  );


  const remoteInvoices: any[] = (project as any)?._invoices ?? (remoteDetail as any)?._invoices ?? [];
  const projectInvoices = (remoteInvoices.length > 0)
    ? remoteInvoices
    : (data.invoices ?? []).filter(
        (i: any) =>
          (String(i.projectId) === String(project.id) || (!i.projectId && pName && i.project === pName)) &&
          i.status !== "Batal" &&
          i.status !== "BATAL" &&
          !i.isProforma
      );
  const revenue = projectInvoices.reduce((sum: number, i: any) => sum + Number(i.total || i.nilai || i.amount || 0), 0);

  const projectPos = (data["supplier-pos"] ?? []).filter(
    (po: any) =>
      (String(po.projectId) === String(project.id) || (!po.projectId && pName && po.project === pName)) &&
      po.status !== "Ditolak" &&
      po.status !== "DIBATALKAN"
  );
  const poCost = projectPos.reduce((sum: number, po: any) => sum + Number(po.total || 0), 0);

  const expenseCost = projectExpenses.reduce((sum: number, e: any) => sum + Number(e.nominal || 0), 0);
  const totalCost = poCost + expenseCost;
  const netProfit = revenue - totalCost;
  const marginPct = revenue > 0 ? ((netProfit / revenue) * 100).toFixed(1) : "0.0";

  function downloadProjectPnl() {
    if (!canViewFinancials) {
      toast("Akses ditolak: Hanya untuk Finance, Bos, dan Super Admin", "danger");
      return;
    }
    const header = `LAPORAN UNTUNG-RUGI (P&L) PROYEK\nNama Proyek: ${project?.nama || project?.name || ""}\nCustomer: ${project?.customer || "-"}\nTanggal Cetak: ${new Date().toISOString().slice(0, 10)}\n\n`;
    const summary = [
      `KOMPONEN KEUANGAN,NOMINAL (RP),KETERANGAN`,
      `Pendapatan DPP Invoice,${revenue},"${projectInvoices.length} invoice tercatat"`,
      
      `Biaya PO Supplier (Material),${poCost},"${projectPos.length} purchase order"`,
      `Biaya Operasional & Reimburse,${expenseCost},"${projectExpenses.length} transaksi"`,
      `Total Biaya & Beban,${totalCost},""`,
      `Laba Bersih Proyek,${netProfit},"Margin ${marginPct}%"`,
    ].join("\n");
    const filename = `pnl-${(project?.nama || project?.name || "proyek").toLowerCase().replace(/[^a-z0-9]/g, "-")}-${new Date().toISOString().slice(0, 10)}.csv`;
    if (Platform.OS !== "web" || typeof document === "undefined" || typeof URL === "undefined") {
      void import("@/lib/native-download")
        .then(({ saveAndShareTextFile }) => saveAndShareTextFile("\uFEFF" + header + summary, filename, "text/csv"))
        .then(() => toast("Laporan Untung-Rugi (P&L) proyek siap disimpan/dibagikan"))
        .catch((e: any) => toast(e?.message || "Gagal mengekspor P&L proyek", "danger"));
      return;
    }
    const blob = new Blob(["\uFEFF" + header + summary], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast("Laporan Untung-Rugi (P&L) proyek berhasil diunduh");
  }

  // Status bayar dari server, dibandingkan dengan nilai kontrak (DP lunas saja = Lunas sebagian).
  const isLunas = project.pembayaran === "Lunas" || String(project.paymentStatus).toUpperCase() === "LUNAS";
  const hasProgressChanged = liveProgress !== currentProgress;

  async function handleChangeTaskStatus(t: Row, nextStatus: string) {
    const hasProof = Boolean((t as any).bastFileId || (t as any).proofFileId);
    if (nextStatus === "DONE" && !hasProof) {
      setCompleteTask(t);
      return;
    }
    await patchRow("tasks", t.id, { status: nextStatus, progres: taskProgressForStatus(nextStatus) });
    void loadProjectDetail();
    toast(`Status tugas diubah ke ${nextStatus}`);
  }

  function markCompleted() {
    if (!project) return;
    setStatus("projects", project.id, "Selesai");
    patchRow("projects", project.id, { status: "Selesai", progres: 100 });
    toast("Proyek ditandai selesai (progres otomatis 100%)");
  }

  async function saveProgress() {
    if (!project || !hasProgressChanged) return;
    setSavingProgress(true);
    try {
      const clamped = Math.max(0, Math.min(100, Math.round(liveProgress)));
      await patchRow("projects", project.id, { progres: clamped });
      setRemoteDetail((prev) => (prev ? { ...prev, progres: clamped, progress: clamped } : prev));
      void loadProjectDetail();
      toast(`Progres project berhasil disimpan: ${clamped}%`);
    } finally {
      setSavingProgress(false);
    }
  }

  function resetProgress() {
    setLiveProgress(currentProgress);
  }

  // ── Ringkasan ──
  const pr = project as Row;
  const role = (user?.role || "").toLowerCase();
  const canCloseProject = can("projects", "U") || ["super_admin", "pm", "bos", "admin"].includes(role);
  const canSeeInvoiceStage = ["super_admin", "admin", "bos", "finance"].includes(role);
  const taskCounts = (() => {
    const counts = {
      TODO: 0,
      "IN PROGRESS": 0,
      TESTED: 0,
      DONE: 0,
      PENDING: 0,
      BLOCKED: 0,
      REJECTED: 0,
    };
    for (const t of tasks) {
      const st = String(t.status ?? "TODO").toUpperCase().replace(/_/g, " ");
      if (st in counts) {
        counts[st as keyof typeof counts] += 1;
      } else {
        counts.TODO += 1;
      }
    }
    return counts;
  })();
  const excludedTaskCount = taskCounts.REJECTED + taskCounts.BLOCKED;
  const countableTaskCount = Math.max(0, tasks.length - excludedTaskCount);
  const openTasks = tasks.filter((t) => {
    const st = String(t.status ?? "").toUpperCase();
    return st !== "DONE" && st !== "REJECTED" && st !== "BLOCKED";
  }).length;
  const taskMetricBadges = tasks.length === 0
    ? []
    : [
        { label: "TODO", count: taskCounts.TODO, cls: "bg-slate-500/10 border-slate-500/20", textCls: "text-slate-700 dark:text-slate-300", always: true },
        { label: "In Progress", count: taskCounts["IN PROGRESS"], cls: "bg-sky-500/10 border-sky-500/20", textCls: "text-sky-700 dark:text-sky-300", always: true },
        { label: "Tested", count: taskCounts.TESTED, cls: "bg-indigo-500/10 border-indigo-500/20", textCls: "text-indigo-700 dark:text-indigo-300", always: true },
        { label: "Done", count: taskCounts.DONE, cls: "bg-emerald-500/10 border-emerald-500/20", textCls: "text-emerald-700 dark:text-emerald-300", always: true },
        { label: "Pending", count: taskCounts.PENDING, cls: "bg-amber-500/10 border-amber-500/20", textCls: "text-amber-700 dark:text-amber-300", always: false },
        { label: "Blocked", count: taskCounts.BLOCKED, cls: "bg-rose-500/10 border-rose-500/20", textCls: "text-rose-700 dark:text-rose-300", always: false },
        { label: "Rejected", count: taskCounts.REJECTED, cls: "bg-neutral-500/10 border-neutral-500/20", textCls: "text-neutral-600 dark:text-neutral-300", always: false },
      ].filter((it) => it.always || it.count > 0);
  const shortageCount = requirements.filter((r: any) => Number(r.shortageQty) > 0).length;

  const targetInfo = (() => {
    if (project.status === "Selesai") return { label: "Selesai", late: false };
    if (!pr.selesai) return { label: "Target selesai belum diisi", late: false };
    const days = daysUntil(String(pr.selesai));
    if (Number.isNaN(days)) return { label: `Target ${tanggal(pr.selesai)}`, late: false };
    if (days < 0) return { label: `Terlambat ${-days} hari (target ${tanggal(pr.selesai)})`, late: true };
    return { label: days === 0 ? "Target selesai hari ini" : `${days} hari lagi · target ${tanggal(pr.selesai)}`, late: false };
  })();

  // Tahapan dari server (project.stages); fallback hitung lokal bila belum ada
  const stages = (project as any).stages as { boq: boolean; penawaran: boolean; po: boolean; progress: boolean; invoice: boolean; bast: boolean } | null;
  const hasClientPo = (data["po-client"] ?? []).some((po: any) => String(po.projectId) === String(project.id));
  const stageSteps: { key: string; label: string; done: boolean; hint: string; action: string; tab: TabKey }[] = [
    ...(hasCrm
      ? [{ key: "penawaran", label: "Penawaran", done: stages ? stages.penawaran : !!project.quotationId, hint: "tautkan penawaran ke proyek ini.", action: "Buka dokumen", tab: "Dokumen" as TabKey }]
      : []),
    ...(hasFinance
      ? [{ key: "po", label: "PO Pelanggan", done: stages ? stages.po : hasClientPo, hint: "catat PO / pesanan dari pelanggan.", action: "Catat PO", tab: "Dokumen" as TabKey }]
      : []),
    ...(hasSupplyChain
      ? [{ key: "boq", label: "Barang", done: stages ? stages.boq : requirements.length > 0, hint: "isi kebutuhan barang proyek.", action: "Isi barang", tab: "Barang" as TabKey }]
      : []),
    { key: "progress", label: "Pengerjaan", done: stages ? stages.progress : currentProgress > 0, hint: "bagi tugas ke tim & update progres.", action: "Atur tugas", tab: "Tugas" },
    ...(hasFinance && canSeeInvoiceStage
      ? [{ key: "invoice", label: "Faktur", done: stages ? stages.invoice : projectInvoices.length > 0, hint: "buat faktur ke pelanggan.", action: "Buat faktur", tab: "Dokumen" as TabKey }]
      : []),
    { key: "bast", label: "Serah terima", done: stages ? stages.bast : project.status === "Selesai" || !!pr.bastFileId, hint: "buat BAST setelah pekerjaan selesai.", action: "Buat BAST", tab: "Dokumen" },
  ];
  const nextStage = project.status === "Selesai" ? undefined : stageSteps.find((x) => !x.done);

  const shortcutCards: {
    tab: TabKey;
    icon: typeof ListChecks;
    label: string;
    value: string;
    sub: string;
    warn?: boolean;
    badges?: { label: string; count: number; cls: string; textCls: string }[];
  }[] = [
    {
      tab: "Tugas",
      icon: ListChecks,
      label: "Tugas",
      value: `${taskCounts.DONE}/${countableTaskCount || tasks.length} selesai`,
      sub: `${openTasks} berjalan · total ${tasks.length} tugas`,
      badges: taskMetricBadges,
    },
    ...(hasSupplyChain
      ? [
          {
            tab: "Barang" as TabKey,
            icon: Package,
            label: "Barang",
            value: shortageCount > 0 ? `${shortageCount} kurang` : `${requirements.length} item`,
            sub: shortageCount > 0 ? "sedang diadakan Procurement" : "stok aman",
            warn: shortageCount > 0,
          },
          { tab: "Barang" as TabKey, icon: Truck, label: "Pengiriman", value: `${deliveryNotes.length} surat jalan`, sub: "ke lokasi proyek" },
        ]
      : []),
    ...(canViewCostsTab
      ? [{ tab: "Biaya" as TabKey, icon: Wallet, label: "Biaya", value: rupiah(expenseCost), sub: `${projectExpenses.length} pengeluaran` }]
      : []),
  ];
  const infoRows = [
    { icon: Users, label: "Manajer proyek", value: pr.pm },
    { icon: Users, label: "Tim lapangan", value: pr.tim && pr.tim !== "-" ? pr.tim : "Belum ditentukan" },
    { icon: FileText, label: "Penawaran", value: pr.penawaran },
    { icon: CalendarDays, label: "Jadwal", value: `${pr.mulai ? tanggal(pr.mulai) : "-"} → ${pr.selesai ? tanggal(pr.selesai) : "-"}` },
    { icon: FolderOpen, label: "Jenis", value: project.jenis },
  ].filter((r) => r.value && r.value !== "-");

  return (
    <View className="gap-5">
      <PageHeader
        back
        title={project.nama}
        subtitle={`${project.jenis} · Customer: ${project.customer}`}
        status={project.status}
        onRefresh={() => {
          void loadRequirements();
          void loadProjectDetail();
        }}
        action={
          <>
            <Button size="sm" variant="outline" onPress={() => setEditProjectOpen(true)}>
              <Pencil size={14} color={colors.text} />
              <Text>Ubah</Text>
            </Button>
            <Button size="sm" variant="ghost" onPress={() => setDeleteProjectOpen(true)} accessibilityLabel="Hapus proyek">
              <Trash2 size={14} color={colors.danger} />
            </Button>
            {project.status !== "Selesai" && canCloseProject ? (
              <Button size="sm" onPress={markCompleted}>
                <Text>Selesaikan Proyek</Text>
              </Button>
            ) : null}
          </>
        }
      />

      {/* Tabs Menu */}
      <View className="flex-row flex-wrap items-center gap-2 w-full">
        {visibleTabs.map((tab) => (
          <Chip
            key={tab}
            label={tab}
            active={activeTab === tab}
            onPress={() => setActiveTab(tab)}
          />
        ))}
      </View>

      {/* Tab 1: Ringkasan */}
      {activeTab === "Ringkasan" && (
        <View className="gap-4">
          {/* Progres + target */}
          <Panel>
            <View className="gap-3">
              <View className="flex-row flex-wrap items-end justify-between gap-2">
                <View>
                  <Text className="text-xs text-muted-foreground">Progres pekerjaan</Text>
                  <Text className="text-3xl font-bold text-primary">{currentProgress}%</Text>
                </View>
                <View className="items-end gap-1">
                  <StatusBadge status={isLunas ? "Lunas" : project.pembayaran || "Belum lunas"} />
                  <Text className={cn("text-xs", targetInfo.late ? "text-danger font-semibold" : "text-muted-foreground")}>{targetInfo.label}</Text>
                </View>
              </View>
              <View className="h-2.5 rounded-full bg-panel overflow-hidden">
                <View
                  className={cn("h-full rounded-full", currentProgress >= 100 ? "bg-emerald-600" : "bg-primary")}
                  style={{ width: `${Math.min(100, currentProgress)}%` }}
                />
              </View>
              {countableTaskCount > 0 ? (
                <Text className="text-[11px] text-muted-foreground">
                  Otomatis dari {taskCounts.DONE}/{countableTaskCount} tugas selesai
                  {excludedTaskCount > 0 ? ` (${excludedTaskCount} rejected/blocked tidak dihitung)` : ""}
                  {project.status !== "Selesai" && currentProgress >= 100 ? " · Proyek tetap berjalan sampai ditutup manual" : ""}
                </Text>
              ) : null}
              {project.status !== "Selesai" ? (
                <Pressable onPress={() => setProgressEditOpen((v) => !v)} className="self-start flex-row items-center gap-1">
                  <Pencil size={12} color={colors.primary} />
                  <Text className="text-xs font-semibold text-primary">{progressEditOpen ? "Tutup" : "Ubah progres"}</Text>
                </Pressable>
              ) : null}
              {progressEditOpen ? (
                <View className="gap-3 rounded-xl border border-border p-3">
                  {/* Slider Progres dengan Handle & Tombol Plus/Minus di kedua ujung */}
                  <View className="flex-row items-center gap-2.5">
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-8 rounded-lg shrink-0 border-border/80 hover:bg-panel active:bg-panel"
                      disabled={liveProgress <= 0}
                      onPress={() => setLiveProgress((prev) => Math.max(0, prev - 1))}
                      accessibilityLabel="Turunkan progres 1%"
                    >
                      <Minus size={14} color={liveProgress <= 0 ? colors.muted : colors.text} />
                    </Button>

                    <Slider
                      value={liveProgress}
                      min={0}
                      max={100}
                      step={1}
                      onChange={(val) => setLiveProgress(val)}
                    />

                    <Button
                      variant="outline"
                      size="icon"
                      className="size-8 rounded-lg shrink-0 border-border/80 hover:bg-panel active:bg-panel"
                      disabled={liveProgress >= 100}
                      onPress={() => setLiveProgress((prev) => Math.min(100, prev + 1))}
                      accessibilityLabel="Naikkan progres 1%"
                    >
                      <Plus size={14} color={liveProgress >= 100 ? colors.muted : colors.text} />
                    </Button>
                  </View>

                  {/* Preset Nilai & Tombol Simpan */}
                  <View className="flex-row flex-wrap items-center justify-between gap-2">
                    <View className="flex-row flex-wrap gap-1.5 items-center">
                      {[10, 25, 50, 75, 100].map((pct) => (
                        <Button
                          key={pct}
                          size="sm"
                          variant={liveProgress === pct ? "default" : "outline"}
                          className="h-8 px-3"
                          onPress={() => setLiveProgress(pct)}
                        >
                          <Text className="text-xs">{`${pct}%`}</Text>
                        </Button>
                      ))}
                    </View>

                    <View className="flex-row items-center gap-2">
                      {hasProgressChanged && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 px-3"
                          onPress={resetProgress}
                          disabled={savingProgress}
                        >
                          <Text className="text-xs">Batal</Text>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant={hasProgressChanged ? "default" : "outline"}
                        className={cn(
                          "h-8 px-3 flex-row items-center gap-1.5",
                          !hasProgressChanged && "opacity-50"
                        )}
                        onPress={saveProgress}
                        disabled={!hasProgressChanged || savingProgress}
                      >
                        <Check size={14} color={hasProgressChanged ? colors.background : colors.muted} />
                        <Text className={cn("text-xs font-bold", hasProgressChanged ? "text-primary-foreground" : "text-muted-foreground")}>
                          {savingProgress ? "Menyimpan..." : "Simpan Progres"}
                        </Text>
                      </Button>
                    </View>
                  </View>
                </View>
              ) : null}
            </View>
          </Panel>

          {/* Tahapan + langkah berikutnya */}
          <Panel title="Tahapan Proyek">
            <View className="gap-3">
              <View className="flex-row flex-wrap gap-2">
                {stageSteps.map((stp) => (
                  <View
                    key={stp.key}
                    className={cn(
                      "flex-row items-center gap-1.5 rounded-full border px-3 py-1.5",
                      stp.done
                        ? "border-emerald-600/40 bg-emerald-600/10"
                        : stp.key === nextStage?.key
                        ? "border-primary bg-primary/10"
                        : "border-border bg-card",
                    )}
                  >
                    {stp.done ? (
                      <CheckCircle2 size={13} color={colors.success} />
                    ) : (
                      <Circle size={13} color={stp.key === nextStage?.key ? colors.primary : colors.muted} />
                    )}
                    <Text
                      className={cn(
                        "text-xs",
                        stp.done ? "text-foreground" : stp.key === nextStage?.key ? "text-primary font-semibold" : "text-muted-foreground",
                      )}
                    >
                      {stp.label}
                    </Text>
                  </View>
                ))}
              </View>
              <View className="flex-row flex-wrap items-center gap-3 rounded-xl bg-primary/5 px-3 py-2.5">
                <Text className="text-sm text-foreground flex-1 min-w-[200px]">
                  {nextStage
                    ? `Langkah berikutnya: ${nextStage.hint}`
                    : project.status === "Selesai"
                    ? "Proyek selesai."
                    : "Semua tahapan lengkap — proyek siap ditutup."}
                </Text>
                {nextStage ? (
                  <Button size="sm" onPress={() => setActiveTab(nextStage.tab)}>
                    <Text className="text-xs font-semibold text-white">{nextStage.action}</Text>
                  </Button>
                ) : project.status !== "Selesai" && canCloseProject ? (
                  <Button size="sm" onPress={markCompleted}>
                    <Text className="text-xs font-semibold text-white">Selesaikan proyek</Text>
                  </Button>
                ) : null}
              </View>
            </View>
          </Panel>

          {/* Pintasan ke tab */}
          <View className="flex-row flex-wrap gap-3">
            {shortcutCards.map((c) => (
              <Pressable
                key={c.label}
                onPress={() => setActiveTab(c.tab)}
                className="flex-1 min-w-[150px] rounded-2xl border border-border bg-card p-3 gap-1 active:opacity-80"
              >
                <View className="flex-row items-center gap-1.5">
                  <c.icon size={14} color={c.warn ? colors.warning : colors.primary} />
                  <Text className="text-xs text-muted-foreground">{c.label}</Text>
                </View>
                <Text className={cn("text-base font-bold", c.warn ? "text-warning" : "text-foreground")}>{c.value}</Text>
                <Text className="text-[11px] text-muted-foreground">{c.sub}</Text>
                {c.badges && c.badges.length > 0 ? (
                  <View className="flex-row flex-wrap gap-1 pt-1">
                    {c.badges.map((b) => (
                      <View
                        key={b.label}
                        className={cn("flex-row items-center gap-1 rounded-md border px-1.5 py-0.5", b.cls)}
                      >
                        <Text className={cn("text-[10px] font-medium", b.textCls)}>
                          {b.label}: {b.count}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </Pressable>
            ))}
          </View>

          {/* Info proyek */}
          <Panel title="Info Proyek">
            <View className="gap-0.5">
              {infoRows.map((r) => (
                <View key={r.label} className="flex-row items-start gap-2.5 py-1.5">
                  <r.icon size={15} color={colors.muted} style={{ marginTop: 2 }} />
                  <View className="flex-1">
                    <Text className="text-[11px] text-muted-foreground">{r.label}</Text>
                    <Text className="text-sm text-foreground">{String(r.value)}</Text>
                  </View>
                </View>
              ))}
            </View>
          </Panel>
        </View>
      )}

      {/* Tab 2: Tugas Bertingkat */}
      {activeTab === "Tugas" && (
        <View className="gap-4">
          <Panel
            title="Tugas"
            subtitle={tasks.length ? `${openTasks} terbuka dari ${tasks.length} · ketuk tugas untuk detail` : "Bagi pekerjaan ke tim lapangan"}
            right={
              <View className="flex-row flex-wrap items-center gap-2">
                <TaskViewToggle view={taskView} onView={setTaskView} />
                <Button
                  size="sm"
                  onPress={() => {
                    setTaskDefaultParentId(null);
                    setTaskModalOpen(true);
                  }}
                >
                  <Plus size={14} color={colors.background} />
                  <Text className="text-xs">Tambah tugas</Text>
                </Button>
              </View>
            }
          >
            <TaskBoardView
              tasks={tasks}
              allTasks={tasks}
              view={taskView}
              onSelectTask={setDetailTask}
              onChangeStatus={handleChangeTaskStatus}
              onDeleteTask={async (t) => {
                await deleteRow("tasks", t.id);
                void loadProjectDetail();
              }}
              onAddTask={() => {
                setTaskDefaultParentId(null);
                setTaskModalOpen(true);
              }}
              onAddSubTask={(parent) => {
                setTaskDefaultParentId(parent.id);
                setTaskModalOpen(true);
              }}
              emptyText="Belum ada tugas untuk proyek ini."
            />
          </Panel>
          <TaskDetailDialog
            task={detailTask ? ((data.tasks ?? []).find((t: Row) => String(t.id) === String(detailTask.id)) ?? detailTask) : null}
            open={!!detailTask}
            onOpenChange={(v) => !v && setDetailTask(null)}
            onSelectTask={setDetailTask}
            onSaved={(updated) => {
              setDetailTask(updated);
              void loadProjectDetail();
            }}
          />
          <CompleteTaskDialog
            task={completeTask ? ((data.tasks ?? []).find((t: Row) => String(t.id) === String(completeTask.id)) ?? completeTask) : null}
            open={!!completeTask}
            onOpenChange={(v) => !v && setCompleteTask(null)}
            onCompleted={() => {
              void loadProjectDetail();
            }}
          />
        </View>
      )}

      {/* Tab 3: Kebutuhan Barang & Reservasi */}
      {activeTab === "Barang" && (
        <View className="gap-4">
          <Panel
            title="Kebutuhan Barang"
            subtitle="Stok yang ada langsung disiapkan; yang kurang otomatis diajukan ke Procurement"
            right={
              <View className="flex-row flex-wrap gap-2">
                {project.quotationId ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={async () => {
                      try {
                        const res = await api<any>("POST", `/projects/${project.id}/sync-quotation`, {
                          quotationId: Number(project.quotationId),
                        });
                        await loadRequirements();
                        await refreshModule("projects");
                        toast(
                          res?.imported > 0
                            ? `${res.imported} item berhasil ditarik dari Penawaran`
                            : "Semua barang penawaran sudah ada di kebutuhan proyek",
                        );
                      } catch (e: any) {
                        toast(e?.message ?? "Gagal menarik barang dari penawaran", "danger");
                      }
                    }}
                  >
                    <Text className="text-xs">Ambil dari penawaran</Text>
                  </Button>
                ) : null}
                {requirements.length === 0 ? (
                  <Button size="sm" onPress={() => setReqModalOpen(true)}>
                    <Plus size={14} color={colors.background} />
                    <Text className="text-xs">Tambah barang</Text>
                  </Button>
                ) : null}
                <Button size="sm" variant="outline" onPress={() => setReturnModalOpen(true)}>
                  <RotateCcw size={14} color={colors.text} />
                  <Text className="text-xs">Retur sisa</Text>
                </Button>
              </View>
            }
          >
            {requirements.length === 0 ? (
              <Text className="text-muted-foreground py-4 text-center text-sm">
                Belum ada kebutuhan barang. Tekan &quot;Tambah barang&quot; atau ambil dari penawaran.
              </Text>
            ) : (
              requirements.map((r: any) => (
                <View key={r.id} className="border-border flex-row items-center justify-between border-b py-3 last:border-b-0">
                  <View className="flex-1 pr-3">
                    <View className="flex-row justify-between">
                      <Text className="text-sm font-medium">{r.product?.name ?? "Barang"}</Text>
                      <Text className="text-sm font-semibold">
                        {r.neededQty ?? r.qty} {r.product?.unit ?? "unit"}
                      </Text>
                    </View>
                    <Text className={Number(r.shortageQty) > 0 ? "text-warning text-xs mt-0.5" : "text-success text-xs mt-0.5"}>
                      {Number(r.shortageQty) > 0
                        ? `Siap ${r.reservedQty} · kurang ${r.shortageQty} ${r.product?.unit ?? "unit"} (sedang diadakan)`
                        : "Stok siap dipakai"}
                    </Text>
                  </View>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    onPress={async () => {
                      try {
                        await api("DELETE", `/projects/${project.id}/requirements/${r.id}`);
                        await loadRequirements();
                        await refreshModule("projects");
                        toast("Kebutuhan barang & permintaan berhasil dihapus");
                      } catch (e: any) {
                        toast(e?.message ?? "Gagal menghapus", "danger");
                      }
                    }}
                  >
                    <Trash2 size={14} color={colors.danger} />
                  </Button>
                </View>
              ))
            )}
          </Panel>

          {/* Panel 2: Daftar Request Barang / Pengadaan Project */}
          <Panel
            title={`Permintaan Barang (${projectRequests.length})`}
            subtitle="Pengajuan barang ke Gudang / Procurement untuk proyek ini"
            right={
              <Button
                size="sm"
                variant="outline"
                onPress={() => router.push({ pathname: "/purchase-requests/new", params: { projectId: project.id } } as any)}
              >
                <Plus size={14} color={colors.text} />
                <Text className="text-xs">Buat Permintaan</Text>
              </Button>
            }
          >
            {projectRequests.length === 0 ? (
              <Text className="text-muted-foreground py-4 text-center text-sm">
                Belum ada request barang yang diajukan untuk project ini.
              </Text>
            ) : (
              projectRequests.map((pr: any) => (
                <View
                  key={pr.id}
                  className="border-border flex-row items-center justify-between border-b py-3 last:border-b-0"
                >
                  <Pressable
                    onPress={() => router.push(`/purchase-requests/${pr.id}` as any)}
                    className="flex-1 pr-3"
                  >
                    <View className="flex-row items-center gap-2">
                      <Text className="text-sm font-semibold">{pr.nomor}</Text>
                      <StatusBadge status={pr.status} />
                    </View>
                    <Text className="text-foreground text-xs mt-1" numberOfLines={1}>
                      {pr.item || pr.tujuan || "Barang Operasional"}
                    </Text>
                    <Text className="text-muted-foreground text-[11px] mt-0.5">
                      Pemohon: {pr.pemohon || "-"} · {pr.tanggal || "-"}
                    </Text>
                  </Pressable>
                  <View className="flex-row items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 rounded-lg hover:bg-danger/10"
                      onPress={async () => {
                        const isDiajukan = pr.status === "Diajukan" || pr.status === "DIAJUKAN";
                        if (!isDiajukan) {
                          toast("Permintaan sudah berjalan tidak bisa hapus permintaan", "danger");
                          return;
                        }
                        try {
                          await api("DELETE", `/requests/${pr.id}`);
                          await refreshModule("purchase-requests");
                          await loadRequirements();
                          toast("Permintaan Barang berhasil dihapus");
                        } catch (err: any) {
                          toast(err?.message ?? "Gagal menghapus permintaan", "danger");
                        }
                      }}
                    >
                      <Trash2 size={15} color={colors.danger} />
                    </Button>
                    <Pressable
                      onPress={() => router.push(`/purchase-requests/${pr.id}` as any)}
                      className="p-1"
                    >
                      <ChevronRight size={16} color={colors.muted} />
                    </Pressable>
                  </View>
                </View>
              ))
            )}
          </Panel>

          <Panel
            title="Pengiriman ke Lokasi"
            subtitle="Surat jalan barang untuk proyek ini"
            right={
              <Button
                size="sm"
                variant="outline"
                onPress={() =>
                  router.push(`/delivery-notes/new?projectId=${project.id}` as any)
                }
              >
                <Text className="text-xs">Buat surat jalan</Text>
              </Button>
            }
          >
            {deliveryNotes.length === 0 ? (
              <Text className="text-muted-foreground py-4 text-center text-sm">Belum ada surat jalan untuk proyek ini.</Text>
            ) : (
              deliveryNotes.map((dn) => (
                <Pressable
                  key={dn.id}
                  onPress={() => router.push(`/delivery-notes/${dn.id}` as any)}
                  className="border-border flex-row items-center justify-between border-b py-3 last:border-b-0"
                >
                  <View className="flex-1 pr-2">
                    <Text className="text-sm font-semibold">{dn.nomor}</Text>
                    <Text className="text-text-secondary text-xs">{dn.alasan} · Pembawa: {dn.pembuat}</Text>
                  </View>
                  <StatusBadge status={dn.status} />
                </Pressable>
              ))
            )}
          </Panel>

          <ProjectExtras row={project} section="boq" />
        </View>
      )}

      {/* Tab 5: Dokumen (PRD, BAST, DO) */}
      {activeTab === "Dokumen" && (
        <View className="gap-4">
          <ProjectExtras row={project} section="dokumen" />
          <Panel title="File Proyek" subtitle="PRD, BAHP, BAST & DO bertanda tangan">
            <DocumentViewerList
              moduleKey="projects"
              docs={[
                "Dokumen PRD & Spesifikasi Teknis",
                "Berita Acara Hasil Pekerjaan (BAHP)",
                "Berita Acara Serah Terima (BAST)",
                "Delivery Order (DO) / Surat Jalan Bertandatangan",
              ]}
              row={project}
              onUploadFile={async (fieldKey, fileId, item) => {
                try {
                  setRemoteDetail((prev) => (prev ? { ...prev, [fieldKey]: fileId } : prev));
                  await patchRow("projects", project.id, { [fieldKey]: fileId });
                  const refreshed = await api<any>("GET", `/projects/${id}`).catch(() => null);
                  if (refreshed) {
                    setRemoteDetail(adaptRow("projects", refreshed));
                  }
                  toast(`${item.label} berhasil diperbarui`);
                } catch (err: any) {
                  toast(err?.message || "Gagal memperbarui file", "danger");
                }
              }}
            />
          </Panel>
        </View>
      )}

      {/* Tab 6: Biaya & Pengeluaran Lapangan */}
      {activeTab === "Biaya" && (
        <View className="gap-4">
          <ProjectWalletCard projectId={Number(project.id)} projectName={String(project.nama || "")} />
          {canViewFinancials ? (
            <View className="gap-2">
              <Button size="sm" variant="outline" onPress={downloadProjectPnl} className="self-end flex-row items-center gap-1.5">
                <FileSpreadsheet size={13} color={colors.success} />
                <Text className="text-xs">Unduh laba-rugi (CSV)</Text>
              </Button>
              <ProjectExtras row={project} section="biaya" />
            </View>
          ) : null}

          <Panel
            title="Pengeluaran"
            subtitle={expenses.length ? `Total ${rupiah(expenseCost)}` : "Biaya operasional proyek (bensin, makan, material kecil, dll.)"}
            right={
              <Button
                size="sm"
                onPress={() =>
                  router.push({
                    pathname: "/expenses/new",
                    params: { projectId: String(project.id), project: String(project.nama) },
                  } as any)
                }
                className="gap-1.5"
              >
                <Plus size={14} color={colors.background} />
                <Text className="text-xs font-semibold">Catat biaya</Text>
              </Button>
            }
          >
            <View className="gap-4">

              {expenses.length === 0 ? (
                <Text className="text-muted-foreground py-4 text-center text-sm">Belum ada pengeluaran yang dicatat untuk proyek ini.</Text>
              ) : (
                <View className="divide-y divide-border border border-border rounded-lg overflow-hidden">
                  {expenses.map((e) => {
                    const isTalangan = e.fundingSource === "TALANGAN_PRIBADI" || e.sumberDana?.includes("Talangan");
                    const isKas = e.fundingSource === "UANG_JALAN";
                    return (
                      <View key={e.id} className="p-3 flex-row items-center justify-between bg-card/30">
                        <View className="flex-1 pr-2">
                          <View className="flex-row items-center gap-2 flex-wrap">
                            <Text className="text-sm font-semibold text-foreground">{e.alasan || e.description || e.kategori}</Text>
                            <StatusBadge status={e.status} />
                            <View
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                isKas ? "bg-primary/15 text-primary" : isTalangan ? "bg-amber-500/15 text-amber-500" : "bg-blue-500/15 text-blue-500"
                              }`}
                            >
                              <Text className="text-[10px]">
                                {isKas || e.fundingSource === "PETTY_CASH" ? "Petty cash" : isTalangan ? "Uang sendiri" : "Dana kantor"}
                              </Text>
                            </View>
                          </View>
                          <Text className="text-xs text-muted-foreground mt-1">
                            {tanggal(e.tanggal || e.date)} · {e.pelapor || "Karyawan"}{e.kategori ? ` · ${e.kategori}` : ""}
                          </Text>
                        </View>
                        <Text className="text-sm font-bold text-foreground">{rupiah(e.nominal || e.amount || 0)}</Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          </Panel>
        </View>
      )}

      {/* Tab 7: Riwayat Timeline */}
      {activeTab === "Riwayat" && (
        <Panel title="Riwayat Aktivitas Proyek">
          <Timeline items={history("projects", project.id)} />
        </Panel>
      )}

      {/* Dialogs & Modals */}
      <CreateTaskDialog
        open={taskModalOpen}
        onOpenChange={(v) => {
          setTaskModalOpen(v);
          if (!v) {
            setTaskDefaultParentId(null);
            void loadProjectDetail();
          }
        }}
        projectId={project.id}
        projectName={project.nama || project.name}
        existingTasks={tasks}
        defaultParentId={taskDefaultParentId}
      />

      <Dialog
        open={reqModalOpen}
        onOpenChange={(open) => {
          setReqModalOpen(open);
          if (!open) {
            setReqProduct(null);
            setReqQty("1");
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Tambah Kebutuhan Barang / BOQ Proyek</DialogTitle>
          </DialogHeader>
          <View className="gap-4 py-1">
            <FormField label="Barang dari Stok / Inventory" required>
              <ProductSelect
                value={reqProduct ? String(reqProduct.nama || reqProduct.name || "") : ""}
                productId={reqProduct?.id ?? null}
                filterNonService
                placeholder="Pilih barang dari tabel stok / inventory..."
                onChange={(selected) => setReqProduct(selected)}
              />
            </FormField>
            <FormField label="Jumlah yang Dibutuhkan" required>
              <Input
                value={reqQty}
                onChangeText={(t) => setReqQty(t.replace(/\D/g, ""))}
                keyboardType="numeric"
                placeholder="Contoh: 4"
              />
            </FormField>
          </View>
          <DialogFooter>
            <Button variant="outline" onPress={() => setReqModalOpen(false)} disabled={reqSaving}>
              <Text>Batal</Text>
            </Button>
            <Button
              disabled={reqSaving}
              onPress={async () => {
                if (!reqProduct?.id) {
                  toast("Pilih barang dari daftar stok / inventory", "danger");
                  return;
                }
                const qty = Math.max(1, Math.round(Number(reqQty) || 1));
                setReqSaving(true);
                try {
                  const res = await api<any>("POST", `/projects/${project.id}/requirements`, {
                    productId: Number(reqProduct.id),
                    qty,
                  });
                  await loadRequirements();
                  setReqModalOpen(false);
                  setReqProduct(null);
                  setReqQty("1");
                  toast(
                    res?.purchaseRequestCreated
                      ? "Stok tersedia di-reserve & kekurangan otomatis dibuatkan Permintaan ke Procurement"
                      : "Kebutuhan barang dicatat & stok di-reserve",
                  );
                } catch (e: any) {
                  toast(e?.message ?? "Gagal menyimpan kebutuhan barang", "danger");
                } finally {
                  setReqSaving(false);
                }
              }}
            >
              <Text>{reqSaving ? "Menyimpan..." : "Simpan ke BOQ"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <FormDialog
        open={returnModalOpen}
        onOpenChange={setReturnModalOpen}
        title="Retur Sisa Material ke Gudang"
        fields={[
          {
            key: "produk",
            label: "Pilih Barang yang Diretur",
            type: "select",
            required: true,
            options: requirements.length > 0
              ? requirements.map((r) => String(r.product?.name ?? r.produk ?? "Barang"))
              : (data.products ?? []).map((p) => String(p.nama || p.name)).filter(Boolean),
          },
          {
            key: "qty",
            label: "Jumlah Sisa yang Dikembalikan",
            type: "number",
            required: true,
            placeholder: "Contoh: 1",
          },
          {
            key: "gudang",
            label: "Gudang Tujuan Pengembalian",
            type: "select",
            required: true,
            options: (data.warehouses ?? []).map((w) => String(w.nama || w.name)),
          },
          {
            key: "catatan",
            label: "Keterangan Retur (Opsional)",
            type: "text",
            placeholder: "Contoh: Sisa instalasi kabel 1 roll tidak terpakai",
          },
        ]}
        submitLabel="Kembalikan ke Gudang"
        onSubmit={async (v) => {
          const prod = (data.products ?? []).find((p) => (p.nama || p.name) === v.produk);
          const wh = (data.warehouses ?? []).find((w) => (w.nama || w.name) === v.gudang) ?? data.warehouses?.[0];
          if (!prod) return;
          try {
            await api("POST", `/projects/${project.id}/return-materials`, {
              warehouseId: wh?.id ? Number(wh.id) : 1,
              items: [
                {
                  productId: Number(prod.id),
                  qty: Math.max(1, Math.round(Number(v.qty) || 1)),
                  note: v.catatan || undefined,
                },
              ],
              reason: v.catatan || `Retur sisa material proyek ${project.nama}`,
            });
            await loadRequirements();
            toast(`Sisa material ${prod.nama} berhasil diretur ke gudang`);
          } catch (e: any) {
            toast(e?.message ?? "Gagal memproses retur barang", "danger");
          }
        }}
      />

      <FormDialog
        open={editProjectOpen}
        onOpenChange={setEditProjectOpen}
        def={MODULES.projects}
        title="Ubah Proyek"
        fields={[
          ...(MODULES.projects?.createFields || []),
          { key: "progres", label: "Progres Pekerjaan (%)", type: "number", placeholder: "Contoh: 100" },
          { key: "status", label: "Status Proyek", type: "select", options: ["Berjalan", "Terlambat", "Selesai", "Ditunda"] },
        ]}
        initialRow={{
          ...project,
          progres: project.status === "Selesai" ? "100" : String(project.progres ?? 0),
        }}
        mode="edit"
        submitLabel="Simpan Perubahan"
        onSubmit={async (patch) => {
          await patchRow("projects", project.id, patch);
          // Perbarui remoteDetail langsung agar perubahan (tim pelaksana, PM, jadwal, dll.) segera tampil
          setRemoteDetail((prev) => (prev ? { ...prev, ...patch } : prev));
          await loadProjectDetail();
        }}
      />

      <ConfirmDialog
        open={deleteProjectOpen}
        onOpenChange={setDeleteProjectOpen}
        title="Hapus proyek ini?"
        description="Proyek yang dihapus tidak dapat dikembalikan."
        confirmLabel="Ya, hapus"
        destructive
        onConfirm={() => {
          void deleteRow("projects", project.id).then((ok) => {
            if (ok) router.replace("/projects");
          });
        }}
      />
    </View>
  );
}
