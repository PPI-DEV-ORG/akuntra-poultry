import * as React from "react";
import { View, ScrollView, Pressable } from "react-native";
import { useRouter } from "expo-router";
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Check,
  CheckSquare,
  DownloadCloud,
  Edit2,
  ExternalLink,
  Package,
  Paperclip,
  Plus,
  Printer,
  Trash2,
} from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Panel, Cell, FormField } from "@/components/akuntra/basics";
import { DatePicker, SearchableSelect } from "@/components/akuntra/dialogs";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { FileUploader } from "@/components/akuntra/file-uploader";
import { CreateInvoiceDialog } from "@/modules/invoice/create-invoice-dialog";
import { SerialItemPickerModal } from "@/components/akuntra/serial-item-picker";
import { ItemEditorDialog } from "@/components/akuntra/item-editor-dialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useApp } from "@/store/app-store";
import { api, apiOrigin } from "@/services/api";
import { colors } from "@/tokens";
import { rupiah, tanggal } from "@/lib/format";
import {
  CHART_OF_ACCOUNTS,
  loadCustomCoa,
  loadDeletedCoaCodes,
} from "@/lib/accounting";
import { type Row } from "@/constants/modules";
import { Line } from "@/modules/shared/line";
import { DocumentGeneratorModal } from "@/modules/shared/document-generator-modal";
import { printOrderDocument } from "@/lib/order-print";
import {
  calcItemPph,
  calcQuotationFinancials,
  extraDiscountOf,
  getInitialPphMode,
  getInitialPpnMode,
  itemDiscount,
  itemNet,
  pphModeToTipe,
  pphRateFor,
  ppnModeToTipe,
  recomputeHeaderDiscount,
  sumItemDiscounts,
  sumItemGross,
  type PphMode,
  type PpnMode,
} from "@/modules/quotation/lib";

export function ClientPoExtras({
  row,
  onRefresh,
}: {
  row: Row;
  onRefresh?: () => Promise<void> | void;
}) {
  const router = useRouter();
  const { data, user, companyProfile, addRow, patchRow, reload, toast } = useApp();
  const [soDocGenOpen, setSoDocGenOpen] = React.useState(false);

  const cleanQuoNum = String(row.penawaran || "")
    .split(" - ")[0]
    ?.trim()
    .toLowerCase();
  const linkedQuotation = (data.quotations ?? []).find(
    (q: Row) =>
      (row.quotationId && String(q.id) === String(row.quotationId)) ||
      (cleanQuoNum &&
        cleanQuoNum !== "-" &&
        String(q.nomor || "").toLowerCase() === cleanQuoNum),
  );
  const quoItems: any[] = Array.isArray(linkedQuotation?.items)
    ? linkedQuotation.items
    : [];

  const linkedInvoices = (data.invoices ?? []).filter(
    (inv: Row) =>
      inv.direction !== "in" &&
      !inv.isProforma &&
      ((inv.clientPoId && String(inv.clientPoId) === String(row.id)) ||
        (inv.po &&
          inv.po !== "-" &&
          (String(inv.po).toLowerCase() ===
            String(row.nomor || "").toLowerCase() ||
            String(inv.po).toLowerCase() ===
              String(row.nomorPoClient || "").toLowerCase() ||
            String(inv.po).toLowerCase() ===
              String(row.nomorSo || "").toLowerCase())) ||
        (linkedQuotation &&
          String(inv.quotationId) === String(linkedQuotation.id))),
  );

  const invWithItems = linkedInvoices.find(
    (inv: any) => Array.isArray(inv.items) && inv.items.length > 0,
  );
  const invoiceItems: any[] = invWithItems ? invWithItems.items : [];

  const baseItems: any[] =
    Array.isArray(row.items) && row.items.length > 0
      ? row.items
      : quoItems.length > 0
        ? quoItems
        : invoiceItems.length > 0
          ? invoiceItems
          : [];

  const [itemsOverride, setItemsOverride] = React.useState<{
    rowItems: any;
    items: any[];
  }>({
    rowItems: row.items,
    items: baseItems,
  });

  const currentItems: any[] =
    itemsOverride.rowItems === row.items ? itemsOverride.items : baseItems;

  const updateItems = React.useCallback(
    (next: any[]) => {
      setItemsOverride({ rowItems: row.items, items: next });
    },
    [row.items],
  );

  const getItemName = (it: any) => {
    if (!it) return "Barang / Jasa";
    if (it.item && it.item !== "Barang / Jasa") return it.item;
    if (it.name && it.name !== "Barang / Jasa") return it.name;
    if (it.nama && it.nama !== "Barang / Jasa") return it.nama;
    if (it.customName) return it.customName;
    if (it.productName) return it.productName;
    if (it.productId) {
      const matchP = (data.products ?? []).find(
        (p: Row) => String(p.id) === String(it.productId),
      );
      if (matchP?.nama || matchP?.name) return matchP.nama || matchP.name;
    }
    return it.item || it.name || it.nama || "Barang / Jasa";
  };
  const getItemQty = (it: any) => Number(it.qty) || 1;
  const getItemUnit = (it: any) => it.satuan || it.unit || "Unit";
  const getItemPrice = (it: any) => Number(it.harga ?? it.price ?? 0);
  const getItemSn = (it: any) => {
    if (!it) return "";
    if (it.sn) return String(it.sn);
    if (Array.isArray(it.serialNumbers) && it.serialNumbers.length > 0)
      return it.serialNumbers.join(", ");
    if (typeof it.serialNumbers === "string" && it.serialNumbers)
      return it.serialNumbers;
    const m = String(it.item || it.name || "").match(/\(SN:\s*([^\)]+)\)/i);
    return m?.[1]?.trim() ?? "";
  };

  const itemsTotal = currentItems.reduce(
    (acc, it) => acc + getItemQty(it) * getItemPrice(it),
    0,
  );

  const soPpnMode: PpnMode =
    row.ppnMode === "include" ||
    String(row.tipePpn || "")
      .toLowerCase()
      .includes("include")
      ? "include"
      : row.ppnMode === "exclude" ||
          String(row.tipePpn || "")
            .toLowerCase()
            .includes("exclude")
        ? "exclude"
        : linkedQuotation &&
            Number(row.ppn || 0) === 0 &&
            Number(linkedQuotation.ppn || 0) > 0
          ? getInitialPpnMode(linkedQuotation)
          : Number(row.ppn || 0) > 0
            ? "exclude"
            : "none";

  const rawRowDisc = Number(
    row.discount ||
      row.disc ||
      linkedQuotation?.discount ||
      linkedQuotation?.disc ||
      0,
  );
  const itemDiscTotal = sumItemDiscounts(currentItems);
  const soBaseBeforeTax =
    soPpnMode === "include"
      ? Number(row.total || 0) || Number(row.nilai || 0) + Number(row.ppn || 0)
      : Number(row.nilai || 0);
  const impliedSoDisc =
    soBaseBeforeTax > 0 && itemsTotal - soBaseBeforeTax > 2
      ? Math.round(itemsTotal - soBaseBeforeTax)
      : 0;
  const effectiveDiscount = Math.max(rawRowDisc, itemDiscTotal, impliedSoDisc);
  const extraDisc = extraDiscountOf(effectiveDiscount, currentItems);

  const soFin = calcQuotationFinancials(
    itemsTotal > 0
      ? itemsTotal
      : Number(row.total || row.nilai || 0) + effectiveDiscount,
    effectiveDiscount,
    soPpnMode,
    getInitialPphMode(row.pph ? row : linkedQuotation || row),
    currentItems,
  );
  const netItemsSum = currentItems.reduce((s, it) => s + itemNet(it), 0);
  const dppFactor =
    netItemsSum > 0
      ? soFin.dpp / netItemsSum
      : itemsTotal > 0
        ? soFin.dpp / itemsTotal
        : 1;

  // Dialog state
  const [selectedItemIndices, setSelectedItemIndices] = React.useState<
    number[]
  >([]);
  const [showAllItems, setShowAllItems] = React.useState(false);
  const [showAllDoItems, setShowAllDoItems] = React.useState(false);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [itemDialogOpen, setItemDialogOpen] = React.useState(false);
  const [editingIndex, setEditingIndex] = React.useState<number | null>(null);
  const [itemName, setItemName] = React.useState("");
  const [itemQty, setItemQty] = React.useState("1");
  const [itemSatuan, setItemSatuan] = React.useState("Unit");
  const [itemHarga, setItemHarga] = React.useState("0");
  const [itemSn, setItemSn] = React.useState("");
  const [itemPphMode, setItemPphMode] = React.useState<PphMode>("none");
  const [saving, setSaving] = React.useState(false);

  // Buat Delivery Order (DO) / Surat Jalan dari SO state
  const [createDoOpen, setCreateDoOpen] = React.useState(false);
  const [doTujuan, setDoTujuan] = React.useState(
    row.customer && row.customer !== "-"
      ? String(row.customer)
      : "Lokasi Pelanggan",
  );
  const [doAlasan, setDoAlasan] = React.useState(
    `Pengiriman Barang Sales Order ${row.nomorSo && row.nomorSo !== "-" ? row.nomorSo : row.nomor || ""}`,
  );
  const [doTanggal, setDoTanggal] = React.useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [creatingDo, setCreatingDo] = React.useState(false);

  // Terbitkan Invoice Keluar dari SO state
  const [createInvOpen, setCreateInvOpen] = React.useState(false);

  // Pembayaran Langsung (Nota Kontan) state
  const [directPayOpen, setDirectPayOpen] = React.useState(false);
  const [directCoaAccount, setDirectCoaAccount] = React.useState("1000.01");
  const [directPayFileId, setDirectPayFileId] = React.useState<number | null>(
    null,
  );
  const [directPayNotes, setDirectPayNotes] = React.useState("");
  const [directSettling, setDirectSettling] = React.useState(false);

  const kasBankAccounts = React.useMemo(() => {
    const custom = loadCustomCoa();
    const deleted = new Set(loadDeletedCoaCodes());
    const merged: Record<string, { code: string; name: string }> = {};

    Object.values(CHART_OF_ACCOUNTS).forEach((acc) => {
      if (
        !deleted.has(acc.code) &&
        acc.category === "Aset Lancar" &&
        (acc.code === "1000.01" ||
          acc.code === "1000.02" ||
          acc.parentCode === "1000" ||
          acc.type === "cash/bank")
      ) {
        merged[acc.code] = { code: acc.code, name: acc.name };
      }
    });

    custom.forEach((acc) => {
      if (
        !deleted.has(acc.code) &&
        (acc.parentCode === "1000" ||
          acc.code.startsWith("1000.") ||
          acc.type === "cash/bank")
      ) {
        merged[acc.code] = { code: acc.code, name: acc.name };
      }
    });

    const list = Object.values(merged);
    if (list.length === 0) {
      return [
        { code: "1000.01", name: "Kas Kecil [1000.01]" },
        { code: "1000.02", name: "Bank Mandiri PT GMP [1000.02]" },
      ];
    }
    return list.map((a) => ({
      code: a.code,
      name: `${a.name} [${a.code}]`,
    }));
  }, []);

  const isLunas = row.paymentStatus === "LUNAS" || row.status === "Lunas";
  const isLunasSebagian =
    !isLunas &&
    (row.paymentStatus === "LUNAS_SEBAGIAN" || row.status === "Lunas sebagian");

  const handleDirectSettlement = async () => {
    if (!directCoaAccount) {
      toast("Pilih akun kas / bank penerima", "danger");
      return;
    }
    if (!directPayFileId) {
      toast("Wajib unggah bukti nota pembayaran / transfer", "danger");
      return;
    }
    setDirectSettling(true);
    try {
      await api("POST", `/client-po/${row.id}/direct-settlement`, {
        coaAccount: directCoaAccount,
        fileId: directPayFileId,
        notes: directPayNotes.trim() || undefined,
      });
      setDirectPayOpen(false);
      await reload();
      await onRefresh?.();
      toast(
        "Transaksi pembayaran langsung berhasil! SO lunas & Surat Jalan dibuat untuk tim Gudang.",
        "success",
      );
    } catch (err: any) {
      toast(err?.message || "Gagal memproses transaksi langsung", "danger");
    } finally {
      setDirectSettling(false);
    }
  };

  const saveItems = async (
    newItems: any[],
    updateAmount = true,
    keepDiscount?: number,
  ) => {
    const prevItems = currentItems;
    updateItems(newItems);
    setSaving(true);
    try {
      const patchPayload: Record<string, any> = { items: newItems };
      if (updateAmount) {
        const nextDisc =
          keepDiscount !== undefined
            ? keepDiscount
            : recomputeHeaderDiscount(effectiveDiscount, prevItems, newItems);
        const gross = sumItemGross(newItems);
        if (gross > 0) {
          const fin = calcQuotationFinancials(
            gross,
            nextDisc,
            soPpnMode,
            getInitialPphMode({ ...row, items: newItems }),
            newItems,
          );
          const firstPphItem = newItems.find(
            (it) => it?.pphMode && it.pphMode !== "none",
          );
          const nextPphMode = firstPphItem?.pphMode || row.pphMode || "none";
          const nextTipePph =
            firstPphItem?.tipePph || row.tipePph || pphModeToTipe(nextPphMode);

          patchPayload.nilai = fin.dpp;
          patchPayload.amount = fin.dpp;
          patchPayload.discount = fin.discNum;
          patchPayload.ppn = fin.ppn;
          patchPayload.ppnMode = soPpnMode;
          patchPayload.tipePpn = ppnModeToTipe(soPpnMode);
          patchPayload.pph = fin.pph;
          patchPayload.pphMode = nextPphMode;
          patchPayload.tipePph = nextTipePph;
          patchPayload.total = fin.totalAfterDisc;
        }
      }
      await patchRow("po-client", row.id, patchPayload);
      await reload();
      await onRefresh?.();
      toast("Daftar barang / jasa berhasil diperbarui");
    } catch (err: any) {
      toast(`Gagal menyimpan: ${err?.message || err}`);
    } finally {
      setSaving(false);
    }
  };

  const openAddItem = () => {
    setEditingIndex(null);
    setItemDialogOpen(true);
  };

  const openEditItem = (idx: number) => {
    setEditingIndex(idx);
    setItemDialogOpen(true);
  };

  const handleSaveItem = async () => {
    if (!itemName.trim()) {
      toast("Nama barang / jasa wajib diisi");
      return;
    }
    const qty = parseFloat(itemQty) || 1;
    const harga = parseFloat(String(itemHarga).replace(/\D/g, "")) || 0;
    const isJasa = itemPphMode !== "none" || /^\[JASA\]/i.test(itemName.trim());
    const newItemObj = {
      item: itemName.trim(),
      name: itemName.trim(),
      qty,
      satuan: itemSatuan.trim() || (isJasa ? "paket" : "Unit"),
      unit: itemSatuan.trim() || (isJasa ? "paket" : "Unit"),
      harga,
      price: harga,
      sn: itemSn.trim() || undefined,
      itemType: isJasa ? ("JASA" as const) : ("BARANG" as const),
      isNonInventory: isJasa,
      pphMode: itemPphMode,
      tipePph: pphModeToTipe(itemPphMode),
      pph: calcItemPph({ qty, price: harga, pphMode: itemPphMode }),
    };

    const targetSn = getItemSn(newItemObj);
    if (targetSn) {
      const isDuplicate = currentItems.some((it, i) => {
        if (editingIndex !== null && i === editingIndex) return false;
        const existSn = getItemSn(it);
        return (
          existSn &&
          existSn.trim().toUpperCase() === targetSn.trim().toUpperCase()
        );
      });
      if (isDuplicate) {
        toast(
          `Barang/item dengan SN (${targetSn}) sudah ada di daftar!`,
          "danger",
        );
        return;
      }
    }

    const updated = [...currentItems];
    if (
      editingIndex !== null &&
      editingIndex >= 0 &&
      editingIndex < updated.length
    ) {
      updated[editingIndex] = newItemObj;
    } else {
      updated.push(newItemObj);
    }

    setItemDialogOpen(false);
    await saveItems(updated, true);
  };

  const handleDeleteItem = async (idx: number) => {
    const updated = currentItems.filter((_, i) => i !== idx);
    setSelectedItemIndices((prev) =>
      prev.filter((i) => i !== idx).map((i) => (i > idx ? i - 1 : i)),
    );
    await saveItems(updated, true);
  };

  const handleDeleteSelectedItems = async () => {
    if (selectedItemIndices.length === 0) return;
    const count = selectedItemIndices.length;
    const updated = currentItems.filter(
      (_, i) => !selectedItemIndices.includes(i),
    );
    setSelectedItemIndices([]);
    await saveItems(updated, true);
    toast(`${count} barang berhasil dihapus dari SO`);
  };

  const handleToggleSelectAll = () => {
    if (selectedItemIndices.length === currentItems.length) {
      setSelectedItemIndices([]);
    } else {
      setSelectedItemIndices(currentItems.map((_, i) => i));
    }
  };

  const pullFromQuotation = async () => {
    if (!quoItems.length) {
      toast("Penawaran terkait tidak memiliki item");
      return;
    }
    const qDisc = Number(
      linkedQuotation?.disc ?? linkedQuotation?.discount ?? 0,
    );
    await saveItems(quoItems, true, qDisc);
  };

  const pullFromInvoice = async () => {
    if (!invoiceItems.length) {
      toast("Faktur terkait tidak memiliki item");
      return;
    }
    await saveItems(invoiceItems, true);
  };

  const effectiveOrderTotal =
    soFin.totalAfterDisc ||
    Number(row.total) ||
    Number(row.nilai || 0) + Number(row.ppn || 0);
  const sisa = effectiveOrderTotal - Number(row.totalInvoice || 0);
  const linkedProjects = (data.projects ?? []).filter(
    (p: Row) =>
      (row.projectId && String(p.id) === String(row.projectId)) ||
      (linkedQuotation &&
        String(p.quotationId) === String(linkedQuotation.id)) ||
      (p.catatan && String(p.catatan).includes(`[so:${row.id}]`)),
  );
  const linkedDeliveryNotes = (data["delivery-notes"] ?? []).filter(
    (dn: Row) =>
      (dn.soId && String(dn.soId) === String(row.id)) ||
      (dn.clientPoId && String(dn.clientPoId) === String(row.id)) ||
      (row.id && String(dn.alasan || "").includes(`[so:${row.id}]`)) ||
      (dn.soNumber &&
        ((row.nomorSo && dn.soNumber === row.nomorSo) ||
          (row.nomor && dn.soNumber === row.nomor))),
  );

  const isSoServiceItem = React.useCallback((it: any) => {
    if (!it) return false;
    if (it.itemType === "JASA" || it.kind === "SERVICE" || it.isJasa)
      return true;
    if (it.isNonInventory && !it.productId) return true;
    if (it.pphMode && it.pphMode !== "none" && !it.hasSerial && !it.berSN)
      return true;
    const name = String(getItemName(it) || "").trim();
    if (
      /^(\[jasa\]|jasa\b|instalasi\b|pemasangan\b|delivery\b|ongkir\b|ongkos\s*kirim\b|biaya\s*kirim\b|pengiriman\b|setting\b|konfigurasi\b|maintenance\b|service\b|subkon\b|akomodasi\b|transport\b)/i.test(
        name,
      )
    ) {
      return true;
    }
    const unit = String(getItemUnit(it) || "")
      .trim()
      .toLowerCase();
    if (
      ["jasa", "lot", "pekerjaan", "layanan", "sesi", "kunjungan"].includes(
        unit,
      ) &&
      !it.hasSerial &&
      !it.berSN
    ) {
      return true;
    }
    return false;
  }, []);

  const handleCreateDoFromSo = async () => {
    const targetTujuan =
      doTujuan.trim() ||
      (row.customer && row.customer !== "-"
        ? String(row.customer)
        : "Lokasi Pelanggan");
    setCreatingDo(true);
    try {
      const physicalItems = currentItems.filter((it) => !isSoServiceItem(it));
      const soNum =
        row.nomorSo && row.nomorSo !== "-"
          ? row.nomorSo
          : row.nomor || `SO #${row.id}`;
      const barangSummary =
        physicalItems.length > 0
          ? physicalItems
              .map(
                (it) =>
                  `${getItemName(it)} x ${getItemQty(it)} ${getItemUnit(it)}`,
              )
              .join(", ")
          : `Barang pesanan SO ${soNum}`;
      const baseAlasan = doAlasan.trim() || `Pengiriman Barang SO ${soNum}`;
      const finalAlasan = baseAlasan.includes("[so:")
        ? baseAlasan
        : `${baseAlasan} [so:${row.id}]`;

      const createdDn = await addRow("delivery-notes", {
        tanggal: doTanggal,
        tujuan: targetTujuan,
        alasan: finalAlasan,
        soId: Number(row.id),
        clientPoId: Number(row.id),
        soNumber: soNum,
        projectId: linkedProjects[0]?.id
          ? Number(linkedProjects[0].id)
          : undefined,
        project: linkedProjects[0]?.nama || "-",
        withGoods: true,
        barang: `Menunggu verifikasi barang & SN oleh Gudang (${barangSummary})`,
        reportText: `Menunggu verifikasi barang & SN oleh Gudang (${barangSummary})`,
        status: "Menunggu pengiriman",
      });
      if (createdDn) {
        setCreateDoOpen(false);
        await reload();
        await onRefresh?.();
        toast(
          "Surat Jalan (DO) berstatus Pending berhasil dibuat untuk tim Gudang",
        );
      }
    } catch (e: any) {
      toast(e?.message || "Gagal membuat Delivery Order", "danger");
    } finally {
      setCreatingDo(false);
    }
  };

  const isPoActive = row.nomorPoClient && row.nomorPoClient !== "-";
  const isSoActive = row.nomorSo && row.nomorSo !== "-";
  const hasPoFile = !!(row.fileId || row.file?.id);
  const hasSoFile = !!(row.soFileId || row.soFile?.id);

  return (
    <>
      {isLunas ? (
        <View className="bg-emerald-500/10 border-emerald-500/30 rounded-xl border p-3.5 gap-2">
          <View className="flex-row items-center justify-between flex-wrap gap-2">
            <View className="flex-row items-center gap-2">
              <CheckCircle2 size={18} color={colors.success} />
              <Text className="text-sm font-bold text-foreground">
                {row.settlementType === "LANGSUNG"
                  ? "SO Lunas (Nota Kontan Langsung)"
                  : "SO Lunas (Seluruh Faktur Terbayar)"}
              </Text>
            </View>
            <View className="flex-row items-center gap-1.5">
              <StatusBadge status="Lunas" />
            </View>
          </View>
          <Text className="text-xs text-muted-foreground">
            {row.settlementType === "LANGSUNG" ? (
              <>
                Pembayaran telah diakui lunas pada akun{" "}
                <Text className="font-semibold text-foreground">
                  {row.coaAccount ? `[${row.coaAccount}]` : "Kas / Bank"}
                </Text>
                {row.settledAt
                  ? ` pada tanggal ${tanggal(row.settledAt)}.`
                  : "."}
              </>
            ) : (
              "Seluruh tagihan faktur pada Pesanan Penjualan ini telah dibayar lunas."
            )}
          </Text>
          {row.paymentProofFile ? (
            <View className="mt-1 flex-row items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2.5 flex-row items-center gap-1.5"
                onPress={() => {
                  if (
                    typeof window !== "undefined" &&
                    row.paymentProofFile?.id
                  ) {
                    window.open?.(
                      `${apiOrigin()}/uploads/${row.paymentProofFile.id}`,
                      "_blank",
                    );
                  }
                }}
              >
                <Paperclip size={12} color={colors.text} />
                <Text className="text-[11px] font-medium">
                  Lihat Bukti Nota / Transfer
                </Text>
              </Button>
            </View>
          ) : null}
        </View>
      ) : isLunasSebagian ? (
        <View className="bg-amber-500/10 border-amber-500/30 rounded-xl border p-3.5 gap-2">
          <View className="flex-row items-center justify-between flex-wrap gap-2">
            <View className="flex-row items-center gap-2">
              <AlertTriangle size={18} color={colors.warning} />
              <Text className="text-sm font-bold text-foreground">
                SO Lunas Sebagian (Termin / DP)
              </Text>
            </View>
            <StatusBadge status="Lunas sebagian" />
          </View>
          <Text className="text-xs text-muted-foreground">
            Sebagian tagihan (DP / Termin) telah dibayar sebesar{" "}
            <Text className="font-semibold text-foreground">
              {rupiah(row.terbayar || 0)}
            </Text>{" "}
            dari total{" "}
            <Text className="font-semibold text-foreground">
              {rupiah(effectiveOrderTotal)}
            </Text>
            . Status SO akan otomatis menjadi Lunas saat invoice pelunasan
            dibayar.
          </Text>
        </View>
      ) : null}

      {row.totalInvoice > effectiveOrderTotal && effectiveOrderTotal > 0 ? (
        <View className="bg-warning/15 flex-row items-center gap-2 rounded-xl p-3">
          <AlertTriangle size={16} color={colors.warning} />
          <Text className="text-warning flex-1 text-sm">
            Total invoice melebihi nilai Sales Order / PO sebesar{" "}
            {rupiah(-sisa)}. Ini hanya peringatan, data tetap tersimpan.
          </Text>
        </View>
      ) : null}

      <Panel
        title="Alur Keterkaitan Dokumen: PO Pelanggan ↔ Pesanan Penjualan (SO) Kita"
        subtitle="Sisi Penjualan (Sales) & Pembelian (Procurement): Dokumen PO dan SO saling melengkapi alur pengadaan & penagihan"
        right={
          <View className="flex-row items-center gap-1.5 flex-wrap">
            {!isLunas ? (
              <Button
                size="sm"
                className="h-8 px-3 bg-emerald-600 hover:bg-emerald-700 flex-row items-center gap-1.5"
                onPress={() => setDirectPayOpen(true)}
              >
                <Banknote size={14} color="#fff" />
                <Text className="text-xs font-semibold text-white">
                  Pembayaran Langsung (Nota Kontan)
                </Text>
              </Button>
            ) : null}
            {linkedQuotation ? (
              <Button
                size="sm"
                variant="outline"
                onPress={() =>
                  router.push(`/quotations/${linkedQuotation.id}` as any)
                }
              >
                <ExternalLink size={13} color={colors.text} />
                <Text className="text-xs">
                  Penawaran ({linkedQuotation.nomor})
                </Text>
              </Button>
            ) : undefined}
          </View>
        }
      >
        <View className="gap-2.5">
          <View className="bg-panel/60 border-border/80 rounded-xl border p-3 gap-1.5">
            <View className="flex-row items-center justify-between flex-wrap gap-2">
              <Text className="text-xs font-bold text-foreground">
                1. Purchase Order (PO) — Dokumen Pemesanan
              </Text>
              <View className="flex-row items-center gap-1.5">
                <StatusBadge
                  status={
                    hasPoFile
                      ? "File PO Terlampir"
                      : isPoActive
                        ? "PO Aktif"
                        : "Belum Ada PO"
                  }
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 flex-row items-center gap-1"
                  onPress={() =>
                    printOrderDocument({
                      docType: "PO",
                      docNumber:
                        row.nomorPoClient && row.nomorPoClient !== "-"
                          ? row.nomorPoClient
                          : row.nomor || `PO/${row.id}`,
                      refNumber:
                        row.nomorSo && row.nomorSo !== "-"
                          ? row.nomorSo
                          : undefined,
                      date: row.tanggal,
                      counterpartyLabel:
                        row.customer && row.customer !== "-"
                          ? "Customer"
                          : row.supplier && row.supplier !== "-"
                            ? "Supplier"
                            : "Pihak Terkait",
                      counterpartyName:
                        row.customer && row.customer !== "-"
                          ? row.customer
                          : row.supplier && row.supplier !== "-"
                            ? row.supplier
                            : "-",
                      items: currentItems,
                      totalAmount: Number(row.nilai) || 0,
                      notes: row.catatan,
                    })
                  }
                >
                  <Printer size={12} color={colors.text} />
                  <Text className="text-[11px]">Buat / Cetak PDF PO</Text>
                </Button>
              </View>
            </View>
            <Text className="text-xs text-muted-foreground">
              Nomor PO:{" "}
              <Text className="font-semibold text-foreground">
                {row.nomorPoClient || row.nomor || "-"}
              </Text>{" "}
              · Pihak:{" "}
              <Text className="font-semibold text-foreground">
                {row.customer && row.customer !== "-"
                  ? row.customer
                  : row.supplier && row.supplier !== "-"
                    ? row.supplier
                    : "-"}
              </Text>
            </Text>
            <Text className="text-[11px] text-muted-foreground">
              Dokumen resmi pemesanan barang/jasa. Anda dapat membuat/mencetak
              PDF PO atau mengunggah file PO di panel File & Bukti Pendukung.
            </Text>
          </View>

          <View className="bg-panel/60 border-border/80 rounded-xl border p-3 gap-1.5">
            <View className="flex-row items-center justify-between flex-wrap gap-2">
              <Text className="text-xs font-bold text-foreground">
                2. Sales Order (SO) — Dokumen Konfirmasi Pesanan
              </Text>
              <View className="flex-row flex-wrap items-center gap-1.5">
                <StatusBadge
                  status={
                    hasSoFile
                      ? "File SO Terlampir"
                      : isSoActive
                        ? "SO Aktif"
                        : "Belum Ada SO"
                  }
                />
                <Button
                  size="sm"
                  className="h-7 px-2.5 flex-row items-center gap-1"
                  onPress={() => setSoDocGenOpen(true)}
                >
                  <Text className="text-[11px] font-semibold text-white">Generate SO</Text>
                </Button>
                <DocumentGeneratorModal
                  open={soDocGenOpen}
                  onOpenChange={setSoDocGenOpen}
                  initialPayload={{
                    docType: "so",
                    docNumber:
                      row.nomorSo && row.nomorSo !== "-"
                        ? String(row.nomorSo)
                        : String(row.nomor || `SO/${row.id}`),
                    dateText: row.tanggal || undefined,
                    city: companyProfile?.city || "Bekasi",
                    refPoNumber:
                      row.nomorPoClient && row.nomorPoClient !== "-"
                        ? String(row.nomorPoClient)
                        : undefined,
                    projectName: row.proyek && row.proyek !== "-" ? String(row.proyek) : undefined,
                    partyLeft: {
                      company:
                        row.customer && row.customer !== "-"
                          ? String(row.customer)
                          : row.supplier && row.supplier !== "-"
                            ? String(row.supplier)
                            : "",
                    },
                    items:
                      currentItems.length > 0
                        ? currentItems.map((it: any) => ({
                            sku: it.sku || "",
                            description: it.item || it.name || it.productName || "Barang / Jasa",
                            serialNumber: Array.isArray(it.serialNumbers)
                              ? it.serialNumbers.join(", ")
                              : it.sn || "",
                            qty: Number(it.qty) || 1,
                            unit: it.satuan || it.unit || "Unit",
                            unitPrice: Number(it.harga ?? it.price) || 0,
                          }))
                        : [{ description: row.proyek || "Pesanan Penjualan", qty: 1, unit: "Paket", unitPrice: Number(row.nilai) || 0 }],
                    ppnRate: 11,
                    noteText: row.catatan && row.catatan !== "-" ? String(row.catatan) : "",
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 flex-row items-center gap-1"
                  onPress={() =>
                    printOrderDocument({
                      docType: "SO",
                      docNumber:
                        row.nomorSo && row.nomorSo !== "-"
                          ? row.nomorSo
                          : row.nomor || `SO/${row.id}`,
                      refNumber:
                        row.nomorPoClient && row.nomorPoClient !== "-"
                          ? row.nomorPoClient
                          : undefined,
                      date: row.tanggal,
                      counterpartyLabel:
                        row.customer && row.customer !== "-"
                          ? "Pelanggan (Pembeli)"
                          : row.supplier && row.supplier !== "-"
                            ? "Supplier"
                            : "Pihak Terkait",
                      counterpartyName:
                        row.customer && row.customer !== "-"
                          ? row.customer
                          : row.supplier && row.supplier !== "-"
                            ? row.supplier
                            : "-",
                      items: currentItems,
                      totalAmount: Number(row.nilai) || 0,
                      notes: row.catatan,
                    })
                  }
                >
                  <Printer size={12} color={colors.text} />
                  <Text className="text-[11px]">Buat / Cetak PDF SO</Text>
                </Button>
              </View>
            </View>
            <Text className="text-xs text-muted-foreground">
              Nomor SO:{" "}
              <Text className="font-semibold text-primary">
                {row.nomorSo || "-"}
              </Text>{" "}
              · Tanggal:{" "}
              <Text className="font-semibold text-foreground">
                {row.tanggal || "-"}
              </Text>
            </Text>
            <Text className="text-[11px] text-muted-foreground">
              Konfirmasi kesanggupan pemenuhan pesanan sekaligus acuan kerja
              Gudang untuk mencetak Delivery Order (Surat Jalan) & Finance untuk
              menerbitkan Invoice.
            </Text>
          </View>
        </View>

        <View className="mt-3 pt-2 border-t border-border/60">
          {soFin.discNum > 0 ? (
            <>
              <Line
                left={
                  soPpnMode === "include"
                    ? "Nilai Sebelum Diskon (Inc. PPN)"
                    : "Nilai Sebelum Diskon"
                }
                right={
                  <Text className="text-sm font-semibold">
                    {rupiah(soFin.totNum)}
                  </Text>
                }
              />
              <Line
                left="DISC (Diskon)"
                sub={
                  itemDiscTotal > 0 && extraDisc > 0
                    ? `Per item ${rupiah(itemDiscTotal)} + tambahan ${rupiah(extraDisc)}`
                    : itemDiscTotal > 0
                      ? "Total diskon per item"
                      : undefined
                }
                right={
                  <Text className="text-sm font-semibold text-danger">
                    - {rupiah(soFin.discNum)}
                  </Text>
                }
              />
            </>
          ) : null}
          {soPpnMode !== "none" ||
          soFin.ppn > 0 ||
          soFin.pph > 0 ||
          soFin.discNum > 0 ? (
            <>
              <Line
                left="DPP (Harga Sebelum PPN)"
                right={
                  <Text className="text-sm font-semibold">
                    {rupiah(soFin.dpp)}
                  </Text>
                }
              />
              <Line
                left={
                  soPpnMode === "include"
                    ? "PPN 11% (Termasuk)"
                    : soPpnMode === "exclude"
                      ? "PPN 11% (Exclude)"
                      : "PPN (Tanpa PPN)"
                }
                right={
                  <Text className="text-sm font-semibold text-primary">
                    {rupiah(soFin.ppn)}
                  </Text>
                }
              />
              <Line
                left={
                  soPpnMode !== "none"
                    ? "Total Nilai Pesanan (termasuk PPN)"
                    : "Total Nilai Pesanan (PO / SO)"
                }
                right={
                  <Text className="text-sm font-bold text-primary">
                    {rupiah(effectiveOrderTotal)}
                  </Text>
                }
              />
              {soFin.pph > 0 ? (
                <>
                  <Line
                    left={`${row.tipePph && row.tipePph !== "Tanpa PPh" ? row.tipePph : "PPh"} dipotong customer saat bayar`}
                    sub="Bukti potong dari customer; tidak mengurangi nilai pesanan"
                    right={
                      <Text className="text-sm font-medium text-muted-foreground">
                        {rupiah(soFin.pph)}
                      </Text>
                    }
                  />
                  <Line
                    left="Estimasi transfer dari customer"
                    right={
                      <Text className="text-sm font-bold">
                        {rupiah(soFin.netReceived)}
                      </Text>
                    }
                  />
                </>
              ) : null}
            </>
          ) : (
            <Line
              left="Total Nilai Pesanan (PO / SO)"
              right={
                <Text className="text-sm font-semibold">
                  {rupiah(effectiveOrderTotal)}
                </Text>
              }
            />
          )}
          <Line
            left="Total Faktur / Faktur Terbit"
            right={
              <Text className="text-sm font-medium">
                {rupiah(row.totalInvoice)}
              </Text>
            }
          />
          <Line
            left="Sisa Belum Ditagih"
            right={
              <Text className="text-sm font-medium text-primary">
                {rupiah(Math.max(0, sisa))}
              </Text>
            }
          />
        </View>
      </Panel>

      <Panel
        title={`Daftar Barang & Jasa (${currentItems.length})`}
        subtitle="Rincian pesanan yang tertera pada dokumen PO & Pesanan Penjualan (SO)"
        right={
          <View className="flex-row items-center gap-1.5 flex-wrap">
            {selectedItemIndices.length > 0 ? (
              <Button
                size="sm"
                className="h-7 px-2.5 flex-row items-center gap-1 bg-danger hover:bg-danger/90"
                onPress={handleDeleteSelectedItems}
              >
                <Trash2 size={12} color="#fff" />
                <Text className="text-[11px] text-white font-semibold">
                  Hapus ({selectedItemIndices.length})
                </Text>
              </Button>
            ) : null}
            {currentItems.length > 0 ? (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 flex-row items-center gap-1"
                onPress={handleToggleSelectAll}
              >
                <CheckSquare size={12} color={colors.text} />
                <Text className="text-[11px]">
                  {selectedItemIndices.length === currentItems.length
                    ? "Batal Semua"
                    : "Pilih Semua"}
                </Text>
              </Button>
            ) : null}
            {quoItems.length > 0 ? (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 flex-row items-center gap-1"
                onPress={pullFromQuotation}
              >
                <DownloadCloud size={12} color={colors.text} />
                <Text className="text-[11px]">Tarik dari Penawaran</Text>
              </Button>
            ) : null}
            {invoiceItems.length > 0 ? (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 flex-row items-center gap-1"
                onPress={pullFromInvoice}
              >
                <DownloadCloud size={12} color={colors.text} />
                <Text className="text-[11px]">Tarik dari Faktur</Text>
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2 flex-row items-center gap-1"
              onPress={openAddItem}
            >
              <Plus size={12} color={colors.text} />
              <Text className="text-[11px]">Ketik Manual</Text>
            </Button>
            <Button
              size="sm"
              className="h-7 px-2 flex-row items-center gap-1"
              onPress={() => setPickerOpen(true)}
            >
              <Package size={12} color="#fff" />
              <Text className="text-[11px] text-white">
                Pilih dari Stok / Jasa
              </Text>
            </Button>
          </View>
        }
      >
        {currentItems.length === 0 ? (
          <View className="py-6 items-center justify-center gap-2">
            <Package size={30} color={colors.muted} />
            <Text className="text-muted-foreground text-xs text-center max-w-sm">
              Belum ada rincian barang/jasa. Anda dapat memilih barang dari stok
              & SN, mengetik manual, atau menarik dari Penawaran/Invoice
              terkait.
            </Text>
            <View className="flex-row items-center gap-2 mt-2">
              <Button
                size="sm"
                variant="outline"
                className="h-8 px-3 flex-row items-center gap-1.5"
                onPress={openAddItem}
              >
                <Plus size={13} color={colors.text} />
                <Text className="text-xs">Ketik Manual</Text>
              </Button>
              <Button
                size="sm"
                className="h-8 px-3 flex-row items-center gap-1.5"
                onPress={() => setPickerOpen(true)}
              >
                <Package size={13} color="#fff" />
                <Text className="text-xs text-white">
                  Pilih dari Stok / Jasa
                </Text>
              </Button>
            </View>
          </View>
        ) : (
          <View className="gap-2">
            {(showAllItems ? currentItems : currentItems.slice(0, 10)).map(
              (it, idx) => {
                const name = getItemName(it);
                const qty = getItemQty(it);
                const unit = getItemUnit(it);
                const price = getItemPrice(it);
                const lineDisc = itemDiscount(it);
                const sub = qty * price - lineDisc;
                const sn = getItemSn(it);
                const isSelected = selectedItemIndices.includes(idx);
                const itemPphVal =
                  it.pphMode && it.pphMode !== "none"
                    ? Math.round(
                        itemNet(it) *
                          dppFactor *
                          pphRateFor(it.pphMode as PphMode),
                      )
                    : 0;

                return (
                  <View
                    key={idx}
                    className={`flex-row items-center justify-between p-2.5 rounded-lg border gap-2 ${
                      isSelected
                        ? "border-primary bg-primary/10"
                        : "border-border/70 bg-card/50"
                    }`}
                  >
                    <Pressable
                      onPress={() => {
                        setSelectedItemIndices((prev) =>
                          prev.includes(idx)
                            ? prev.filter((i) => i !== idx)
                            : [...prev, idx],
                        );
                      }}
                      hitSlop={8}
                      className="p-1 mr-0.5"
                    >
                      <View
                        className={`w-4 h-4 rounded border items-center justify-center ${
                          isSelected
                            ? "bg-primary border-primary"
                            : "border-border/80 bg-background"
                        }`}
                      >
                        {isSelected && <Check size={11} color="#ffffff" />}
                      </View>
                    </Pressable>
                    <View className="flex-1 min-w-0">
                      <View className="flex-row items-center gap-1.5 flex-wrap">
                        <Text className="text-xs font-semibold text-foreground">
                          {name}
                        </Text>
                        <View className="bg-primary/10 px-1.5 py-0.5 rounded">
                          <Text className="text-[10px] font-bold text-primary">
                            {qty} {unit}
                          </Text>
                        </View>
                      </View>
                      {sn ? (
                        <Text className="text-[11px] text-muted-foreground mt-0.5">
                          SN: {sn}
                        </Text>
                      ) : null}
                      <Text className="text-[11px] text-muted-foreground mt-0.5">
                        {price > 0
                          ? `${rupiah(price)} / ${unit}`
                          : "Harga belum ditentukan"}
                      </Text>
                      {lineDisc > 0 ? (
                        <Text className="text-[10px] text-danger font-medium mt-0.5">
                          Diskon item
                          {Number(it.diskonPct) > 0
                            ? ` (${it.diskonPct}%)`
                            : ""}
                          : -{rupiah(lineDisc)}
                        </Text>
                      ) : null}
                      {itemPphVal > 0 ? (
                        <Text className="text-[10px] text-danger font-medium mt-0.5">
                          Potongan {it.tipePph || it.pphMode} (-
                          {rupiah(itemPphVal)})
                        </Text>
                      ) : null}
                    </View>

                    <View className="shrink-0 items-end gap-1">
                      <Text className="text-xs font-bold text-foreground">
                        {sub > 0 ? rupiah(sub) : "-"}
                      </Text>
                      <View className="flex-row items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 w-6 p-0 items-center justify-center"
                          onPress={() => openEditItem(idx)}
                        >
                          <Edit2 size={12} color={colors.text} />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 w-6 p-0 items-center justify-center"
                          onPress={() => handleDeleteItem(idx)}
                        >
                          <Trash2 size={12} color={colors.danger} />
                        </Button>
                      </View>
                    </View>
                  </View>
                );
              },
            )}

            {currentItems.length > 10 && (
              <Button
                size="sm"
                variant="ghost"
                className="h-8 border border-border/60 rounded-lg flex-row items-center justify-center gap-1.5"
                onPress={() => setShowAllItems((v) => !v)}
              >
                <Text className="text-xs font-semibold text-primary">
                  {showAllItems
                    ? "Sembunyikan"
                    : `Lihat Semua (${currentItems.length} item)`}
                </Text>
              </Button>
            )}

            <View className="mt-2 pt-2 border-t border-border/60 gap-1.5">
              <View className="flex-row justify-between items-center">
                <Text className="text-xs text-muted-foreground">
                  {soPpnMode === "include"
                    ? "Nilai Sebelum Diskon (Inc. PPN)"
                    : "Nilai Sebelum Diskon"}
                </Text>
                <Text className="text-xs font-semibold text-foreground">
                  {rupiah(soFin.totNum)}
                </Text>
              </View>
              {soFin.discNum > 0 && (
                <View className="flex-row justify-between items-center">
                  <View>
                    <Text className="text-xs text-danger font-medium">
                      DISC (Diskon SO)
                    </Text>
                    {itemDiscTotal > 0 && extraDisc > 0 ? (
                      <Text className="text-[10px] text-muted-foreground">
                        Per item {rupiah(itemDiscTotal)} + tambahan{" "}
                        {rupiah(extraDisc)}
                      </Text>
                    ) : null}
                  </View>
                  <Text className="text-xs font-semibold text-danger">
                    -{rupiah(soFin.discNum)}
                  </Text>
                </View>
              )}
              <View className="flex-row justify-between items-center">
                <Text className="text-xs text-muted-foreground">
                  DPP (Harga Sebelum PPN)
                </Text>
                <Text className="text-xs font-semibold text-foreground">
                  {rupiah(soFin.dpp)}
                </Text>
              </View>
              {soFin.ppn > 0 && (
                <View className="flex-row justify-between items-center">
                  <Text className="text-xs text-primary font-medium">
                    {soPpnMode === "include"
                      ? "PPN 11% (Termasuk)"
                      : "PPN 11% (Exclude)"}
                  </Text>
                  <Text className="text-xs font-semibold text-primary">
                    {soPpnMode === "include"
                      ? rupiah(soFin.ppn)
                      : `+${rupiah(soFin.ppn)}`}
                  </Text>
                </View>
              )}
              <View className="flex-row justify-between items-center pt-1 border-t border-border/40">
                <Text className="text-xs font-bold text-foreground">
                  {soPpnMode !== "none"
                    ? "Total Nilai SO (termasuk PPN)"
                    : "Total Nilai SO"}
                </Text>
                <Text className="text-xs font-bold text-primary">
                  {rupiah(soFin.totalAfterDisc)}
                </Text>
              </View>
              {soFin.pph > 0 && (
                <>
                  <View className="flex-row justify-between items-center">
                    <Text className="text-xs text-muted-foreground font-medium">
                      {row.tipePph && row.tipePph !== "Tanpa PPh"
                        ? row.tipePph
                        : "PPh"}{" "}
                      dipotong customer saat bayar
                    </Text>
                    <Text className="text-xs font-semibold text-muted-foreground">
                      {rupiah(soFin.pph)}
                    </Text>
                  </View>
                  <View className="flex-row justify-between items-center">
                    <Text className="text-xs font-bold text-foreground">
                      Estimasi transfer dari customer
                    </Text>
                    <Text className="text-xs font-bold text-foreground">
                      {rupiah(soFin.netReceived)}
                    </Text>
                  </View>
                </>
              )}
            </View>
          </View>
        )}
      </Panel>

      <Panel
        title={`Delivery Order (DO) / Surat Jalan Pengiriman Barang (${linkedDeliveryNotes.length})`}
        subtitle="Buat DO dari barang yang dipilih di SO, cetak PDF DO, kirim barang (stok otomatis berkurang saat Dikirim), dan upload DO yang sudah di-TTD kedua pihak (Gambar / PDF)"
        right={
          <View className="flex-row items-center gap-1.5 flex-wrap">
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2 flex-row items-center gap-1"
              onPress={() =>
                printOrderDocument({
                  docType: "DO",
                  docNumber:
                    linkedDeliveryNotes[0]?.nomor ||
                    `DO/${row.nomorSo || row.nomor || row.id}`,
                  refNumber:
                    row.nomorSo && row.nomorSo !== "-"
                      ? row.nomorSo
                      : row.nomor,
                  date: row.tanggal,
                  counterpartyLabel: "Penerima (Pelanggan)",
                  counterpartyName:
                    row.customer && row.customer !== "-" ? row.customer : "-",
                  items: currentItems.filter((it) => !isSoServiceItem(it)),
                  notes: row.catatan,
                })
              }
            >
              <Printer size={12} color={colors.text} />
              <Text className="text-[11px]">Buat / Cetak PDF DO</Text>
            </Button>
            <Button
              size="sm"
              className="h-7 px-2.5 flex-row items-center gap-1"
              onPress={handleCreateDoFromSo}
              disabled={creatingDo}
            >
              <Plus size={12} color="#fff" />
              <Text className="text-[11px] text-white">
                {creatingDo ? "Membuat DO..." : "Buat Surat Jalan (DO)"}
              </Text>
            </Button>
          </View>
        }
      >
        {linkedDeliveryNotes.length === 0 ? (
          <Text className="text-muted-foreground text-sm py-1">
            Belum ada Delivery Order (Surat Jalan) untuk SO ini. Klik &quot;Buat
            Surat Jalan (DO)&quot; untuk menarik daftar barang SO di atas ke
            pengiriman Gudang.
          </Text>
        ) : (
          linkedDeliveryNotes.map((dn: Row) => (
            <Line
              key={dn.id}
              left={`${dn.nomor} · ${dn.tujuan || row.customer}`}
              sub={`Tanggal ${dn.tanggal} · Barang: ${dn.barang || "-"}${dn.scanFileId ? " · DO TTD Terlampir" : ""}`}
              right={
                <View className="flex-row items-center gap-2">
                  <Cell fmt="status" value={dn.status} />
                  {dn.status !== "Dibatalkan" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="border-primary/50"
                      onPress={() =>
                        router.push(
                          `/delivery-notes/new?id=${dn.id}&soId=${row.id}` as any,
                        )
                      }
                    >
                      <Text className="text-xs text-primary font-semibold">
                        Edit & Scan SN
                      </Text>
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() =>
                      router.push(`/delivery-notes/${dn.id}` as any)
                    }
                  >
                    <Text className="text-xs">Buka & Kirim DO</Text>
                  </Button>
                </View>
              }
            />
          ))
        )}
      </Panel>

      {user?.role !== "sales" ? (
        <Panel
          title={`Faktur Penjualan / Invoice Keluar Terkait (${linkedInvoices.length})`}
          subtitle="Alur Penagihan SO: Bisa Langsung Lunas (Walk-in / Nota Tunai-Transfer), Pembayaran Tempo (Notif Finance saat Jatuh Tempo), atau DP → Pelunasan"
          right={
            <View className="flex-row items-center gap-1.5 flex-wrap">
              {linkedInvoices.some((i: Row) => i.jenis === "DP") && sisa > 0 ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 flex-row items-center gap-1"
                  onPress={() => setCreateInvOpen(true)}
                >
                  <Plus size={12} color={colors.primary} />
                  <Text className="text-[11px] text-primary font-semibold">
                    Buat Inv Pelunasan
                  </Text>
                </Button>
              ) : null}
              <Button
                size="sm"
                className="h-7 px-2.5 flex-row items-center gap-1"
                onPress={() => setCreateInvOpen(true)}
              >
                <Plus size={12} color="#fff" />
                <Text className="text-[11px] text-white">
                  Terbitkan Faktur Keluar
                </Text>
              </Button>
            </View>
          }
        >
          {linkedInvoices.length === 0 ? (
            <Text className="text-muted-foreground text-sm py-1">
              Belum ada faktur untuk Pesanan Penjualan / PO ini.
            </Text>
          ) : (
            linkedInvoices.map((inv: Row) => (
              <Line
                key={inv.id}
                left={`${inv.nomor} (${inv.jenis})`}
                sub={`Total ${rupiah(inv.total)} · Terbayar ${rupiah(inv.terbayar)}`}
                right={
                  <View className="flex-row items-center gap-2">
                    <Cell fmt="status" value={inv.status} />
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => router.push(`/invoices/${inv.id}` as any)}
                    >
                      <Text className="text-xs">Buka</Text>
                    </Button>
                  </View>
                }
              />
            ))
          )}
        </Panel>
      ) : null}

      {linkedProjects.length > 0 ? (
        <Panel title={`Project Terkait (${linkedProjects.length})`}>
          {linkedProjects.map((proj: Row) => (
            <Line
              key={proj.id}
              left={proj.nama}
              sub={`PIC: ${proj.pm || "-"} · Progres ${proj.progres ?? 0}%`}
              right={
                <View className="flex-row items-center gap-2">
                  <Cell fmt="status" value={proj.status} />
                  <Button
                    size="sm"
                    variant="outline"
                    onPress={() => router.push(`/projects/${proj.id}` as any)}
                  >
                    <Text className="text-xs">Buka Proyek</Text>
                  </Button>
                </View>
              }
            />
          ))}
        </Panel>
      ) : null}

      <ItemEditorDialog
        open={itemDialogOpen}
        onOpenChange={setItemDialogOpen}
        item={editingIndex !== null ? currentItems[editingIndex] : null}
        itemIndex={editingIndex}
        existingItems={currentItems}
        isBuyPrice={false}
        onSave={async (savedItem, idx) => {
          const updated = [...currentItems];
          if (
            idx !== undefined &&
            idx !== null &&
            idx >= 0 &&
            idx < updated.length
          ) {
            updated[idx] = savedItem;
          } else {
            updated.push(savedItem);
          }
          await saveItems(updated, true);
        }}
      />

      <SerialItemPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        currentQuotationId={row.quotationId ?? undefined}
        existingItems={currentItems}
        onAddItems={async (newItems) => {
          setPickerOpen(false);
          const existingSnSet = new Set<string>();
          currentItems.forEach((it) => {
            const sn = getItemSn(it);
            if (sn) existingSnSet.add(sn.trim().toUpperCase());
          });
          const valid: any[] = [];
          const duplicates: string[] = [];
          newItems.forEach((it) => {
            const sn = getItemSn(it);
            if (sn && existingSnSet.has(sn.trim().toUpperCase())) {
              duplicates.push(sn);
            } else {
              if (sn) existingSnSet.add(sn.trim().toUpperCase());
              valid.push(it);
            }
          });
          if (duplicates.length > 0) {
            toast(
              `Barang/item dengan SN (${duplicates.join(", ")}) sudah ada di daftar`,
              "danger",
            );
          }
          if (valid.length > 0) {
            const updated = [...currentItems, ...valid];
            await saveItems(updated, true);
          }
        }}
      />

      {/* Dialog Buat Surat Jalan / Delivery Order (DO) dari SO */}
      <Dialog open={createDoOpen} onOpenChange={setCreateDoOpen}>
        <DialogContent className="max-w-md w-[92vw] sm:w-full">
          <DialogHeader>
            <DialogTitle>
              Buat Delivery Order (DO) / Surat Jalan dari SO
            </DialogTitle>
          </DialogHeader>
          <View className="gap-3 py-2">
            <FormField label="Tujuan Pengiriman (Pelanggan / Alamat)" required>
              <Input
                value={doTujuan}
                onChangeText={setDoTujuan}
                placeholder="Nama pelanggan / alamat pengiriman"
              />
            </FormField>
            <FormField label="Keperluan / Referensi SO" required>
              <Input value={doAlasan} onChangeText={setDoAlasan} />
            </FormField>
            <FormField label="Tanggal Pengiriman" required>
              <DatePicker value={doTanggal} onChange={setDoTanggal} />
            </FormField>
            <View className="bg-panel/60 border border-border/80 rounded-xl p-3 gap-1.5">
              <Text className="text-xs font-bold text-foreground">
                Barang yang Akan Dibawa ({currentItems.length} item dari SO):
              </Text>
              {currentItems.length === 0 ? (
                <Text className="text-xs text-muted-foreground">
                  Belum ada rincian item di SO (tetap bisa dibuat DO pengiriman
                  umum).
                </Text>
              ) : (
                <>
                  <ScrollView
                    nestedScrollEnabled
                    style={{ maxHeight: 200 }}
                    showsVerticalScrollIndicator={true}
                  >
                    <View className="gap-1">
                      {(showAllDoItems
                        ? currentItems
                        : currentItems.slice(0, 10)
                      ).map((it, i) => (
                        <Text key={i} className="text-xs text-muted-foreground">
                          • {getItemName(it)} × {getItemQty(it)}{" "}
                          {getItemUnit(it)}
                          {getItemSn(it) ? ` (SN: ${getItemSn(it)})` : ""}
                        </Text>
                      ))}
                    </View>
                  </ScrollView>
                  {currentItems.length > 10 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 border border-border/60 rounded-md mt-1 self-start px-2.5"
                      onPress={() => setShowAllDoItems((v) => !v)}
                    >
                      <Text className="text-[11px] font-semibold text-primary">
                        {showAllDoItems
                          ? "Sembunyikan"
                          : `Lihat semua (${currentItems.length} item)`}
                      </Text>
                    </Button>
                  )}
                </>
              )}
              <Text className="text-[11px] text-primary mt-1">
                Saat Surat Jalan di-approve lalu statusnya diubah menjadi
                &quot;Dikirim&quot;, stok gudang akan otomatis berkurang.
              </Text>
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onPress={() => setCreateDoOpen(false)}>
              <Text>Batal</Text>
            </Button>
            <Button
              variant="outline"
              className="border-primary/50"
              onPress={() => {
                setCreateDoOpen(false);
                router.push(`/delivery-notes/new?soId=${row.id}` as any);
              }}
            >
              <Text className="text-primary font-semibold">
                Buka Form Penuh & Scan SN
              </Text>
            </Button>
            <Button onPress={handleCreateDoFromSo} disabled={creatingDo}>
              <Text className="text-white">
                {creatingDo ? "Membuat DO..." : "Simpan & Buat DO"}
              </Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Terbitkan Invoice Keluar Lengkap dari SO */}
      <CreateInvoiceDialog
        open={createInvOpen}
        onOpenChange={setCreateInvOpen}
        initialPo={row}
        onSuccess={async () => {
          await reload();
          await onRefresh?.();
        }}
      />

      {/* Dialog Selesaikan Pembayaran Langsung / Nota Kontan */}
      <Dialog open={directPayOpen} onOpenChange={setDirectPayOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex-row items-center gap-2">
              <Banknote size={18} color={colors.success} />
              <Text className="text-base font-bold text-foreground">
                Pembayaran Langsung (Nota Kontan)
              </Text>
            </DialogTitle>
          </DialogHeader>

          <View className="gap-3 py-1">
            <View className="bg-muted/40 p-3 rounded-xl border border-border/70 gap-1.5">
              <View className="flex-row justify-between items-center">
                <Text className="text-xs text-muted-foreground">Nomor SO</Text>
                <Text className="text-xs font-bold text-foreground">
                  {row.nomorSo && row.nomorSo !== "-"
                    ? row.nomorSo
                    : row.nomor || `SO #${row.id}`}
                </Text>
              </View>
              <View className="flex-row justify-between items-center">
                <Text className="text-xs text-muted-foreground">Pelanggan</Text>
                <Text className="text-xs font-semibold text-foreground">
                  {row.customer && row.customer !== "-"
                    ? row.customer
                    : "Pelanggan Umum"}
                </Text>
              </View>
              <View className="flex-row justify-between items-center pt-1 border-t border-border/50">
                <Text className="text-xs font-bold text-foreground">
                  Total Pembayaran
                </Text>
                <Text className="text-sm font-bold text-primary">
                  {rupiah(row.nilai || itemsTotal)}
                </Text>
              </View>
              <View className="flex-row justify-between items-center">
                <Text className="text-[11px] text-muted-foreground">
                  Barang Keluar dari Stok
                </Text>
                <Text className="text-[11px] font-semibold text-foreground">
                  {currentItems.length} item (
                  {currentItems.reduce((acc, it) => acc + getItemQty(it), 0)}{" "}
                  unit)
                </Text>
              </View>
            </View>

            <FormField
              label="Pilih Akun Kas / Bank (CoA)"
              required
              hint="Rekening penerimaan uang (Debit Kas/Bank)"
            >
              <SearchableSelect
                value={
                  kasBankAccounts.find((a) => a.code === directCoaAccount)
                    ?.name || `Kas Kecil [1000.01]`
                }
                options={kasBankAccounts.map((a) => a.name)}
                onChange={(val) => {
                  const match = kasBankAccounts.find((a) => a.name === val);
                  if (match) setDirectCoaAccount(match.code);
                }}
                placeholder="Pilih akun Kas atau Bank..."
              />
            </FormField>

            <FormField
              label="Unggah Nota Pembayaran / Bukti Kas / Transfer"
              required
              hint="Wajib dilampirkan sebagai bukti sah pembayaran langsung (Foto atau PDF)"
            >
              <FileUploader
                label="Unggah Bukti Nota / Transfer"
                kind="semua"
                accept="image/*,application/pdf,.pdf,.jpg,.jpeg,.png,.webp"
                allowedExtensions={["jpg", "jpeg", "png", "webp", "pdf"]}
                category="nota-so"
                hint="Mendukung foto nota/struk/transfer atau dokumen PDF"
                autoFlush={true}
                onUploaded={(id) => setDirectPayFileId(id)}
              />
            </FormField>

            <FormField label="Catatan Tambahan (Opsional)">
              <Input
                value={directPayNotes}
                onChangeText={setDirectPayNotes}
                placeholder="Contoh: Dibayar tunai di kasir / transfer via Mandiri"
              />
            </FormField>

            <View className="bg-primary/5 p-2.5 rounded-lg border border-primary/20 flex-row items-center gap-2">
              <CheckCircle2 size={16} color={colors.primary} />
              <Text className="text-[11px] text-foreground flex-1">
                SO otomatis ditandai Lunas & sistem otomatis membuat Surat Jalan
                (status Pending) dengan daftar item SO agar staf Gudang dapat
                memilih unit fisik SN dan memproses pengiriman.
              </Text>
            </View>
          </View>

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onPress={() => setDirectPayOpen(false)}
              disabled={directSettling}
            >
              <Text>Batal</Text>
            </Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 flex-row items-center gap-1.5"
              onPress={handleDirectSettlement}
              disabled={directSettling || !directPayFileId || !directCoaAccount}
            >
              <CheckCircle2 size={14} color="#fff" />
              <Text className="text-white font-semibold">
                {directSettling ? "Menyimpan..." : "Simpan & Buat Surat Jalan"}
              </Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
