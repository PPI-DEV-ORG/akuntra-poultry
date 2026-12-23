import * as React from "react";
import { View, ScrollView, Pressable } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  BookOpen,
  Plus,
  Scale,
  TrendingUp,
  FileText,
} from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { FormField, PageHeader } from "@/components/akuntra/basics";
import { ConfirmDialog, DatePicker, SearchableSelect } from "@/components/akuntra/dialogs";
import { rupiah } from "@/lib/format";
import { useApp } from "@/store/app-store";
import { api } from "@/services/api";
import { colors } from "@/tokens";
import {
  CHART_OF_ACCOUNTS,
  type CoaAccount,
  type CoaTrialBalanceRow,
  type JournalLine,
  type ManualJournal,
  type ManualJournalLine,
  buildCoaTree,
  computeFinancialStatements,
  loadCustomCoa,
  loadDeletedCoaCodes,
  loadManualJournals,
  saveCustomCoa,
  saveDeletedCoaCodes,
  saveManualJournals,
} from "@/lib/accounting";

import { AccountingTab } from "@/modules/accounting/types";
import { JournalTab } from "@/modules/accounting/components/journal-tab";
import { CoaTab } from "@/modules/accounting/components/coa-tab";
import { LedgerTab } from "@/modules/accounting/components/ledger-tab";
import { SummaryTab } from "@/modules/accounting/components/summary-tab";
import { TaxTab } from "@/modules/accounting/components/tax-tab";
import { PeriodTab } from "@/modules/accounting/components/period-tab";
import { ValuationTab } from "@/modules/accounting/components/valuation-tab";
import { ManualJournalDialog } from "@/modules/accounting/components/manual-journal-dialog";
import {
  CreateCoaDialog,
  type CoaEditTarget,
  type CoaFormValues,
} from "@/modules/accounting/components/create-coa-dialog";

function formatJournalDateTime(dateVal: any, createdAtVal?: any): string {
  const dSource = createdAtVal ? new Date(createdAtVal) : dateVal ? new Date(dateVal) : null;
  if (!dSource || isNaN(dSource.getTime())) {
    return dateVal ? String(dateVal).slice(0, 10) : "-";
  }
  let yyyy = dSource.getFullYear();
  let mm = String(dSource.getMonth() + 1).padStart(2, "0");
  let dd = String(dSource.getDate()).padStart(2, "0");
  if (dateVal) {
    const dDate = new Date(dateVal);
    if (!isNaN(dDate.getTime())) {
      yyyy = dDate.getFullYear();
      mm = String(dDate.getMonth() + 1).padStart(2, "0");
      dd = String(dDate.getDate()).padStart(2, "0");
    }
  }
  const hh = String(dSource.getHours()).padStart(2, "0");
  const min = String(dSource.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

export default function AccountingScreen() {
  const router = useRouter();
  const { data, user, can, toast, refreshModule, isPackageEnabled } = useApp();
  const canAccess = user?.role === "super_admin" || can("accounting", "L");
  const canEditCoa = user?.role === "super_admin" || can("accounting", "U");

  const params = useLocalSearchParams<{ tab?: AccountingTab; account?: string }>();
  const [activeTab, setActiveTab] = React.useState<AccountingTab>(params.tab || "journal");
  const [pendingValuationCount, setPendingValuationCount] = React.useState<number | null>(null);

  // Persistent Manual Journals, Custom COA & Deleted COA
  const [manualJournals, setManualJournals] = React.useState<ManualJournal[]>(
    () => loadManualJournals(),
  );
  const [customAccounts, setCustomAccounts] = React.useState<CoaAccount[]>(
    () => loadCustomCoa(),
  );
  const [deletedCoaCodes, setDeletedCoaCodes] = React.useState<string[]>(
    () => loadDeletedCoaCodes(),
  );
  const [deleteCoaTarget, setDeleteCoaTarget] = React.useState<CoaTrialBalanceRow | null>(null);
  const [zeroOutTarget, setZeroOutTarget] = React.useState<CoaTrialBalanceRow | null>(null);
  const [zeroOutCounterCode, setZeroOutCounterCode] = React.useState("");
  const [zeroOutDate, setZeroOutDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [zeroOutMemo, setZeroOutMemo] = React.useState("");
  const [zeroOutBusy, setZeroOutBusy] = React.useState(false);
  const [deleteJournalTarget, setDeleteJournalTarget] = React.useState<{ id: string; journalNo?: string; keterangan?: string } | null>(null);

  const fin = React.useMemo(
    () => computeFinancialStatements(data, manualJournals, customAccounts, deletedCoaCodes),
    [data, manualJournals, customAccounts, deletedCoaCodes],
  );

  // Active COA Map
  const allAccountsMap = React.useMemo(() => {
    const map: Record<string, CoaAccount> = { ...CHART_OF_ACCOUNTS };
    customAccounts.forEach((acc) => {
      map[acc.code] = acc;
    });
    deletedCoaCodes.forEach((code) => {
      delete map[code];
    });
    return map;
  }, [customAccounts, deletedCoaCodes]);

  const allAccountsMapRef = React.useRef(allAccountsMap);
  React.useEffect(() => {
    allAccountsMapRef.current = allAccountsMap;
  }, [allAccountsMap]);

  // Tab 1: Journal filters & pagination
  const [journalQuery, setJournalQuery] = React.useState("");
  const [journalDate, setJournalDate] = React.useState("");
  const [journalSortOrder, setJournalSortOrder] = React.useState<"newest" | "oldest">("newest");
  const [journalSourceFilter, setJournalSourceFilter] = React.useState<string>("Semua");
  const [journalPage, setJournalPage] = React.useState(1);
  const [JOURNAL_PAGE_SIZE, setJournalPageSize] = React.useState(20);

  // Tab 2: COA filters & pagination
  const [coaQuery, setCoaQuery] = React.useState("");
  const [coaCategoryFilter, setCoaCategoryFilter] = React.useState<string>("Semua");
  const [coaPage, setCoaPage] = React.useState(1);
  const [COA_PAGE_SIZE, setCoaPageSize] = React.useState(50);

  // Tab 3: Ledger account selection
  const [selectedLedgerCode, setSelectedLedgerCode] = React.useState<string>(params.account || "1101");
  const [ledgerDate, setLedgerDate] = React.useState("");

  if (params.account && selectedLedgerCode !== params.account) {
    setSelectedLedgerCode(params.account);
    setActiveTab("ledger");
  }

  // Modal: Create Manual Journal
  const [manualModalOpen, setManualModalOpen] = React.useState(false);
  const [mjDate, setMjDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [mjRef, setMjRef] = React.useState("");
  const [mjDesc, setMjDesc] = React.useState("");
  const [mjLines, setMjLines] = React.useState<ManualJournalLine[]>([
    { kodeAkun: "1101", keterangan: "", debit: 0, kredit: 0 },
    { kodeAkun: "3101", keterangan: "", debit: 0, kredit: 0 },
  ]);

  // Modal: Create / Edit COA Account (state input dikelola di dalam CreateCoaDialog agar ketikan tidak me-render ulang halaman)
  const [coaModalOpen, setCoaModalOpen] = React.useState(false);
  const [coaEditTarget, setCoaEditTarget] = React.useState<CoaEditTarget | null>(null);

  // Refresh Trigger for Reactivity
  const [refreshTrigger, setRefreshTrigger] = React.useState(0);

  const refreshAccountingData = React.useCallback(async () => {
    setRefreshTrigger((k) => k + 1);
    await Promise.allSettled([
      refreshModule("invoiceIn"),
      refreshModule("supplier-pos"),
      refreshModule("invoices"),
      refreshModule("expenses"),
    ]);
  }, [refreshModule]);

  // Server-side Ledger & Journal Data
  const [serverLedgerLines, setServerLedgerLines] = React.useState<any[] | null>(null);
  const [serverJournalLines, setServerJournalLines] = React.useState<JournalLine[] | null>(null);
  const [serverTrialBalance, setServerTrialBalance] = React.useState<any | null>(null);
  const [serverIncomeStatement, setServerIncomeStatement] = React.useState<any | null>(null);
  const [serverBalanceSheet, setServerBalanceSheet] = React.useState<any | null>(null);

  // Initial sync: fetch custom COA and manual journals once on mount or when explicit refresh triggered
  React.useEffect(() => {
    let active = true;
    api<{ items?: any[] }>("GET", "/coa-accounts")
      .then((res) => {
        if (!active || !Array.isArray(res?.items) || res.items.length === 0) return;
        const dbAccounts: CoaAccount[] = res.items.map((item: any) => ({
          code: String(item.code),
          name: String(item.name),
          category: item.category as CoaAccount["category"],
          normalBalance: (item.normalBalance === "KREDIT" ? "KREDIT" : "DEBIT") as "DEBIT" | "KREDIT",
          ...(item.type ? { type: String(item.type) } : {}),
          ...(item.parentCode ? { parentCode: String(item.parentCode) } : {}),
        }));
        setCustomAccounts((prev) => {
          const mergedMap = new Map<string, CoaAccount>();
          prev.forEach((a) => mergedMap.set(a.code, a));
          dbAccounts.forEach((a) => mergedMap.set(a.code, a));
          const merged = Array.from(mergedMap.values());
          saveCustomCoa(merged);
          return merged;
        });
      })
      .catch(() => {});

    api<{ items?: any[] }>("GET", "/manual-journals")
      .then((res) => {
        if (!active || !Array.isArray(res?.items) || res.items.length === 0) return;
        const dbJournals: ManualJournal[] = res.items.map((r: any) => ({
          id: String(r.id || r.journalNo),
          journalNo: r.journalNo,
          tanggal: r.date || r.tanggal,
          refNo: r.refNo || "-",
          keterangan: r.description || r.keterangan,
          project: r.project || "-",
          createdBy: r.createdBy || "Admin Finance",
          createdAt: r.createdAt,
          lines: typeof r.lines === "string" ? JSON.parse(r.lines) : r.lines,
        }));
        setManualJournals((prev) => {
          const map = new Map<string, ManualJournal>();
          prev.forEach((j) => map.set(j.journalNo || j.id, j));
          dbJournals.forEach((j) => map.set(j.journalNo || j.id, j));
          const merged = Array.from(map.values());
          saveManualJournals(merged);
          return merged;
        });
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [refreshTrigger]);

  // Fetch Journals & Trial Balance directly from backend DB
  React.useEffect(() => {
    let active = true;

    const jParams = new URLSearchParams();
    if (journalDate) {
      jParams.set("startDate", `${journalDate.slice(0, 10)}T00:00:00Z`);
      jParams.set("endDate", `${journalDate.slice(0, 10)}T23:59:59Z`);
    }
    jParams.set("limit", "500");
    jParams.set("sort", journalSortOrder);
    const jStr = jParams.toString();
    api<any>("GET", `/accounting/journals${jStr ? `?${jStr}` : ""}`)
      .then((res) => {
        if (!active || !Array.isArray(res?.items)) return;
        const currentAccounts = allAccountsMapRef.current || CHART_OF_ACCOUNTS;
        const mappedLines: JournalLine[] = [];
        res.items.forEach((entry: any) => {
          let entryRef = entry.refNo || "-";
          if (entry.sourceType === "Expense" && entry.sourceId && (!entryRef || /^\d+$/.test(entryRef))) {
            const expCode = `EXP-${String(entry.sourceId).padStart(3, "0")}`;
            entryRef = entry.event === "paid" || entry.source === "EXPENSE_PAYMENT" ? `${expCode}/PAY` : expCode;
          } else if (entry.sourceType === "Payment" || entry.source === "INVOICE_OUT_PAYMENT" || entry.source === "INVOICE_IN_PAYMENT") {
            if (entryRef !== "-" && !entryRef.endsWith("/PAY")) {
              entryRef = `${entryRef}/PAY`;
            }
          } else if (
            (entry.source?.startsWith("FIXED_ASSET") || entry.sourceType?.startsWith("FaAsset")) &&
            (!entryRef || entryRef === "-")
          ) {
            const m = entry.memo?.match(/AST-\d{4}-\d+/);
            if (m) entryRef = m[0];
          } else if (
            (entry.source?.startsWith("SUBSCRIPTION") || entry.sourceType?.startsWith("Sub")) &&
            (!entryRef || entryRef === "-")
          ) {
            const m = entry.memo?.match(/SUB-\d{4}-\d+/);
            if (m) entryRef = m[0];
          }

          (entry.lines || []).forEach((line: any) => {
            const acc = currentAccounts[line.accountCode] || CHART_OF_ACCOUNTS[line.accountCode];
            mappedLines.push({
              id: String(line.id),
              journalEntryId: entry.id != null ? String(entry.id) : undefined,
              lineNo: Number(line.lineNo) || 0,
              source: entry.source,
              sourceType: entry.sourceType,
              sourceId: entry.sourceId != null ? String(entry.sourceId) : undefined,
              event: entry.event,
              entryMemo: entry.memo,
              entryStatus: entry.status,
              projectId:
                line.projectId != null
                  ? String(line.projectId)
                  : entry.projectId != null
                    ? String(entry.projectId)
                    : undefined,
              partyType: line.partyType ?? undefined,
              partyId: line.partyId != null ? String(line.partyId) : undefined,
              journalNo: entry.number || `JU-${entry.id}`,
              tanggal: formatJournalDateTime(entry.date, entry.createdAt),
              refNo: entryRef,
              sumber:
                entry.source === "EXPENSE"
                  ? "Pengeluaran (Expense)"
                  : entry.source === "EXPENSE_PAYMENT"
                  ? "Pelunasan Expense"
                  : entry.source === "DELIVERY"
                  ? "Pengiriman Barang"
                  : entry.source === "RECEIVING"
                  ? "Penerimaan Barang"
                  : entry.source === "RETAIL_PURCHASE" || entry.source === "PURCHASE_REQUEST"
                  ? "Pembelian Ritel"
                  : entry.source === "INVOICE_OUT"
                  ? "Faktur Pelanggan"
                  : entry.source === "INVOICE_OUT_PAYMENT"
                  ? "Pembayaran Faktur"
                  : entry.source === "INVOICE_IN"
                  ? "PO Pemasok"
                  : entry.source === "INVOICE_IN_PAYMENT"
                  ? "Pelunasan PO"
                  : entry.source === "MANUAL"
                  ? "Jurnal Manual"
                  : entry.source === "CASH_ADVANCE"
                  ? "Petty Cash"
                  : entry.source === "SUBSCRIPTION"
                  ? "Langganan (Subscription)"
                  : entry.source === "SUBSCRIPTION_AMORTIZATION"
                  ? "Amortisasi Langganan"
                  : entry.source === "SUBSCRIPTION_BILLING"
                  ? "Tagihan Langganan"
                  : (entry.source || "Jurnal"),
              keterangan: line.memo || entry.memo || "-",
              project: line.projectId ? `Project #${line.projectId}` : entry.projectId ? `Project #${entry.projectId}` : "-",
              kodeAkun: line.accountCode,
              namaAkun: acc?.name || line.account?.name || line.accountCode,
              debit: Number(line.debit || 0),
              kredit: Number(line.credit || 0),
              manualJournalId: entry.source === "MANUAL" ? String(entry.id) : undefined,
            });
          });
        });
        setServerJournalLines(mappedLines);
      })
      .catch(() => {
        if (active) setServerJournalLines(null);
      });

    // Fetch Trial Balance directly from backend DB
    api<any>("GET", "/accounting/trial-balance")
      .then((res) => {
        if (!active || !res?.rows) return;
        setServerTrialBalance(res);
      })
      .catch(() => {
        if (active) setServerTrialBalance(null);
      });

    // Fetch Income Statement directly from backend DB
    api<any>("GET", "/accounting/income-statement")
      .then((res) => {
        if (!active || !res) return;
        setServerIncomeStatement(res);
      })
      .catch(() => {
        if (active) setServerIncomeStatement(null);
      });

    // Fetch Balance Sheet directly from backend DB
    api<any>("GET", "/accounting/balance-sheet")
      .then((res) => {
        if (!active || !res) return;
        setServerBalanceSheet(res);
      })
      .catch(() => {
        if (active) setServerBalanceSheet(null);
      });

    return () => {
      active = false;
    };
  }, [journalDate, journalSortOrder, refreshTrigger]);

  React.useEffect(() => {
    let active = true;
    const query = new URLSearchParams();
    if (selectedLedgerCode) query.set("accountCode", selectedLedgerCode);
    if (ledgerDate) {
      query.set("startDate", `${ledgerDate.slice(0, 10)}T00:00:00Z`);
      query.set("endDate", `${ledgerDate.slice(0, 10)}T23:59:59Z`);
    }
    const qStr = query.toString();
    api<any[]>("GET", `/accounting/ledger${qStr ? `?${qStr}` : ""}`)
      .then((res) => {
        if (!active || !Array.isArray(res)) return;
        setServerLedgerLines(res);
      })
      .catch(() => {
        if (active) setServerLedgerLines(null);
      });

    return () => {
      active = false;
    };
  }, [selectedLedgerCode, ledgerDate, refreshTrigger]);

  // Handlers
  const handleSaveManualJournal = async () => {
    const totDebit = mjLines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
    const totKredit = mjLines.reduce((s, l) => s + (Number(l.kredit) || 0), 0);

    if (totDebit === 0 || totKredit === 0) {
      toast("Jumlah nilai debit dan kredit tidak boleh bernilai nol.", "danger");
      return;
    }
    if (totDebit !== totKredit) {
      toast(`Ayat jurnal belum seimbang! Selisih: Rp ${Math.abs(totDebit - totKredit).toLocaleString("id-ID")}`, "danger");
      return;
    }
    if (!mjDesc.trim()) {
      toast("Uraian / keterangan transaksi wajib diisi.", "danger");
      return;
    }

    try {
      await api("POST", "/accounting/journals/manual", {
        date: mjDate,
        memo: mjDesc.trim(),
        refNo: mjRef.trim() || undefined,
        lines: mjLines.map((l, idx) => ({
          accountCode: l.kodeAkun,
          lineNo: idx + 1,
          debit: Number(l.debit) || 0,
          credit: Number(l.kredit) || 0,
          memo: l.keterangan || mjDesc.trim(),
        })),
      });
    } catch (err: any) {
      toast(err?.message || "Gagal menyimpan jurnal manual ke server.", "danger");
      return;
    }

    const nextId = `MJ-${Date.now()}`;
    const newJournal: ManualJournal = {
      id: nextId,
      journalNo: `JM-${String(manualJournals.length + 1).padStart(4, "0")}`,
      tanggal: mjDate,
      keterangan: mjDesc.trim(),
      refNo: mjRef.trim() || "-",
      createdBy: user?.name || "Admin Finance",
      createdAt: new Date().toISOString(),
      lines: mjLines.map((l) => ({
        kodeAkun: l.kodeAkun,
        keterangan: l.keterangan || mjDesc.trim(),
        debit: Number(l.debit) || 0,
        kredit: Number(l.kredit) || 0,
      })),
    };

    const nextList = [newJournal, ...manualJournals];
    setManualJournals(nextList);
    saveManualJournals(nextList);

    setManualModalOpen(false);
    setMjDesc("");
    setMjRef("");
    setMjLines([
      { kodeAkun: "1101", keterangan: "", debit: 0, kredit: 0 },
      { kodeAkun: "3101", keterangan: "", debit: 0, kredit: 0 },
    ]);

    await refreshAccountingData();
    toast("Ayat jurnal manual berhasil disimpan ke buku besar akuntansi.", "success");
  };

  const handleOpenCreateCoa = React.useCallback(() => {
    setCoaEditTarget(null);
    setCoaModalOpen(true);
  }, []);

  const handleOpenEditCoa = React.useCallback((acc: CoaTrialBalanceRow) => {
    const code = String(acc.code ?? "");
    const initialTarget: CoaEditTarget = {
      code,
      name: String(acc.name ?? ""),
      category: acc.category,
      normalBalance: acc.normalBalance === "KREDIT" ? "KREDIT" : "DEBIT",
      parentCode: acc.parentCode ?? "",
      canEditStructure: false,
      lockReason: null,
      loading: true,
    };
    setCoaEditTarget(initialTarget);
    setCoaModalOpen(true);

    api<{
      code?: string;
      name?: string;
      category?: CoaAccount["category"];
      normalBalance?: "DEBIT" | "KREDIT";
      parentCode?: string | null;
      canEditStructure?: boolean;
      lockReason?: string | null;
    }>("GET", `/accounting/accounts/${encodeURIComponent(code)}`)
      .then((info) => {
        setCoaEditTarget((curr) => {
          if (!curr || curr.code !== code) return curr;
          return {
            ...curr,
            name: info?.name ?? curr.name,
            category: info?.category ?? curr.category,
            normalBalance: info?.normalBalance === "KREDIT" ? "KREDIT" : "DEBIT",
            parentCode: info?.parentCode ?? "",
            canEditStructure: Boolean(info?.canEditStructure),
            lockReason: info?.lockReason ?? null,
            loading: false,
          };
        });
      })
      .catch(() => {
        setCoaEditTarget((curr) => {
          if (!curr || curr.code !== code) return curr;
          return {
            ...curr,
            canEditStructure: false,
            lockReason: "status transaksi akun tidak dapat diverifikasi dari server",
            loading: false,
          };
        });
      });
  }, []);

  const handleSaveCoaAccount = async (values: CoaFormValues): Promise<boolean> => {
    const code = values.code.trim();
    const name = values.name.trim();

    if (coaEditTarget) {
      if (!name) {
        toast("Nama akun wajib diisi.", "danger");
        return false;
      }

      const targetCode = coaEditTarget.code;
      const canEditStructure = Boolean(coaEditTarget.canEditStructure) && !coaEditTarget.loading;
      const nextParent = values.parentCode && values.parentCode !== "-" ? values.parentCode : null;

      const updatePayload: Record<string, unknown> = { name };
      if (canEditStructure) {
        updatePayload.category = values.category;
        updatePayload.normalBalance = values.normalBalance;
        updatePayload.parentCode = nextParent;
      }

      try {
        await api("PUT", `/accounting/accounts/${encodeURIComponent(targetCode)}`, updatePayload);
      } catch (err: any) {
        const msg = err?.message || "Gagal memperbarui akun COA.";
        toast(msg, "danger");
        return false;
      }

      const updatedAcc: CoaAccount = {
        code: targetCode,
        name,
        category: canEditStructure ? values.category : coaEditTarget.category,
        normalBalance: canEditStructure ? values.normalBalance : coaEditTarget.normalBalance,
        ...(canEditStructure
          ? nextParent
            ? { parentCode: nextParent }
            : {}
          : coaEditTarget.parentCode
            ? { parentCode: coaEditTarget.parentCode }
            : {}),
        isPostable: true,
      };

      setCustomAccounts((prev) => {
        const map = new Map<string, CoaAccount>();
        prev.forEach((a) => map.set(a.code, a));
        map.set(targetCode, { ...(map.get(targetCode) ?? {}), ...updatedAcc });
        const next = Array.from(map.values());
        saveCustomCoa(next);
        return next;
      });
      setCoaEditTarget(null);
      await refreshAccountingData();
      toast(`Akun [${targetCode}] ${name} berhasil diperbarui.`, "success");
      return true;
    }

    if (!code || !name) {
      toast("Kode akun dan nama akun wajib diisi.", "danger");
      return false;
    }
    if (allAccountsMap[code]) {
      toast(`Kode akun [${code}] sudah digunakan oleh akun lain.`, "danger");
      return false;
    }

    const prefix = code.includes(".") ? code.split(".")[0] : undefined;
    const inferredParent =
      values.parentCode && values.parentCode !== "-"
        ? values.parentCode
        : prefix && allAccountsMap[prefix]
          ? prefix
          : undefined;

    const isCashAccount =
      inferredParent === "1000" ||
      code.startsWith("1000.") ||
      (values.category === "Aset Lancar" &&
        (name.toLowerCase().includes("bank") || name.toLowerCase().includes("kas")));

    const accountPayload: Record<string, unknown> = {
      code,
      name,
      category: values.category,
      normalBalance: values.normalBalance,
      isCash: isCashAccount,
      isPostable: true,
    };
    if (inferredParent) {
      accountPayload.parentCode = inferredParent;
    }

    try {
      await api("POST", "/accounting/accounts", accountPayload);
    } catch (err: any) {
      toast(err?.message || `Gagal menyimpan akun [${code}] ke server.`, "danger");
      return false;
    }

    const newAcc: CoaAccount = {
      code,
      name,
      category: values.category,
      normalBalance: values.normalBalance,
      ...(inferredParent ? { parentCode: inferredParent } : {}),
      isCash: isCashAccount,
      isPostable: true,
    };

    const next = [...customAccounts, newAcc];
    setCustomAccounts(next);
    saveCustomCoa(next);
    await refreshAccountingData();

    toast(`Akun [${code}] ${name} berhasil ditambahkan ke COA.`, "success");
    return true;
  };

  const handleDeleteCoaAccount = async () => {
    if (!deleteCoaTarget) return;
    const targetCode = deleteCoaTarget.code;
    const targetName = deleteCoaTarget.name;
    setDeleteCoaTarget(null);

    try {
      const res = await api<{ action?: string; message?: string }>(
        "DELETE",
        `/accounting/accounts/${encodeURIComponent(targetCode)}`,
      );
      const nextCustom = customAccounts.filter((a) => a.code !== targetCode);
      setCustomAccounts(nextCustom);
      saveCustomCoa(nextCustom);
      if (CHART_OF_ACCOUNTS[targetCode]) {
        const nextDeleted = Array.from(new Set([...deletedCoaCodes, targetCode]));
        setDeletedCoaCodes(nextDeleted);
        saveDeletedCoaCodes(nextDeleted);
      }
      await refreshAccountingData();
      toast(
        res?.message || `Akun [${targetCode}] ${targetName} berhasil dihapus dari COA.`,
        "success",
      );
    } catch (err: any) {
      toast(
        err?.message || `Gagal menghapus akun [${targetCode}] ${targetName}.`,
        "danger",
      );
    }
  };

  const zeroOutCounterOptions = React.useMemo(() => {
    if (!zeroOutTarget) return [] as { code: string; label: string }[];
    return Object.values(allAccountsMap)
      .filter((a) => a.code !== zeroOutTarget.code && a.isPostable !== false)
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((a) => ({ code: a.code, label: `${a.code} — ${a.name}` }));
  }, [allAccountsMap, zeroOutTarget]);

  const handleOpenZeroOut = (acc: CoaTrialBalanceRow) => {
    setZeroOutTarget(acc);
    setZeroOutCounterCode("");
    setZeroOutDate(new Date().toISOString().slice(0, 10));
    setZeroOutMemo(`Koreksi nol-kan saldo [${acc.code}] ${acc.name}`);
  };

  const handleConfirmZeroOut = async () => {
    if (!zeroOutTarget || zeroOutBusy) return;
    if (!zeroOutCounterCode) {
      toast("Pilih akun lawan / tujuan terlebih dahulu agar neraca tetap balance.", "danger");
      return;
    }
    setZeroOutBusy(true);
    try {
      const res = await api<{ journalNumber?: string; clearedAmount?: number }>(
        "POST",
        `/accounting/accounts/${encodeURIComponent(zeroOutTarget.code)}/zero-out`,
        {
          counterAccountCode: zeroOutCounterCode,
          date: zeroOutDate,
          memo: zeroOutMemo.trim() || undefined,
        },
      );
      await refreshAccountingData();
      toast(
        `Saldo [${zeroOutTarget.code}] berhasil dinolkan (${rupiah(res?.clearedAmount || 0)})${res?.journalNumber ? ` · Jurnal ${res.journalNumber}` : ""}.`,
        "success",
      );
      setZeroOutTarget(null);
    } catch (err: any) {
      toast(err?.message || "Gagal membuat jurnal koreksi nol-kan saldo.", "danger");
    } finally {
      setZeroOutBusy(false);
    }
  };

  const handleDeleteManualJournal = async () => {
    if (!deleteJournalTarget) return;
    const targetId = deleteJournalTarget.id;
    const targetNo = deleteJournalTarget.journalNo || "";
    const nextList = manualJournals.filter((j) => j.id !== targetId && j.journalNo !== targetNo);
    setManualJournals(nextList);
    saveManualJournals(nextList);
    if (serverJournalLines) {
      setServerJournalLines((prev) =>
        prev
          ? prev.filter((l) => l.manualJournalId !== targetId && l.journalNo !== targetNo && l.id !== targetId)
          : null
      );
    }
    setDeleteJournalTarget(null);
    const numId = parseInt(targetId, 10);
    const promises: Promise<any>[] = [];
    if (!isNaN(numId)) {
      promises.push(api("POST", `/accounting/journals/${numId}/reverse`, { reason: "Dihapus oleh pengguna" }));
    }
    promises.push(api("DELETE", `/manual-journals/${encodeURIComponent(targetId || targetNo)}`));
    await Promise.allSettled(promises);
    await refreshAccountingData();
    toast(`Ayat jurnal manual ${targetNo ? `[${targetNo}] ` : ""}berhasil dihapus / dibalik.`, "success");
  };

  const handleExportJournalCsv = () => {
    const headers = ["No. Jurnal", "Tanggal", "Referensi", "Sumber", "Kode Akun", "Nama Akun", "Keterangan", "Debit", "Kredit"];
    const rows = fin.journalLines.map((l) => [
      l.journalNo,
      l.tanggal,
      `"${l.refNo.replace(/"/g, '""')}"`,
      `"${l.sumber.replace(/"/g, '""')}"`,
      l.kodeAkun,
      `"${l.namaAkun.replace(/"/g, '""')}"`,
      `"${l.keterangan.replace(/"/g, '""')}"`,
      l.debit,
      l.kredit,
    ]);

    const csvContent = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    if (typeof window !== "undefined") {
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `Jurnal_Umum_AKUNTRA_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
    toast("File CSV Jurnal Umum berhasil diexport.", "success");
  };

  // Filtered Journal & Pagination
  const effectiveJournalLines = serverJournalLines && serverJournalLines.length > 0 ? serverJournalLines : fin.journalLines;
  const filteredJournal = React.useMemo(() => {
    const matched = effectiveJournalLines.filter((l) => {
      if (!l) return false;
      if (journalSourceFilter !== "Semua" && l.sumber !== journalSourceFilter) return false;
      if (journalDate) {
        const target = journalDate.slice(0, 10);
        if (!l.tanggal?.startsWith(target)) return false;
      }
      if (!journalQuery.trim()) return true;
      const q = journalQuery.toLowerCase();
      return (
        (l.journalNo || "").toLowerCase().includes(q) ||
        (l.refNo || "").toLowerCase().includes(q) ||
        (l.kodeAkun || "").toLowerCase().includes(q) ||
        (l.namaAkun || "").toLowerCase().includes(q) ||
        (l.keterangan || "").toLowerCase().includes(q) ||
        (l.project || "").toLowerCase().includes(q)
      );
    });

    const dir = journalSortOrder === "oldest" ? 1 : -1;
    return [...matched].sort((a, b) => {
      const sameEntry =
        (a.journalEntryId && b.journalEntryId && a.journalEntryId === b.journalEntryId) ||
        (!a.journalEntryId && !b.journalEntryId && a.journalNo && a.journalNo === b.journalNo);
      if (sameEntry) {
        return (Number(a.lineNo) || 0) - (Number(b.lineNo) || 0);
      }
      const dateCmp = String(a.tanggal || "").localeCompare(String(b.tanggal || ""));
      if (dateCmp !== 0) return dateCmp * dir;
      const entryIdCmp = (Number(a.journalEntryId) || 0) - (Number(b.journalEntryId) || 0);
      if (entryIdCmp !== 0) return entryIdCmp * dir;
      return String(a.journalNo || "").localeCompare(String(b.journalNo || "")) * dir;
    });
  }, [effectiveJournalLines, journalSourceFilter, journalDate, journalQuery, journalSortOrder]);

  const totalJournalPages = Math.max(1, Math.ceil(filteredJournal.length / JOURNAL_PAGE_SIZE));
  const currentJournalPage = Math.min(Math.max(1, journalPage), totalJournalPages);
  const pagedJournal = filteredJournal.slice(
    (currentJournalPage - 1) * JOURNAL_PAGE_SIZE,
    currentJournalPage * JOURNAL_PAGE_SIZE
  );

  const effectiveTotalDebit = React.useMemo(
    () => effectiveJournalLines.reduce((s, l) => s + (Number(l.debit) || 0), 0),
    [effectiveJournalLines]
  );
  const effectiveTotalKredit = React.useMemo(
    () => effectiveJournalLines.reduce((s, l) => s + (Number(l.kredit) || 0), 0),
    [effectiveJournalLines]
  );

  // Filtered COA & Pagination
  const effectiveCoaBalances = React.useMemo(() => {
    return buildCoaTree(
      allAccountsMap,
      serverTrialBalance?.rows || [],
      deletedCoaCodes
    );
  }, [allAccountsMap, serverTrialBalance, deletedCoaCodes]);

  const coaParentOptions = React.useMemo(
    () =>
      (effectiveCoaBalances || []).map((row) => ({
        code: row.code,
        name: row.name,
        category: row.category,
        normalBalance: row.normalBalance,
        parentCode: row.parentCode,
      })),
    [effectiveCoaBalances],
  );

  const filteredCoa = React.useMemo(
    () =>
      (effectiveCoaBalances || []).filter((acc: any) => {
        if (!acc) return false;
        if (coaCategoryFilter !== "Semua" && acc.category !== coaCategoryFilter) return false;
        if (!coaQuery.trim()) return true;
        const q = coaQuery.toLowerCase();
        return (acc.code || "").toLowerCase().includes(q) || (acc.name || "").toLowerCase().includes(q);
      }),
    [effectiveCoaBalances, coaCategoryFilter, coaQuery],
  );

  const totalCoaPages = Math.max(1, Math.ceil(filteredCoa.length / COA_PAGE_SIZE));
  const currentCoaPage = Math.min(Math.max(1, coaPage), totalCoaPages);
  const pagedCoa = filteredCoa.slice(
    (currentCoaPage - 1) * COA_PAGE_SIZE,
    currentCoaPage * COA_PAGE_SIZE
  );

  // Ledger Lines for Selected Account (termasuk mutasi dari akun children / sub-accounts bila akun parent)
  const selectedAcc =
    allAccountsMap[selectedLedgerCode] ||
    effectiveCoaBalances.find((b: any) => b.code === selectedLedgerCode) ||
    CHART_OF_ACCOUNTS[selectedLedgerCode] ||
    effectiveCoaBalances[0];

  const ledgerLines = React.useMemo(() => {
    const targetCodes = new Set<string>();
    targetCodes.add(selectedLedgerCode);

    // Kumpulkan turunan rekursif dari parentCode atau prefiks titik (dot notation)
    const collectDescendantCodes = (parentCode: string) => {
      const allList: any[] = [
        ...Object.values(allAccountsMap),
        ...(effectiveCoaBalances || []),
      ];
      allList.forEach((acc) => {
        if (!acc?.code) return;
        if (acc.parentCode === parentCode || acc.code.startsWith(`${parentCode}.`)) {
          if (!targetCodes.has(acc.code)) {
            targetCodes.add(acc.code);
            collectDescendantCodes(acc.code);
          }
        }
      });
    };
    collectDescendantCodes(selectedLedgerCode);

    if (Array.isArray(serverLedgerLines) && serverLedgerLines.length > 0) {
      let balance = 0;
      return serverLedgerLines.map((l: any) => {
        const debit = Number(l.debit || 0);
        const credit = Number(l.credit || 0);
        balance += selectedAcc?.normalBalance === "DEBIT" ? debit - credit : credit - debit;
        const sumberLabel =
          l.source === "EXPENSE"
            ? "Pengeluaran (Expense)"
            : l.source === "EXPENSE_PAYMENT"
            ? "Pelunasan Expense"
            : l.source === "MANUAL"
            ? "Jurnal Manual"
            : l.source === "INVOICE_OUT"
            ? "Faktur Pelanggan"
            : l.source === "INVOICE_OUT_PAYMENT"
            ? "Pembayaran Faktur"
            : l.source === "DELIVERY"
            ? "Pengiriman Barang"
            : l.source === "RECEIVING"
            ? "Penerimaan Barang"
            : l.source === "INVOICE_IN"
            ? "PO Pemasok"
            : l.source === "INVOICE_IN_PAYMENT"
            ? "Pelunasan PO"
            : l.source === "CASH_ADVANCE"
            ? "Petty Cash"
            : l.source || (l.partyType ? `${l.partyType} #${l.partyId}` : "Jurnal");

        return {
          id: String(l.id),
          journalNo: l.entryNumber || l.journalNo || `JU-${l.entryId}`,
          tanggal: formatJournalDateTime(l.date, l.createdAt),
          refNo: l.refNo || "-",
          kodeAkun: l.accountCode,
          sumber: sumberLabel,
          keterangan: l.memo || "-",
          debit,
          kredit: credit,
          runningBalance: balance,
        };
      });
    }

    // Filter langsung dari effectiveJournalLines yang memuat seluruh transaksi server
    let matching = (effectiveJournalLines || [])
      .filter((l) => targetCodes.has(l.kodeAkun))
      .sort((a, b) => a.tanggal.localeCompare(b.tanggal));

    if (ledgerDate) {
      const target = ledgerDate.slice(0, 10);
      matching = matching.filter((l) => l.tanggal?.startsWith(target));
    }

    let balance = 0;
    return matching.map((l) => {
      balance += selectedAcc?.normalBalance === "DEBIT" ? l.debit - l.kredit : l.kredit - l.debit;
      return {
        ...l,
        runningBalance: balance,
      };
    });
  }, [
    serverLedgerLines,
    effectiveJournalLines,
    selectedLedgerCode,
    ledgerDate,
    selectedAcc,
    allAccountsMap,
    effectiveCoaBalances,
  ]);

  const finForSummary = React.useMemo(() => {
    const sumAccounts = (items: any[] = [], prefixes: string[]) => {
      if (Array.isArray(items) && items.length > 0) {
        return items
          .filter((i: any) => prefixes.some((p) => i.code === p || i.code.startsWith(`${p}.`)))
          .reduce((sum: number, i: any) => sum + Number(i.amount || 0), 0);
      }
      return (effectiveCoaBalances || [])
        .filter((a: any) => !a.isHeader && prefixes.some((p) => a.code === p || a.code.startsWith(`${p}.`)))
        .reduce((sum: number, a: any) => sum + Number(a.endingBalance || 0), 0);
    };

    const signedCatBalance = (a: any) => {
      const d = Number(a.totalDebit || 0);
      const k = Number(a.totalKredit || 0);
      return a.category?.startsWith("Aset") || a.category?.startsWith("Beban") ? d - k : k - d;
    };

    const coaRevenue = (effectiveCoaBalances || [])
      .filter((a: any) => !a.isHeader && (a.category === "Pendapatan" || a.category === "Pendapatan Diluar Usaha"))
      .reduce((s: number, a: any) => s + signedCatBalance(a), 0);

    const coaCogs = (effectiveCoaBalances || [])
      .filter((a: any) => !a.isHeader && a.category === "Beban Pokok (HPP)")
      .reduce((s: number, a: any) => s + signedCatBalance(a), 0);

    const coaOpex = (effectiveCoaBalances || [])
      .filter((a: any) => !a.isHeader && (a.category === "Beban Operasional" || a.category === "Beban Diluar Usaha"))
      .reduce((s: number, a: any) => s + signedCatBalance(a), 0);

    const coaAssets = (effectiveCoaBalances || [])
      .filter((a: any) => !a.isHeader && a.category?.startsWith("Aset"))
      .reduce((s: number, a: any) => s + signedCatBalance(a), 0);

    const coaLiabilities = (effectiveCoaBalances || [])
      .filter((a: any) => !a.isHeader && a.category?.startsWith("Kewajiban"))
      .reduce((s: number, a: any) => s + signedCatBalance(a), 0);

    const coaEquity = (effectiveCoaBalances || [])
      .filter((a: any) => !a.isHeader && a.category === "Ekuitas")
      .reduce((s: number, a: any) => s + signedCatBalance(a), 0);

    const finalRev = serverIncomeStatement ? Number(serverIncomeStatement.revenue?.total || 0) : coaRevenue;
    const finalCogs = serverIncomeStatement ? Number(serverIncomeStatement.cogs?.total || 0) : coaCogs;
    const finalOpex = serverIncomeStatement ? Number(serverIncomeStatement.operatingExpense?.total || 0) : coaOpex;
    const grossProfit = Number(serverIncomeStatement?.grossProfit ?? (finalRev - finalCogs));
    const netProfit = Number(serverIncomeStatement?.netProfit ?? (grossProfit - finalOpex));
    const grossMarginPct = finalRev > 0 ? Number(((grossProfit / finalRev) * 100).toFixed(1)) : 0;
    const netMarginPct = finalRev > 0 ? Number(((netProfit / finalRev) * 100).toFixed(1)) : 0;

    const assetsTotal = serverBalanceSheet ? Number(serverBalanceSheet.assets?.total || 0) : coaAssets;
    const liabTotal = serverBalanceSheet ? Number(serverBalanceSheet.liabilities?.total || 0) : coaLiabilities;
    const eqTotal = serverBalanceSheet ? Number(serverBalanceSheet.equity?.total || 0) : (coaEquity + netProfit);
    const totalPasiva = serverBalanceSheet ? Number(serverBalanceSheet.totalLiabilitiesAndEquity || (liabTotal + eqTotal)) : (liabTotal + eqTotal);

    return {
      ...fin,
      coaBalances: effectiveCoaBalances,
      journalLines: effectiveJournalLines,
      totalDebit: effectiveTotalDebit,
      totalKredit: effectiveTotalKredit,
      incomeStatement: {
        ...fin.incomeStatement,
        revenueDpp: finalRev,
        cogsTotal: finalCogs,
        grossProfit,
        grossMarginPct,
        opexTotal: finalOpex,
        netProfit,
        netMarginPct,
      },
      balanceSheet: {
        ...fin.balanceSheet,
        totalPasiva,
        assets: {
          ...fin.balanceSheet.assets,
          items: serverBalanceSheet?.assets?.items || [],
          totalAsetLancar: assetsTotal,
          kasDanBank: sumAccounts(serverBalanceSheet?.assets?.items, ["1000", "1101"]),
          piutangUsaha: sumAccounts(serverBalanceSheet?.assets?.items, ["1100", "1102", "110302", "110303"]),
          persediaanBarang: sumAccounts(serverBalanceSheet?.assets?.items, ["1200", "1103"]),
          ppnMasukan: sumAccounts(serverBalanceSheet?.assets?.items, ["1600", "1104"]),
          uangMukaPph: sumAccounts(serverBalanceSheet?.assets?.items, ["1105", "1106"]),
        },
        liabilities: {
          ...fin.balanceSheet.liabilities,
          items: serverBalanceSheet?.liabilities?.items || [],
          totalKewajiban: liabTotal,
          hutangSupplier: sumAccounts(serverBalanceSheet?.liabilities?.items, ["2101", "210102"]),
          hutangPpnKeluaran: sumAccounts(serverBalanceSheet?.liabilities?.items, ["2100", "2102"]),
          hutangReimbursement: sumAccounts(serverBalanceSheet?.liabilities?.items, ["2103"]),
        },
        equity: {
          ...fin.balanceSheet.equity,
          items: serverBalanceSheet?.equity?.items || [],
          modalKerjaAwal: sumAccounts(serverBalanceSheet?.equity?.items, ["3101", "310001", "3000"]),
          labaBerjalan: sumAccounts(serverBalanceSheet?.equity?.items, ["3102-AUTO", "3102"]),
          totalEkuitas: eqTotal,
        },
      },
    };
  }, [
    fin,
    effectiveCoaBalances,
    effectiveJournalLines,
    effectiveTotalDebit,
    effectiveTotalKredit,
    serverIncomeStatement,
    serverBalanceSheet,
  ]);

  if (!canAccess) {
    return (
      <ScrollView className="flex-1 bg-background" contentContainerStyle={{ padding: 16 }}>
        <View className="py-20 items-center justify-center gap-3">
          <Text className="text-base font-bold text-foreground">Akses Terbatas</Text>
          <Text className="text-xs text-muted-foreground text-center max-w-sm">
            Menu Pembukuan Akuntansi & Jurnal hanya dapat diakses oleh Manajemen (Super Admin, Bos, Admin) dan Divisi Finance.
          </Text>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView className="flex-1 bg-background" contentContainerStyle={{ padding: 16, paddingBottom: 64 }}>
      <View className="gap-5 w-full">
        <PageHeader
          title="Akuntansi & Pembukuan"
          subtitle="Sistem Pembukuan Berpasangan (Double-Entry General Journal, COA Standar, dan Buku Besar)"
          showRefresh={true}
          onRefresh={refreshAccountingData}
          action={
            <Button size="sm" onPress={() => setManualModalOpen(true)} className="gap-1.5 h-9 px-3">
              <Plus size={14} color="#FFFFFF" />
              <Text className="text-xs font-semibold text-white" style={{ color: "#FFFFFF" }}>
                Input Jurnal Manual
              </Text>
            </Button>
          }
        />

        {/* Tab Switcher */}
        <View className="bg-panel border-border/80 flex-row flex-wrap items-center rounded-2xl border p-1.5 gap-1.5 w-full">
            {[
              { id: "journal", label: "Jurnal Umum", icon: BookOpen, count: effectiveJournalLines.length },
              { id: "coa", label: "Bagan Akun (COA)", icon: Scale, count: effectiveCoaBalances.length },
              { id: "ledger", label: "Buku Besar", icon: FileText, count: ledgerLines.length },
              { id: "summary", label: "Ringkasan Saldo", icon: TrendingUp, count: null },
              { id: "tax", label: "Pajak & PPN", icon: Scale, count: null },
              ...(isPackageEnabled("supply_chain")
                ? [{ id: "valuation", label: "Valuasi Stok", icon: BookOpen, count: pendingValuationCount }]
                : []),
              { id: "period", label: "Tutup Buku", icon: BookOpen, count: null },
            ].map((t) => {
              const active = activeTab === t.id;
              const IconComp = t.icon;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setActiveTab(t.id as AccountingTab)}
                  className={`flex-row items-center gap-1.5 px-3 py-2 sm:px-4 rounded-xl transition-all ${
                    active ? "bg-primary shadow-sm" : "hover:bg-card/60"
                  }`}
                >
                  <IconComp size={15} color={active ? "#FFFFFF" : colors.textSecondary} />
                  <Text
                    className={`text-xs font-semibold ${
                      active ? "text-white" : "text-muted-foreground"
                    }`}
                  >
                    {t.label}
                  </Text>
                  {t.count !== null && (
                    <View
                      className={`rounded-full px-1.5 py-0.2 min-w-[18px] items-center justify-center ${
                        active ? "bg-white/20" : "bg-panel border border-border/60"
                      }`}
                    >
                      <Text
                        className={`text-[10px] font-bold ${
                          active ? "text-white" : "text-muted-foreground"
                        }`}
                      >
                        {t.count}
                      </Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
        </View>

        {/* TAB 1: JURNAL UMUM */}
        {activeTab === "journal" && (
          <JournalTab
            fin={{
              ...fin,
              totalDebit: effectiveTotalDebit,
              totalKredit: effectiveTotalKredit,
            }}
            onRefresh={refreshAccountingData}
            handleExportJournalCsv={handleExportJournalCsv}
            journalQuery={journalQuery}
            setJournalQuery={setJournalQuery}
            journalDate={journalDate}
            setJournalDate={setJournalDate}
            journalSortOrder={journalSortOrder}
            setJournalSortOrder={setJournalSortOrder}
            journalPage={journalPage}
            setJournalPage={setJournalPage}
            journalSourceFilter={journalSourceFilter}
            setJournalSourceFilter={setJournalSourceFilter}
            filteredJournal={filteredJournal}
            pagedJournal={pagedJournal}
            allJournalLines={effectiveJournalLines}
            currentJournalPage={currentJournalPage}
            totalJournalPages={totalJournalPages}
            JOURNAL_PAGE_SIZE={JOURNAL_PAGE_SIZE}
            setJournalPageSize={(s) => {
              setJournalPageSize(s);
              setJournalPage(1);
            }}
            onSelectAccount={(code) => {
              setSelectedLedgerCode(code);
              setActiveTab("ledger");
            }}
            onDeleteManualJournal={(t) => setDeleteJournalTarget(t)}
          />
        )}

        {/* TAB 2: BAGAN AKUN (COA) & NERACA SALDO */}
        {activeTab === "coa" && (
          <CoaTab
            onOpenCreateCoa={handleOpenCreateCoa}
            onRefresh={refreshAccountingData}
            coaQuery={coaQuery}
            setCoaQuery={setCoaQuery}
            setCoaPage={setCoaPage}
            coaCategoryFilter={coaCategoryFilter}
            setCoaCategoryFilter={setCoaCategoryFilter}
            pagedCoa={pagedCoa}
            filteredCoa={filteredCoa}
            currentCoaPage={currentCoaPage}
            totalCoaPages={totalCoaPages}
            COA_PAGE_SIZE={COA_PAGE_SIZE}
            setCoaPageSize={(s) => {
              setCoaPageSize(s);
              setCoaPage(1);
            }}
            onSelectLedger={(code) => {
              setSelectedLedgerCode(code);
              setActiveTab("ledger");
            }}
            canEditCoa={canEditCoa}
            onEditCoa={handleOpenEditCoa}
            onZeroOutCoa={handleOpenZeroOut}
            onDeleteCoa={(acc) => {
              if (Math.round(Math.abs(acc.endingBalance)) > 0) {
                toast(
                  `Saldo akun [${acc.code}] masih ${rupiah(acc.endingBalance)}. Klik "Nol-kan" dulu lewat Jurnal Koreksi sebelum menghapus/menonaktifkan akun.`,
                  "danger",
                );
                return;
              }
              setDeleteCoaTarget(acc);
            }}
          />
        )}

        {/* TAB 3: BUKU BESAR PEMBANTU (LEDGER PER AKUN) */}
        {activeTab === "ledger" && (
          <LedgerTab
            selectedAcc={selectedAcc}
            selectedLedgerCode={selectedLedgerCode}
            setSelectedLedgerCode={setSelectedLedgerCode}
            ledgerDate={ledgerDate}
            setLedgerDate={setLedgerDate}
            fin={finForSummary}
            ledgerLines={ledgerLines}
          />
        )}

        {/* TAB 4: IKHTISAR KEUANGAN & NERACA */}
        {activeTab === "summary" && (
          <SummaryTab
            fin={finForSummary}
            onNavigateToReports={(tab) => router.push(`/reports?tab=${tab}` as any)}
          />
        )}

        {/* TAB 5: PAJAK & PPN */}
        {activeTab === "tax" && <TaxTab onRefreshParent={refreshAccountingData} />}

        {/* TAB 5B: VALUASI STOK MASUK */}
        {activeTab === "valuation" && (
          <ValuationTab
            onRefreshParent={refreshAccountingData}
            onCountChange={setPendingValuationCount}
          />
        )}

        {/* TAB 6: TUTUP BUKU */}
        {activeTab === "period" && <PeriodTab onRefreshParent={refreshAccountingData} />}
      </View>

      {/* MODAL: INPUT JURNAL MANUAL */}
      <ManualJournalDialog
        open={manualModalOpen}
        onOpenChange={setManualModalOpen}
        mjDate={mjDate}
        setMjDate={setMjDate}
        mjRef={mjRef}
        setMjRef={setMjRef}
        mjDesc={mjDesc}
        setMjDesc={setMjDesc}
        mjLines={mjLines}
        setMjLines={setMjLines}
        allAccountsMap={allAccountsMap}
        onSave={handleSaveManualJournal}
      />

      {/* MODAL: TAMBAH / EDIT AKUN COA */}
      <CreateCoaDialog
        open={coaModalOpen}
        onOpenChange={(nextOpen) => {
          setCoaModalOpen(nextOpen);
          if (!nextOpen) setCoaEditTarget(null);
        }}
        editTarget={coaEditTarget}
        parentOptions={coaParentOptions}
        onSave={handleSaveCoaAccount}
      />

      {/* Dialog Konfirmasi Hapus / Nonaktifkan Akun COA */}
      <ConfirmDialog
        open={!!deleteCoaTarget}
        onOpenChange={(v) => !v && setDeleteCoaTarget(null)}
        title={
          (deleteCoaTarget?.totalDebit || 0) > 0 || (deleteCoaTarget?.totalKredit || 0) > 0
            ? "Nonaktifkan Akun COA?"
            : "Hapus Akun COA?"
        }
        description={
          (deleteCoaTarget?.totalDebit || 0) > 0 || (deleteCoaTarget?.totalKredit || 0) > 0
            ? `Akun [${deleteCoaTarget?.code}] ${deleteCoaTarget?.name} sudah bersaldo Rp 0 namun memiliki riwayat jurnal. Akun akan dinonaktifkan (hilang dari daftar COA aktif & pilihan transaksi) agar histori laporan lama tetap utuh.`
            : `Apakah Anda yakin ingin menghapus akun [${deleteCoaTarget?.code}] ${deleteCoaTarget?.name} secara permanen?`
        }
        confirmLabel={
          (deleteCoaTarget?.totalDebit || 0) > 0 || (deleteCoaTarget?.totalKredit || 0) > 0
            ? "Ya, Nonaktifkan Akun"
            : "Ya, Hapus Akun"
        }
        destructive
        onConfirm={handleDeleteCoaAccount}
      />

      {/* Modal Nol-kan Saldo Akun COA (Jurnal Koreksi) */}
      <Dialog
        open={!!zeroOutTarget}
        onOpenChange={(open) => {
          if (!open && !zeroOutBusy) setZeroOutTarget(null);
        }}
      >
        <DialogContent className="w-[92vw] max-w-lg">
          <DialogHeader>
            <DialogTitle>Nol-kan Saldo Akun COA</DialogTitle>
            <DialogDescription>
              Membuat 1 jurnal koreksi resmi untuk memindahkan saldo [{zeroOutTarget?.code}] {zeroOutTarget?.name} ke akun lawan sehingga saldo akhir menjadi Rp 0 dan Neraca tetap balance.
            </DialogDescription>
          </DialogHeader>

          <View className="gap-3 py-2">
            <View className="rounded-xl border border-border bg-panel p-3 flex-row items-center justify-between">
              <Text className="text-xs text-muted-foreground">Saldo Saat Ini</Text>
              <Text className="text-sm font-bold font-mono text-primary">
                {rupiah(zeroOutTarget?.endingBalance || 0)}
              </Text>
            </View>

            <FormField label="Akun Lawan / Tujuan Pemindahan Saldo" required>
              <SearchableSelect
                value={
                  zeroOutCounterOptions.find((o) => o.code === zeroOutCounterCode)?.label || ""
                }
                options={zeroOutCounterOptions.map((o) => o.label)}
                onChange={(label) => {
                  const found = zeroOutCounterOptions.find((o) => o.label === label);
                  setZeroOutCounterCode(found?.code || "");
                }}
                placeholder="Pilih akun lawan (mis. Bank/Kas lain atau Modal/Koreksi)..."
              />
            </FormField>

            <FormField label="Tanggal Jurnal Koreksi" required>
              <DatePicker value={zeroOutDate} onChange={setZeroOutDate} />
            </FormField>

            <FormField label="Catatan / Alasan Koreksi">
              <Input
                value={zeroOutMemo}
                onChangeText={setZeroOutMemo}
                placeholder="Koreksi salah catat saldo akun..."
              />
            </FormField>
          </View>

          <DialogFooter className="flex-row items-center justify-end gap-2 pt-2">
            <Button
              variant="outline"
              disabled={zeroOutBusy}
              onPress={() => setZeroOutTarget(null)}
            >
              <Text>Batal</Text>
            </Button>
            <Button
              disabled={zeroOutBusy || !zeroOutCounterCode}
              onPress={() => {
                void handleConfirmZeroOut();
              }}
            >
              <Text className="text-primary-foreground font-semibold">
                {zeroOutBusy ? "Memproses..." : "Posting Jurnal Koreksi (Rp 0)"}
              </Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Konfirmasi Hapus Ayat Jurnal Manual */}
      <ConfirmDialog
        open={!!deleteJournalTarget}
        onOpenChange={(v) => !v && setDeleteJournalTarget(null)}
        title="Hapus Ayat Jurnal Manual?"
        description={`Apakah Anda yakin ingin menghapus seluruh ayat jurnal manual [${deleteJournalTarget?.journalNo || "-"}] (${deleteJournalTarget?.keterangan || "-"})? Entri debit dan kredit terkait akan ditiadakan dari buku besar.`}
        confirmLabel="Ya, Hapus Jurnal"
        destructive
        onConfirm={handleDeleteManualJournal}
      />
    </ScrollView>
  );
}
