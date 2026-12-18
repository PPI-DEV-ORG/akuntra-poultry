import * as React from "react";
import { Alert, View } from "react-native";
import { useRouter } from "expo-router";
import { ChevronRight, Plus, Trash2, CreditCard, Shield, Building2, Wallet } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { EmptyState, PageHeader, Chip } from "@/components/akuntra/basics";
import { DataTable, FilterBar } from "@/components/akuntra/data-table";
import { ConfirmDialog, FormDialog, QuickAddCustomerDialog, SearchableSelect } from "@/components/akuntra/dialogs";
import { useBreakpoint } from "@/hooks/use-breakpoint";
import { useApp } from "@/store/app-store";
import { hasUserPermission, findRoleDefForUser, type ModuleDef, type Role, type Row, type User } from "@/constants/modules";
import { RoleManagementDialog } from "@/modules/users/role-management-dialog";
import { CompanyProfileDialog } from "@/modules/settings/company-profile-dialog";
import { PendingSupplierBills } from "@/modules/invoice/pending-supplier-bills";
import { colors } from "@/tokens";
import {
  SupplierInvoiceDetailDialog,
  SupplierInvoicePayDialog,
  SupplierInvoiceEditDialog,
} from "@/modules/supplier-po/supplier-invoice-dialogs";
import { SupplierPaymentTermsDialog } from "@/modules/supplier-po/supplier-payment-terms-dialog";
import { CreateInvoiceDialog } from "@/modules/invoice/create-invoice-dialog";
import {
  buildInvoiceChainIndex,
  getInvoiceChainState,
  invoicePaidAmount,
  isCancelledInvoice,
  isDpOrTerminInvoice,
} from "@/modules/invoice/invoice-chain";
import { CreateSupplierPoDialog } from "@/modules/supplier-po/create-po-dialog";
import { CreateSalesOrderDialog } from "@/modules/sales-order/create-so-dialog";
import { CreateQuotationDialog } from "@/modules/quotation/create-quotation-dialog";
import { ReturnTab } from "@/modules/accounting/components/return-tab";
import { BulkReimbursementDialog, type BulkReimbursementItem } from "@/modules/finance/bulk-reimbursement-dialog";
import { compareDesc, rupiah } from "@/lib/format";

const CREATE: Record<string, Role[]> = {
  leads: ["sales", "pm"],
  quotations: ["sales", "pm"],
  surveys: ["sales", "pm"],
  "po-client": ["finance", "sales", "pm", "procurement", "gudang"],
  "supplier-pos": ["procurement", "pm"],
  invoices: ["finance", "admin", "super_admin", "bos"],
  projects: ["pm", "sales", "finance"],
  "damage-reports": ["gudang", "sales", "procurement", "finance", "pm", "teknisi", "se"],
  customers: ["sales", "pm", "finance"],
  suppliers: ["procurement"],
  users: ["bos", "admin"],
  "poc-reports": ["pm", "sales", "teknisi", "se"],
  "visit-reports": ["pm", "sales", "teknisi", "se"],
  "maintenance-reports": ["pm", "sales", "teknisi", "se", "admin", "bos", "super_admin"],
};

export function canCreate(def: ModuleDef, role: Role, user?: User | null) {
  const hasCreatorUi = !!(def.newHref || def.createFields);
  if (!hasCreatorUi) return false;
  if (role === "super_admin") return true;
  if (user && hasUserPermission(user, def.key, "C")) {
    return true;
  }
  if (def.createRoles?.includes(role)) return true;
  // PRD Aturan: Bos / Admin hanya melihat dan menyetujui, tanpa tombol buat, ubah, atau hapus
  if ((role === "bos" || role === "admin") && def.key !== "users") return false;
  return (def.createRoles ?? CREATE[def.key] ?? []).includes(role);
}

const DELETE: Record<string, Role[]> = {
  leads: ["sales", "pm", "admin"],
  projects: ["pm", "admin"],
  customers: ["sales", "pm", "finance", "admin"],
  suppliers: ["procurement", "admin"],
  users: ["bos", "admin"],
  surveys: ["sales", "pm", "admin"],
  quotations: ["sales", "pm", "finance", "admin"],
  "po-client": ["finance", "sales", "pm", "admin"],
  invoices: ["finance", "sales", "pm", "admin"],
  "purchase-requests": ["pm", "procurement", "finance", "gudang", "admin"],
  "supplier-pos": ["procurement", "finance", "admin"],
  receiving: ["gudang", "procurement", "admin"],
  "delivery-notes": ["sales", "pm", "teknisi", "procurement", "finance", "gudang", "se", "admin", "bos"],
  expenses: ["sales", "pm", "teknisi", "procurement", "finance", "gudang", "se", "admin"],
  "damage-reports": ["gudang", "sales", "procurement", "finance", "pm", "admin"],
  "poc-reports": ["pm", "sales", "teknisi", "se", "admin"],
  "visit-reports": ["pm", "sales", "teknisi", "se", "admin"],
};

export function canDelete(def: ModuleDef, role: Role, user?: User | null) {
  if (role === "super_admin" || role === "bos") return true;
  if (user && findRoleDefForUser(user)) {
    return hasUserPermission(user, def.key, "A");
  }
  return (DELETE[def.key] ?? []).includes(role);
}

function rowLabel(def: ModuleDef, row: Row): string {
  try {
    return def.titleOf(row) || row.name || row.nama || row.nomor || row.id;
  } catch {
    return String(row.name ?? row.nama ?? row.nomor ?? row.id);
  }
}

/** Batasi data yang dilihat per role (aturan lihat data di prompt bagian 6). */
export function scopeRows(def: ModuleDef, rows: Row[], u: User): Row[] {
  const role = (u.role || "").toLowerCase();
  if (role === "super_admin") return rows;
  if (role === "finance" || role === "bos" || role === "admin") {
    if (def.key === "surveys") return rows;
  }
  const mine = (v: unknown) => String(v ?? "").includes(u.name);
  switch (def.key) {
    case "quotations":
      return role === "sales" ? rows.filter((r) => r.pemilik === u.name) : rows;
    case "projects":
      return ["pm", "teknisi", "se"].includes(role) ? rows.filter((r) => r.pm === u.name || mine(r.tim)) : rows;
    case "tasks":
      return ["teknisi", "se"].includes(role)
        ? rows.filter((r) => r.pic === u.name || (r.assigneeId && String(r.assigneeId) === String(u.id)) || mine(r.pic))
        : rows;
    case "surveys":
      return ["teknisi", "se"].includes(role) ? rows.filter((r) => mine(r.tim)) : rows;
    case "delivery-notes":
      return ["super_admin", "bos", "admin", "finance", "procurement", "gudang"].includes(role) ? rows : rows.filter((r) => r.pembuat === u.name);
    case "expenses":
      return ["super_admin", "bos", "admin", "finance"].includes(role)
        ? rows
        : rows.filter((r) => r.pelapor === u.name || (r.reporterId && String(r.reporterId) === String(u.id)));
    default:
      return rows;
  }
}

export function ModuleList({ def, title, headerExtra }: { def: ModuleDef; title?: string; headerExtra?: React.ReactNode }) {
  const router = useRouter();
  const { isMobile } = useBreakpoint();
  const { user, data, deleteRow, refreshModule, can } = useApp();
  const [q, setQ] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [dateFilter, setDateFilter] = React.useState("");
  const [userFilter, setUserFilter] = React.useState("");
  const activeUserFilter = def.key === "expenses" ? userFilter : "";
  const [open, setOpen] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<Row | null>(null);
  const [selection, setSelection] = React.useState<{ scope: string; ids: string[] }>({ scope: "", ids: [] });
  const [bulkReimburseTarget, setBulkReimburseTarget] = React.useState<{
    reporterName: string;
    reporterBank?: string | null;
    items: BulkReimbursementItem[];
    initialSelectedIds?: string[];
  } | null>(null);
  const selectionScope = `${def.key}|${status}|${q}|${dateFilter}|${activeUserFilter}`;
  const selectedRowIds = selection.scope === selectionScope ? selection.ids : [];
  const [bulkConfirmOpen, setBulkConfirmOpen] = React.useState(false);

  const fetchedRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (def?.key && fetchedRef.current !== def.key) {
      fetchedRef.current = def.key;
      void refreshModule(def.key);
      if (def.key === "invoices") void refreshModule("invoiceIn");
    }
  }, [def?.key, refreshModule]);

  const [invoiceTab, setInvoiceTab] = React.useState<"all" | "out" | "receipts" | "in">("all");
  const [damageTab, setDamageTab] = React.useState<"all" | "kerusakan" | "retur-sales" | "retur-purchase">("all");
  const [selectedSupplierInvoice, setSelectedSupplierInvoice] = React.useState<Row | null>(null);
  const [supplierPayTarget, setSupplierPayTarget] = React.useState<Row | null>(null);
  const [supplierEditTarget, setSupplierEditTarget] = React.useState<Row | null>(null);
  const [paymentTermsOpen, setPaymentTermsOpen] = React.useState(false);
  const [roleDialogOpen, setRoleDialogOpen] = React.useState(false);
  const [companyDialogOpen, setCompanyDialogOpen] = React.useState(false);

  const clientReceipts = React.useMemo(() => {
    const list: Row[] = [];
    for (const inv of data.invoices ?? []) {
      const payments = Array.isArray(inv._payments) ? inv._payments : [];
      payments.forEach((p: any, idx: number) => {
        list.push({
          id: `rcp-${inv.id}-${p.id ?? idx}`,
          invoiceId: String(inv.id),
          nomor: p.reference && p.reference !== "-" ? `KW/${p.reference}` : `KW/${inv.nomor}/${idx + 1}`,
          invoiceNomor: inv.nomor,
          customer: inv.customer,
          jenis: `${p.method || "TRANSFER"} · ${inv.jenis || "Invoice"}`,
          total: Number(p.amount) || 0,
          terbayar: Number(p.amount) || 0,
          jatuhTempo: p.date || inv.tanggal,
          tanggal: p.date || inv.tanggal,
          status: "Lunas",
          direction: "receipt",
          fileId: p.fileId ?? null,
        });
      });
    }
    return list;
  }, [data.invoices]);

  const rows = React.useMemo(() => {
    let sourceRows = data[def.key] ?? [];
    if (def.key === "invoices") {
      const qList = data.quotations ?? [];
      const pList = data.projects ?? [];
      const qMap = new Map(qList.map((q) => [String(q.id), q]));
      const qNumMap = new Map(qList.map((q) => [String(q.nomor).toLowerCase(), q]));
      const pMap = new Map(pList.map((p) => [String(p.id), p]));
      const pNameMap = new Map(pList.map((p) => [String(p.nama).toLowerCase(), p]));
      const allInvoices = data.invoices ?? [];
      const clientPoList = data["po-client"] ?? [];
      const chainIndex = buildInvoiceChainIndex(allInvoices, qList, pList, clientPoList);

      const enrich = (r: Row) => {
        const matchedQ = qMap.get(String(r.quotationId)) || qNumMap.get(String(r.quotation || "").toLowerCase());
        const matchedP = pMap.get(String(r.projectId)) || pNameMap.get(String(r.project || "").toLowerCase());
        const lead = r.lead || matchedQ?.lead || matchedP?.lead || "";
        const quote = r.quotation || matchedQ?.nomor || matchedP?.penawaran || "";
        const proj = r.project || matchedP?.nama || "";
        const tot = Number(r.total) || 0;
        const paid = invoicePaidAmount(r);
        const isDpOrTermin = isDpOrTerminInvoice(r);

        // Status tabel memakai status rantai kontrak, sama seperti dropdown
        // "Lanjutkan Termin / DP" di dialog create invoice.
        const chain = getInvoiceChainState(
          r,
          allInvoices,
          qList,
          pList,
          clientPoList,
          chainIndex,
        );
        const chainPaid = chain.contractKnown ? chain.paidTotal : paid;
        const contractTotal = chain.contractKnown ? chain.contractTotal : tot;

        let currentStatus = r.status;
        let isPartial = false;
        let isPaid = false;

        if (isCancelledInvoice(r)) {
          currentStatus = "Dibatalkan";
        } else if (r.status === "PAID") {
          isPaid = true;
          currentStatus = "Lunas";
        } else if (isDpOrTermin) {
          if (paid > 0 || r.status === "PARTIAL" || r.status === "Dibayar sebagian") {
            if (contractTotal > 0 && chainPaid < contractTotal) {
              isPartial = true;
              currentStatus = "Dibayar sebagian";
            } else {
              isPaid = true;
              currentStatus = "Lunas";
            }
          } else {
            currentStatus = r.status === "DRAFT" ? "Belum dikirim" : "Belum lunas";
          }
        } else {
          if ((tot > 0 && paid >= tot) || r.status === "Lunas") {
            isPaid = true;
            currentStatus = "Lunas";
          } else if (paid > 0 && paid < tot) {
            isPartial = true;
            currentStatus = "Dibayar sebagian";
          } else if (r.status === "DRAFT" || r.status === "Belum dikirim") {
            currentStatus = "Belum dikirim";
          } else {
            currentStatus = "Belum lunas";
          }
        }

        const paymentNote = isPartial ? "dp setengah bayar sebagian termin" : "";
        return { ...r, lead, quotation: quote, project: proj, paymentNote, status: currentStatus, isPartial, isPaid };
      };

      const invOut = (data.invoices ?? []).map((r) =>
        enrich({ ...r, id: String(r.id), direction: "out", tipeInvoice: "Faktur Keluar" })
      );
      const invIn = (data.invoiceIn ?? []).map((r: Row) => ({
        ...r,
        id: String(r.id).startsWith("in-") ? String(r.id) : `in-${r.id}`,
        rawId: (r as any).rawId ?? r.id,
        direction: "in",
        tipeInvoice: "Faktur Masuk",
        customer: r.supplier || r.customer,
      }));
      if (invoiceTab === "out") {
        sourceRows = invOut;
      } else if (invoiceTab === "in") {
        sourceRows = invIn;
      } else if (invoiceTab === "receipts") {
        sourceRows = clientReceipts;
      } else {
        sourceRows = [...invOut, ...invIn];
      }
    } else if (def.key === "supplier-pos") {
      sourceRows = (data["supplier-pos"] ?? []).map((sp: Row) => ({
        ...sp,
        nomor: String(sp.nomor || "").replace(/^(?:POD|PO-S)\//i, "PO/"),
      }));
    } else if (def.key === "po-client") {
      sourceRows = data["po-client"] ?? [];
    } else if (def.key === "damage-reports") {
      if (damageTab === "kerusakan") {
        sourceRows = sourceRows.filter((r: Row) => r.kategoriLaporan !== "Retur Penjualan" && r.kategoriLaporan !== "Retur Pembelian");
      } else if (damageTab === "retur-sales") {
        sourceRows = sourceRows.filter((r: Row) => r.kategoriLaporan === "Retur Penjualan" || r.jenis === "Retur Penjualan");
      } else if (damageTab === "retur-purchase") {
        sourceRows = sourceRows.filter((r: Row) => r.kategoriLaporan === "Retur Pembelian" || r.jenis === "Retur Pembelian");
      }
    }
    const scoped = scopeRows(def, sourceRows, user!);
    const s = q.trim().toLowerCase();
    return scoped
      .filter((r) => {
        if (!status) return true;
        if (def.key === "invoices") {
          const isPartial = r.status === "Dibayar sebagian" || r.isPartial === true || r[def.statusKey] === "PARTIAL";
          const isPaid = r.status === "Lunas" || r.isPaid === true || r[def.statusKey] === "PAID";
          if (status === "Dibayar sebagian") {
            return isPartial;
          }
          if (status === "Lunas") {
            return isPaid;
          }
          if (status === "Belum lunas") {
            return !isPaid && !isPartial && r[def.statusKey] !== "BATAL" && r[def.statusKey] !== "Dibatalkan" && r[def.statusKey] !== "Batal";
          }
        }
        return r[def.statusKey] === status;
      })
      .filter((r) => {
        if (!s) return true;
        const matchesField = def.search.some((k) => String(r[k] ?? "").toLowerCase().includes(s));
        if (matchesField) return true;
        if (def.key === "supplier-pos" && String(r.tipePo ?? "").toLowerCase().includes(s)) return true;
        if (def.key === "suppliers" && Array.isArray(r.tags)) {
          return r.tags.some((t: any) => String(t.itemName || t.nama || "").toLowerCase().includes(s));
        }
        return false;
      })
      .filter((r) => {
        if (!activeUserFilter) return true;
        return String(r.pelapor ?? "") === activeUserFilter;
      })
      .filter((r) => {
        if (!dateFilter) return true;
        const target = dateFilter.slice(0, 10);
        const candidates = [
          r.tanggal,
          r.closing,
          r.jadwal,
          r.jatuhTempo,
          r.waktu,
          r.eta,
          r.dibutuhkan,
          r.tenggat,
          r.createdAt,
          r.updatedAt,
          r.timestamp,
          r.date,
        ];
        return candidates.some((c) => {
          if (!c) return false;
          const str = String(c);
          return str.startsWith(target) || str.includes(target);
        });
      })
      .map((r) => {
        if (def.key === "quotations") {
          return {
            ...r,
            fileStatus: r.fileUploaded ? "Sudah Diupload" : "Belum Ada File",
          };
        }
        return r;
      })
      .sort(compareDesc);
  }, [def, data, user, q, status, dateFilter, activeUserFilter, invoiceTab, damageTab, clientReceipts]);

  const expenseReporters = React.useMemo(() => {
    if (def.key !== "expenses" || !user) return [];
    const scoped = scopeRows(def, data.expenses ?? [], user);
    return Array.from(
      new Set(scoped.map((r) => String(r.pelapor ?? "").trim()).filter((n) => n && n !== "-")),
    ).sort((a, b) => a.localeCompare(b, "id"));
  }, [def, data.expenses, user]);

  const canBulkPayReimbursement =
    def.key === "expenses" &&
    !!user &&
    ["super_admin", "bos", "admin", "finance"].includes(user.role);

  const unpaidReimburseGroups = React.useMemo(() => {
    if (!canBulkPayReimbursement || !user) return [];
    const scoped = scopeRows(def, data.expenses ?? [], user);
    const map = new Map<
      string,
      { reporterName: string; reporterBank: string | null; total: number; items: BulkReimbursementItem[] }
    >();
    for (const r of scoped) {
      if (r.fundingSource !== "TALANGAN_PRIBADI") continue;
      if (r.status !== "Dilaporkan" && r.status !== "Disetujui") continue;
      const key = String(r.reporterId || r.pelapor || "unknown");
      const name = String(r.pelapor || "Karyawan");
      const nominal = Math.round(Number(r.nominal || 0));
      let g = map.get(key);
      if (!g) {
        g = {
          reporterName: name,
          reporterBank: r.reporterBank && r.reporterBank !== "-" ? String(r.reporterBank) : null,
          total: 0,
          items: [],
        };
        map.set(key, g);
      }
      g.total += nominal;
      g.items.push({
        id: String(r.id),
        tanggal: String(r.tanggal || "-"),
        kategori: r.kategori ? String(r.kategori) : undefined,
        alasan: r.alasan ? String(r.alasan) : undefined,
        nominal,
        status: String(r.status),
      });
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [canBulkPayReimbursement, def, data.expenses, user]);

  const activeColumns = React.useMemo(() => {
    if (def.key === "invoices") {
      if (invoiceTab === "receipts") {
        return [
          { key: "nomor", label: "No. Receipt / Kwitansi", primary: true, flex: 1.5 },
          { key: "invoiceNomor", label: "No. Faktur", flex: 1.3 },
          { key: "customer", label: "Pelanggan", flex: 1.5 },
          { key: "jenis", label: "Metode & Jenis", flex: 1.3 },
          { key: "total", label: "Nominal Diterima", fmt: "rupiah" as const },
          { key: "tanggal", label: "Tanggal Bayar", fmt: "date" as const },
          { key: "status", label: "Status", fmt: "status" as const, mobile: true },
        ];
      }
      return [
        { key: "nomor", label: "Nomor", primary: true, flex: 1.4 },
        { key: "tipeInvoice", label: "Tipe", flex: 1.1 },
        { key: "customer", label: "Pihak (Pelanggan/Pemasok)", flex: 1.6 },
        { key: "jenis", label: "Jenis" },
        { key: "total", label: "Total", fmt: "rupiah" as const },
        { key: "terbayar", label: "Terbayar", fmt: "rupiah" as const },
        { key: "jatuhTempo", label: "Jatuh tempo", fmt: "date" as const },
        { key: "status", label: "Status", fmt: "status" as const, mobile: true },
      ];
    }
    if (
      ["supplier-pos", "purchase-requests", "receiving", "delivery-notes", "products", "stock", "opname", "damage-reports"].includes(def.key) &&
      !can(def.key, "P")
    ) {
      return def.columns.filter((c) => c.fmt !== "rupiah");
    }
    return def.columns;
  }, [def.key, def.columns, invoiceTab, can]);

  const allowed = canCreate(def, user!.role, user);
  const deleteAllowed = canDelete(def, user!.role, user);
  const canManagePaymentTerms = def.key === "suppliers" && can("suppliers", "U");
  const canManageRolesAndCompany =
    def.key === "users" &&
    (user!.role === "super_admin" || hasUserPermission(user, "users", "U"));

  const action =
    allowed || canManagePaymentTerms || canManageRolesAndCompany ? (
      <>
        {canManageRolesAndCompany ? (
          <>
            <Button
              size="sm"
              variant="outline"
              onPress={() => setCompanyDialogOpen(true)}
              className="gap-1.5 h-9 px-2.5"
            >
              <Building2 size={14} color={colors.primary} />
              <Text className="text-xs font-semibold">
                {isMobile ? "Profil Perusahaan" : "Profil Perusahaan & Format Dokumen"}
              </Text>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onPress={() => setRoleDialogOpen(true)}
              className="gap-1.5 h-9 px-2.5"
            >
              <Shield size={14} color={colors.primary} />
              <Text className="text-xs font-semibold">
                {isMobile ? "Role & Akses" : "Kelola Role & Hak Akses"}
              </Text>
            </Button>
          </>
        ) : null}
        {canManagePaymentTerms ? (
          <Button
            size="sm"
            variant="outline"
            onPress={() => setPaymentTermsOpen(true)}
            className="gap-1.5 h-9 px-2.5"
          >
            <CreditCard size={14} color={colors.primary} />
            <Text className="text-xs font-semibold">
              {isMobile ? "Syarat Bayar" : "Atur Syarat Pembayaran"}
            </Text>
          </Button>
        ) : null}
        {allowed ? (
          <Button
            size="sm"
            onPress={() => (def.newHref ? router.push(def.newHref as any) : setOpen(true))}
            className="gap-1.5 h-9 px-3"
          >
            <Plus size={15} color={colors.background} />
            <Text className="text-xs font-semibold text-white">
              {def.createLabel ?? `Tambah ${def.singular}`}
            </Text>
          </Button>
        ) : null}
      </>
    ) : undefined;

  const isMasterOrSub = ["customers", "suppliers", "users"].includes(def.key);

  const filterStatuses = React.useMemo(() => {
    return def.statuses;
  }, [def.statuses]);

  function toast(arg0: string) {
    Alert.alert("Berhasil", arg0);
  }

  return (
    <>
      <PageHeader
        back={isMasterOrSub}
        title={title ?? def.title}
        subtitle={`${rows.length} data`}
        action={action}
      />
      {headerExtra}
      {def.key === "invoices" ? (
        <View className="flex-row flex-wrap items-center gap-2 mb-3">
          <Chip
            label={`Semua (${(data.invoices?.length || 0) + (data.invoiceIn?.length || 0)})`}
            active={invoiceTab === "all"}
            onPress={() => setInvoiceTab("all")}
          />
          <Chip
            label={`Invoice Keluar (${data.invoices?.length || 0})`}
            active={invoiceTab === "out"}
            onPress={() => setInvoiceTab("out")}
          />
          <Chip
            label={`Invoice Masuk (${data.invoiceIn?.length || 0})`}
            active={invoiceTab === "in"}
            onPress={() => setInvoiceTab("in")}
          />
          <Chip
            label={`Receipt / Kwitansi (${clientReceipts.length})`}
            active={invoiceTab === "receipts"}
            onPress={() => setInvoiceTab("receipts")}
          />
        </View>
      ) : null}
      {def.key === "invoices" && (invoiceTab === "all" || invoiceTab === "in") ? <PendingSupplierBills /> : null}
      {def.key === "damage-reports" ? (
        <View className="gap-4 mb-3">
          <View className="flex-row flex-wrap items-center gap-2">
            <Chip
              label={`Semua (${data["damage-reports"]?.length || 0})`}
              active={damageTab === "all"}
              onPress={() => setDamageTab("all")}
            />
            <Chip
              label="Laporan Kerusakan"
              active={damageTab === "kerusakan"}
              onPress={() => setDamageTab("kerusakan")}
            />
            <Chip
              label="Retur Penjualan (Pelanggan)"
              active={damageTab === "retur-sales"}
              onPress={() => setDamageTab("retur-sales")}
            />
            <Chip
              label="Retur Pembelian (Pemasok)"
              active={damageTab === "retur-purchase"}
              onPress={() => setDamageTab("retur-purchase")}
            />
          </View>
          {(damageTab === "retur-sales" || damageTab === "retur-purchase") && (
            <ReturnTab
              activeType={damageTab === "retur-purchase" ? "PURCHASE" : "SALES"}
              onChangeType={(t) => setDamageTab(t === "PURCHASE" ? "retur-purchase" : "retur-sales")}
              onRefreshParent={() => void refreshModule("damage-reports")}
            />
          )}
        </View>
      ) : null}
      {canBulkPayReimbursement && unpaidReimburseGroups.length > 0 ? (
        <View className="mb-4 rounded-2xl border border-primary/30 bg-primary/5 p-3.5 gap-2.5">
          <View className="flex-row items-center justify-between gap-2">
            <View className="flex-row items-center gap-2">
              <Wallet size={15} color={colors.primary} />
              <Text className="text-xs font-bold text-foreground">
                Reimbursement Belum Dibayar ({unpaidReimburseGroups.length} karyawan)
              </Text>
            </View>
            <Text className="text-[11px] text-muted-foreground hidden sm:flex">
              Total &amp; bayar sekaligus per karyawan (1 bukti transfer)
            </Text>
          </View>
          <View className="gap-2">
            {unpaidReimburseGroups.map((g) => (
              <View
                key={g.reporterName}
                className="flex-row flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2"
              >
                <View className="flex-1 min-w-[160px]">
                  <Text className="text-xs font-semibold text-foreground">{g.reporterName}</Text>
                  <Text className="text-[11px] text-muted-foreground">
                    {g.items.length} klaim · Total{" "}
                    <Text className="text-[11px] font-bold text-primary">{rupiah(g.total)}</Text>
                  </Text>
                </View>
                <Button
                  size="sm"
                  className="h-8 px-3"
                  onPress={() =>
                    setBulkReimburseTarget({
                      reporterName: g.reporterName,
                      reporterBank: g.reporterBank,
                      items: g.items,
                    })
                  }
                >
                  <CreditCard size={13} color={colors.background} />
                  <Text className="text-xs font-semibold text-white">Bayar Sekaligus</Text>
                </Button>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <FilterBar
        search={q}
        onSearch={setQ}
        statuses={filterStatuses}
        status={status}
        onStatus={setStatus}
        date={dateFilter}
        onDate={setDateFilter}
        right={
          def.key === "expenses" && expenseReporters.length > 1 ? (
            <View className="w-full sm:w-52">
              <SearchableSelect
                value={activeUserFilter || "Semua pelapor"}
                options={["Semua pelapor", ...expenseReporters]}
                onChange={(v) => setUserFilter(v === "Semua pelapor" ? "" : v)}
                placeholder="Filter pelapor..."
              />
            </View>
          ) : undefined
        }
      />
      {rows.length === 0 ? (
        <EmptyState
          icon={def.icon}
          title={q || status || dateFilter || activeUserFilter ? "Tidak ada yang cocok" : `Belum ada ${def.singular.toLowerCase()}`}
          text={q || status || dateFilter || activeUserFilter ? "Coba ubah kata kunci, filter pengguna, tanggal, atau status." : def.emptyText}
          actionLabel={q || status || dateFilter || activeUserFilter ? "Reset filter" : allowed ? def.createLabel : undefined}
          onAction={() => {
            if (q || status || dateFilter || activeUserFilter) {
              setQ("");
              setStatus("");
              setDateFilter("");
              setUserFilter("");
            } else if (def.newHref) {
              router.push(def.newHref as any);
            } else {
              setOpen(true);
            }
          }}
        />
      ) : (
        <DataTable
          columns={activeColumns}
          rows={rows}
          onRowPress={(r) => {
            if (def.key === "invoices" && r.direction === "in") {
              setSelectedSupplierInvoice(r);
            } else if (def.key === "invoices" && r.direction === "receipt" && r.invoiceId) {
              router.push(`/invoices/${r.invoiceId}` as any);
            } else {
              router.push(`/${def.key}/${r.id}` as any);
            }
          }}
          selectable={true}
          selectedIds={selectedRowIds}
          onSelectionChange={(ids) => setSelection({ scope: selectionScope, ids })}
          onBulkDelete={deleteAllowed ? () => setBulkConfirmOpen(true) : undefined}
          bulkActions={
            canBulkPayReimbursement
              ? (ids) => {
                  const chosen = rows.filter((r) => ids.includes(String(r.id)));
                  const eligible = chosen.filter(
                    (r) =>
                      r.fundingSource === "TALANGAN_PRIBADI" &&
                      (r.status === "Dilaporkan" || r.status === "Disetujui"),
                  );
                  if (eligible.length === 0 || eligible.length !== chosen.length) return null;
                  const reporters = new Set(eligible.map((r) => String(r.reporterId || r.pelapor || "")));
                  if (reporters.size !== 1) return null;
                  const first = eligible[0]!;
                  const total = eligible.reduce((s, r) => s + Math.round(Number(r.nominal || 0)), 0);
                  const reporterName = String(first.pelapor || "Karyawan");
                  const reporterBank =
                    first.reporterBank && first.reporterBank !== "-" ? String(first.reporterBank) : null;
                  const items: BulkReimbursementItem[] = eligible.map((r) => ({
                    id: String(r.id),
                    tanggal: String(r.tanggal || "-"),
                    kategori: r.kategori ? String(r.kategori) : undefined,
                    alasan: r.alasan ? String(r.alasan) : undefined,
                    nominal: Math.round(Number(r.nominal || 0)),
                    status: String(r.status),
                  }));
                  return (
                    <Button
                      size="sm"
                      className="h-8 px-2.5 flex-row items-center gap-1.5"
                      onPress={() =>
                        setBulkReimburseTarget({
                          reporterName,
                          reporterBank,
                          items,
                          initialSelectedIds: items.map((it) => it.id),
                        })
                      }
                    >
                      <CreditCard size={13} color="#fff" />
                      <Text className="text-xs font-semibold text-white">
                        Bayar Sekaligus ({eligible.length} · {rupiah(total)})
                      </Text>
                    </Button>
                  );
                }
              : undefined
          }
          actionsWidth={deleteAllowed ? 104 : 64}
          renderActions={deleteAllowed ? (r) => (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 rounded-lg hover:bg-panel"
                onPress={() => {
                  if (def.key === "invoices" && r.direction === "in") {
                    setSelectedSupplierInvoice(r);
                  } else if (def.key === "invoices" && r.direction === "receipt" && r.invoiceId) {
                    router.push(`/invoices/${r.invoiceId}` as any);
                  } else {
                    router.push(`/${def.key}/${r.id}` as any);
                  }
                }}
              >
                <ChevronRight size={16} color={colors.muted} />
              </Button>
              {r.direction !== "receipt" ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 rounded-lg hover:bg-danger/10"
                  onPress={() => setDeleteTarget(r)}
                >
                  <Trash2 size={15} color={colors.danger} />
                </Button>
              ) : null}
            </>
          ) : undefined}
        />
      )}
      {def.key === "invoices" ? (
        <CreateInvoiceDialog
          open={open}
          onOpenChange={setOpen}
          defaultDirectPurchase={invoiceTab === "in"}
        />
      ) : def.key === "supplier-pos" ? (
        <CreateSupplierPoDialog open={open} onOpenChange={setOpen} />
      ) : def.key === "po-client" ? (
        <CreateSalesOrderDialog open={open} onOpenChange={setOpen} />
      ) : def.key === "quotations" ? (
        <CreateQuotationDialog open={open} onOpenChange={setOpen} />
      ) : def.key === "customers" ? (
        <QuickAddCustomerDialog open={open} onOpenChange={setOpen} size="lg" />
      ) : def.createFields ? (
        <FormDialog def={def} open={open} onOpenChange={setOpen} />
      ) : null}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(v) => !v && setDeleteTarget(null)}
        title={`Hapus ${def.singular.toLowerCase()} ini?`}
        description={`Data "${deleteTarget ? rowLabel(def, deleteTarget) : ""}" akan dihapus setelah kamu mengonfirmasi. Tindakan ini mengikuti aturan hapus dari server.`}
        confirmLabel="Ya, hapus"
        destructive
        onConfirm={() => {
          if (!deleteTarget) return;
          const targetModule =
            (def.key === "invoices" || def.key === "supplier-pos") && deleteTarget.direction === "in"
              ? "invoiceIn"
              : def.key === "supplier-pos" && deleteTarget.direction === "client_po"
              ? "po-client"
              : def.key;
          const targetId =
            deleteTarget.direction === "in" && (deleteTarget as any).rawId
              ? (deleteTarget as any).rawId
              : deleteTarget.id;
          void deleteRow(targetModule, targetId).then((ok) => {
            if (ok) setDeleteTarget(null);
          });
        }}
      />
      <ConfirmDialog
        open={bulkConfirmOpen && selectedRowIds.length > 0}
        onOpenChange={(v) => !v && setBulkConfirmOpen(false)}
        title={`Hapus ${selectedRowIds.length} ${def.singular.toLowerCase()}?`}
        description={`Sebanyak ${selectedRowIds.length} data ${def.singular.toLowerCase()} yang dipilih akan dihapus permanen dari server. Tindakan ini tidak dapat dibatalkan.`}
        confirmLabel={`Ya, hapus ${selectedRowIds.length} data`}
        destructive
        onConfirm={async () => {
          if (!selectedRowIds.length) return;
          const idsToDelete = [...selectedRowIds];
          let successCount = 0;
          for (const id of idsToDelete) {
            const targetRow = rows.find((r) => String(r.id) === String(id));
            const targetModule =
              (def.key === "invoices" || def.key === "supplier-pos") && targetRow?.direction === "in"
                ? "invoiceIn"
                : def.key === "supplier-pos" && targetRow?.direction === "client_po"
                ? "po-client"
                : def.key;
            const targetId =
              targetRow?.direction === "in" && (targetRow as any).rawId
                ? (targetRow as any).rawId
                : id;
            const ok = await deleteRow(targetModule, targetId);
            if (ok) successCount++;
          }
          setSelection({ scope: selectionScope, ids: [] });
          setBulkConfirmOpen(false);
          toast(`${successCount} ${def.singular.toLowerCase()} berhasil dihapus`);
        }}
      />

      <SupplierInvoiceDetailDialog
        open={!!selectedSupplierInvoice}
        onOpenChange={(v) => !v && setSelectedSupplierInvoice(null)}
        invoice={selectedSupplierInvoice}
        canPay={user?.role === "super_admin" || user?.role === "finance" || user?.role === "bos" || user?.role === "admin"}
        canEdit={user?.role === "super_admin" || user?.role === "finance" || user?.role === "procurement" || user?.role === "admin"}
        onPayPress={(inv) => setSupplierPayTarget(inv)}
        onEditPress={(inv) => setSupplierEditTarget(inv)}
        onOpenPo={(poId) => router.push(`/supplier-pos/${poId}` as any)}
      />

      <SupplierInvoiceEditDialog
        open={!!supplierEditTarget}
        onOpenChange={(v) => !v && setSupplierEditTarget(null)}
        invoice={supplierEditTarget}
        onSuccess={() => {
          setSelectedSupplierInvoice(null);
        }}
      />

      <SupplierInvoicePayDialog
        open={!!supplierPayTarget}
        onOpenChange={(v) => !v && setSupplierPayTarget(null)}
        invoice={supplierPayTarget}
        onSuccess={() => {
          setSelectedSupplierInvoice(null);
        }}
      />

      <SupplierPaymentTermsDialog
        open={paymentTermsOpen}
        onOpenChange={setPaymentTermsOpen}
      />

      {def.key === "users" ? (
        <>
          <RoleManagementDialog open={roleDialogOpen} onOpenChange={setRoleDialogOpen} />
          <CompanyProfileDialog open={companyDialogOpen} onOpenChange={setCompanyDialogOpen} />
        </>
      ) : null}

      {def.key === "expenses" && bulkReimburseTarget ? (
        <BulkReimbursementDialog
          open={!!bulkReimburseTarget}
          onOpenChange={(v) => !v && setBulkReimburseTarget(null)}
          reporterName={bulkReimburseTarget.reporterName}
          reporterBank={bulkReimburseTarget.reporterBank}
          items={bulkReimburseTarget.items}
          initialSelectedIds={bulkReimburseTarget.initialSelectedIds}
          onPaid={() => {
            setSelection({ scope: selectionScope, ids: [] });
            void refreshModule("expenses");
          }}
        />
      ) : null}
    </>
  );
}
