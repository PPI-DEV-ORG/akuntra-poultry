import * as React from "react";
import { View, Pressable, ScrollView, Linking } from "react-native";
import { Check, Pencil, Plus, Trash2, Wallet, Paperclip } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/akuntra/basics";
import { DatePicker, ProjectSelect, SearchableSelect } from "@/components/akuntra/dialogs";
import { UserSelect } from "@/components/akuntra/document-select";
import { FileUploader } from "@/components/akuntra/file-uploader";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { useApp } from "@/store/app-store";
import { openFilePreview } from "@/components/akuntra/file-preview-modal";
import { api, apiBase, authFileUrl } from "@/services/api";
import { colors } from "@/tokens";
import { formatThousands, rupiah, tanggal } from "@/lib/format";

// ─────────────── Tipe & label ───────────────

export type CashAdvancePurpose =
  | "SURVEY"
  | "PENGIRIMAN"
  | "PROJECT"
  | "POC"
  | "KUNJUNGAN"
  | "MAINTENANCE"
  | "LAINNYA"
  | "ISI_SALDO"
  | "TARIK_SALDO";
export type CashAdvanceStatus = "DIAJUKAN" | "DISETUJUI" | "DITOLAK" | "DICAIRKAN" | "DILAPORKAN" | "SELESAI" | "DIBATALKAN";

export type CashAdvance = {
  id: number;
  number: string;
  purpose: CashAdvancePurpose;
  description: string;
  status: CashAdvanceStatus;
  amount: number;
  approvedAmount: number | null;
  disbursedAmount: number | null;
  disburseAdminFee?: number;
  disbursedAt: string | null;
  disburseAccountCode: string | null;
  disburseMethod: string | null;
  disburseFile: { id: number; originalName: string } | null;
  returnFile: { id: number; originalName: string } | null;
  neededDate: string | null;
  rejectReason: string | null;
  reportNote: string | null;
  reportedAt?: string | null;
  spentAmount: number;
  returnedAmount: number;
  reimbursedAmount: number;
  reimburseAdminFee?: number;
  remaining: number;
  shortage: number;
  reportedTotal: number;
  employeeId: number;
  requestedById: number;
  employee: {
    id: number;
    name: string;
    role: string;
    bankName?: string | null;
    bankAccountNo?: string | null;
    bankAccountName?: string | null;
  };
  requestedBy: { id: number; name: string };
  approvedBy: { id: number; name: string } | null;
  disbursedBy: { id: number; name: string } | null;
  settledBy: { id: number; name: string } | null;
  survey: { id: number; location: string; lead?: { name: string } | null } | null;
  deliveryNote: { id: number; number: string } | null;
  project: { id: number; name: string } | null;
  pocReport?: { id: number; number: string; title: string } | null;
  visitReport?: { id: number; number: string; title: string } | null;
  maintenanceReport?: { id: number; number: string; title: string } | null;
  items: {
    id: number;
    date: string;
    description: string;
    amount: number;
    category?: { name: string } | null;
    receiptFileIds: number[];
    /** Hasil pemeriksaan Finance per nota (diisi saat verifikasi laporan). */
    status?: "DIAJUKAN" | "SAH" | "DITOLAK" | "REVISI";
    approvedAmount?: number | null;
    rejectReason?: string | null;
  }[];
  createdAt: string;
};

export const PURPOSE_LABEL: Record<CashAdvancePurpose, string> = {
  SURVEY: "Survey",
  PENGIRIMAN: "Kirim / Ambil Barang",
  PROJECT: "Kas Proyek",
  POC: "POC",
  KUNJUNGAN: "Kunjungan (Visit)",
  MAINTENANCE: "Maintenance",
  LAINNYA: "Lainnya",
  ISI_SALDO: "Isi saldo",
  TARIK_SALDO: "Tarik saldo",
};

export const STATUS_LABEL: Record<CashAdvanceStatus, string> = {
  DIAJUKAN: "Diajukan",
  DISETUJUI: "Menunggu pencairan",
  DITOLAK: "Ditolak",
  DICAIRKAN: "Dicairkan",
  DILAPORKAN: "Dilaporkan",
  SELESAI: "Selesai",
  DIBATALKAN: "Dibatalkan",
};

const FINANCE_ROLES = ["super_admin", "admin", "bos", "finance"];
export function useIsFinance() {
  const { user } = useApp();
  return FINANCE_ROLES.includes(String(user?.role || "").toLowerCase());
}

const parseRp = (v: string) => Number(String(v).replace(/\D/g, "")) || 0;
const today = () => new Date().toISOString().slice(0, 10);

/** Akun kas / bank aktif dari server (sumber dana pencairan / tujuan pengembalian). */
export function useCashAccounts() {
  const [accounts, setAccounts] = React.useState<{ code: string; name: string }[]>([]);
  React.useEffect(() => {
    let alive = true;
    api<any>("GET", "/accounting/accounts?cash=true&postable=true")
      .then((res) => {
        const list: any[] = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
        if (alive) setAccounts(list.filter((a) => (a.status ?? "AKTIF") === "AKTIF").map((a) => ({ code: String(a.code), name: String(a.name) })));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return accounts;
}

export function AccountSelect({ value, onChange, accounts, placeholder }: { value: string; onChange: (code: string) => void; accounts: { code: string; name: string }[]; placeholder?: string }) {
  const label = (a: { code: string; name: string }) => `${a.name} [${a.code}]`;
  const current = accounts.find((a) => a.code === value);
  return (
    <SearchableSelect
      value={current ? label(current) : ""}
      options={accounts.map(label)}
      onChange={(v) => {
        const found = accounts.find((a) => label(a) === v);
        if (found) onChange(found.code);
      }}
      placeholder={placeholder || "Pilih akun kas / bank..."}
    />
  );
}

function ChoiceRow<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { key: T; title: string; desc?: string }[] }) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((opt) => {
        const active = value === opt.key;
        return (
          <Pressable
            key={opt.key}
            onPress={() => onChange(opt.key)}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            className={`flex-1 min-w-[140px] rounded-lg border px-3 py-2 ${active ? "border-primary bg-primary/10" : "border-border bg-background"}`}
          >
            <View className="flex-row items-center gap-1.5">
              {active ? <Check size={12} color={colors.primary} /> : null}
              <Text className={`text-xs font-semibold ${active ? "text-primary" : "text-foreground"}`}>{opt.title}</Text>
            </View>
            {opt.desc ? <Text className="text-[10px] text-muted-foreground mt-0.5">{opt.desc}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function openFile(fileId: number) {
  openFilePreview({ url: authFileUrl(fileId) });
}

// ─────────────── Ajukan petty cash ───────────────

export function CreateCashAdvanceDialog({
  open,
  onOpenChange,
  defaults,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  defaults?: {
    purpose?: CashAdvancePurpose;
    surveyId?: number;
    deliveryNoteId?: number;
    projectId?: number;
    pocReportId?: number;
    visitReportId?: number;
    maintenanceReportId?: number;
    description?: string;
    title?: string;
  };
  onCreated?: (row: CashAdvance) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <CreateInner onOpenChange={onOpenChange} defaults={defaults} onCreated={onCreated} /> : null}
    </Dialog>
  );
}

function CreateInner({
  onOpenChange,
  defaults,
  onCreated,
}: {
  onOpenChange: (v: boolean) => void;
  defaults?: {
    purpose?: CashAdvancePurpose;
    surveyId?: number;
    deliveryNoteId?: number;
    projectId?: number;
    pocReportId?: number;
    visitReportId?: number;
    maintenanceReportId?: number;
    description?: string;
    title?: string;
  };
  onCreated?: (row: CashAdvance) => void;
}) {
  const { data, user, toast, isPackageEnabled } = useApp();
  const crmEnabled = isPackageEnabled("crm");
  const projectsEnabled = isPackageEnabled("projects");
  const maintenanceEnabled = isPackageEnabled("maintenance");
  const [purpose, setPurpose] = React.useState<CashAdvancePurpose>(
    defaults?.purpose ?? (crmEnabled ? "SURVEY" : "PENGIRIMAN"),
  );
  const [description, setDescription] = React.useState(defaults?.description ?? "");
  const [amount, setAmount] = React.useState("");
  const [neededDate, setNeededDate] = React.useState(today());
  const [employee, setEmployee] = React.useState<{ id: string; name: string } | null>(
    user ? { id: String(user.id), name: String(user.name || "Saya") } : null,
  );
  const [saving, setSaving] = React.useState(false);
  const [project, setProject] = React.useState<{ id: string; name: string } | null>(null);
  const [pocReportId, setPocReportId] = React.useState<number | undefined>(defaults?.pocReportId);
  const [visitReportId, setVisitReportId] = React.useState<number | undefined>(defaults?.visitReportId);
  const [maintenanceReportId, setMaintenanceReportId] = React.useState<number | undefined>(defaults?.maintenanceReportId);
  const linked = !!(
    defaults?.surveyId ||
    defaults?.deliveryNoteId ||
    defaults?.projectId ||
    defaults?.pocReportId ||
    defaults?.visitReportId ||
    defaults?.maintenanceReportId
  );
  const needsProject = purpose === "PROJECT" && !defaults?.projectId;

  const pocOptions = React.useMemo(
    () =>
      ((data["poc-reports"] ?? []) as any[]).map((r) => ({
        id: Number(r.id),
        label: `${r.nomor || r.number || `POC-${r.id}`} — ${r.judul || r.title || "-"}`,
      })),
    [data],
  );
  const visitOptions = React.useMemo(
    () =>
      ((data["visit-reports"] ?? []) as any[]).map((r) => ({
        id: Number(r.id),
        label: `${r.nomor || r.number || `VST-${r.id}`} — ${r.judul || r.title || "-"}`,
      })),
    [data],
  );
  const maintenanceOptions = React.useMemo(
    () =>
      (((data as any)["maintenance-reports"] ?? []) as any[]).map((r) => ({
        id: Number(r.id),
        label: `${r.nomor || r.number || `MNT-${r.id}`} — ${r.judul || r.title || "-"}`,
      })),
    [data],
  );

  async function submit() {
    const amt = parseRp(amount);
    if (!description.trim()) return toast("Isi keperluan petty cash", "danger");
    if (amt <= 0) return toast("Isi nominal petty cash", "danger");
    if (!employee) return toast("Pilih karyawan yang memegang uang", "danger");
    if (needsProject && !project) return toast("Pilih project untuk kas proyek ini", "danger");
    setSaving(true);
    try {
      const row = await api<CashAdvance>("POST", "/cash-advances", {
        purpose,
        description: description.trim(),
        amount: amt,
        employeeId: Number(employee.id),
        surveyId: defaults?.surveyId,
        deliveryNoteId: defaults?.deliveryNoteId,
        projectId: defaults?.projectId ?? (project ? Number(project.id) : undefined),
        pocReportId: defaults?.pocReportId ?? (purpose === "POC" ? pocReportId : undefined),
        visitReportId: defaults?.visitReportId ?? (purpose === "KUNJUNGAN" ? visitReportId : undefined),
        maintenanceReportId:
          defaults?.maintenanceReportId ?? (purpose === "MAINTENANCE" ? maintenanceReportId : undefined),
        neededDate,
      });
      toast(`Petty cash ${row.number} diajukan ke Finance`);
      onCreated?.(row);
      onOpenChange(false);
    } catch (e: any) {
      toast(e?.message ?? "Gagal mengajukan petty cash", "danger");
    } finally {
      setSaving(false);
    }
  }

  return (
    <DialogContent className="w-[94vw] max-w-lg max-h-[92vh]">
      <DialogHeader>
        <DialogTitle>{defaults?.title || "Ajukan Petty Cash"}</DialogTitle>
      </DialogHeader>
      <ScrollView className="max-h-[70vh]" showsVerticalScrollIndicator={false}>
        <View className="gap-3 py-1">
          {!linked ? (
            <FormField label="Untuk keperluan">
              <ChoiceRow
                value={purpose}
                onChange={setPurpose}
                options={[
                  ...(crmEnabled ? [{ key: "SURVEY" as const, title: "Survey" }] : []),
                  { key: "PENGIRIMAN" as const, title: "Kirim / Ambil Barang" },
                  ...(projectsEnabled ? [{ key: "PROJECT" as const, title: "Kas Proyek" }] : []),
                  ...(crmEnabled
                    ? [
                        { key: "POC" as const, title: "POC" },
                        { key: "KUNJUNGAN" as const, title: "Kunjungan (Visit)" },
                      ]
                    : []),
                  ...(maintenanceEnabled ? [{ key: "MAINTENANCE" as const, title: "Maintenance" }] : []),
                  { key: "LAINNYA" as const, title: "Lainnya" },
                ]}
              />
            </FormField>
          ) : null}
          {!linked && purpose === "POC" ? (
            <FormField label="Laporan POC Terkait (Opsional)">
              <SearchableSelect
                value={pocOptions.find((o) => o.id === pocReportId)?.label ?? ""}
                options={pocOptions.map((o) => o.label)}
                onChange={(val) => {
                  const found = pocOptions.find((o) => o.label === val);
                  setPocReportId(found?.id);
                }}
                placeholder="Pilih laporan POC..."
              />
            </FormField>
          ) : null}
          {!linked && purpose === "KUNJUNGAN" ? (
            <FormField label="Laporan Kunjungan Terkait (Opsional)">
              <SearchableSelect
                value={visitOptions.find((o) => o.id === visitReportId)?.label ?? ""}
                options={visitOptions.map((o) => o.label)}
                onChange={(val) => {
                  const found = visitOptions.find((o) => o.label === val);
                  setVisitReportId(found?.id);
                }}
                placeholder="Pilih laporan kunjungan..."
              />
            </FormField>
          ) : null}
          {!linked && purpose === "MAINTENANCE" ? (
            <FormField label="Laporan Maintenance Terkait (Opsional)">
              <SearchableSelect
                value={maintenanceOptions.find((o) => o.id === maintenanceReportId)?.label ?? ""}
                options={maintenanceOptions.map((o) => o.label)}
                onChange={(val) => {
                  const found = maintenanceOptions.find((o) => o.label === val);
                  setMaintenanceReportId(found?.id);
                }}
                placeholder="Pilih laporan maintenance..."
              />
            </FormField>
          ) : null}
          {needsProject ? (
            <FormField label="Project" hint="Biaya dari petty cash ini masuk ke P&L project yang dipilih" required>
              <ProjectSelect
                value={project?.name}
                projectId={project?.id}
                onChange={(p) => setProject(p ? { id: String(p.id), name: String(p.nama || p.name || "-") } : null)}
              />
            </FormField>
          ) : null}
          <FormField label="Keperluan / rincian perkiraan biaya" required>
            <Textarea value={description} onChangeText={setDescription} placeholder="Contoh: Bensin PP Bekasi–Bogor, tol, parkir, makan 2 orang" />
          </FormField>
          <FormField label="Nominal yang diajukan (Rp)" required>
            <Input value={amount} onChangeText={(v) => setAmount(formatThousands(v))} keyboardType="numeric" placeholder="Contoh: 500.000" />
          </FormField>
          <FormField label="Uang diberikan kepada" hint="Karyawan yang berangkat (surveyor / admin gudang / kurir)" required>
            <UserSelect
              value={employee?.name}
              userId={employee?.id}
              onChange={(u) => setEmployee(u ? { id: String(u.id), name: String(u.nama || u.name || "-") } : null)}
              allowClear={false}
            />
          </FormField>
          <FormField label="Dibutuhkan tanggal">
            <DatePicker value={neededDate} onChange={setNeededDate} />
          </FormField>
          <Text className="text-[11px] text-muted-foreground">
            Setelah disetujui, Finance mencairkan uang dari akun kas/bank dan uangnya masuk ke saldo petty cash karyawan.
            Simpan nota/struk, lalu laporkan biayanya setelah tugas selesai.
          </Text>
        </View>
      </ScrollView>
      <DialogFooter>
        <Button variant="outline" onPress={() => onOpenChange(false)} disabled={saving}>
          <Text>Batal</Text>
        </Button>
        <Button onPress={submit} disabled={saving}>
          <Text className="text-white font-semibold">{saving ? "Mengirim..." : "Ajukan ke Finance"}</Text>
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

// ─────────────── Detail & aksi ───────────────

export function CashAdvanceDetailDialog({
  id,
  onOpenChange,
  onChanged,
}: {
  id: number | null;
  onOpenChange: (v: boolean) => void;
  onChanged?: () => void;
}) {
  return (
    <Dialog open={id != null} onOpenChange={onOpenChange}>
      {id != null ? <DetailInner key={id} id={id} onChanged={onChanged} onClose={() => onOpenChange(false)} /> : null}
    </Dialog>
  );
}

function Row2({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <View className="flex-row justify-between items-start gap-3 py-0.5">
      <Text className="text-xs text-muted-foreground">{label}</Text>
      {typeof value === "string" || typeof value === "number" ? (
        <Text className={`text-xs text-right flex-1 ${strong ? "font-bold text-foreground" : "text-foreground"}`}>{value}</Text>
      ) : (
        value
      )}
    </View>
  );
}

function DetailInner({ id, onChanged, onClose }: { id: number; onChanged?: () => void; onClose: () => void }) {
  const { user, toast, data } = useApp();
  const isFinance = useIsFinance();
  const accounts = useCashAccounts();
  const [row, setRow] = React.useState<CashAdvance | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [panel, setPanel] = React.useState<null | "reject" | "disburse" | "settle" | "unsettle">(null);
  const [showItemForm, setShowItemForm] = React.useState(false);
  const [disMore, setDisMore] = React.useState(false);

  React.useEffect(() => {
    let alive = true;
    api<CashAdvance>("GET", `/cash-advances/${id}`)
      .then((res) => {
        if (!alive) return;
        setRow(res);
        // Finance membuka laporan yang menunggu verifikasi -> langsung ke mode pemeriksaan (tanpa klik tambahan)
        if (res.status === "DILAPORKAN" && isFinance) setPanel("settle");
      })
      .catch((e: any) => toast(e?.message ?? "Gagal memuat petty cash", "danger"));
    return () => {
      alive = false;
    };
  }, [id, toast, isFinance]);

  async function run(fn: () => Promise<CashAdvance>, ok: string) {
    setBusy(true);
    try {
      const nextRow = await fn();
      setRow(nextRow);
      // Pertahankan mode verifikasi terbuka bagi Finance jika dokumen tetap berstatus DILAPORKAN
      setPanel(nextRow.status === "DILAPORKAN" && isFinance ? "settle" : null);
      setShowItemForm(false);
      setConfirmSettle(false);
      setEditingItemId(null);
      toast(ok);
      onChanged?.();
    } catch (e: any) {
      toast(e?.message ?? "Gagal memproses", "danger");
    } finally {
      setBusy(false);
    }
  }

  // form state
  const [rejectReason, setRejectReason] = React.useState("");
  const [disAccount, setDisAccount] = React.useState("");
  const [disAmount, setDisAmount] = React.useState("");
  const [disAdminFee, setDisAdminFee] = React.useState("");
  const [disMethod, setDisMethod] = React.useState<"TRANSFER" | "TUNAI">("TRANSFER");
  const [disDate, setDisDate] = React.useState(today());
  const [disFileId, setDisFileId] = React.useState<number | null>(null);
  const [disEmployee, setDisEmployee] = React.useState<{ id: string; name: string } | null>(null);
  const [holderWallet, setHolderWallet] = React.useState<{ empId: number; balance: number; available: number } | null>(null);
  const targetWalletEmpId = disEmployee ? Number(disEmployee.id) : row?.employeeId ?? null;
  const shouldFetchHolderWallet = isFinance && !!row && ["DIAJUKAN", "DISETUJUI"].includes(row.status) && !!targetWalletEmpId;

  React.useEffect(() => {
    if (!shouldFetchHolderWallet || !targetWalletEmpId) return;
    let alive = true;
    api<{ mine: { balance: number; available: number } | null }>("GET", `/cash-advances/wallet?employeeId=${targetWalletEmpId}`)
      .then((res) => {
        if (alive) {
          setHolderWallet(
            res?.mine ? { empId: targetWalletEmpId, balance: res.mine.balance, available: res.mine.available } : null,
          );
        }
      })
      .catch(() => {
        if (alive) setHolderWallet(null);
      });
    return () => {
      alive = false;
    };
  }, [shouldFetchHolderWallet, targetWalletEmpId]);
  const activeHolderWallet =
    shouldFetchHolderWallet && holderWallet && holderWallet.empId === targetWalletEmpId ? holderWallet : null;
  const [itDate, setItDate] = React.useState(today());
  const [itDesc, setItDesc] = React.useState("");
  const [itAmount, setItAmount] = React.useState("");
  const [itCategory, setItCategory] = React.useState("");
  const [itFiles, setItFiles] = React.useState<number[]>([]);
  const [itKey, setItKey] = React.useState(0);
  const [reportNote, setReportNote] = React.useState("");
  const [allowEmptyReport, setAllowEmptyReport] = React.useState(false);
  const [leftover, setLeftover] = React.useState<"RETURN" | "KEEP">("KEEP");
  const [shortageFrom, setShortageFrom] = React.useState<"CASH" | "WALLET">("CASH");
  const [retAccount, setRetAccount] = React.useState("");
  const [retAmount, setRetAmount] = React.useState("");
  const [retFileId, setRetFileId] = React.useState<number | null>(null);
  const [reimAccount, setReimAccount] = React.useState("");
  const [reimAdminFee, setReimAdminFee] = React.useState("");
  // Pemeriksaan per nota saat verifikasi: nota tanpa keputusan = sah penuh.
  const [reviews, setReviews] = React.useState<Record<number, ItemReviewDraft>>({});
  const setReview = (id: number, patch: Partial<ItemReviewDraft>) => {
    setConfirmSettle(false);
    setReviews((prev) => ({ ...prev, [id]: { mode: "SAH", reason: "", ...prev[id], ...patch } }));
  };
  // Langkah konfirmasi sebelum membukukan (Finance harus membaca ringkasan dulu)
  const [confirmSettle, setConfirmSettle] = React.useState(false);
  // Karyawan memperbaiki nota yang diminta revisi
  const [editingItemId, setEditingItemId] = React.useState<number | null>(null);
  const [unsettleReason, setUnsettleReason] = React.useState("");

  if (!row) {
    return (
      <DialogContent className="w-[94vw] max-w-lg">
        <Text className="text-sm text-muted-foreground py-6 text-center">Memuat...</Text>
      </DialogContent>
    );
  }

  const isHolder = Number(user?.id) === row.employeeId || isFinance;
  const isRequester = Number(user?.id) === row.requestedById;
  const disbursed = row.disbursedAmount ?? 0;
  const categories: any[] = (data as any).expenseCategories ?? [];
  const reviewing = row.status === "DILAPORKAN" && isFinance && panel === "settle";
  const approvedOf = (it: CashAdvance["items"][number]) => (reviews[it.id]?.mode === "DITOLAK" ? 0 : it.amount);
  const revisionItems = reviewing ? row.items.filter((it) => reviews[it.id]?.mode === "REVISI") : [];
  const rejectedCount = reviewing ? row.items.filter((it) => reviews[it.id]?.mode === "DITOLAK").length : 0;
  const approvedTotal = reviewing ? row.items.reduce((s, it) => s + approvedOf(it), 0) : row.reportedTotal;
  const employeeBurden = row.reportedTotal - approvedTotal;
  // Nota yang diminta revisi Finance & belum diperbaiki karyawan
  const pendingRevision = row.items.filter((it) => it.status === "REVISI");
  // Sisa / kekurangan dihitung dari biaya yang DISAHKAN: nota ditolak tetap dipegang karyawan sebagai sisa.
  const leftoverAmt = Math.max(0, disbursed - approvedTotal);
  const shortageAmt = Math.max(0, approvedTotal - disbursed);
  const effectiveRetAmt = retAmount.trim() === "" ? leftoverAmt : parseRp(retAmount);
  const partialKeptAmt = Math.max(0, leftoverAmt - effectiveRetAmt);
  const retAmountOver = leftover === "RETURN" && effectiveRetAmt > leftoverAmt;

  // Alur ringkas: Diajukan → Dicairkan (Finance setujui & cairkan sekaligus) → Dilaporkan → Selesai
  const FLOW: { key: string; label: string }[] = [
    { key: "DIAJUKAN", label: "Diajukan" },
    { key: "DICAIRKAN", label: "Dicairkan" },
    { key: "DILAPORKAN", label: "Dilaporkan" },
    { key: "SELESAI", label: "Selesai" },
  ];
  const stepIdx = row.status === "DISETUJUI" ? 0 : FLOW.findIndex((f) => f.key === row.status);
  const closed = row.status === "DITOLAK" || row.status === "DIBATALKAN";
  const nextHint = closed
    ? row.status === "DITOLAK"
      ? "Pengajuan ditolak Finance."
      : "Pengajuan dibatalkan."
    : row.status === "DIAJUKAN" || row.status === "DISETUJUI"
    ? isFinance
      ? "Periksa nominal, pilih akun kas, lalu Setujui & Cairkan."
      : "Menunggu Finance menyetujui & mencairkan uang."
    : row.status === "DICAIRKAN" && pendingRevision.length > 0
    ? Number(user?.id) === row.employeeId
      ? `Finance meminta revisi ${pendingRevision.length} nota. Ketuk "Perbaiki" pada nota bertanda Revisi, lalu kirim ulang laporan.`
      : `Menunggu ${row.employee.name} memperbaiki ${pendingRevision.length} nota.`
    : row.status === "DICAIRKAN"
    ? Number(user?.id) === row.employeeId
      ? "Catat setiap biaya + foto nota, lalu kirim laporan ke Finance."
      : `Menunggu ${row.employee.name} melaporkan biaya.`
    : row.status === "DILAPORKAN"
    ? isFinance
      ? "Periksa setiap nota: Sah, Revisi (dikembalikan ke karyawan), atau Tolak. Lalu periksa ringkasan sebelum membukukan."
      : "Menunggu Finance memverifikasi laporan."
    : "Selesai — biaya sudah dibukukan.";
  const canDisburse = isFinance && (row.status === "DIAJUKAN" || row.status === "DISETUJUI");

  return (
    <DialogContent className="w-[94vw] max-w-xl max-h-[92vh]">
      <DialogHeader>
        <DialogTitle className="flex-row items-center gap-2">
          <Text className="text-base font-bold">{row.number}</Text>
          <StatusBadge status={STATUS_LABEL[row.status]} />
        </DialogTitle>
      </DialogHeader>
      <ScrollView className="max-h-[74vh]" showsVerticalScrollIndicator={false}>
        <View className="gap-3 py-1">
          {/* Tahapan & langkah berikutnya */}
          <View className="gap-2">
            {!closed ? (
              <View className="flex-row items-center">
                {FLOW.map((f, i) => (
                  <React.Fragment key={f.key}>
                    <View className="items-center" style={{ width: 66 }}>
                      <View
                        className={`size-6 rounded-full items-center justify-center border ${
                          i < stepIdx || row.status === "SELESAI"
                            ? "bg-emerald-600 border-emerald-600"
                            : i === stepIdx
                            ? "bg-primary border-primary"
                            : "bg-card border-border"
                        }`}
                      >
                        {i < stepIdx || row.status === "SELESAI" ? (
                          <Check size={12} color="#fff" />
                        ) : (
                          <Text className={`text-[10px] font-bold ${i === stepIdx ? "text-white" : "text-muted-foreground"}`}>{i + 1}</Text>
                        )}
                      </View>
                      <Text className={`text-[10px] mt-1 ${i === stepIdx ? "text-primary font-semibold" : "text-muted-foreground"}`}>{f.label}</Text>
                    </View>
                    {i < FLOW.length - 1 ? <View className={`h-[2px] flex-1 -mt-3.5 ${i < stepIdx ? "bg-emerald-600" : "bg-border"}`} /> : null}
                  </React.Fragment>
                ))}
              </View>
            ) : null}
            <View className={`rounded-lg px-3 py-2 ${closed ? "bg-destructive/10" : "bg-primary/5"}`}>
              <Text className="text-xs text-foreground">{nextHint}</Text>
            </View>
          </View>

          {/* Ringkasan */}
          <View className="rounded-xl border border-border bg-panel p-3 gap-0.5">
            <Row2 label="Keperluan" value={`${PURPOSE_LABEL[row.purpose]} — ${row.description}`} />
            {row.survey ? <Row2 label="Survey" value={`${row.survey.lead?.name ? `${row.survey.lead.name} — ` : ""}${row.survey.location}`} /> : null}
            {row.deliveryNote ? <Row2 label="Surat jalan" value={row.deliveryNote.number} /> : null}
            {row.project ? <Row2 label="Project" value={row.project.name} /> : null}
            {row.pocReport ? <Row2 label="Laporan POC" value={`${row.pocReport.number} — ${row.pocReport.title}`} /> : null}
            {row.visitReport ? <Row2 label="Kunjungan" value={`${row.visitReport.number} — ${row.visitReport.title}`} /> : null}
            {row.maintenanceReport ? <Row2 label="Maintenance" value={`${row.maintenanceReport.number} — ${row.maintenanceReport.title}`} /> : null}
            <Row2 label="Pemegang uang" value={row.employee.name} />
            {row.employee.bankName || row.employee.bankAccountNo ? (
              <Row2
                label="Rekening / E-Wallet"
                value={[
                  [row.employee.bankName, row.employee.bankAccountNo].filter(Boolean).join(" · "),
                  row.employee.bankAccountName ? `(a.n. ${row.employee.bankAccountName})` : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              />
            ) : null}
            <Row2 label="Diajukan oleh" value={`${row.requestedBy.name} · ${tanggal(row.createdAt)}`} />
            <Row2 label="Nominal diajukan" value={rupiah(row.amount)} />
            {row.approvedAmount != null ? <Row2 label="Disetujui" value={`${rupiah(row.approvedAmount)}${row.approvedBy ? ` · ${row.approvedBy.name}` : ""}`} /> : null}
            {row.disbursedAmount != null ? (
              <Row2
                label="Dicairkan"
                strong
                value={`${rupiah(disbursed)} · ${row.disburseMethod === "TUNAI" ? "Tunai" : "Transfer"} ${row.disburseAccountCode ? `[${row.disburseAccountCode}]` : ""} · ${tanggal(row.disbursedAt ?? undefined)}`}
              />
            ) : null}
            {(row.disburseAdminFee ?? 0) > 0 ? (
              <Row2 label="Biaya admin pencairan" value={`${rupiah(row.disburseAdminFee ?? 0)} (COA 7200.01)`} />
            ) : null}
            {(row.reimburseAdminFee ?? 0) > 0 ? (
              <Row2 label="Biaya admin transfer kekurangan" value={`${rupiah(row.reimburseAdminFee ?? 0)} (COA 7200.01)`} />
            ) : null}
            {row.disburseFile ? (
              <Row2
                label="Bukti pencairan"
                value={
                  <Pressable onPress={() => openFile(row.disburseFile!.id)} className="flex-row items-center gap-1">
                    <Paperclip size={12} color={colors.primary} />
                    <Text className="text-xs text-primary underline">{row.disburseFile.originalName}</Text>
                  </Pressable>
                }
              />
            ) : null}
            {row.rejectReason ? <Row2 label="Alasan ditolak" value={row.rejectReason} /> : null}
          </View>

          {/* Petty cash dokumen ini */}
          {row.disbursedAmount != null ? (
            <View className="rounded-xl border border-primary/30 bg-primary/5 p-3 gap-0.5">
              <View className="flex-row items-center gap-1.5 mb-1">
                <Wallet size={14} color={colors.primary} />
                <Text className="text-xs font-bold text-foreground">Pemakaian petty cash</Text>
              </View>
              <Row2 label="Uang diterima" value={rupiah(disbursed)} />
              <Row2 label="Biaya dilaporkan" value={rupiah(row.reportedTotal)} />
              {row.status === "SELESAI" ? (
                <>
                  {row.returnedAmount > 0 ? <Row2 label="Sisa dikembalikan ke kas" value={rupiah(row.returnedAmount)} /> : null}
                  {row.reimbursedAmount > 0 ? <Row2 label="Kekurangan dibayar perusahaan" value={rupiah(row.reimbursedAmount)} /> : null}
                  {row.remaining > 0 ? <Row2 label="Sisa disimpan di saldo petty cash" value={rupiah(row.remaining)} strong /> : null}
                </>
              ) : (
                <Row2
                  label={row.shortage > 0 ? "Kekurangan" : "Sisa di tangan"}
                  value={rupiah(row.shortage > 0 ? row.shortage : row.remaining)}
                  strong
                />
              )}
            </View>
          ) : null}

          {/* Rincian biaya */}
          {["DICAIRKAN", "DILAPORKAN", "SELESAI"].includes(row.status) ? (
            <View className="gap-2">
              <View className="flex-row items-center justify-between">
                <Text className="text-xs font-bold text-foreground">Laporan biaya ({row.items.length})</Text>
                {isHolder && ["DICAIRKAN", "DILAPORKAN"].includes(row.status) ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() => {
                      setEditingItemId(null);
                      setShowItemForm((v) => (editingItemId ? true : !v));
                    }}
                    className="flex-row items-center gap-1"
                  >
                    <Plus size={13} color={colors.text} />
                    <Text className="text-xs">{showItemForm && !editingItemId ? "Tutup form" : "Tambah biaya"}</Text>
                  </Button>
                ) : null}
              </View>
              {row.items.length === 0 ? (
                <Text className="text-xs text-muted-foreground">Belum ada biaya yang dilaporkan. Tambahkan setiap pengeluaran beserta foto notanya.</Text>
              ) : (
                <View className="border border-border rounded-lg overflow-hidden">
                  {row.items.map((it) => (
                    <View key={it.id} className="px-3 py-2 border-b border-border/50 gap-2">
                    <View className="flex-row items-center gap-2">
                      <View className="flex-1">
                        <Text className="text-xs font-semibold text-foreground">{it.description}</Text>
                        <Text className="text-[10px] text-muted-foreground">
                          {tanggal(it.date)}
                          {it.category?.name ? ` · ${it.category.name}` : ""}
                        </Text>
                        {it.receiptFileIds.length > 0 ? (
                          <View className="flex-row flex-wrap gap-2 mt-0.5">
                            {it.receiptFileIds.map((fid, i) => (
                              <Pressable key={fid} onPress={() => openFile(fid)} className="flex-row items-center gap-1">
                                <Paperclip size={11} color={colors.primary} />
                                <Text className="text-[10px] text-primary underline">Nota {i + 1}</Text>
                              </Pressable>
                            ))}
                          </View>
                        ) : (
                          <Text className="text-[10px] text-warning">Tanpa nota</Text>
                        )}
                      </View>
                      <View className="items-end">
                        <Text
                          className={`text-xs font-semibold ${
                            it.status === "DITOLAK" || (it.approvedAmount != null && it.approvedAmount < it.amount) ? "text-muted-foreground line-through" : "text-foreground"
                          }`}
                        >
                          {rupiah(it.amount)}
                        </Text>
                        {row.status === "SELESAI" && it.status === "SAH" && it.approvedAmount != null && it.approvedAmount < it.amount ? (
                          <Text className="text-xs font-semibold text-warning">Sah {rupiah(it.approvedAmount)}</Text>
                        ) : null}
                        {row.status === "SELESAI" && it.status === "DITOLAK" ? <Text className="text-xs font-semibold text-danger">Ditolak</Text> : null}
                        {it.status === "REVISI" ? <Text className="text-xs font-semibold text-warning">Revisi</Text> : null}
                      </View>
                      {isHolder && !reviewing && ["DICAIRKAN", "DILAPORKAN"].includes(row.status) ? (
                        <Pressable
                          onPress={() => {
                            setEditingItemId(it.id);
                            setItDate(String(it.date).slice(0, 10));
                            setItDesc(it.description);
                            setItAmount(formatThousands(String(it.amount)));
                            setItCategory(it.category?.name ?? "");
                            setItFiles(it.receiptFileIds);
                            setItKey((k) => k + 1);
                            setShowItemForm(true);
                          }}
                          hitSlop={6}
                          accessibilityLabel="Perbaiki biaya"
                          className={`flex-row items-center gap-1 rounded-md px-1.5 py-1 ${it.status === "REVISI" ? "bg-warning/15" : ""}`}
                        >
                          <Pencil size={13} color={it.status === "REVISI" ? colors.warning : colors.textSecondary} />
                          {it.status === "REVISI" ? <Text className="text-xs font-semibold text-warning">Perbaiki</Text> : null}
                        </Pressable>
                      ) : null}
                      {isHolder && !reviewing && ["DICAIRKAN", "DILAPORKAN"].includes(row.status) ? (
                        <Pressable
                          onPress={() => run(() => api<CashAdvance>("DELETE", `/cash-advances/${row.id}/items/${it.id}`), "Biaya dihapus")}
                          hitSlop={6}
                          accessibilityLabel="Hapus biaya"
                        >
                          <Trash2 size={14} color={colors.danger} />
                        </Pressable>
                      ) : null}
                    </View>
                    {/* Catatan dari Finance: alasan ditolak (setelah diverifikasi) atau apa yang harus direvisi */}
                    {it.rejectReason && (row.status === "SELESAI" || it.status === "REVISI") ? (
                      <View className={`rounded-md px-2 py-1.5 ${it.status === "REVISI" ? "bg-warning/10" : "bg-muted/30"}`}>
                        <Text className={`text-xs ${it.status === "REVISI" ? "text-warning" : "text-muted-foreground"}`}>
                          {it.status === "REVISI" ? "Perlu diperbaiki: " : "Catatan Finance: "}
                          {it.rejectReason}
                        </Text>
                      </View>
                    ) : null}
                    {/* Pemeriksaan per nota oleh Finance */}
                    {reviewing ? (
                      <ItemReviewControls
                        draft={reviews[it.id]}
                        onChange={(patch) => setReview(it.id, patch)}
                      />
                    ) : null}
                    </View>
                  ))}
                </View>
              )}
            </View>
          ) : null}

          {/* Form tambah biaya */}
          {showItemForm ? (
            <View className="rounded-xl border border-border p-3 gap-2.5">
              <View className="flex-row gap-2">
                <View className="flex-1">
                  <FormField label="Tanggal">
                    <DatePicker value={itDate} onChange={setItDate} />
                  </FormField>
                </View>
                <View className="flex-1">
                  <FormField label="Nominal (Rp)" required>
                    <Input value={itAmount} onChangeText={(v) => setItAmount(formatThousands(v))} keyboardType="numeric" placeholder="0" />
                  </FormField>
                </View>
              </View>
              <FormField label="Keterangan" required>
                <Input value={itDesc} onChangeText={setItDesc} placeholder="Contoh: Bensin Pertalite 20 liter" />
              </FormField>
              {categories.length > 0 ? (
                <FormField label="Kategori biaya">
                  <SearchableSelect
                    value={itCategory}
                    options={categories.map((c: any) => String(c.nama || c.name))}
                    onChange={setItCategory}
                    placeholder="Pilih kategori (opsional)"
                  />
                </FormField>
              ) : null}
              <FormField label="Foto nota / struk" hint="Bisa lebih dari satu foto">
                <FileUploader
                  key={itKey}
                  label="Pilih foto nota"
                  kind="semua"
                  category="uang-jalan"
                  multiple
                  autoFlush
                  onUploaded={(fid) => setItFiles((prev) => [...prev, fid])}
                />
              </FormField>
              <Button
                disabled={busy}
                onPress={() => {
                  const amt = parseRp(itAmount);
                  if (!itDesc.trim() || amt <= 0) return toast("Isi keterangan dan nominal biaya", "danger");
                  const cat = categories.find((c: any) => String(c.nama || c.name) === itCategory);
                  const body = {
                    date: itDate,
                    description: itDesc.trim(),
                    amount: amt,
                    categoryId: cat ? Number(cat.id) : undefined,
                    receiptFileIds: itFiles,
                  };
                  void run(
                    () =>
                      editingItemId
                        ? api<CashAdvance>("PATCH", `/cash-advances/${row.id}/items/${editingItemId}`, body)
                        : api<CashAdvance>("POST", `/cash-advances/${row.id}/items`, body),
                    editingItemId ? "Nota diperbaiki" : "Biaya ditambahkan",
                  ).then(() => {
                    setItDesc("");
                    setItAmount("");
                    setItFiles([]);
                    setItKey((k) => k + 1);
                  });
                }}
              >
                <Text className="text-white font-semibold">{editingItemId ? "Simpan perbaikan" : "Simpan biaya"}</Text>
              </Button>
              {editingItemId ? (
                <Button
                  variant="ghost"
                  onPress={() => {
                    setEditingItemId(null);
                    setItDesc("");
                    setItAmount("");
                    setItFiles([]);
                    setItKey((k) => k + 1);
                    setShowItemForm(false);
                  }}
                >
                  <Text className="text-muted-foreground">Batal ubah</Text>
                </Button>
              ) : null}
            </View>
          ) : null}

          {/* ── Aksi per status ── */}
          {row.status === "DIAJUKAN" && isFinance ? (
            panel === "reject" ? (
              <View className="rounded-xl border border-border p-3 gap-2">
                <FormField label="Alasan ditolak" required>
                  <Input value={rejectReason} onChangeText={setRejectReason} placeholder="Contoh: nominal terlalu besar" />
                </FormField>
                <Button
                  variant="destructive"
                  disabled={busy || !rejectReason.trim()}
                  onPress={() => run(() => api<CashAdvance>("POST", `/cash-advances/${row.id}/reject`, { reason: rejectReason.trim() }), "Pengajuan ditolak")}
                >
                  <Text className="text-white font-semibold">Tolak pengajuan</Text>
                </Button>
              </View>
            ) : null
          ) : null}

          {canDisburse && panel === "disburse" ? (
            <View className="rounded-xl border border-primary/40 p-3 gap-3">
              <Text className="text-sm font-semibold text-foreground">Setujui & cairkan</Text>
              {activeHolderWallet && (activeHolderWallet.available > 0 || activeHolderWallet.balance > 0) ? (
                <View className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 gap-1">
                  <Text className="text-xs font-semibold text-foreground">
                    {disEmployee?.name ?? row.employee.name} masih memegang saldo petty cash {rupiah(activeHolderWallet.balance)}
                  </Text>
                  <Text className="text-[11px] text-muted-foreground">
                    Siap pakai {rupiah(activeHolderWallet.available)}. Pertimbangkan mengurangi nominal transfer atau minta memakai saldo yang ada.
                  </Text>
                </View>
              ) : null}
              <FormField label="1. Nominal diberikan (Rp)" hint={`Diajukan ${rupiah(row.amount)}. Ubah bila disetujui lebih kecil.`}>
                <Input
                  value={disAmount}
                  onChangeText={(v) => setDisAmount(formatThousands(v))}
                  keyboardType="numeric"
                  placeholder={formatThousands(row.approvedAmount ?? row.amount)}
                />
              </FormField>
              <FormField label="2. Uang diambil dari" required>
                <AccountSelect
                  value={disAccount}
                  onChange={(code) => {
                    setDisAccount(code);
                    const acc = accounts.find((a) => a.code === code);
                    if (acc) setDisMethod(/kas|tunai|petty/i.test(acc.name) && !/bank/i.test(acc.name) ? "TUNAI" : "TRANSFER");
                  }}
                  accounts={accounts}
                />
              </FormField>
              <FormField label="Biaya admin transfer (Rp, opsional)" hint="Masuk COA Biaya Adm Bank (7200.01), tidak menambah saldo karyawan">
                <Input
                  value={disAdminFee}
                  onChangeText={(v) => setDisAdminFee(formatThousands(v))}
                  keyboardType="numeric"
                  placeholder="0"
                />
              </FormField>
              <FormField label="3. Bukti transfer / serah terima (opsional)">
                <FileUploader label="Pilih foto / PDF bukti" kind="semua" category="uang-jalan" autoFlush onUploaded={(fid) => setDisFileId(fid)} />
              </FormField>
              <Pressable onPress={() => setDisMore((v) => !v)} className="self-start">
                <Text className="text-xs font-semibold text-primary">{disMore ? "Sembunyikan detail" : "Ubah tanggal / cara / penerima"}</Text>
              </Pressable>
              {disMore ? (
                <View className="gap-2.5">
                  <FormField label="Tanggal">
                    <DatePicker value={disDate} onChange={setDisDate} />
                  </FormField>
                  <FormField label="Cara pemberian">
                    <ChoiceRow value={disMethod} onChange={setDisMethod} options={[{ key: "TRANSFER", title: "Transfer" }, { key: "TUNAI", title: "Tunai" }]} />
                  </FormField>
                  <FormField label="Diserahkan kepada" hint="Bisa diganti ke admin gudang / kurir yang ditugaskan">
                    <UserSelect
                      value={disEmployee?.name ?? row.employee.name}
                      userId={disEmployee?.id ?? row.employeeId}
                      onChange={(u) => setDisEmployee(u ? { id: String(u.id), name: String(u.nama || u.name || "-") } : null)}
                      allowClear={false}
                    />
                  </FormField>
                </View>
              ) : null}
              <Button
                disabled={busy}
                onPress={() => {
                  if (!disAccount) return toast("Pilih akun kas / bank sumber dana", "danger");
                  const amount = parseRp(disAmount) || row.approvedAmount || row.amount;
                  if (!(amount > 0)) return toast("Nominal harus lebih dari 0", "danger");
                  void run(async () => {
                    if (row.status === "DIAJUKAN") {
                      // simpan status DISETUJUI dulu — bila pencairan gagal, tombol ulang cukup mencairkan saja
                      setRow(await api<CashAdvance>("POST", `/cash-advances/${row.id}/approve`, { approvedAmount: amount }));
                    }
                    const fee = parseRp(disAdminFee);
                    return api<CashAdvance>("POST", `/cash-advances/${row.id}/disburse`, {
                      accountCode: disAccount,
                      amount,
                      ...(fee > 0 ? { adminFee: fee } : {}),
                      method: disMethod,
                      date: disDate,
                      fileId: disFileId ?? undefined,
                      employeeId: disEmployee ? Number(disEmployee.id) : undefined,
                    });
                  }, `Petty cash ${rupiah(amount)} dicairkan ke ${disEmployee?.name ?? row.employee.name}`);
                }}
              >
                <Text className="text-white font-semibold">Setujui & Cairkan</Text>
              </Button>
            </View>
          ) : null}

          {row.status === "DICAIRKAN" && isHolder ? (
            <View className="rounded-xl border border-border p-3 gap-2">
              <FormField label="Catatan laporan (opsional)">
                <Input value={reportNote} onChangeText={setReportNote} placeholder="Contoh: survey selesai, sisa uang Rp 50.000" />
              </FormField>
              {row.items.length === 0 ? (
                <View className="gap-1.5">
                  <Text className="text-xs text-warning">
                    Belum ada nota biaya yang dicatat. Tambahkan nota dulu bila uang sudah dipakai.
                  </Text>
                  <Pressable
                    onPress={() => setAllowEmptyReport((v) => !v)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: allowEmptyReport }}
                    className="flex-row items-center gap-2 py-1"
                  >
                    <View className={`h-4 w-4 rounded border items-center justify-center ${allowEmptyReport ? "bg-primary border-primary" : "border-border bg-background"}`}>
                      {allowEmptyReport ? <Text className="text-[10px] font-bold text-white">✓</Text> : null}
                    </View>
                    <Text className="text-xs text-foreground">Tidak ada pemakaian (seluruh dana dikembalikan utuh)</Text>
                  </Pressable>
                </View>
              ) : null}
              {pendingRevision.length > 0 ? (
                <Text className="text-xs text-warning">Perbaiki {pendingRevision.length} nota bertanda Revisi dulu sebelum mengirim ulang.</Text>
              ) : null}
              <Button
                disabled={busy || pendingRevision.length > 0 || (row.items.length === 0 && !allowEmptyReport)}
                onPress={() =>
                  run(
                    () =>
                      api<CashAdvance>("POST", `/cash-advances/${row.id}/report`, {
                        note: reportNote.trim() || undefined,
                        ...(row.items.length === 0 && allowEmptyReport ? { allowEmpty: true } : {}),
                      }),
                    "Laporan dikirim ke Finance",
                  )
                }
              >
                <Text className="text-white font-semibold">{row.reportedAt ? "Kirim ulang laporan ke Finance" : "Kirim laporan biaya ke Finance"}</Text>
              </Button>
            </View>
          ) : null}

          {row.status === "DILAPORKAN" && isFinance && panel === "settle" ? (
            revisionItems.length > 0 ? (
              /* Ada nota yang diminta revisi -> laporan dikembalikan ke karyawan, belum ada yang dibukukan */
              <View className="rounded-xl border border-warning/50 bg-warning/5 p-3 gap-2.5">
                <Text className="text-sm font-semibold text-foreground">Kembalikan ke {row.employee.name} untuk revisi</Text>
                <Text className="text-xs text-muted-foreground">
                  {revisionItems.length} nota ditandai Revisi. Laporan dikembalikan ke karyawan untuk diperbaiki & dikirim ulang. Belum ada jurnal yang dibuat.
                </Text>
                <Button
                  disabled={busy}
                  className="bg-warning"
                  onPress={() => {
                    const items = revisionItems.map((it) => ({ id: it.id, note: (reviews[it.id]?.reason ?? "").trim() }));
                    const missing = revisionItems.find((it) => !(reviews[it.id]?.reason ?? "").trim());
                    if (missing) return toast(`Tulis apa yang harus diperbaiki untuk nota "${missing.description}"`, "danger");
                    void run(
                      () => api<CashAdvance>("POST", `/cash-advances/${row.id}/return-for-revision`, { items }),
                      `Laporan dikembalikan ke ${row.employee.name} untuk revisi`,
                    );
                  }}
                >
                  <Text className="text-white font-semibold">Kembalikan untuk revisi ({revisionItems.length} nota)</Text>
                </Button>
              </View>
            ) : (
              <View className="rounded-xl border border-border p-3 gap-2.5">
                <View className="gap-0.5">
                  <Row2 label="Biaya disahkan" value={`${rupiah(approvedTotal)} dari ${rupiah(row.reportedTotal)}`} strong />
                  {employeeBurden > 0 ? (
                    <Row2 label={`Ditolak ${rejectedCount} nota (tanggungan karyawan)`} value={rupiah(employeeBurden)} />
                  ) : (
                    <Text className="text-xs text-muted-foreground">Nota yang tidak diubah dianggap sah.</Text>
                  )}
                </View>
                {leftoverAmt > 0 ? (
                  <>
                    <FormField label={`Sisa uang ${rupiah(leftoverAmt)}`}>
                      <ChoiceRow
                        value={leftover}
                        onChange={(v) => {
                          setLeftover(v);
                          setConfirmSettle(false);
                        }}
                        options={[
                          { key: "KEEP", title: "Tetap di saldo petty cash", desc: "Dipakai untuk tugas berikutnya (disarankan)" },
                          { key: "RETURN", title: "Dikembalikan ke kas", desc: "Karyawan menyetor sisa uang" },
                        ]}
                      />
                    </FormField>
                    {leftover === "RETURN" ? (
                      <>
                        <FormField
                          label="Nominal dikembalikan (Rp)"
                          hint={`Kosongkan untuk mengembalikan penuh ${rupiah(leftoverAmt)}. Bisa diisi sebagian (sisanya tetap di saldo petty cash).`}
                        >
                          <Input
                            value={retAmount}
                            onChangeText={(v) => {
                              setRetAmount(formatThousands(v));
                              setConfirmSettle(false);
                            }}
                            keyboardType="numeric"
                            placeholder={formatThousands(leftoverAmt)}
                          />
                        </FormField>
                        {retAmountOver ? (
                          <Text className="text-xs text-destructive">
                            Melebihi sisa uang ({rupiah(leftoverAmt)}).
                          </Text>
                        ) : effectiveRetAmt > 0 && partialKeptAmt > 0 ? (
                          <Text className="text-xs text-muted-foreground">
                            Kembali ke kas {rupiah(effectiveRetAmt)} · sisa {rupiah(partialKeptAmt)} tetap di saldo petty cash.
                          </Text>
                        ) : null}
                        {effectiveRetAmt > 0 ? (
                          <>
                            <FormField label="Dikembalikan ke akun" required>
                              <AccountSelect value={retAccount} onChange={setRetAccount} accounts={accounts} />
                            </FormField>
                            <FormField label="Bukti pengembalian (opsional)">
                              <FileUploader label="Pilih foto / PDF" kind="semua" category="uang-jalan" autoFlush onUploaded={(fid) => setRetFileId(fid)} />
                            </FormField>
                          </>
                        ) : null}
                      </>
                    ) : null}
                  </>
                ) : null}
                {shortageAmt > 0 ? (
                  <>
                    <FormField label={`Biaya lebih besar ${rupiah(shortageAmt)} dari petty cash`}>
                      <ChoiceRow
                        value={shortageFrom}
                        onChange={(v) => {
                          setShortageFrom(v);
                          setConfirmSettle(false);
                        }}
                        options={[
                          { key: "CASH", title: "Dibayar dari kas", desc: "Finance mengganti kekurangan" },
                          { key: "WALLET", title: "Potong saldo petty cash", desc: "Pakai sisa petty cash sebelumnya" },
                        ]}
                      />
                    </FormField>
                    {shortageFrom === "CASH" ? (
                      <>
                        <FormField label="Dibayar dari akun" required>
                          <AccountSelect value={reimAccount} onChange={setReimAccount} accounts={accounts} />
                        </FormField>
                        <FormField label="Biaya admin transfer (Rp, opsional)" hint="Masuk COA Biaya Adm Bank (7200.01)">
                          <Input
                            value={reimAdminFee}
                            onChangeText={(v) => {
                              setReimAdminFee(formatThousands(v));
                              setConfirmSettle(false);
                            }}
                            keyboardType="numeric"
                            placeholder="0"
                          />
                        </FormField>
                      </>
                    ) : null}
                  </>
                ) : null}

                {!confirmSettle ? (
                  <Button
                    disabled={busy}
                    onPress={() => {
                      const missing = row.items.find((it) => reviews[it.id]?.mode === "DITOLAK" && !(reviews[it.id]?.reason ?? "").trim());
                      if (missing) return toast(`Isi alasan penolakan untuk nota "${missing.description}"`, "danger");
                      if (leftoverAmt > 0 && leftover === "RETURN" && retAmountOver) {
                        return toast(`Nominal dikembalikan tidak boleh melebihi ${rupiah(leftoverAmt)}`, "danger");
                      }
                      if (leftoverAmt > 0 && leftover === "RETURN" && effectiveRetAmt > 0 && !retAccount) {
                        return toast("Pilih akun tujuan pengembalian sisa", "danger");
                      }
                      if (shortageAmt > 0 && shortageFrom === "CASH" && !reimAccount) return toast("Pilih akun untuk membayar kekurangan", "danger");
                      setConfirmSettle(true);
                    }}
                  >
                    <Text className="text-white font-semibold">Verifikasi &amp; periksa ringkasan</Text>
                  </Button>
                ) : (
                  /* Langkah konfirmasi: Finance membaca ringkasan sebelum jurnal dibuat */
                  <View className="rounded-lg border border-primary/50 bg-primary/5 p-3 gap-1.5">
                    <Text className="text-sm font-semibold text-foreground">Yakin bukukan laporan ini?</Text>
                    <Row2 label="Pemegang uang" value={row.employee.name} />
            {row.employee.bankName || row.employee.bankAccountNo ? (
              <Row2
                label="Rekening / E-Wallet"
                value={[
                  [row.employee.bankName, row.employee.bankAccountNo].filter(Boolean).join(" · "),
                  row.employee.bankAccountName ? `(a.n. ${row.employee.bankAccountName})` : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
              />
            ) : null}
                    <Row2 label="Nota sah" value={`${row.items.length - rejectedCount} nota · ${rupiah(approvedTotal)}`} />
                    {rejectedCount > 0 ? <Row2 label="Nota ditolak" value={`${rejectedCount} nota · ${rupiah(employeeBurden)}`} /> : null}
                    {leftoverAmt > 0 ? (
                      <Row2
                        label="Sisa uang"
                        value={
                          leftover === "RETURN"
                            ? effectiveRetAmt > 0
                              ? `${rupiah(effectiveRetAmt)} kembali ke ${retAccount}${partialKeptAmt > 0 ? ` · ${rupiah(partialKeptAmt)} tetap di saldo` : ""}`
                              : `${rupiah(leftoverAmt)} · tetap di saldo petty cash`
                            : `${rupiah(leftoverAmt)} · tetap di saldo petty cash`
                        }
                      />
                    ) : null}
                    {shortageAmt > 0 ? (
                      <Row2
                        label="Kekurangan"
                        value={`${rupiah(shortageAmt)} · ${shortageFrom === "CASH" ? `dibayar dari ${reimAccount}${parseRp(reimAdminFee) > 0 ? ` + adm ${rupiah(parseRp(reimAdminFee))}` : ""}` : "potong saldo petty cash"}`}
                      />
                    ) : null}
                    <Text className="text-xs text-muted-foreground">Jurnal & pengeluaran akan dibuat. Bila keliru, bisa dibatalkan lewat &quot;Batalkan verifikasi&quot;.</Text>
                    <View className="flex-row gap-2 pt-1">
                      <Button variant="outline" className="flex-1" disabled={busy} onPress={() => setConfirmSettle(false)}>
                        <Text>Kembali</Text>
                      </Button>
                      <Button
                        className="flex-1"
                        disabled={busy}
                        onPress={() => {
                          const decisions = row.items
                            .filter((it) => reviews[it.id]?.mode === "DITOLAK")
                            .map((it) => ({ id: it.id, status: "DITOLAK" as const, reason: (reviews[it.id]?.reason ?? "").trim() }));
                          void run(
                            () =>
                              api<CashAdvance>("POST", `/cash-advances/${row.id}/settle`, {
                                leftoverAction: leftover,
                                returnAmount: leftover === "RETURN" && leftoverAmt > 0 ? effectiveRetAmt : undefined,
                                returnAccountCode: effectiveRetAmt > 0 ? retAccount || undefined : undefined,
                                returnFileId: effectiveRetAmt > 0 ? retFileId ?? undefined : undefined,
                                shortageFrom,
                                reimburseAccountCode: reimAccount || undefined,
                                ...(shortageFrom === "CASH" && parseRp(reimAdminFee) > 0 ? { adminFee: parseRp(reimAdminFee) } : {}),
                                items: decisions,
                              }),
                            "Laporan diverifikasi & dibukukan",
                          );
                        }}
                      >
                        <Text className="text-white font-semibold">{busy ? "Membukukan..." : "Ya, bukukan"}</Text>
                      </Button>
                    </View>
                  </View>
                )}
              </View>
            )
          ) : null}

          {/* Undo: batalkan verifikasi yang keliru */}
          {row.status === "SELESAI" && isFinance && panel === "unsettle" ? (
            <View className="rounded-xl border border-danger/50 bg-danger/5 p-3 gap-2.5">
              <Text className="text-sm font-semibold text-foreground">Batalkan verifikasi?</Text>
              <Text className="text-xs text-muted-foreground">
                Jurnal pertanggungjawaban & pengembalian sisa akan dibalik, pengeluaran hasil verifikasi dihapus, dan laporan kembali &quot;Menunggu verifikasi&quot; untuk diperiksa ulang. Jurnal pencairan tidak berubah.
              </Text>
              <FormField label="Alasan pembatalan" required>
                <Input value={unsettleReason} onChangeText={setUnsettleReason} placeholder="Contoh: salah pilih akun pengembalian" />
              </FormField>
              <View className="flex-row gap-2">
                <Button variant="outline" className="flex-1" disabled={busy} onPress={() => setPanel(null)}>
                  <Text>Jangan</Text>
                </Button>
                <Button
                  variant="destructive"
                  className="flex-1"
                  disabled={busy || !unsettleReason.trim()}
                  onPress={() =>
                    run(
                      () => api<CashAdvance>("POST", `/cash-advances/${row.id}/unsettle`, { reason: unsettleReason.trim() }),
                      "Verifikasi dibatalkan, laporan kembali menunggu verifikasi",
                    ).then(() => setUnsettleReason(""))
                  }
                >
                  <Text className="text-white font-semibold">Ya, batalkan verifikasi</Text>
                </Button>
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>
      <DialogFooter className="flex-row flex-wrap gap-2">
        {row.status === "DIAJUKAN" && isFinance ? (
          <>
            <Button variant="outline" onPress={() => setPanel(panel === "reject" ? null : "reject")} disabled={busy}>
              <Text className="text-danger">Tolak</Text>
            </Button>
          </>
        ) : null}
        {canDisburse && panel !== "disburse" ? (
          <Button onPress={() => setPanel("disburse")} disabled={busy}>
            <Text className="text-white font-semibold">Setujui & Cairkan</Text>
          </Button>
        ) : null}
        {row.status === "DILAPORKAN" && isFinance && panel !== "settle" ? (
          <Button onPress={() => setPanel("settle")} disabled={busy}>
            <Text className="text-white font-semibold">Verifikasi laporan</Text>
          </Button>
        ) : null}
        {row.status === "SELESAI" && isFinance && panel !== "unsettle" ? (
          <Button variant="outline" onPress={() => setPanel("unsettle")} disabled={busy}>
            <Text className="text-danger">Batalkan verifikasi</Text>
          </Button>
        ) : null}
        {["DIAJUKAN", "DISETUJUI"].includes(row.status) && (isRequester || isFinance) ? (
          <Button variant="ghost" onPress={() => run(() => api<CashAdvance>("POST", `/cash-advances/${row.id}/cancel`, {}), "Pengajuan dibatalkan")} disabled={busy}>
            <Text className="text-muted-foreground">Batalkan pengajuan</Text>
          </Button>
        ) : null}
        <Button variant="outline" onPress={onClose}>
          <Text>Tutup</Text>
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

type ItemReviewDraft = { mode: "SAH" | "REVISI" | "DITOLAK"; reason: string };

const REVIEW_MODES: { key: ItemReviewDraft["mode"]; label: string; tone: string }[] = [
  { key: "SAH", label: "Sah", tone: "border-emerald-600 bg-emerald-600/10" },
  { key: "REVISI", label: "Revisi", tone: "border-warning bg-warning/10" },
  { key: "DITOLAK", label: "Tolak", tone: "border-danger bg-danger/10" },
];

/**
 * Pilihan Finance untuk satu nota:
 * - Sah: dibukukan penuh.
 * - Revisi: dikembalikan ke karyawan untuk diperbaiki (nominal / keterangan / nota), lalu dilaporkan ulang.
 * - Tolak: bukan biaya perusahaan; nominalnya jadi tanggungan karyawan.
 */
function ItemReviewControls({ draft, onChange }: { draft?: ItemReviewDraft; onChange: (patch: Partial<ItemReviewDraft>) => void }) {
  const mode = draft?.mode ?? "SAH";
  return (
    <View className="gap-1.5">
      <View className="flex-row gap-1.5">
        {REVIEW_MODES.map((m) => {
          const active = mode === m.key;
          return (
            <Pressable
              key={m.key}
              onPress={() => onChange({ mode: m.key })}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              className={`flex-1 items-center rounded-lg border py-1.5 ${active ? m.tone : "border-border bg-card"}`}
            >
              <Text className={`text-xs ${active ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{m.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {mode !== "SAH" ? (
        <Input
          value={draft?.reason ?? ""}
          onChangeText={(v) => onChange({ reason: v })}
          placeholder={mode === "REVISI" ? "Apa yang harus diperbaiki karyawan? (wajib)" : "Alasan ditolak (wajib)"}
        />
      ) : null}
    </View>
  );
}
