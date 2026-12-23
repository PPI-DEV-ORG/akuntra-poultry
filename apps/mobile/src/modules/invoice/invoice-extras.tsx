import * as React from "react";
import { View, Linking, Pressable, useWindowDimensions } from "react-native";
import { Plus, Send, Receipt, FileSpreadsheet, FileText, Paperclip, ExternalLink, CheckCircle2, Printer, RotateCcw, Trash2, Check, Truck, AlertTriangle, Package, Edit2 } from "lucide-react-native";
import { useRouter } from "expo-router";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Panel, FormField } from "@/components/akuntra/basics";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { DatePicker, SearchableSelect } from "@/components/akuntra/dialogs";
import { FileUploader, type FileUploaderHandle } from "@/components/akuntra/file-uploader";
import { useApp } from "@/store/app-store";
import { openFilePreview } from "@/components/akuntra/file-preview-modal";
import { api, apiBase, uploadFile, authFileUrl } from "@/services/api";
import { colors } from "@/tokens";
import { rupiah, formatThousands } from "@/lib/format";
import { buildEfakturCsv } from "@/lib/efaktur";
import { type Row, hasUserPermission } from "@/constants/modules";
import { Line } from "@/modules/shared/line";
import { ConflictAndSwapBanner, SerialItemPickerModal } from "@/components/akuntra/serial-item-picker";
import { ItemEditorDialog } from "@/components/akuntra/item-editor-dialog";
import { type QuotationItem } from "@/modules/quotation/types";
import {
  calcQuotationFinancials,
  extraDiscountOf,
  PPH_MODE_OPTIONS,
  pphModeToTipe,
  pphRateFor,
  type PphMode,
  type PpnMode,
  getItemAvailableStock,
  itemDiscount,
  itemNet,
  recomputeHeaderDiscount,
  sumItemDiscounts,
  sumItemGross,
} from "@/modules/quotation/lib";
import { usePaymentSourceAccounts } from "@/lib/use-kas-bank";
import { SalesChainPanel } from "@/modules/shared/sales-chain-panel";
import { DocumentGeneratorModal } from "@/modules/shared/document-generator-modal";

export function InvoiceExtras({
  row,
  payOpen: externalPayOpen,
  onPayOpenChange: externalOnPayOpenChange,
  onRefresh,
}: {
  row: Row;
  payOpen?: boolean;
  onPayOpenChange?: (open: boolean) => void;
  onRefresh?: () => Promise<void> | void;
}) {
  const { user, companyProfile, toast, reload, data, patchRow, setStatus, addRow } = useApp();
  const [docGenOpen, setDocGenOpen] = React.useState(false);
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isMobile = width < 768;
  const [receiptPreview, setReceiptPreview] = React.useState<{
    id: string;
    amount: number;
    date: string;
    method: string;
    reference: string;
    fileId?: number | null;
    idx: number;
  } | null>(null);
  const [returOpen, setReturOpen] = React.useState(false);
  const [returProduct, setReturProduct] = React.useState("");
  const [returSn, setReturSn] = React.useState("");
  const [returQty, setReturQty] = React.useState("1");
  const [returNote, setReturNote] = React.useState("");
  const [isSavingRetur, setIsSavingRetur] = React.useState(false);

  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [itemDialogOpen, setItemDialogOpen] = React.useState(false);
  const [editingIndex, setEditingIndex] = React.useState<number | null>(null);
  const [showAllItems, setShowAllItems] = React.useState(false);
  const [selectedItemIndices, setSelectedItemIndices] = React.useState<number[]>([]);
  const [itemsOverride, setItemsOverride] = React.useState<{ rowItems: any; items: QuotationItem[] }>({
    rowItems: row.items,
    items: Array.isArray(row.items) ? row.items : [],
  });

  const items = React.useMemo<QuotationItem[]>(() => {
    if (itemsOverride.rowItems === row.items) return itemsOverride.items;
    return Array.isArray(row.items) ? row.items : [];
  }, [itemsOverride.rowItems, itemsOverride.items, row.items]);

  const updateItems = React.useCallback((next: QuotationItem[]) => {
    setItemsOverride({ rowItems: row.items, items: next });
  }, [row.items]);

  const invPpnMode: PpnMode =
    row.ppnMode === "include" || String(row.tipePpn || "").includes("Include")
      ? "include"
      : row.ppnMode === "none" || String(row.tipePpn || "").includes("No") || String(row.tipePpn || "").includes("Tanpa")
        ? "none"
        : "exclude";

  function computeUpdatedInvoiceFinancials(updatedItems: QuotationItem[]) {
    const newDisc = recomputeHeaderDiscount(row.discount, items, updatedItems);
    const fin = calcQuotationFinancials(sumItemGross(updatedItems), newDisc, invPpnMode, "none", updatedItems);
    const total = totalKeepingPphForm(fin.totalAfterDisc, fin.pph);
    return { newDisc, dpp: fin.dpp, ppn: fin.ppn, pph: fin.pph, total };
  }

  async function handleAddItems(newItems: QuotationItem[]) {
    const existingSnSet = new Set<string>();
    items.forEach((it) => {
      if (Array.isArray(it.serialNumbers)) it.serialNumbers.forEach((s) => existingSnSet.add(String(s).trim().toUpperCase()));
      const snVal = String(it.item).match(/\(SN:\s*([^\)]+)\)/i)?.[1]?.trim();
      if (snVal) existingSnSet.add(snVal.toUpperCase());
    });
    const valid: QuotationItem[] = [];
    newItems.forEach((it) => {
      const snList: string[] = [];
      if (Array.isArray(it.serialNumbers)) it.serialNumbers.forEach((s) => snList.push(String(s).trim().toUpperCase()));
      const snVal = String(it.item).match(/\(SN:\s*([^\)]+)\)/i)?.[1]?.trim();
      if (snVal) snList.push(snVal.toUpperCase());
      const hasDup = snList.some((s) => existingSnSet.has(s));
      if (!hasDup) {
        snList.forEach((s) => existingSnSet.add(s));
        valid.push(it);
      }
    });

    const updated = [...items, ...valid];
    updateItems(updated);
    const { newDisc, dpp, ppn, pph, total } = computeUpdatedInvoiceFinancials(updated);

    await patchRow("invoices", row.id, {
      items: updated,
      discount: newDisc,
      nilai: dpp,
      amount: dpp,
      ppn,
      pph,
      total,
    });
    await reload();
    if (onRefresh) await onRefresh();
    toast(`Berhasil menambahkan ${valid.length} barang ke invoice! Stok ter-reserve.`);
  }

  async function handleDeleteItem(idx: number) {
    const updated = items.filter((_, i) => i !== idx);
    updateItems(updated);
    const { newDisc, dpp, ppn, pph, total } = computeUpdatedInvoiceFinancials(updated);

    await patchRow("invoices", row.id, {
      items: updated,
      discount: newDisc,
      nilai: dpp,
      amount: dpp,
      ppn,
      pph,
      total,
    });
    await reload();
    if (onRefresh) await onRefresh();
    toast("Barang berhasil dihapus dari faktur");
  }

  async function handleDeleteSelectedItems() {
    if (selectedItemIndices.length === 0) return;
    const count = selectedItemIndices.length;
    const updated = items.filter((_, i) => !selectedItemIndices.includes(i));
    updateItems(updated);
    const { newDisc, dpp, ppn, pph, total } = computeUpdatedInvoiceFinancials(updated);

    await patchRow("invoices", row.id, {
      items: updated,
      discount: newDisc,
      nilai: dpp,
      amount: dpp,
      ppn,
      pph,
      total,
    });
    setSelectedItemIndices([]);
    await reload();
    if (onRefresh) await onRefresh();
    toast(`${count} barang berhasil dihapus dari invoice`);
  }

  async function handleUpdateItemPph(idx: number, newPphMode: PphMode) {
    const updated = items.map((it, i) =>
      i === idx ? { ...it, pphMode: newPphMode, tipePph: pphModeToTipe(newPphMode) } : it
    );
    updateItems(updated);
    const { newDisc, dpp, ppn, pph, total } = computeUpdatedInvoiceFinancials(updated);

    await patchRow("invoices", row.id, {
      items: updated,
      discount: newDisc,
      nilai: dpp,
      amount: dpp,
      ppn,
      pph,
      total,
    });
    await reload();
    if (onRefresh) await onRefresh();
  }

  const salesReturns = React.useMemo(() => {
    const invNo = String(row.nomor || "").toLowerCase();
    const poNo = String(row.po || "").toLowerCase();
    return (data["damage-reports"] ?? []).filter((dr: Row) => {
      const ref = String(dr.po || "").toLowerCase();
      return (
        (dr.kategoriLaporan === "Retur Penjualan" || dr.jenis === "Retur Penjualan") &&
        ((invNo && ref.includes(invNo)) || (poNo && poNo !== "-" && ref.includes(poNo)))
      );
    });
  }, [data, row.nomor, row.po]);

  async function handleSaveSalesReturn() {
    if (!returProduct) {
      toast("Pilih barang yang diretur", "danger");
      return;
    }
    if (!returNote.trim()) {
      toast("Alasan retur wajib diisi", "danger");
      return;
    }
    setIsSavingRetur(true);
    try {
      await addRow("damage-reports", {
        produk: returProduct,
        sn: returSn || "-",
        jenis: "Retur Penjualan",
        qty: Number(returQty) || 1,
        tanggal: new Date().toISOString().slice(0, 10),
        po: row.nomor,
        keterangan: returNote.trim(),
      });
      toast("Retur penjualan berhasil dicatat dan stok/SN diperbarui");
      setReturOpen(false);
      setReturProduct("");
      setReturSn("");
      setReturQty("1");
      setReturNote("");
      await reload();
    } catch (e: any) {
      toast(e?.message ?? "Gagal mencatat retur penjualan", "danger");
    } finally {
      setIsSavingRetur(false);
    }
  }
  const rawStatusUpper = String(row.rawStatus || "").toUpperCase();
  const isSent = row.status !== "Belum dikirim" && row.status !== "Draft" && rawStatusUpper !== "DRAFT";
  const [isSending, setIsSending] = React.useState(false);
  const canManage = user?.role === "super_admin" || user?.role === "finance" || user?.role === "bos" || user?.role === "admin";

  async function handleSendInvoice() {
    setIsSending(true);
    try {
      await setStatus("invoices", String(row.id), "Terkirim");
      toast("Faktur berhasil dikirim ke pelanggan");
      await reload();
    } catch (e: any) {
      toast(e?.message ?? "Gagal mengirim faktur", "danger");
    } finally {
      setIsSending(false);
    }
  }

  const sisa = Math.max(0, Number(row.total || 0) - Number(row.terbayar || 0));
  /**
   * PPh dipotong customer saat membayar (bukti potong).
   * Dipotong saat terbit: total sudah dikurangi PPh (bentuk "net") -> PPh sudah diakui saat terbit, tidak diminta lagi.
   * Dipotong saat bayar: total = DPP + PPN -> PPh dicatat saat pembayaran sebagai "PPh dibayar dimuka", ikut melunasi piutang.
   */
  const invPph = Number(row.pph || 0);
  const isNetFormInvoice =
    invPph > 0 && Math.abs(Number(row.nilai || 0) + Number(row.ppn || 0) - invPph - Number(row.total || 0)) <= 2;
  const pphWithheldSoFar = (Array.isArray(row._payments) ? row._payments : []).reduce((acc: number, pm: any) => {
    const m = String(pm.reference || "").match(/\[PPh23:([\d.]+)\]/);
    return acc + (m ? Number(m[1]) || 0 : 0);
  }, 0);
  const pphDue = isNetFormInvoice ? 0 : Math.max(0, Math.min(sisa, invPph - pphWithheldSoFar));
  /** Saat item diubah, pertahankan cara potong PPh invoice ini (saat terbit = net, saat bayar = bruto). */
  function totalKeepingPphForm(gross: number, pph: number) {
    return isNetFormInvoice && pph > 0 && pph < gross ? gross - pph : gross;
  }
  const invGrossTotal = isNetFormInvoice ? Number(row.total || 0) + invPph : Number(row.total || 0);
  const [internalPayOpen, setInternalPayOpen] = React.useState(false);
  const isControlled = externalPayOpen !== undefined;
  const payOpen = isControlled ? externalPayOpen : internalPayOpen;

  const setPayOpen = React.useCallback(
    (open: boolean) => {
      if (isControlled) {
        externalOnPayOpenChange?.(open);
      } else {
        setInternalPayOpen(open);
      }
    },
    [isControlled, externalOnPayOpenChange]
  );

  const hasPhysicalGoods = React.useMemo(() => {
    return items.some((it) => (it.productId || it.kind === "GOODS") && !isServiceItem(it));
  }, [items]);

  const soList = data["po-client"];
  const linkedSo = React.useMemo(() => {
    return (soList ?? []).find((so: Row) => {
      if (row.clientPoId && String(so.id) === String(row.clientPoId)) return true;
      if (row.po && (so.nomor === row.po || so.soNumber === row.po || so.poClientNumber === row.po)) return true;
      if (row.quotationId && so.quotationId && String(so.quotationId) === String(row.quotationId)) return true;
      if (row.projectId && so.projectId && String(so.projectId) === String(row.projectId)) return true;
      return false;
    });
  }, [soList, row.clientPoId, row.po, row.quotationId, row.projectId]);

  const linkedQuotation = React.useMemo(() => {
    const qList = data.quotations ?? [];
    return qList.find(
      (q: Row) =>
        (row.quotationId && String(q.id) === String(row.quotationId)) ||
        (row.penawaran && String(q.nomor).toLowerCase() === String(row.penawaran).toLowerCase()) ||
        (linkedSo?.quotationId && String(q.id) === String(linkedSo.quotationId)) ||
        (linkedSo?.penawaran && String(q.nomor).toLowerCase() === String(linkedSo.penawaran).toLowerCase()),
    );
  }, [data.quotations, row.quotationId, row.penawaran, linkedSo]);

  const canAccessQuotation = Boolean(
    user && hasUserPermission(user, "quotations", "M"),
  );

  const dnList = data["delivery-notes"];
  const linkedDeliveryNotes = React.useMemo(() => {
    return (dnList ?? []).filter((dn: Row) => {
      if (dn.invoiceId && String(dn.invoiceId) === String(row.id)) return true;
      if (String(dn.alasan || "").includes(`[inv:${row.id}]`)) return true;
      if (row.nomor && String(dn.alasan || "").includes(`[invNum:${row.nomor}]`)) return true;
      if (linkedSo) {
        if (dn.clientPoId && String(dn.clientPoId) === String(linkedSo.id)) return true;
        if (dn.soId && String(dn.soId) === String(linkedSo.id)) return true;
        if (linkedSo.nomor && (dn.soNumber === linkedSo.nomor || String(dn.alasan || "").includes(linkedSo.nomor))) return true;
        if (linkedSo.soNumber && dn.soNumber === linkedSo.soNumber) return true;
        if (linkedSo.poClientNumber && String(dn.alasan || "").includes(linkedSo.poClientNumber)) return true;
      }
      return false;
    });
  }, [dnList, row.id, row.nomor, linkedSo]);

  function isServiceItem(it: any): boolean {
    const name = String(it.item || it.name || "").trim().toLowerCase();
    const unit = String(it.unit || it.satuan || "").trim().toLowerCase();
    const code = String(it.kodeAkun || it.accountCode || "").trim();
    if (it.tipe === "JASA" || it.type === "SERVICE" || it.itemType === "JASA") return true;
    if (name.startsWith("[jasa]") || name.startsWith("jasa ") || name.includes("ongkos kirim") || name.includes("ongkir")) return true;
    if (name.includes("instalasi") || name.includes("pemasangan") || name.includes("setting") || name.includes("konfigurasi") || name.includes("maintenance")) return true;
    if (unit === "paket" || unit === "ls" || unit === "lot" || unit === "titik" || unit === "jam" || unit === "hari") return true;
    if (code === "4000.02" || code === "5103") return true;
    return false;
  }

  const kasBankOptions = usePaymentSourceAccounts();
  const [payCoaAccount, setPayCoaAccount] = React.useState<string>(() => {
    return kasBankOptions[0]?.code || "1000.02";
  });
  const [payAmountOverride, setPayAmount] = React.useState<string | null>(null);
  const [payPphOverride, setPayPph] = React.useState<string | null>(null);
  const payPph = payPphOverride !== null ? payPphOverride : formatThousands(pphDue);
  const payAmount = payAmountOverride !== null ? payAmountOverride : formatThousands(Math.max(0, sisa - pphDue));
  const [payDate, setPayDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [payMethod, setPayMethod] = React.useState<"TRANSFER" | "TUNAI" | "QRIS" | "LAINNYA">("TRANSFER");
  const [payRef, setPayRef] = React.useState("");
  const [payFileId, setPayFileId] = React.useState<number | null>(null);
  const [payHasFile, setPayHasFile] = React.useState(false);
  const payFileHandle = React.useRef<FileUploaderHandle | null>(null);
  const [isSubmittingPay, setIsSubmittingPay] = React.useState(false);

  const payments: {
    id: string;
    amount: number;
    date: string;
    method: string;
    reference: string;
    fileId?: number | null;
    file?: any;
    fileName?: string | null;
  }[] = Array.isArray(row._payments) ? row._payments : [];

  const effectivePaidFileId =
    Number(row.paidFileId || (row as any).paymentFileId || 0) ||
    Number(payments.find((p) => p.fileId)?.fileId || 0) ||
    null;

  const effectivePaidFileObj =
    (row as any).paidFile ||
    payments.find((p) => p.file)?.file ||
    null;

  const effectivePaidFileName =
    effectivePaidFileObj?.originalName ||
    payments.find((p) => p.fileName)?.fileName ||
    (effectivePaidFileId ? `Bukti-Pembayaran-${row.nomor}.pdf` : null);

  function openPayModal() {
    // Default: customer transfer (sisa − PPh) dan menyerahkan bukti potong PPh
    setPayPph(null);
    setPayAmount(null);
    setPayFileId(null);
    setPayHasFile(false);
    payFileHandle.current = null;
    setPayMethod("TRANSFER");
    const defaultAcc = kasBankOptions.find((o) => o.code === "1000.02") || kasBankOptions[0];
    if (defaultAcc) setPayCoaAccount(defaultAcc.code);
    setPayOpen(true);
  }

  const itemsGrossForInv = sumItemGross(items);
  const invGrossBeforeDisc = itemsGrossForInv > 0 ? itemsGrossForInv : invGrossTotal + Number(row.discount || row.disc || 0);
  const invItemDiscTotal = sumItemDiscounts(items);
  const invEffectiveDisc = Math.max(Number(row.discount || row.disc || 0), invItemDiscTotal);
  const invExtraDisc = extraDiscountOf(invEffectiveDisc, items);
  const invDppVal =
    invPpnMode === "include"
      ? Number(row.nilai) > 0 && Number(row.nilai) < invGrossTotal
        ? Number(row.nilai)
        : Math.round(invGrossTotal / 1.11)
      : Number(row.nilai || 0);
  const invNetItemsSum = items.reduce((s, it) => s + itemNet(it), 0);
  const invDppFactor = invNetItemsSum > 0 ? invDppVal / invNetItemsSum : invGrossBeforeDisc > 0 ? invDppVal / invGrossBeforeDisc : 1;

  async function handleSavePayment() {
    const amt = Number(String(payAmount).replace(/\D/g, "")) || 0;
    const pphAmt = isNetFormInvoice ? 0 : Number(String(payPph).replace(/\D/g, "")) || 0;
    if (amt + pphAmt > sisa + 1) {
      toast(`Transfer + PPh (${rupiah(amt + pphAmt)}) melebihi sisa tagihan ${rupiah(sisa)}`, "danger");
      return;
    }
    if (amt <= 0) {
      toast("Nominal pembayaran harus lebih dari 0", "danger");
      return;
    }
    if (!payHasFile && !payFileId) {
      toast("Bukti transfer / pembayaran wajib dipilih sebelum menyimpan", "danger");
      return;
    }

    const willBePaid = amt + pphAmt >= sisa && !row.isProforma;
    if (willBePaid) {
      const outOfStockItems = items
        .map((it: any) => ({
          it,
          stock: getItemAvailableStock(it, data.products, data.serials, data.stockSummary),
        }))
        .filter((res: any) => res.stock.isOutOfStock);

      if (outOfStockItems.length > 0) {
        const names = outOfStockItems.map((o: any) => o.it.item).join(", ");
        const confirmProceed = typeof window !== "undefined"
          ? window.confirm(`Peringatan: Stok barang di gudang kosong / tidak mencukupi untuk item berikut:\n- ${names}\n\nApakah Anda yakin ingin tetap mencatat pelunasan invoice ini?`)
          : true;
        if (!confirmProceed) return;
      }
    }

    setIsSubmittingPay(true);
    try {
      let finalFileId = payFileId;
      if (payFileHandle.current?.hasStaged()) {
        finalFileId = await payFileHandle.current.flush();
        if (!finalFileId) {
          toast("Gagal mengunggah bukti pembayaran", "danger");
          setIsSubmittingPay(false);
          return;
        }
      }

      await api("POST", `/invoices/${row.id}/payments`, {
        amount: amt,
        date: payDate || new Date().toISOString().slice(0, 10),
        method: payMethod,
        reference: payRef.trim() || undefined,
        coaAccount: payCoaAccount,
        accountCode: payCoaAccount,
        fileId: finalFileId,
        pph23Amount: pphAmt > 0 ? pphAmt : undefined,
      });
      const label = row.isProforma ? "Uang muka" : "Pembayaran";
      toast(
        pphAmt > 0
          ? `${label} ${rupiah(amt)} + PPh dipotong ${rupiah(pphAmt)} berhasil dicatat`
          : `${label} ${rupiah(amt)} berhasil dicatat`,
      );
      setPayOpen(false);
      setPayAmount(null);
      setPayPph(null);
      setPayRef("");
      setPayFileId(null);
      setPayHasFile(false);
      payFileHandle.current = null;
      await reload();
      await onRefresh?.();
    } catch (e: any) {
      toast(e?.message ?? "Gagal mencatat pembayaran", "danger");
    } finally {
      setIsSubmittingPay(false);
    }
  }

  const canExportEfaktur = ["super_admin", "bos", "finance"].includes(user?.role || "") && !row.isProforma;

  // ── Proforma → invoice resmi ──
  const [converting, setConverting] = React.useState(false);
  async function handleConvertProforma() {
    setConverting(true);
    try {
      const created = await api<any>("POST", `/invoices/${row.id}/convert-proforma`, { send: true });
      toast(`Invoice ${created?.number || ""} diterbitkan dari proforma ${row.nomor}`);
      await reload();
      await onRefresh?.();
      if (created?.id) router.push(`/invoices/${created.id}` as any);
    } catch (e: any) {
      toast(e?.message ?? "Gagal menerbitkan invoice dari proforma", "danger");
    } finally {
      setConverting(false);
    }
  }

  function handleDownloadEfaktur() {
    if (!canExportEfaktur) {
      toast("Akses ditolak: Ekspor E-Faktur hanya untuk Finance, Bos, dan Super Admin", "danger");
      return;
    }
    if (typeof window === "undefined" || typeof document === "undefined") {
      toast("Mengunduh CSV E-Faktur DJP");
      return;
    }
    try {
      const csvContent = buildEfakturCsv([row], data.customers ?? []);
      const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `efaktur-${String(row.nomor || "inv").replace(/[^a-zA-Z0-9_-]/g, "_")}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast(`CSV E-Faktur DJP untuk ${row.nomor} berhasil diunduh`);
    } catch (e: any) {
      toast(e?.message ?? "Gagal mengunduh CSV E-Faktur", "danger");
    }
  }

  function openFileUrl(fileId?: number | string | null) {
    if (!fileId) return;
    openFilePreview({ url: authFileUrl(fileId) });
  }

  return (
    <>
      <ConflictAndSwapBanner row={row} />
      {row.isProforma ? (
        <View className="rounded-xl border border-primary/40 bg-primary/5 p-3.5 gap-2">
          <Text className="text-sm font-bold text-foreground">Proforma Invoice</Text>
          {row.convertedTo ? (
            <View className="flex-row flex-wrap items-center gap-2">
              <Text className="text-xs text-muted-foreground">Sudah diterbitkan menjadi invoice resmi</Text>
              <Button size="sm" variant="outline" onPress={() => router.push(`/invoices/${row.convertedTo.id}` as any)}>
                <Text className="text-xs font-semibold text-primary">{row.convertedTo.number}</Text>
              </Button>
            </View>
          ) : (
            <>
              <Text className="text-xs text-muted-foreground">
                Dokumen komitmen awal untuk customer. Belum masuk piutang dan pendapatan. Uang yang diterima di sini
                dicatat sebagai uang muka dan otomatis dipotongkan saat invoice resmi diterbitkan (semua item, pajak,
                dan diskon disalin otomatis).
              </Text>
              {Number(row.terbayar || 0) > 0 ? (
                <Text className="text-xs font-semibold text-success">
                  Uang muka diterima {rupiah(row.terbayar || 0)} · sisa nilai proforma {rupiah(sisa)}
                </Text>
              ) : null}
              {canManage && sisa > 0 && row.status !== "Dibatalkan" && row.status !== "Batal" ? (
                <Button size="sm" variant="outline" onPress={openPayModal} className="self-start flex-row items-center gap-1">
                  <Plus size={13} color={colors.text} />
                  <Text className="text-xs">Catat Uang Muka</Text>
                </Button>
              ) : null}
              {canManage && row.status !== "Dibatalkan" && row.status !== "Batal" ? (
                <Button size="sm" onPress={handleConvertProforma} disabled={converting} className="self-start flex-row items-center gap-1 bg-primary">
                  <Receipt size={13} color="#fff" />
                  <Text className="text-xs text-white font-semibold">{converting ? "Menerbitkan..." : "Terbitkan Invoice Resmi"}</Text>
                </Button>
              ) : null}
            </>
          )}
        </View>
      ) : null}
      {row.proformaRef ? (
        <View className="rounded-lg border border-border bg-panel px-3 py-2 flex-row flex-wrap items-center gap-2">
          <Text className="text-xs text-muted-foreground">Diterbitkan dari proforma</Text>
          <Button size="sm" variant="ghost" onPress={() => router.push(`/invoices/${row.proformaRef.id}` as any)}>
            <Text className="text-xs font-semibold text-primary">{row.proformaRef.number}</Text>
          </Button>
        </View>
      ) : null}
      <SalesChainPanel moduleKey="invoices" row={row} />

      <Panel
        title={row.isProforma ? "Ringkasan Proforma" : "Ringkasan Pembayaran Faktur"}
        right={
          <View className="flex-row flex-wrap items-center gap-1.5">
            {canExportEfaktur ? (
              <Button variant="outline" size="sm" onPress={handleDownloadEfaktur} className="flex-row items-center gap-1">
                <FileSpreadsheet size={13} color={colors.success} />
                <Text className="text-xs">CSV E-Faktur</Text>
              </Button>
            ) : null}
            {canManage && !isSent && !row.isProforma && row.status !== "Batal" && row.status !== "Dibatalkan" ? (
              <Button size="sm" onPress={handleSendInvoice} disabled={isSending} className="flex-row items-center gap-1 bg-primary">
                <Send size={13} color="#fff" />
                <Text className="text-xs text-white font-semibold">{isSending ? "Mengirim..." : "Kirim ke Pelanggan"}</Text>
              </Button>
            ) : null}
            {canManage && isSent && !row.isProforma && sisa > 0 && row.status !== "Batal" && row.status !== "Dibatalkan" ? (
              <Button variant="outline" size="sm" onPress={openPayModal} className="flex-row items-center gap-1">
                <Plus size={13} color={colors.text} />
                <Text className="text-xs">Catat Pembayaran</Text>
              </Button>
            ) : null}
            {canManage &&
            !row.isProforma &&
            row.status !== "Batal" &&
            row.status !== "Dibatalkan" &&
            linkedDeliveryNotes.filter((dn: Row) => !String(dn.status || "").toLowerCase().includes("batal")).length === 0 ? (
              <Button
                size="sm"
                variant="outline"
                className="flex-row items-center gap-1 border-primary/60"
                onPress={() => {
                  const targetSoId = linkedSo?.id ?? row.clientPoId;
                  router.push(`/delivery-notes/new?invoiceId=${row.id}${targetSoId ? `&soId=${targetSoId}` : ""}` as any);
                }}
              >
                <Truck size={13} color={colors.primary} />
                <Text className="text-xs text-primary font-semibold">Buat Surat Jalan (DO)</Text>
              </Button>
            ) : null}
          </View>
        }
      >
        {invEffectiveDisc > 0 ? (
          <>
            <Line
              left={invPpnMode === "include" ? "Nilai Sebelum Diskon (Inc. PPN)" : "Nilai Sebelum Diskon"}
              right={<Text className="text-sm font-medium">{rupiah(invGrossBeforeDisc)}</Text>}
            />
            <Line
              left="DISC (Diskon)"
              sub={
                invItemDiscTotal > 0 && invExtraDisc > 0
                  ? `Per item ${rupiah(invItemDiscTotal)} + tambahan ${rupiah(invExtraDisc)}`
                  : invItemDiscTotal > 0
                    ? "Total diskon per item"
                    : undefined
              }
              right={<Text className="text-sm font-semibold text-danger">- {rupiah(invEffectiveDisc)}</Text>}
            />
          </>
        ) : null}
        {row.ppnMode === "include" || String(row.tipePpn || "").includes("Include") ? (
          <>
            <Line
              left="DPP (Harga Sebelum PPN)"
              right={<Text className="text-sm font-medium">{rupiah(invDppVal)}</Text>}
            />
            <Line
              left="PPN 11% (Termasuk)"
              right={<Text className="text-sm font-semibold text-primary">{rupiah(Number(row.ppn) || Math.max(0, invGrossTotal - invDppVal))}</Text>}
            />
            {invPph > 0 && isNetFormInvoice ? (
              <Line
                left={`Pemotongan ${row.tipePph || "PPh"}`}
                sub="Dipotong saat invoice terbit (total sudah net)"
                right={<Text className="text-sm font-semibold text-danger">- {rupiah(invPph)}</Text>}
              />
            ) : null}
            <Line left="Total Tagihan (termasuk PPN)" right={<Text className="text-sm font-bold text-primary">{rupiah(row.total || 0)}</Text>} />
            {invPph > 0 && !isNetFormInvoice ? (
              <>
                <Line
                  left={`${row.tipePph || "PPh"} dipotong customer saat bayar`}
                  sub="Bukti potong dari customer; tidak mengurangi nilai tagihan"
                  right={<Text className="text-sm text-muted-foreground">{rupiah(invPph)}</Text>}
                />
                <Line
                  left="Estimasi transfer dari customer"
                  right={<Text className="text-sm font-bold">{rupiah(Math.max(0, Number(row.total || 0) - invPph))}</Text>}
                />
              </>
            ) : null}
          </>
        ) : (
          <>
            <Line left="DPP (Harga Sebelum PPN)" right={<Text className="text-sm font-medium">{rupiah(row.nilai || 0)}</Text>} />
            <Line
              left={row.ppnMode === "none" || String(row.tipePpn || "").includes("No") || String(row.tipePpn || "").includes("Tanpa") ? "PPN (Tanpa PPN)" : "PPN (11%)"}
              right={<Text className="text-sm font-medium">{rupiah(row.ppn || (Number(row.total || 0) > Number(row.nilai || 0) ? Number(row.total || 0) - Number(row.nilai || 0) : 0))}</Text>}
            />
            {invPph > 0 && isNetFormInvoice ? (
              <Line
                left={`Pemotongan ${row.tipePph || "PPh"}`}
                sub="Dipotong saat invoice terbit (total sudah net)"
                right={<Text className="text-sm font-semibold text-danger">- {rupiah(invPph)}</Text>}
              />
            ) : null}
            <Line left="Total Tagihan" right={<Text className="text-sm font-bold">{rupiah(row.total || 0)}</Text>} />
            {invPph > 0 && !isNetFormInvoice ? (
              <>
                <Line
                  left={`${row.tipePph || "PPh"} dipotong customer saat bayar`}
                  sub="Bukti potong dari customer; tidak mengurangi nilai tagihan"
                  right={<Text className="text-sm text-muted-foreground">{rupiah(invPph)}</Text>}
                />
                <Line
                  left="Estimasi transfer dari customer"
                  right={<Text className="text-sm font-bold">{rupiah(Math.max(0, Number(row.total || 0) - invPph))}</Text>}
                />
              </>
            ) : null}
          </>
        )}
        {pphWithheldSoFar > 0 ? (
          <>
            <Line
              left="Sudah Dibayar (Transfer Diterima)"
              sub={`Ditambah bukti potong ${row.tipePph || "PPh"} ${rupiah(pphWithheldSoFar)} → Total pelunasan ${rupiah(row.terbayar || 0)}`}
              right={<Text className="text-success text-sm font-bold">{rupiah(Math.max(0, Number(row.terbayar || 0) - pphWithheldSoFar))}</Text>}
            />
            <Line
              left={`Bukti Potong ${row.tipePph || "PPh"} Tercatat`}
              right={<Text className="text-sm font-medium text-muted-foreground">{rupiah(pphWithheldSoFar)}</Text>}
            />
          </>
        ) : (
          <Line
            left={row.isProforma ? "Uang Muka Diterima" : row.proformaRef && Number(row.terbayar || 0) > 0 ? "Sudah Dibayar (termasuk uang muka proforma)" : "Sudah Dibayar"}
            right={<Text className="text-success text-sm font-medium">{rupiah(row.terbayar || 0)}</Text>}
          />
        )}
        <Line
          left={row.isProforma ? "Sisa Nilai Proforma" : "Sisa Tagihan"}
          right={<Text className="text-sm font-semibold">{rupiah(sisa)}</Text>}
        />
        {row.fileId ? (
          <Line
            left="Dokumen Faktur"
            sub="File faktur yang diunggah / diekstrak"
            right={
              <Button
                variant="outline"
                size="sm"
                onPress={() => openFileUrl(row.fileId)}
                className="flex-row items-center gap-1.5 h-8 px-2.5"
              >
                <FileText size={13} color={colors.primary} />
                <Text className="text-xs text-primary font-semibold">Buka File Faktur</Text>
                <ExternalLink size={11} color={colors.primary} />
              </Button>
            }
          />
        ) : null}
        {effectivePaidFileId ? (
          <Line
            left="Bukti Pembayaran Pelanggan"
            sub={effectivePaidFileName || "Lampiran bukti transfer / pelunasan faktur"}
            right={
              <Button
                variant="outline"
                size="sm"
                onPress={() => openFileUrl(effectivePaidFileId)}
                className="flex-row items-center gap-1.5 h-8 px-2.5"
              >
                <Paperclip size={13} color={colors.success} />
                <Text className="text-xs text-success font-semibold">Lihat Bukti Pembayaran</Text>
                <ExternalLink size={11} color={colors.success} />
              </Button>
            }
          />
        ) : null}
      </Panel>

      {/* Panel Daftar & Alokasi Barang Terpakai */}
      <Panel
        title="Daftar & Alokasi Barang Terpakai"
        subtitle="Tracking stok barang dan alokasi yang dipakai pada faktur ini agar stok gudang tetap akurat."
        right={
          <View className="flex-row items-center gap-1.5 flex-wrap">
            <Button
              size="sm"
              variant="outline"
              onPress={() => {
                setEditingIndex(null);
                setItemDialogOpen(true);
              }}
              className="h-7 px-2 flex-row items-center gap-1"
            >
              <Plus size={12} color={colors.text} />
              <Text className="text-[11px]">Ketik Manual</Text>
            </Button>
            <Button
              size="sm"
              onPress={() => setPickerOpen(true)}
              className="h-7 px-2.5 flex-row items-center gap-1"
            >
              <Plus size={12} color={colors.background} />
              <Text className="text-[11px]">Pilih dari Stok</Text>
            </Button>
          </View>
        }
      >
        <ConflictAndSwapBanner row={row} />

        {items.length > 0 ? (
          <View className="gap-2 pt-1">
            {selectedItemIndices.length > 0 && (
              <View className="flex-row flex-wrap items-center justify-between gap-2 p-2.5 bg-danger/10 border border-danger/30 rounded-lg">
                <Text className="text-xs font-semibold text-danger">
                  {selectedItemIndices.length} barang dipilih
                </Text>
                <View className="flex-row items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2"
                    onPress={() => setSelectedItemIndices([])}
                  >
                    <Text className="text-xs text-muted-foreground">Batal</Text>
                  </Button>
                  <Button
                    size="sm"
                    className="h-7 px-2.5 bg-danger flex-row items-center gap-1"
                    onPress={handleDeleteSelectedItems}
                  >
                    <Trash2 size={12} color="#fff" />
                    <Text className="text-xs text-white font-semibold">Hapus Terpilih ({selectedItemIndices.length})</Text>
                  </Button>
                </View>
              </View>
            )}
            <View className="border border-border/80 rounded-xl overflow-hidden bg-card">
              {isMobile ? (
                <View className="flex-row items-center justify-between bg-muted/60 px-3 py-2.5 border-b border-border/70">
                  <Pressable
                    onPress={() => {
                      if (selectedItemIndices.length === items.length) {
                        setSelectedItemIndices([]);
                      } else {
                        setSelectedItemIndices(items.map((_, i) => i));
                      }
                    }}
                    hitSlop={6}
                    className="flex-row items-center gap-2"
                  >
                    <View
                      className={`w-4 h-4 rounded border items-center justify-center ${
                        selectedItemIndices.length === items.length && items.length > 0
                          ? "bg-primary border-primary"
                          : "border-border/80 bg-background"
                      }`}
                    >
                      {selectedItemIndices.length === items.length && items.length > 0 && (
                        <Check size={11} color="#ffffff" />
                      )}
                    </View>
                    <Text className="text-xs font-semibold text-foreground">Pilih Semua</Text>
                  </Pressable>
                  <Text className="text-[11px] font-medium text-muted-foreground">{items.length} item</Text>
                </View>
              ) : (
                <View className="flex-row items-center bg-muted/60 p-2.5 border-b border-border/70">
                  <Pressable
                    onPress={() => {
                      if (selectedItemIndices.length === items.length) {
                        setSelectedItemIndices([]);
                      } else {
                        setSelectedItemIndices(items.map((_, i) => i));
                      }
                    }}
                    hitSlop={6}
                    className="mr-2"
                  >
                    <View
                      className={`w-4 h-4 rounded border items-center justify-center ${
                        selectedItemIndices.length === items.length && items.length > 0
                          ? "bg-primary border-primary"
                          : "border-border/80 bg-background"
                      }`}
                    >
                      {selectedItemIndices.length === items.length && items.length > 0 && (
                        <Check size={11} color="#ffffff" />
                      )}
                    </View>
                  </Pressable>
                  <Text className="text-[11px] font-bold text-muted-foreground w-8">No</Text>
                  <Text className="text-[11px] font-bold text-muted-foreground flex-1 min-w-0">Nama Barang / SKU</Text>
                  <Text className="text-[11px] font-bold text-muted-foreground w-16 text-center">Qty</Text>
                  <Text className="text-[11px] font-bold text-muted-foreground w-28 text-right">Harga (Rp)</Text>
                  <Text className="text-[11px] font-bold text-muted-foreground w-28 text-right">Subtotal (Rp)</Text>
                  <Text className="text-[11px] font-bold text-muted-foreground w-16 text-center">Aksi</Text>
                </View>
              )}
              {(showAllItems ? items : items.slice(0, 10)).map((it, idx) => {
                const itemPrice = Number(it.harga ?? it.price ?? 0);
                const lineDisc = itemDiscount(it);
                const gross = (Number(it.qty) || 1) * itemPrice;
                const sub = gross - lineDisc;
                const snText = Array.isArray(it.serialNumbers) && it.serialNumbers.length > 0
                  ? it.serialNumbers.join(", ")
                  : (String(it.item).match(/\(SN:\s*([^\)]+)\)/i)?.[1] || null);
                const isSelected = selectedItemIndices.includes(idx);

                const itemPph =
                  it.pphMode && it.pphMode !== "none"
                    ? Math.round(itemNet(it) * invDppFactor * pphRateFor(it.pphMode as PphMode))
                    : 0;
                const stockInfo = getItemAvailableStock(it, data.products, data.serials, data.stockSummary);
                const isOutOfStock = stockInfo.isOutOfStock;
                const pphChips = (
                  <View className={`flex-row items-center gap-1.5 flex-wrap ${isMobile ? "" : "pl-8"}`}>
                    <Text className="text-[10px] text-muted-foreground">Tarif PPh:</Text>
                    {PPH_MODE_OPTIONS.map((opt) => {
                      const active = (it.pphMode || "none") === opt.id;
                      const shortLabel = opt.id === "none" ? "Non-PPh" : opt.label.replace(/\s*\(.*\)$/, "");
                      return (
                        <Pressable
                          key={opt.id}
                          onPress={() => handleUpdateItemPph(idx, opt.id)}
                          className={`px-2 py-0.5 rounded border ${
                            active ? "bg-primary/10 border-primary" : "bg-muted/40 border-border/60"
                          }`}
                        >
                          <Text className={`text-[10px] ${active ? "text-primary font-bold" : "text-muted-foreground"}`}>
                            {shortLabel}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                );

                if (isMobile) {
                  return (
                    <View
                      key={it.id || idx}
                      className={`p-3 border-b border-border/40 last:border-b-0 gap-2.5 ${isSelected ? "bg-primary/10" : ""}`}
                    >
                      <View className="flex-row items-start gap-2">
                        <Pressable
                          onPress={() => {
                            setSelectedItemIndices((prev) =>
                              prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
                            );
                          }}
                          hitSlop={6}
                          className="pt-0.5"
                        >
                          <View
                            className={`w-4 h-4 rounded border items-center justify-center ${
                              isSelected ? "bg-primary border-primary" : "border-border/80 bg-background"
                            }`}
                          >
                            {isSelected && <Check size={11} color="#ffffff" />}
                          </View>
                        </Pressable>
                        <View className="flex-1 min-w-0">
                          <Text
                            className={`text-xs font-semibold leading-5 ${
                              isOutOfStock ? "text-danger underline decoration-danger" : "text-foreground"
                            }`}
                          >
                            {idx + 1}. {it.item}
                          </Text>
                          {isOutOfStock ? (
                            <View className="flex-row items-start gap-1 mt-1">
                              <AlertTriangle size={12} color={colors.danger} style={{ marginTop: 1 }} />
                              <Text className="text-[11px] font-semibold text-danger flex-1">
                                Stok gudang kosong (Sisa: {stockInfo.availableStock} unit)
                              </Text>
                            </View>
                          ) : null}
                          {snText ? (
                            <Text className="text-[11px] text-primary font-mono mt-0.5">SN: {snText}</Text>
                          ) : null}
                        </View>
                        <View className="flex-row items-center gap-0.5 shrink-0">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-7"
                            onPress={() => {
                              setEditingIndex(idx);
                              setItemDialogOpen(true);
                            }}
                          >
                            <Edit2 size={14} color={colors.text} />
                          </Button>
                          <Button size="icon" variant="ghost" className="size-7" onPress={() => handleDeleteItem(idx)}>
                            <Trash2 size={14} color={colors.danger} />
                          </Button>
                        </View>
                      </View>

                      <View className="bg-muted/30 rounded-lg px-2.5 py-2 flex-row items-start justify-between gap-2">
                        <View className="flex-1 min-w-0">
                          <Text className="text-[11px] text-muted-foreground">
                            {it.qty} {it.satuan || it.unit || "unit"} × {rupiah(itemPrice)}
                          </Text>
                          {lineDisc > 0 ? (
                            <Text className="text-[11px] text-danger font-medium mt-0.5">
                              Diskon{Number(it.diskonPct) > 0 ? ` ${it.diskonPct}%` : ""}: -{rupiah(lineDisc)}
                            </Text>
                          ) : null}
                          {itemPph > 0 ? (
                            <Text className="text-[11px] text-danger font-medium mt-0.5">
                              PPh: -{rupiah(itemPph)}
                            </Text>
                          ) : null}
                        </View>
                        <View className="items-end shrink-0">
                          {lineDisc > 0 ? (
                            <Text className="text-[10px] text-muted-foreground line-through">
                              {rupiah(gross)}
                            </Text>
                          ) : null}
                          <Text className="text-xs font-bold text-foreground">{rupiah(sub)}</Text>
                        </View>
                      </View>

                      {pphChips}
                    </View>
                  );
                }

                return (
                  <View key={it.id || idx} className={`p-2.5 border-b border-border/40 last:border-b-0 gap-1.5 ${isSelected ? "bg-primary/10" : ""}`}>
                    <View className="flex-row items-center">
                      <Pressable
                        onPress={() => {
                          setSelectedItemIndices((prev) =>
                            prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]
                          );
                        }}
                        hitSlop={6}
                        className="mr-2"
                      >
                        <View
                          className={`w-4 h-4 rounded border items-center justify-center ${
                            isSelected ? "bg-primary border-primary" : "border-border/80 bg-background"
                          }`}
                        >
                          {isSelected && <Check size={11} color="#ffffff" />}
                        </View>
                      </Pressable>
                      <Text className="text-xs text-muted-foreground w-8 font-mono">{idx + 1}</Text>
                      <View className="flex-1 min-w-0 mr-2">
                        <Text
                          className={`text-xs font-semibold ${
                            isOutOfStock ? "text-danger underline decoration-danger" : "text-foreground"
                          }`}
                        >
                          {it.item}
                        </Text>
                        {isOutOfStock ? (
                          <View className="flex-row items-center gap-1 mt-0.5">
                            <AlertTriangle size={11} color={colors.danger} />
                            <Text className="text-[10px] font-bold text-danger flex-1">
                              Stok barang di gudang kosong (Sisa: {stockInfo.availableStock} unit)
                            </Text>
                          </View>
                        ) : null}
                        {snText ? (
                          <Text className="text-[10px] text-primary font-mono mt-0.5">SN: {snText}</Text>
                        ) : null}
                      </View>
                      <Text className="text-xs text-foreground w-16 text-center">{it.qty} {it.satuan || it.unit || "unit"}</Text>
                      <Text className="text-xs text-foreground w-28 text-right">{rupiah(itemPrice)}</Text>
                      <View className="w-28 items-end">
                        <Text className="text-xs font-semibold text-foreground">{rupiah(sub)}</Text>
                        {lineDisc > 0 ? (
                          <Text className="text-[10px] text-danger font-medium text-right">
                            Diskon{Number(it.diskonPct) > 0 ? ` ${it.diskonPct}%` : ""}: -{rupiah(lineDisc)}
                          </Text>
                        ) : null}
                        {itemPph > 0 ? (
                          <Text className="text-[10px] text-danger font-medium">PPh: -{rupiah(itemPph)}</Text>
                        ) : null}
                      </View>
                      <View className="flex-row items-center justify-center gap-1 w-16">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-7"
                          onPress={() => {
                            setEditingIndex(idx);
                            setItemDialogOpen(true);
                          }}
                        >
                          <Edit2 size={13} color={colors.text} />
                        </Button>
                        <Button size="icon" variant="ghost" className="size-7" onPress={() => handleDeleteItem(idx)}>
                          <Trash2 size={13} color={colors.danger} />
                        </Button>
                      </View>
                    </View>

                    {/* Selector PPh Per-Item */}
                    {pphChips}
                  </View>
                );
              })}
              {items.length > 10 && (
                <View className="p-2 border-t border-border/60 bg-muted/20 items-center">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-3 flex-row items-center gap-1.5"
                    onPress={() => setShowAllItems((v) => !v)}
                  >
                    <Text className="text-xs font-semibold text-primary">
                      {showAllItems ? "Sembunyikan" : `Lihat Semua (${items.length} item)`}
                    </Text>
                  </Button>
                </View>
              )}
            </View>
          </View>
        ) : (
          <View className="p-4 rounded-xl border border-dashed border-border/80 items-center justify-center gap-2">
            <Text className="text-xs text-muted-foreground">Belum ada barang yang dialokasikan ke faktur ini.</Text>
            <Button size="sm" variant="outline" onPress={() => setPickerOpen(true)} className="flex-row items-center gap-1.5">
              <Plus size={14} color={colors.text} />
              <Text className="text-xs">Pilih dari Stok Gudang</Text>
            </Button>
          </View>
        )}
      </Panel>

      <SerialItemPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        currentQuotationId={row.quotationId ? Number(row.quotationId) : undefined}
        existingItems={items}
        onAddItems={handleAddItems}
      />

      <ItemEditorDialog
        open={itemDialogOpen}
        onOpenChange={setItemDialogOpen}
        item={editingIndex !== null ? items[editingIndex] : null}
        itemIndex={editingIndex}
        existingItems={items}
        isBuyPrice={false}
        allowDiscount
        onSave={async (savedItem, idx) => {
          const formattedItem: QuotationItem = {
            id: String(savedItem.id || `inv-item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
            item: String(savedItem.item || savedItem.name || "Barang"),
            qty: Number(savedItem.qty) || 1,
            satuan: String(savedItem.satuan || savedItem.unit || "Unit"),
            unit: String(savedItem.unit || savedItem.satuan || "Unit"),
            harga: Number(savedItem.harga ?? savedItem.price ?? 0),
            price: Number(savedItem.price ?? savedItem.harga ?? 0),
            productId: savedItem.productId ? Number(savedItem.productId) : undefined,
            sku: typeof savedItem.sku === "string" ? savedItem.sku : undefined,
            kind: savedItem.kind === "SERVICE" ? "SERVICE" : "GOODS",
            hasSerial: Boolean(savedItem.hasSerial || savedItem.sn || (Array.isArray(savedItem.serialNumbers) && savedItem.serialNumbers.length > 0)),
            serialNumbers: Array.isArray(savedItem.serialNumbers) ? (savedItem.serialNumbers as string[]) : undefined,
            pphMode: savedItem.pphMode as PphMode | undefined,
            tipePph: typeof savedItem.tipePph === "string" ? savedItem.tipePph : undefined,
            diskon: Number(savedItem.diskon) > 0 ? Number(savedItem.diskon) : undefined,
            diskonPct: Number(savedItem.diskonPct) > 0 ? Number(savedItem.diskonPct) : undefined,
          };
          const updated = [...items];
          if (idx !== undefined && idx !== null && idx >= 0 && idx < updated.length) {
            updated[idx] = formattedItem;
          } else {
            updated.push(formattedItem);
          }
          updateItems(updated);
          const { newDisc, dpp, ppn, pph, total } = computeUpdatedInvoiceFinancials(updated);

          await patchRow("invoices", row.id, {
            items: updated,
            discount: newDisc,
            nilai: dpp,
            amount: dpp,
            ppn,
            pph,
            total,
          });
          await reload();
          if (onRefresh) await onRefresh();
          toast("Rincian barang invoice berhasil disimpan");
        }}
      />

      {/* Panel Pesanan Penjualan (SO) Terhubung */}
      {linkedSo ? (
        <Panel
          title="Pesanan Penjualan (SO) Terhubung"
          subtitle="Data Sales Order / PO Pelanggan yang mendasari penerbitan Faktur ini."
          right={
            <Button
              size="sm"
              variant="outline"
              onPress={() => router.push(`/po-client/${linkedSo.id}` as any)}
              className="flex-row items-center gap-1.5"
            >
              <Package size={13} color={colors.primary} />
              <Text className="text-xs font-semibold text-primary">Detail SO</Text>
              <ExternalLink size={11} color={colors.primary} />
            </Button>
          }
        >
          <View className="gap-2.5">
            <Line
              left="Nomor SO / PO Klien"
              sub={`Pelanggan: ${linkedSo.customer || row.customer || "-"}`}
              right={
                <View className="items-end">
                  <Text className="text-sm font-bold text-foreground">
                    {linkedSo.soNumber || linkedSo.nomor || `SO #${linkedSo.id}`}
                  </Text>
                  {linkedSo.poClientNumber && linkedSo.poClientNumber !== "-" ? (
                    <Text className="text-xs text-muted-foreground">PO: {linkedSo.poClientNumber}</Text>
                  ) : null}
                </View>
              }
            />
            {linkedQuotation ? (
              <Line
                left="Penawaran Harga Terkait"
                sub={`No: ${linkedQuotation.nomor || "-"}`}
                right={
                  canAccessQuotation ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onPress={() => router.push(`/quotations/${linkedQuotation.id}` as any)}
                      className="flex-row items-center gap-1.5 h-7 px-2"
                    >
                      <FileText size={11} color={colors.primary} />
                      <Text className="text-xs text-primary font-medium">Buka Penawaran</Text>
                      <ExternalLink size={10} color={colors.primary} />
                    </Button>
                  ) : null
                }
              />
            ) : null}
            <Line
              left="Status Pesanan & Pengiriman"
              right={
                <View className="flex-row items-center gap-1.5">
                  <StatusBadge status={linkedSo.status || "Aktif"} />
                  {linkedSo.goodsDispatched ? (
                    <View className="rounded bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5">
                      <Text className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        Barang Sudah Dikirim
                      </Text>
                    </View>
                  ) : null}
                </View>
              }
            />
            <Line
              left="Nilai Total SO"
              right={<Text className="text-sm font-semibold">{rupiah(linkedSo.total || linkedSo.amount || 0)}</Text>}
            />

            {/* Berkas Dokumen SO & PO Pelanggan */}
            {(linkedSo.fileId || linkedSo.soFileId || linkedSo.paymentProofFileId) ? (
              <View className="pt-2 border-t border-border/60 flex-row flex-wrap items-center gap-2">
                {linkedSo.fileId ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => openFileUrl(linkedSo.fileId)}
                    className="flex-row items-center gap-1.5 h-8 px-2.5"
                  >
                    <FileText size={12} color={colors.primary} />
                    <Text className="text-xs text-primary font-medium">File PO Pelanggan</Text>
                    <ExternalLink size={10} color={colors.primary} />
                  </Button>
                ) : null}
                {linkedSo.soFileId ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => openFileUrl(linkedSo.soFileId)}
                    className="flex-row items-center gap-1.5 h-8 px-2.5"
                  >
                    <FileText size={12} color={colors.primary} />
                    <Text className="text-xs text-primary font-medium">Dokumen SO Resmi</Text>
                    <ExternalLink size={10} color={colors.primary} />
                  </Button>
                ) : null}
                {linkedSo.paymentProofFileId ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => openFileUrl(linkedSo.paymentProofFileId)}
                    className="flex-row items-center gap-1.5 h-8 px-2.5"
                  >
                    <Paperclip size={12} color={colors.success} />
                    <Text className="text-xs text-success font-medium">Bukti Bayar SO</Text>
                    <ExternalLink size={10} color={colors.success} />
                  </Button>
                ) : null}
              </View>
            ) : null}
          </View>
        </Panel>
      ) : null}

      {/* Panel Penawaran Harga (Quotation) Terhubung (bila invoice langsung dari Penawaran tanpa SO) */}
      {!linkedSo && linkedQuotation && canAccessQuotation ? (
        <Panel
          title="Penawaran Harga (Quotation) Terhubung"
          subtitle="Data penawaran harga acuan untuk faktur ini."
          right={
            <Button
              size="sm"
              variant="outline"
              onPress={() => router.push(`/quotations/${linkedQuotation.id}` as any)}
              className="flex-row items-center gap-1.5"
            >
              <FileText size={13} color={colors.primary} />
              <Text className="text-xs font-semibold text-primary">Detail Penawaran</Text>
              <ExternalLink size={11} color={colors.primary} />
            </Button>
          }
        >
          <View className="gap-2.5">
            <Line
              left="Nomor Penawaran"
              sub={`Pelanggan: ${linkedQuotation.customer || row.customer || "-"}`}
              right={<Text className="text-sm font-bold">{linkedQuotation.nomor}</Text>}
            />
            <Line
              left="Status Penawaran"
              right={<StatusBadge status={linkedQuotation.status || "Disetujui"} />}
            />
            <Line
              left="Total Penawaran"
              right={<Text className="text-sm font-semibold">{rupiah(linkedQuotation.total || linkedQuotation.amount || 0)}</Text>}
            />
          </View>
        </Panel>
      ) : null}

      {/* Panel Surat Jalan / Pengiriman Barang dari Invoice */}
      {!row.isProforma && (
        <Panel
          title={`Surat Jalan / Pengiriman Barang (${linkedDeliveryNotes.length})`}
          subtitle="Pengiriman barang fisik yang terhubung dengan Faktur dan Sales Order ini."
          right={
            row.status !== "Batal" && row.status !== "Dibatalkan" ? (
              <Button
                size="sm"
                onPress={() => {
                  const targetSoId = linkedSo?.id ?? row.clientPoId;
                  router.push(`/delivery-notes/new?invoiceId=${row.id}${targetSoId ? `&soId=${targetSoId}` : ""}` as any);
                }}
                className="flex-row items-center gap-1.5 bg-primary"
              >
                <Truck size={14} color="#ffffff" />
                <Text className="text-xs text-white font-semibold">Buat Surat Jalan</Text>
              </Button>
            ) : null
          }
        >
          {linkedDeliveryNotes.length === 0 ? (
            <View className="py-2 gap-1.5">
              <Text className="text-xs text-muted-foreground">
                {linkedSo?.goodsDispatched
                  ? "Barang telah ditandai sudah dikirim dari Sales Order. Belum ada Surat Jalan (DO) tersendiri yang tercatat."
                  : "Belum ada Surat Jalan (DO) untuk faktur ini. Klik tombol \"Buat Surat Jalan\" untuk mengirimkan barang fisik ke customer."}
              </Text>
            </View>
          ) : (
            <View className="gap-2">
              {linkedDeliveryNotes.map((dn: Row) => (
                <View
                  key={dn.id}
                  className="flex-col sm:flex-row items-start sm:items-center justify-between p-3 rounded-xl bg-panel border border-border/80 gap-2"
                >
                  <View className="flex-1 min-w-0 mr-2">
                    <View className="flex-row items-center gap-2 flex-wrap">
                      <Text className="text-xs font-bold text-foreground">
                        {dn.nomor || `SJ #${dn.id}`}
                      </Text>
                      <StatusBadge status={dn.status || "Menunggu pengiriman"} />
                      {dn.withGoods ? (
                        <View className="rounded bg-muted px-1.5 py-0.5">
                          <Text className="text-[10px] text-muted-foreground">Fisik</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text className="text-[11px] text-muted-foreground mt-0.5" numberOfLines={1}>
                      Tujuan: {dn.tujuan || row.customer} · {dn.tanggal || "-"}
                    </Text>
                    {dn.barang && dn.barang !== "-" ? (
                      <Text className="text-[11px] text-foreground font-medium mt-0.5" numberOfLines={1}>
                        Barang: {dn.barang}
                      </Text>
                    ) : null}
                  </View>
                  <View className="flex-row items-center gap-1.5 shrink-0">
                    {(dn.scanFileId || dn.fileId) ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 flex-row items-center gap-1"
                        onPress={() => openFileUrl(dn.scanFileId || dn.fileId)}
                      >
                        <FileText size={11} color={colors.primary} />
                        <Text className="text-xs font-medium text-primary">File TTD DO</Text>
                        <ExternalLink size={10} color={colors.primary} />
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5"
                      onPress={() => router.push(`/delivery-notes/${dn.id}` as any)}
                    >
                      <Text className="text-xs">Detail</Text>
                    </Button>
                  </View>
                </View>
              ))}
            </View>
          )}
        </Panel>
      )}

      {/* Generate Dokumen Invoice (PDF / Excel) — di bawah rincian harga/barang, di atas upload file */}
      <Panel
        title="Generate Dokumen Invoice (PDF / Excel)"
        subtitle="Isi atau ubah teks, rincian barang, rekening pembayaran, dan catatan invoice secara manual lalu unduh dalam format PDF atau Excel resmi."
        right={
          <Button size="sm" onPress={() => setDocGenOpen(true)}>
            <FileText size={14} color="#fff" />
            <Text className="text-xs font-semibold text-white">Generate Dokumen</Text>
          </Button>
        }
      >
        <Text className="text-xs text-muted-foreground">
          Kop surat & rekening otomatis mengikuti Profil Perusahaan ({companyProfile?.name || "CV. GHINA MULTI PRIMA"}). Perubahan teks di modal tersimpan otomatis di perangkat ini.
        </Text>
      </Panel>
      <DocumentGeneratorModal
        open={docGenOpen}
        onOpenChange={setDocGenOpen}
        persistDraftKey={`akuntra.doc-draft.invoice.${row.id}`}
        initialPayload={{
          docType: "invoice",
          docNumber: String(row.nomor || `INV/${row.id}`),
          dateText: row.tanggal || undefined,
          dueDate: row.jatuhTempo && row.jatuhTempo !== "-" ? String(row.jatuhTempo) : "",
          refPoNumber: row.po && row.po !== "-" ? String(row.po) : "",
          city: row.city || companyProfile?.city || "Bekasi",
          partyLeft: {
            company: row.customer && row.customer !== "-" ? String(row.customer) : "",
            address: row.customerAddress || "",
          },
          items: items.map((it) => ({
            sku: it.sku || "",
            description: it.item || "",
            serialNumber: Array.isArray(it.serialNumbers) ? it.serialNumbers.join(", ") : "",
            qty: Number(it.qty) || 1,
            unit: it.satuan || "Unit",
            unitPrice: Number(it.harga) || 0,
            discount: Number(it.diskon) || 0,
          })),
          discount: Math.max(0, Number(row.diskon ?? row.discount ?? 0) || 0),
          ppnRate: row.ppnMode === "none" ? 0 : 11,
          ppnIncluded: row.ppnMode === "include",
          pphAmount: Number(row.pph ?? 0) || 0,
          bankName: companyProfile?.bankName || "",
          bankAccount: companyProfile?.bankAccount || "",
          bankHolder: companyProfile?.bankHolder || companyProfile?.name || "CV. GHINA MULTI PRIMA",
          signatures: [
            {
              heading: "Hormat kami",
              name: row.signerName || companyProfile?.signatoryName || "",
              title: row.signerTitle || companyProfile?.signatoryTitle || "",
              company: companyProfile?.name || "CV. GHINA MULTI PRIMA",
            },
          ],
        }}
      />

      {/* Dokumen Faktur Manual */}
      <Panel
        title="Dokumen Faktur Manual"
        subtitle="Upload dokumen file faktur / penagihan manual (.pdf / .xlsx / dokumen) untuk dilampirkan ke faktur ini."
      >
        {row.fileId ? (
          <View className="mb-3 p-3 bg-panel border border-border/80 rounded-xl flex-row items-center justify-between">
            <View className="flex-row items-center gap-2.5 flex-1 mr-2">
              <View className="p-2 bg-primary/10 rounded-lg">
                <FileText size={20} color={colors.primary} />
              </View>
              <View className="flex-1">
                <Text className="text-xs font-bold text-foreground" numberOfLines={1}>
                  {row.fileName || (row as any).file?.originalName || `Dokumen-Invoice-${row.nomor}.pdf`}
                </Text>
                <Text className="text-[11px] text-muted-foreground mt-0.5">
                  File invoice manual tersimpan
                </Text>
              </View>
            </View>
            <View className="flex-row items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onPress={() => openFileUrl(row.fileId)}
                className="h-8 px-2.5 flex-row items-center gap-1"
              >
                <FileText size={12} color={colors.primary} />
                <Text className="text-xs font-medium">Buka File</Text>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onPress={async () => {
                  try {
                    await patchRow("invoices", row.id, { fileId: null, fileName: null });
                    await reload();
                    await onRefresh?.();
                    toast("File dokumen faktur berhasil dihapus");
                  } catch {
                    toast("Gagal menghapus file", "danger");
                  }
                }}
                className="h-8 px-2"
              >
                <Trash2 size={13} color={colors.danger} />
              </Button>
            </View>
          </View>
        ) : null}

        <FileUploader
          label={row.fileId ? "Ganti File Faktur Manual (PDF / Excel)" : "Pilih atau Tarik File Faktur Manual (PDF / Excel)"}
          kind="dokumen"
          category="invoice"
          onFilePicked={async (file) => {
            try {
              const uploadedId = await uploadFile(file, "dokumen", "invoice", { refType: "invoice", refId: row.id });
              if (!uploadedId) throw new Error("Gagal mengunggah file ke server");
              await patchRow("invoices", row.id, {
                fileUploaded: true,
                fileName: file.name,
                fileId: uploadedId,
              });
              await reload();
              await onRefresh?.();
              toast(`File "${file.name}" berhasil diunggah!`);
            } catch (e: any) {
              toast(e?.message || "Gagal mengunggah file", "danger");
            }
          }}
        />
      </Panel>

      {/* Panel Gabungan: Riwayat Pembayaran, Kwitansi & Bukti Transfer Pelanggan */}
      <Panel
        title="Pembayaran & Bukti Transfer Pelanggan"
        subtitle="Riwayat pembayaran masuk, cetak kwitansi resmi (Receipt), dan lampiran bukti transfer pelanggan."
      >
        {payments.length > 0 ? (
          <View className="gap-2.5 mb-3">
            {payments.map((p, idx) => (
              <View
                key={p.id || idx}
                className="p-3 bg-panel border border-border/80 rounded-xl flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5"
              >
                <View className="flex-1 min-w-0">
                  <View className="flex-row items-center gap-2 flex-wrap">
                    <Text className="text-xs font-bold text-foreground">
                      {`KW/${p.reference && p.reference !== "-" ? p.reference : `${row.nomor}/${idx + 1}`} · ${p.method}`}
                    </Text>
                  </View>
                  <Text className="text-[11px] text-muted-foreground mt-0.5">
                    Tanggal: {p.date}{p.reference && p.reference !== "-" ? ` · Ref: ${p.reference}` : ""}
                  </Text>
                </View>
                <View className="flex-row items-center gap-2 flex-wrap">
                  <Text className="text-sm font-bold text-success mr-1">{rupiah(p.amount)}</Text>
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => setReceiptPreview({ ...p, idx })}
                    className="flex-row items-center gap-1.5 h-7 px-2.5"
                  >
                    <Printer size={12} color={colors.text} />
                    <Text className="text-xs font-medium">Receipt / Kwitansi</Text>
                  </Button>
                  {(p.fileId || effectivePaidFileId) ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onPress={() => openFileUrl(p.fileId || effectivePaidFileId)}
                      className="flex-row items-center gap-1.5 h-7 px-2.5 border-primary/50"
                    >
                      <Paperclip size={12} color={colors.primary} />
                      <Text className="text-xs text-primary font-medium">Lihat Bukti Transfer</Text>
                      <ExternalLink size={10} color={colors.primary} />
                    </Button>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        ) : row.terbayar > 0 ? (
          <View className="p-3 bg-panel border border-border/80 rounded-xl flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 mb-3">
            <View className="flex-1 min-w-0">
              <Text className="text-xs font-bold text-foreground">{`KW/${row.nomor}/1 · Transfer`}</Text>
              <Text className="text-[11px] text-muted-foreground mt-0.5">
                Tanggal: {row.tanggal || "-"} · Bukti pembayaran tercatat
              </Text>
            </View>
            <View className="flex-row items-center gap-2 flex-wrap">
              <Text className="text-sm font-bold text-success mr-1">{rupiah(row.terbayar)}</Text>
              <Button
                variant="outline"
                size="sm"
                onPress={() =>
                  setReceiptPreview({
                    id: "1",
                    amount: Number(row.terbayar) || 0,
                    date: row.tanggal || new Date().toISOString().slice(0, 10),
                    method: "TRANSFER",
                    reference: row.nomor,
                    idx: 0,
                  })
                }
                className="flex-row items-center gap-1.5 h-7 px-2.5"
              >
                <Printer size={12} color={colors.text} />
                <Text className="text-xs font-medium">Receipt / Kwitansi</Text>
              </Button>
              {effectivePaidFileId ? (
                <View className="flex-row items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => openFileUrl(effectivePaidFileId)}
                    className="flex-row items-center gap-1.5 h-7 px-2.5 border-primary/50"
                  >
                    <Paperclip size={12} color={colors.primary} />
                    <Text className="text-xs text-primary font-medium">Lihat Bukti Transfer</Text>
                    <ExternalLink size={10} color={colors.primary} />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={async () => {
                      if (typeof window !== "undefined" && !window.confirm("Hapus lampiran bukti transfer ini?")) return;
                      const toDelete = effectivePaidFileId;
                      await patchRow("invoices", row.id, {
                        paidFileId: null,
                        paymentFileId: null,
                      });
                      if (toDelete) await api("DELETE", `/files/${toDelete}`).catch(() => {});
                      await reload();
                      await onRefresh?.();
                      toast("Bukti transfer berhasil dihapus");
                    }}
                    className="flex-row items-center gap-1 h-7 px-2 border-danger/30 hover:bg-danger/10"
                  >
                    <Trash2 size={12} color={colors.danger} />
                    <Text className="text-xs text-danger font-medium">Hapus</Text>
                  </Button>
                </View>
              ) : null}
            </View>
          </View>
        ) : (
          <Text className="text-muted-foreground text-xs italic mb-3">
            Belum ada pembayaran atau bukti transfer yang tercatat.
          </Text>
        )}

        <View className="pt-2 border-t border-border/60">
          <FileUploader
            label={
              effectivePaidFileId
                ? "Upload / Ganti Bukti Transfer (JPG / PNG / PDF)"
                : "Upload Bukti Pembayaran / Transfer Pelanggan (JPG / PNG / PDF)"
            }
            kind="foto"
            category="foto-struk"
            onFilePicked={async (file) => {
              try {
                const oldFileId = row.paidFileId || (row as any).paymentFileId;
                const uploadedId = await uploadFile(file, "foto", "foto-struk", {
                  refType: "invoice-payment",
                  refId: row.id,
                });
                if (!uploadedId) throw new Error("Gagal mengunggah bukti pembayaran ke server");
                await patchRow("invoices", row.id, {
                  paidFileId: uploadedId,
                  paymentFileId: uploadedId,
                });
                if (oldFileId && Number(oldFileId) !== uploadedId) {
                  await api("DELETE", `/files/${oldFileId}`).catch(() => {});
                }
                await reload();
                await onRefresh?.();
                toast(`Bukti pembayaran "${file.name}" berhasil disimpan!`);
              } catch (e: any) {
                toast(e?.message || "Gagal mengunggah bukti pembayaran", "danger");
              }
            }}
          />
        </View>
      </Panel>

      <Panel
        title={`Retur Penjualan (${salesReturns.length})`}
        subtitle="Pencatatan pengembalian barang dari pelanggan (otomatis memperbarui status SN & mutasi stok retur)"
        right={
          <Button
            size="sm"
            variant="outline"
            onPress={() => {
              const firstItem = (row.items ?? []).find((it: any) => it.productId || it.name);
              if (firstItem) {
                setReturProduct(firstItem.name || "");
                setReturSn(firstItem.serialNumber || firstItem.sn || "");
              }
              setReturOpen(true);
            }}
            className="flex-row items-center gap-1"
          >
            <RotateCcw size={13} color={colors.text} />
            <Text className="text-xs">Catat Retur Penjualan</Text>
          </Button>
        }
      >
        {salesReturns.length === 0 ? (
          <Text className="text-muted-foreground text-sm">Belum ada retur penjualan pada faktur ini.</Text>
        ) : (
          salesReturns.map((rt: Row) => (
            <Line
              key={rt.id}
              left={`${rt.produk} × ${rt.qty || 1}`}
              sub={`${rt.sn && rt.sn !== "-" ? `SN: ${rt.sn} · ` : ""}${rt.tanggal} · ${rt.keterangan}`}
              right={<StatusBadge status={rt.status || "Dilaporkan"} />}
            />
          ))
        )}
      </Panel>

      <Dialog open={!!receiptPreview} onOpenChange={(v) => !v && setReceiptPreview(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Receipt / Bukti Pembayaran Resmi</DialogTitle>
          </DialogHeader>
          {receiptPreview ? (
            <View className="border-border bg-panel/50 gap-2.5 rounded-xl border p-4">
              <View className="border-border/60 flex-row items-center justify-between border-b pb-2.5">
                <View>
                  <Text className="text-base font-bold text-foreground">KWITANSI / OFFICIAL RECEIPT</Text>
                  <Text className="text-muted-foreground text-xs">
                    No: KW/{receiptPreview.reference && receiptPreview.reference !== "-" ? receiptPreview.reference : `${row.nomor}/${receiptPreview.idx + 1}`}
                  </Text>
                </View>
                <StatusBadge status="Lunas" />
              </View>
              <Line left="Telah Terima Dari" right={<Text className="text-sm font-semibold">{row.customer}</Text>} />
              <Line left="Untuk Pembayaran" right={<Text className="text-sm font-medium">Faktur {row.nomor} ({row.jenis})</Text>} />
              <Line left="Tanggal Pembayaran" right={<Text className="text-sm">{receiptPreview.date}</Text>} />
              <Line left="Metode & Referensi" right={<Text className="text-sm">{receiptPreview.method} ({receiptPreview.reference || "-"})</Text>} />
              <View className="bg-primary/10 border-primary/30 mt-1 flex-row items-center justify-between rounded-lg border p-3">
                <Text className="text-xs font-semibold text-primary">JUMLAH DITERIMA</Text>
                <Text className="text-lg font-bold text-primary">{rupiah(receiptPreview.amount)}</Text>
              </View>
            </View>
          ) : null}
          <DialogFooter>
            {receiptPreview?.fileId ? (
              <Button variant="outline" onPress={() => openFileUrl(receiptPreview.fileId)}>
                <Paperclip size={14} color={colors.primary} />
                <Text>Buka Lampiran Transfer</Text>
              </Button>
            ) : null}
            <Button
              onPress={() => {
                if (typeof window !== "undefined" && typeof window.print === "function") {
                  window.print();
                } else {
                  toast("Kwitansi siap dicetak");
                }
              }}
            >
              <Printer size={14} color={colors.background} />
              <Text>Cetak Kwitansi</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={returOpen} onOpenChange={setReturOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Catat Retur Penjualan ({row.nomor})</DialogTitle>
          </DialogHeader>
          <View className="gap-3 py-2">
            <FormField label="Barang yang Diretur" required>
              <SearchableSelect
                value={returProduct}
                onChange={(v) => {
                  setReturProduct(v);
                  const matchedInvItem = (row.items ?? []).find((it: any) => (it.name || it.nama) === v && (it.serialNumber || it.sn));
                  setReturSn(matchedInvItem ? (matchedInvItem.serialNumber || matchedInvItem.sn) : "");
                }}
                options={Array.from(
                  new Set([
                    ...(row.items ?? []).map((it: any) => String(it.name || it.nama || "")).filter(Boolean),
                    ...(data.products ?? []).filter((p: any) => p.type !== "JASA").map((p: any) => String(p.nama || "")).filter(Boolean),
                  ]),
                )}
                placeholder="Pilih barang dari faktur atau master produk..."
              />
            </FormField>
            {(() => {
              const prodObj = (data.products ?? []).find((p: any) => p.nama === returProduct || p.name === returProduct);
              const invSnList = (row.items ?? [])
                .filter((it: any) => (it.name || it.nama) === returProduct && (it.serialNumber || it.sn))
                .map((it: any) => String(it.serialNumber || it.sn));
              const masterSnList = prodObj
                ? (data.serials ?? [])
                    .filter((s: any) => String(s.productId) === String(prodObj.id) || s.produk === prodObj.nama)
                    .map((s: any) => String(s.sn))
                : [];
              const snOpts = Array.from(new Set([...invSnList, ...masterSnList])).filter(Boolean);
              if (!prodObj?.berSN && snOpts.length === 0) return null;
              return (
                <FormField label="Serial Number (SN) Barang Retur">
                  <SearchableSelect
                    value={returSn}
                    onChange={(v) => {
                      setReturSn(v);
                      setReturQty("1");
                    }}
                    options={snOpts}
                    placeholder="Pilih SN unit yang diretur..."
                  />
                </FormField>
              );
            })()}
            <FormField label="Jumlah Retur (Qty)" required>
              <Input value={returQty} onChangeText={setReturQty} keyboardType="numeric" />
            </FormField>
            <FormField label="Alasan Retur Penjualan" required>
              <Input
                value={returNote}
                onChangeText={setReturNote}
                placeholder="Contoh: Unit kamera mati total saat instalasi / tukar unit baru"
              />
            </FormField>
          </View>
          <DialogFooter>
            <Button variant="outline" onPress={() => setReturOpen(false)}>
              <Text>Batal</Text>
            </Button>
            <Button onPress={handleSaveSalesReturn} disabled={isSavingRetur}>
              <Text>{isSavingRetur ? "Menyimpan..." : "Simpan Retur Penjualan"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {row.isProforma ? `Catat Uang Muka Proforma (${row.nomor})` : `Catat Pembayaran Invoice (${row.nomor})`}
            </DialogTitle>
          </DialogHeader>
          <View className="gap-3 py-1">
            <View className="flex-col sm:flex-row gap-3">
              <View className="flex-1">
                <FormField label="Uang diterima / transfer (Rp)" required>
                  <Input
                    value={payAmount}
                    onChangeText={(v) => setPayAmount(formatThousands(v))}
                    keyboardType="numeric"
                  />
                </FormField>
              </View>
              {invPph > 0 && !isNetFormInvoice ? (
                <View className="flex-1">
                  <FormField
                    label={`${row.tipePph || "PPh"} dipotong customer`}
                    hint={
                      pphWithheldSoFar > 0
                        ? `Sudah dicatat ${rupiah(pphWithheldSoFar)} dari ${rupiah(invPph)}`
                        : "Isi 0 bila tidak dipotong"
                    }
                  >
                    <Input
                      value={payPph}
                      onChangeText={(v) => {
                        const cleanPph = Number(String(v).replace(/\D/g, "")) || 0;
                        setPayPph(formatThousands(v));
                        if (sisa > 0 && cleanPph <= sisa) {
                          setPayAmount(formatThousands(Math.max(0, sisa - cleanPph)));
                        }
                      }}
                      keyboardType="numeric"
                    />
                  </FormField>
                </View>
              ) : null}
            </View>
            {invPph > 0 && !isNetFormInvoice ? (
              <View className="flex-row justify-between rounded-lg bg-panel border border-border px-3 py-2">
                <Text className="text-xs text-muted-foreground">Melunasi tagihan sebesar</Text>
                <Text className="text-xs font-bold">
                  {rupiah((Number(String(payAmount).replace(/\D/g, "")) || 0) + (Number(String(payPph).replace(/\D/g, "")) || 0))} dari sisa {rupiah(sisa)}
                </Text>
              </View>
            ) : null}
            <View className="flex-col sm:flex-row gap-3">
              <View className="flex-1">
                <FormField label="Tanggal Pembayaran" required>
                  <DatePicker value={payDate} onChange={setPayDate} placeholder="Pilih tanggal bayar" />
                </FormField>
              </View>
              <View className="flex-1">
                <FormField label="Nomor Referensi / Rekening">
                  <Input value={payRef} onChangeText={setPayRef} placeholder="Contoh: TRF-BCA-992811" />
                </FormField>
              </View>
            </View>
            <FormField label="Metode Pembayaran" required>
              <View className="flex-row flex-wrap gap-1.5">
                {(["TRANSFER", "TUNAI", "QRIS", "LAINNYA"] as const).map((m) => (
                  <Button
                    key={m}
                    size="sm"
                    variant={payMethod === m ? "default" : "outline"}
                    onPress={() => {
                      setPayMethod(m);
                      if (m === "TUNAI") {
                        const cashAcc = kasBankOptions.find((o) => o.code === "1000.01" || /kas/i.test(o.rawName));
                        if (cashAcc) setPayCoaAccount(cashAcc.code);
                      } else {
                        const bankAcc = kasBankOptions.find((o) => o.code === "1000.02" || /bank|mandiri/i.test(o.rawName));
                        if (bankAcc) setPayCoaAccount(bankAcc.code);
                      }
                    }}
                    className="h-8 px-2.5"
                  >
                    <Text className="text-xs">{m}</Text>
                  </Button>
                ))}
              </View>
            </FormField>
            <FormField
              label="Pilih Akun Kas / Bank (CoA) Penerima"
              hint="Rekening kas atau bank penerima dana (Debit Kas/Bank)"
              required
            >
              <SearchableSelect
                value={
                  kasBankOptions.find((o) => o.code === payCoaAccount)?.name ||
                  kasBankOptions[0]?.name ||
                  ""
                }
                options={kasBankOptions.map((o) => o.name)}
                onChange={(val) => {
                  const match = kasBankOptions.find((o) => o.name === val || val.includes(o.code));
                  if (match) {
                    setPayCoaAccount(match.code);
                    const isTunai = match.code === "1000.01" || /kas/i.test(match.rawName);
                    setPayMethod(isTunai ? "TUNAI" : "TRANSFER");
                  }
                }}
                placeholder="Pilih rekening kas / bank penerima..."
              />
            </FormField>
            <View>
              <FileUploader
                label="Upload Bukti Pembayaran / Transfer (Wajib - JPG / PNG / PDF)"
                kind="semua"
                category="foto-struk"
                handleRef={(h) => { payFileHandle.current = h; }}
                onChange={(cnt) => setPayHasFile(cnt > 0)}
                required
              />
              {payHasFile || payFileId ? (
                <Text className="text-[11px] text-success mt-1 font-medium">
                  ✓ Bukti pembayaran siap diunggah saat disimpan
                </Text>
              ) : (
                <Text className="text-[11px] text-danger mt-1">
                  * Bukti pembayaran wajib dipilih sebelum menyimpan
                </Text>
              )}
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onPress={() => setPayOpen(false)}>
              <Text>Batal</Text>
            </Button>
            <Button onPress={handleSavePayment} disabled={isSubmittingPay || (!payHasFile && !payFileId)}>
              <Text>{isSubmittingPay ? "Menyimpan..." : "Simpan Pembayaran"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
