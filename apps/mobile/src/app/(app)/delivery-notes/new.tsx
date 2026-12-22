import * as React from "react";
import { View, Pressable, Platform } from "react-native";
import { NativeTextInput as TextInput } from "@/components/ui/native-text-input";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Check, Info, Trash2, Package, ScanLine, Plus, CheckCircle2, AlertCircle } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/text";
import { PageHeader, Panel, FormField } from "@/components/akuntra/basics";
import { DatePicker, SearchableSelect } from "@/components/akuntra/dialogs";
import { PoClientSelect, InvoiceSelect, ProjectSelect } from "@/components/akuntra/document-select";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { SerialItemPickerModal } from "@/components/akuntra/serial-item-picker";
import { FileUploader, type FileUploaderHandle } from "@/components/akuntra/file-uploader";
import { useApp } from "@/store/app-store";
import { isPackageEnabled } from "@/lib/entitlements";
import { api } from "@/services/api";
import { findSerialOnServer } from "@/lib/use-product-serials";
import { colors } from "@/tokens";
import type { QuotationItem } from "@/modules/quotation/types";
import { Row } from "@/constants/modules";
import { adaptRow } from "@/services/adapters";
import { DeliverySignersForm, initialSigners, signersPayload, validateSigners, type SignersValue } from "@/modules/delivery-note/delivery-signers-form";

function playScanBeep(ok: boolean) {
  if (Platform.OS !== "web") return;
  try {
    const AC = (globalThis as any).AudioContext || (globalThis as any).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 880 : 220;
    g.gain.value = 0.05;
    o.connect(g);
    g.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.12);
  } catch {}
}

function isServiceItem(it: any): boolean {
  if (!it) return false;
  if (it.itemType === "JASA" || it.kind === "SERVICE" || it.isJasa) return true;
  if (it.product?.type === "JASA" || it.product?.jenisItem === "Jasa") return true;
  if (it.isNonInventory && !it.productId) return true;
  if (it.pphMode && it.pphMode !== "none" && !it.hasSerial && !it.berSN) return true;
  const name = String(it.note || it.customName || it.item || it.name || it.nama || it.product?.name || "").trim();
  if (
    /^(\[jasa\]|jasa\b|instalasi\b|pemasangan\b|delivery\b|ongkir\b|ongkos\s*kirim\b|biaya\s*kirim\b|pengiriman\b|setting\b|konfigurasi\b|maintenance\b|service\b|subkon\b|akomodasi\b|transport\b)/i.test(
      name,
    )
  ) {
    return true;
  }
  const unit = String(it.customUnit || it.satuan || it.unit || it.product?.unit || "").trim().toLowerCase();
  if (["jasa", "lot", "pekerjaan", "layanan", "sesi", "kunjungan"].includes(unit) && !it.hasSerial && !it.berSN) {
    return true;
  }
  return false;
}

function isUnverifiedAutoSoItems(dn: any): boolean {
  if (!dn) return false;
  const st = String(dn.status || "").toUpperCase();
  const isPending = st === "PENDING" || st === "MENUNGGU PENGIRIMAN";
  if (!isPending) return false;
  const hasLinkedDoc = Boolean(dn.clientPoId || dn.soId || dn.soNumber || dn.invoiceId);
  if (!hasLinkedDoc) return false;
  const rpt = String(dn.reportText || dn.barang || "");
  if (/menunggu verifikasi barang/i.test(rpt)) return true;
  const rawItems = Array.isArray(dn.items) ? dn.items : [];
  if (rawItems.length === 0) return false;
  const anySerialFilled = rawItems.some((it: any) => {
    const rawSns = it.serialNumbers || it.serials;
    return Array.isArray(rawSns) ? rawSns.length > 0 : Boolean(rawSns && String(rawSns).trim());
  });
  return !anySerialFilled;
}

export default function NewDeliveryNoteScreen() {
  const router = useRouter();
  const searchParams = useLocalSearchParams<{ id?: string; editId?: string; soId?: string; clientPoId?: string; invoiceId?: string; projectId?: string }>();
  const editId = searchParams?.editId ? String(searchParams.editId) : searchParams?.id ? String(searchParams.id) : null;
  const initialSoId = searchParams?.soId ? String(searchParams.soId) : searchParams?.clientPoId ? String(searchParams.clientPoId) : null;
  const initialInvoiceId = searchParams?.invoiceId ? String(searchParams.invoiceId) : null;
  const initialProjectId = searchParams?.projectId ? String(searchParams.projectId) : null;

  const { data, user, addRow, patchRow, toast, refreshModule, pushHistory, reload } = useApp();
  const fileHandle = React.useRef<FileUploaderHandle | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const deliveryNotes = data["delivery-notes"];
  const poClientList = data["po-client"];
  const invoicesList = data.invoices;

  const initialExistingDn = React.useMemo(() => {
    if (!editId) return null;
    return (deliveryNotes ?? []).find(
      (dn: Row) => String(dn.id) === editId || String(dn.nomor) === editId
    ) ?? null;
  }, [editId, deliveryNotes]);

  const initialMatchInvoice = React.useMemo(() => {
    const targetInvId = initialInvoiceId || (initialExistingDn ? String(initialExistingDn.invoiceId || "") : "");
    if (!targetInvId) return null;
    return (invoicesList ?? []).find((inv: Row) => String(inv.id) === targetInvId) ?? null;
  }, [initialInvoiceId, initialExistingDn, invoicesList]);

  const initialMatchSo = React.useMemo(() => {
    const tagSoNum = "";
    const targetSoId =
      initialSoId ||
      (initialExistingDn ? String(initialExistingDn.clientPoId || "") : "") ||
      (initialMatchInvoice ? String(initialMatchInvoice.clientPoId || "") : "");
    const targetSoNum = initialExistingDn ? String(initialExistingDn.soNumber || tagSoNum || "") : "";
    if (!targetSoId && !targetSoNum) return null;
    return (
      (poClientList ?? []).find(
        (so: Row) =>
          (targetSoId && String(so.id) === targetSoId) ||
          (targetSoNum &&
            (String(so.nomorSo || "").toLowerCase() === targetSoNum.toLowerCase() ||
              String(so.nomor || "").toLowerCase() === targetSoNum.toLowerCase()))
      ) ?? null
    );
  }, [initialSoId, initialExistingDn, initialMatchInvoice, poClientList]);

  const [tanggalSj, setTanggalSj] = React.useState(() => initialExistingDn?.tanggal || new Date().toISOString().slice(0, 10));
  const [tujuanState, setTujuan] = React.useState<string | null>(null);
  const tujuan =
    tujuanState ??
    (initialExistingDn?.tujuan ||
      initialMatchSo?.customer ||
      initialMatchInvoice?.customer ||
      "");
  const [alasanState, setAlasan] = React.useState<string | null>(null);
  const alasan =
    alasanState ??
    (initialExistingDn?.alasan ||
      (initialMatchSo
        ? `Pengiriman Barang SO ${initialMatchSo.nomorSo || initialMatchSo.nomor || initialMatchSo.id}`
        : initialMatchInvoice
        ? `Pengiriman Barang Invoice ${initialMatchInvoice.nomor || initialMatchInvoice.id}`
        : ""));
  const [selectedProject, setSelectedProject] = React.useState(() =>
    initialExistingDn?.project && initialExistingDn.project !== "-"
      ? initialExistingDn.project
      : initialProjectId || "-"
  );
  const [selectedSoId, setSelectedSoId] = React.useState<string | number | null>(() => initialMatchSo?.id ?? initialExistingDn?.soId ?? initialExistingDn?.clientPoId ?? null);
  const [selectedInvoiceId, setSelectedInvoiceId] = React.useState<string | number | null>(() => initialMatchInvoice?.id ?? initialExistingDn?.invoiceId ?? null);

  // Penanda tangan: gudang, pengirim, penerima (null = ikut data surat jalan yang diedit)
  const [signersState, setSigners] = React.useState<SignersValue | null>(null);
  const signers = signersState ?? initialSigners(initialExistingDn, user ? { id: user.id, name: user.name } : null);

  const [hasGoodsState, setHasGoods] = React.useState<boolean | null>(null);
  const hasGoods =
    hasGoodsState ??
    Boolean(
      initialExistingDn?.withGoods ||
        (Array.isArray(initialExistingDn?.items) && initialExistingDn.items.filter((it: any) => !isServiceItem(it)).length > 0) ||
        (Array.isArray(initialMatchSo?.items) && initialMatchSo.items.filter((it: any) => !isServiceItem(it)).length > 0) ||
        (Array.isArray(initialMatchInvoice?.items) && initialMatchInvoice.items.filter((it: any) => !isServiceItem(it)).length > 0)
    );
  const [items, setItems] = React.useState<QuotationItem[]>(() => {
    // Jika Surat Jalan masih berstatus Menunggu Pengiriman dari SO dan belum diverifikasi/diisi Gudang, biarkan kosong
    if (isUnverifiedAutoSoItems(initialExistingDn)) {
      return [];
    }
    // Jika edit Surat Jalan yang SUDAH memiliki scan/pilihan unit fisik, muat unit fisik yang sudah ter-scan
    if (Array.isArray(initialExistingDn?.items) && initialExistingDn.items.length > 0) {
      const physicalExisting = initialExistingDn.items.filter((it: any) => !isServiceItem(it));
      if (physicalExisting.length > 0) {
        return physicalExisting.map((it: any, idx: number) => {
          const itemName = String(it.note || it.name || it.item || it.product?.name || "Barang");
          const u = String(it.unit || it.satuan || it.product?.unit || "unit");
          const p = Number(it.price || it.harga || 0);
          const rawSns = it.serialNumbers || it.serials;
          const sns = Array.isArray(rawSns)
            ? rawSns.map(String).map((s: string) => s.trim()).filter(Boolean)
            : rawSns
            ? String(rawSns).split(",").map((s: string) => s.trim()).filter(Boolean)
            : [];
          return {
            id: it.id ? String(it.id) : `dn-item-${idx}`,
            item: itemName,
            name: itemName,
            satuan: u,
            unit: u,
            qty: Number(it.qty) || 1,
            harga: p,
            price: p,
            productId: it.productId ? Number(it.productId) : it.product?.id ? Number(it.product.id) : undefined,
            warehouseId: it.warehouseId ? Number(it.warehouseId) : it.warehouse?.id ? Number(it.warehouse.id) : undefined,
            warehouseName: it.warehouseName || it.warehouse?.name || undefined,
            serialNumbers: sns,
          };
        });
      }
    }
    return [];
  });

  const [loadedDnStatus, setLoadedDnStatus] = React.useState<string | null>(null);
  const effectiveDnStatus = loadedDnStatus || initialExistingDn?.status || "Menunggu pengiriman";
  const isStockLocked = Boolean(editId && (effectiveDnStatus === "Dikirim" || effectiveDnStatus === "Diterima"));
  const isCancelled = Boolean(editId && effectiveDnStatus === "Dibatalkan");

  React.useEffect(() => {
    if (!editId) return;
    api<any>("GET", `/delivery-notes/${editId}`)
      .then((raw) => {
        if (!raw) return;
        const adapted = adaptRow("delivery-notes", raw);
        if (adapted.status) setLoadedDnStatus(String(adapted.status));
        if (adapted.tanggal) setTanggalSj(adapted.tanggal);
        if (adapted.tujuan && adapted.tujuan !== "-") setTujuan(adapted.tujuan);
        if (adapted.alasan && adapted.alasan !== "-") setAlasan(adapted.alasan);
        if (adapted.project && adapted.project !== "-") setSelectedProject(adapted.project);
        if (adapted.withGoods !== undefined) setHasGoods(Boolean(adapted.withGoods));
        if (isUnverifiedAutoSoItems({ ...raw, ...adapted })) {
          setItems([]);
        } else if (Array.isArray(adapted.items) && adapted.items.length > 0) {
          const mapped = adapted.items
            .filter((it: any) => !isServiceItem(it))
            .map((it: any, idx: number) => {
              const itemName = String(it.note || it.name || it.item || it.product?.name || "Barang");
              const u = String(it.unit || it.satuan || it.product?.unit || "unit");
              const p = Number(it.price || it.harga || 0);
              const rawSns = it.serialNumbers || it.serials;
              const sns = Array.isArray(rawSns)
                ? rawSns.map(String).map((s: string) => s.trim()).filter(Boolean)
                : rawSns
                ? String(rawSns).split(",").map((s: string) => s.trim()).filter(Boolean)
                : [];
              return {
                id: it.id ? String(it.id) : `dn-item-${idx}`,
                item: itemName,
                name: itemName,
                satuan: u,
                unit: u,
                qty: Number(it.qty) || 1,
                harga: p,
                price: p,
                productId: it.productId ? Number(it.productId) : it.product?.id ? Number(it.product.id) : undefined,
                warehouseId: it.warehouseId ? Number(it.warehouseId) : it.warehouse?.id ? Number(it.warehouse.id) : undefined,
                warehouseName: it.warehouseName || it.warehouse?.name || undefined,
                serialNumbers: sns,
              };
            });
          if (mapped.length > 0) {
            setItems(mapped);
          }
        }
      })
      .catch(() => {});
  }, [editId]);
  const [checklistRequirementsState, setChecklistRequirements] = React.useState<
    | {
        productId?: number;
        warehouseId?: number;
        warehouseName?: string;
        name: string;
        sku?: string;
        targetQty: number;
        unit: string;
      }[]
    | null
  >(null);
  const checklistRequirements = React.useMemo(() => {
    if (checklistRequirementsState !== null) return checklistRequirementsState;
    const rawItems =
      Array.isArray(initialMatchSo?.items) && initialMatchSo.items.length > 0
        ? initialMatchSo.items
        : Array.isArray(initialMatchInvoice?.items) && initialMatchInvoice.items.length > 0
        ? initialMatchInvoice.items
        : Array.isArray(initialExistingDn?.items) && initialExistingDn.items.length > 0
        ? initialExistingDn.items
        : [];
    const sourceItems = rawItems.filter((it: any) => !isServiceItem(it));
    if (sourceItems.length > 0) {
      return sourceItems.map((it: any) => ({
        productId: it.productId ? Number(it.productId) : it.product?.id ? Number(it.product.id) : undefined,
        warehouseId: it.warehouseId ? Number(it.warehouseId) : it.warehouse?.id ? Number(it.warehouse.id) : undefined,
        warehouseName: it.warehouseName || it.warehouse?.name || undefined,
        name: it.customName || it.item || it.name || it.nama || it.product?.name || "Barang",
        sku: it.sku || it.product?.sku,
        targetQty: Number(it.qty || 1),
        unit: it.customUnit || it.satuan || it.unit || it.product?.unit || "unit",
      }));
    }
    return [];
  }, [checklistRequirementsState, initialMatchSo, initialMatchInvoice, initialExistingDn]);
  const [pickerFilterProductId, setPickerFilterProductId] = React.useState<number | undefined>(undefined);
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [showAllItems, setShowAllItems] = React.useState(false);
  const didFetchInitRef = React.useRef(false);

  React.useEffect(() => {
    if (didFetchInitRef.current) return;
    didFetchInitRef.current = true;
    void refreshModule("po-client");
    if (!data.projects || data.projects.length === 0) {
      void refreshModule("projects");
    }
    if (!data.serials || data.serials.length === 0) {
      void refreshModule("serials");
    }
    if (!data.products || data.products.length === 0) {
      void refreshModule("products");
    }
    if (!data.warehouses || data.warehouses.length === 0) {
      void refreshModule("warehouses");
    }
    if (!data.stockSummary || data.stockSummary.length === 0) {
      void refreshModule("stock");
    }
  }, [data.products, data.projects, data.serials, data.warehouses, data.stockSummary, refreshModule]);

  const poClient = data["po-client"];

  const soList = React.useMemo(() => {
    const list = poClient ?? [];
    return list.filter((so: Row) => !so.isSupplierPo);
  }, [poClient]);

  const selectedSo = React.useMemo(() => {
    if (!selectedSoId) return null;
    return soList.find((so: Row) => String(so.id) === String(selectedSoId)) ?? null;
  }, [soList, selectedSoId]);

  const selectedInvoice = React.useMemo(() => {
    if (!selectedInvoiceId) return null;
    return (data.invoices ?? []).find((inv: Row) => String(inv.id) === String(selectedInvoiceId)) ?? null;
  }, [data.invoices, selectedInvoiceId]);

  const editedDnKey = initialExistingDn ? String(initialExistingDn.id) : editId;

  /** SO yang sudah dipakai surat jalan aktif tidak perlu muncul lagi di pilihan. */
  const linkedSoIds = React.useMemo(() => {
    const ids = new Set<string>();
    for (const dn of deliveryNotes ?? []) {
      const isCurrent = editedDnKey && (String(dn.id) === editedDnKey || String(dn.nomor) === editedDnKey);
      if (isCurrent) continue;
      if (String(dn.status || "").toLowerCase().includes("batal")) continue;

      const directId = dn.soId ?? dn.clientPoId;
      if (directId) ids.add(String(directId));

      const number = String(dn.soNumber || dn.soDisplay || "").trim().toUpperCase();
      if (!number || number === "-") continue;
      const match = soList.find((so: Row) => {
        const candidate = String(so.nomorSo || so.nomor || "").trim().toUpperCase();
        return candidate === number;
      });
      if (match) ids.add(String(match.id));
    }
    return ids;
  }, [deliveryNotes, editedDnKey, soList]);

  /** Invoice yang sudah dipakai surat jalan aktif tidak perlu muncul lagi di pilihan. */
  const linkedInvoiceIds = React.useMemo(() => {
    const ids = new Set<string>();
    const invoiceList = data.invoices ?? [];
    for (const dn of deliveryNotes ?? []) {
      const isCurrent = editedDnKey && (String(dn.id) === editedDnKey || String(dn.nomor) === editedDnKey);
      if (isCurrent) continue;
      if (String(dn.status || "").toLowerCase().includes("batal")) continue;

      if (dn.invoiceId) ids.add(String(dn.invoiceId));

      const number = String(dn.invoiceNumber || dn.invoiceDisplay || "").trim().toUpperCase();
      if (!number || number === "-") continue;
      const match = invoiceList.find(
        (inv: Row) => String(inv.nomor || "").trim().toUpperCase() === number,
      );
      if (match) ids.add(String(match.id));
    }
    return ids;
  }, [data.invoices, deliveryNotes, editedDnKey]);

  function handleSelectInvoice(match: Row | null) {
    if (!match) {
      setSelectedInvoiceId(null);
      return;
    }
    setSelectedInvoiceId(match.id);
    if (!tujuan.trim() && match.customer && match.customer !== "-") {
      setTujuan(match.customer);
    }
    const invNum = match.nomor || `INV #${match.id}`;
    if (!alasan.trim() || alasan.startsWith("Pengiriman barang untuk") || alasan.startsWith("Pengiriman Barang")) {
      setAlasan(`Pengiriman barang untuk Invoice ${invNum}`);
    }
    if (match.projectId || match.project) {
      const projMatch = (data.projects ?? []).find(
        (p: Row) => (match.projectId && String(p.id) === String(match.projectId)) || p.nama === match.project
      );
      if (projMatch) {
        setSelectedProject(projMatch.nama || projMatch.name || "-");
      }
    }
    const physicalMatchItems = (Array.isArray(match.items) ? match.items : []).filter((it: any) => !isServiceItem(it));
    if (physicalMatchItems.length > 0) {
      setHasGoods(true);
      const checklist = physicalMatchItems.map((it: any) => ({
        productId: it.productId ? Number(it.productId) : undefined,
        warehouseId: it.warehouseId ? Number(it.warehouseId) : undefined,
        warehouseName: it.warehouseName || undefined,
        name: it.item || it.name || "Barang",
        sku: it.sku,
        targetQty: Number(it.qty || 1),
        unit: it.satuan || it.unit || "unit",
      }));
      setChecklistRequirements(checklist);
      toast(`Target kebutuhan (${checklist.length} barang) dari Invoice dimuat`);
      setTimeout(() => scanInputRef.current?.focus(), 150);
    } else {
      setChecklistRequirements([]);
    }
  }

  // Scanner barcode cepat
  const [scanInput, setScanInput] = React.useState("");
  const [scanFeedback, setScanFeedback] = React.useState<{
    type: "success" | "warning" | "error";
    message: string;
  } | null>(null);
  const scanInputRef = React.useRef<React.ComponentRef<typeof TextInput>>(null);

  const deliverySnSummary = React.useMemo(() => {
    let totalUnits = 0;
    const snCounts = new Map<string, { sn: string; count: number }>();
    for (const it of items) {
      totalUnits += Number(it.qty) || 1;
      const sns: string[] = [];
      if (Array.isArray(it.serialNumbers) && it.serialNumbers.length > 0) {
        for (const s of it.serialNumbers) {
          const clean = String(s || "").trim();
          if (clean) sns.push(clean);
        }
      } else {
        const match = String(it.item || "").match(/\(SN:\s*([^)]+)\)/i);
        if (match?.[1]) {
          for (const part of match[1].split(",")) {
            const clean = part.trim();
            if (clean) sns.push(clean);
          }
        }
      }
      for (const sn of sns) {
        const key = sn.toLowerCase();
        const prev = snCounts.get(key);
        if (prev) prev.count += 1;
        else snCounts.set(key, { sn, count: 1 });
      }
    }
    const duplicateSns = Array.from(snCounts.values()).filter((e) => e.count > 1);
    return {
      totalUnits,
      scannedSnCount: snCounts.size,
      duplicateSns,
    };
  }, [items]);

  const activeProject = React.useMemo(() => {
    if (!selectedProject || selectedProject === "-") return null;
    return (data.projects ?? []).find((p) => {
      const name = String(p.nama ?? p.name ?? "").trim();
      const cust = p.customer && p.customer !== "-" && !name.includes(p.customer) ? ` (${p.customer})` : "";
      const opt = `${name}${cust}`;
      return p.nama === selectedProject || opt === selectedProject || String(p.id) === selectedProject;
    });
  }, [data.projects, selectedProject]);

  const contextInvoiceIds = React.useMemo(() => {
    const set = new Set<string>();
    const projId = activeProject?.id ? String(activeProject.id) : null;
    const projName = activeProject?.nama ? String(activeProject.nama).toLowerCase() : null;
    const quoId = activeProject?.quotationId ? String(activeProject.quotationId) : (selectedSo?.quotationId ? String(selectedSo.quotationId) : null);
    const soId = selectedSo?.id ? String(selectedSo.id) : null;

    for (const inv of (data.invoices ?? [])) {
      const matchProj = (projId && String(inv.projectId) === projId) || (projName && String(inv.project || "").toLowerCase() === projName);
      const matchQuo = quoId && String(inv.quotationId) === quoId;
      const matchSo = soId && (String(inv.clientPoId) === soId || String(inv.soId) === soId);

      if (matchProj || matchQuo || matchSo) {
        set.add(String(inv.id));
        if (inv.nomor) set.add(String(inv.nomor).toLowerCase());
        if (inv.number) set.add(String(inv.number).toLowerCase());
      }
    }
    return Array.from(set);
  }, [activeProject, selectedSo, data.invoices]);

  function handleSelectSo(match: Row | null) {
    if (!match) {
      setSelectedSoId(null);
      return;
    }
    setSelectedSoId(match.id);
    if (!tujuan.trim() && match.customer && match.customer !== "-") {
      setTujuan(match.customer);
    }
    const soNum = (match.nomorSo && match.nomorSo !== "-") ? match.nomorSo : (match.nomor || `SO #${match.id}`);
    if (!alasan.trim() || alasan.startsWith("Pengiriman barang untuk Sales Order") || alasan.startsWith("Pengiriman Barang SO")) {
      setAlasan(`Pengiriman barang untuk Sales Order ${soNum}`);
    }
    if (match.projectId || match.project) {
      const projMatch = (data.projects ?? []).find(
        (p: Row) => (match.projectId && String(p.id) === String(match.projectId)) || p.nama === match.project
      );
      if (projMatch) {
        setSelectedProject(projMatch.nama || projMatch.name || "-");
      }
    }
    const physicalMatchItems = (Array.isArray(match.items) ? match.items : []).filter((it: any) => !isServiceItem(it));
    if (physicalMatchItems.length > 0) {
      setHasGoods(true);
      const checklist = physicalMatchItems.map((it: any) => ({
        productId: it.productId ? Number(it.productId) : undefined,
        warehouseId: it.warehouseId ? Number(it.warehouseId) : undefined,
        warehouseName: it.warehouseName || undefined,
        name: it.item || it.name || "Barang",
        sku: it.sku,
        targetQty: Number(it.qty || 1),
        unit: it.satuan || it.unit || "unit",
      }));
      setChecklistRequirements(checklist);
      toast(`Target kebutuhan (${checklist.length} barang) dari Sales Order dimuat`);
      setTimeout(() => scanInputRef.current?.focus(), 150);
    } else {
      setChecklistRequirements([]);
    }
  }

  function handleSelectProject(projMatch: Row | null) {
    if (!projMatch) {
      setSelectedProject("-");
      return;
    }
    const name = String(projMatch.nama ?? projMatch.name ?? "").trim();
    setSelectedProject(name || "-");
    if (!tujuan.trim() && projMatch.customer && projMatch.customer !== "-") {
      setTujuan(projMatch.customer);
    }
    if (!alasan.trim() || alasan.startsWith("Pengiriman material untuk project")) {
      setAlasan(`Pengiriman material untuk project ${name}`);
    }
    api<any>("GET", `/projects/${projMatch.id}/requirements`)
      .then((res) => {
        const list = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
        if (list.length > 0) {
          setHasGoods(true);
          const checklist = list.map((r: any) => ({
            productId: r.product?.id ? Number(r.product.id) : r.productId ? Number(r.productId) : undefined,
            name: r.product?.name || r.name || "Barang",
            sku: r.product?.sku || r.sku,
            targetQty: Number(r.neededQty ?? r.qty ?? 1),
            unit: r.product?.unit || r.unit || "unit",
          }));
          setChecklistRequirements(checklist);
          toast(`Target kebutuhan (${checklist.length} item) dari Project dimuat`);
          setTimeout(() => scanInputRef.current?.focus(), 150);
        }
      })
      .catch(() => {});
  }

  // Dibuka dari tab Barang project: pilih project otomatis dan muat kebutuhan barangnya.
  const autoSelectedProjectRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!initialProjectId || editId) return;
    if (autoSelectedProjectRef.current === initialProjectId) return;
    const project = (data.projects ?? []).find(
      (p: Row) => String(p.id) === initialProjectId
    );
    if (!project) return;
    // Ditunda agar pemilihan project (state + target kebutuhan) tidak memicu render berantai di effect.
    const timer = setTimeout(() => {
      if (autoSelectedProjectRef.current === initialProjectId) return;
      autoSelectedProjectRef.current = initialProjectId;
      handleSelectProject(project);
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialProjectId, editId, data.projects]);

  async function handleQuickScan(rawText: string) {
    const tokens = rawText
      .split(/[\r\n,;\s]+/)
      .map((t) => t.trim().toUpperCase())
      .filter((t) => t.length > 0);

    if (tokens.length === 0) return;

    const existingSnSet = new Set<string>();
    items.forEach((it) => {
      if (Array.isArray(it.serialNumbers)) {
        it.serialNumbers.forEach((s) => existingSnSet.add(String(s).trim().toUpperCase()));
      }
      const match = String(it.item).match(/\(SN:\s*([^\)]+)\)/i);
      if (match?.[1]) existingSnSet.add(match[1].trim().toUpperCase());
    });

    const serialsList: any[] = data.serials ?? [];
    const productsList: any[] = data.products ?? [];

    let addedCount = 0;
    const addedNames: string[] = [];
    const dupSns: string[] = [];
    const notFound: string[] = [];
    const newItems: QuotationItem[] = [];

    for (const token of tokens) {
      // 1. Cek apakah token cocok dengan Serial Number di master serial (fallback server untuk SN di luar 1.000 cache)
      let snMatch = serialsList.find((s) => String(s.sn || "").trim().toUpperCase() === token);
      if (!snMatch) {
        snMatch = (await findSerialOnServer(token)) ?? undefined;
      }
      if (snMatch) {
        const cleanSn = String(snMatch.sn).trim().toUpperCase();
        if (existingSnSet.has(cleanSn)) {
          dupSns.push(cleanSn);
          continue;
        }

        const prod = productsList.find(
          (p) => String(p.id) === String(snMatch.productId) || p.nama === snMatch.produk
        );
        const prodName = prod?.nama || snMatch.produk || "Barang";
        const satuan = prod?.satuan || "unit";

        existingSnSet.add(cleanSn);
        addedCount++;
        addedNames.push(`${prodName} (${cleanSn})`);

        newItems.push({
          id: `gds-${Date.now()}-${snMatch.id}-${Math.random().toString(36).slice(2, 6)}`,
          item: `${prodName} (SN: ${snMatch.sn})`,
          qty: 1,
          satuan,
          harga: Number(prod?.hargaJual || prod?.harga || 0),
          kind: "GOODS",
          productId: prod?.id ? Number(prod.id) : snMatch.productId ? Number(snMatch.productId) : undefined,
          sku: prod?.sku || snMatch.sku || undefined,
          hasSerial: true,
          serialUnitIds: [Number(snMatch.id)],
          serialNumbers: [String(snMatch.sn)],
        });
        continue;
      }

      // 2. Cek apakah token cocok dengan SKU, kode, atau nama produk master
      const prodMatch = productsList.find(
        (p) =>
          String(p.sku || "").trim().toUpperCase() === token ||
          String(p.kode || "").trim().toUpperCase() === token ||
          String(p.nama || "").trim().toUpperCase() === token
      );

      if (prodMatch) {
        if (prodMatch.berSN) {
          // Cari unit SN yang tersedia di gudang yang belum terpilih
          const availSn = serialsList.find(
            (s) =>
              (String(s.productId) === String(prodMatch.id) || s.produk === prodMatch.nama) &&
              !existingSnSet.has(String(s.sn).trim().toUpperCase()) &&
              (s.rawStatus === "DI_GUDANG" || s.rawStatus === "RESERVED" || s.status === "Di gudang" || s.status === "Reserved")
          );

          if (availSn) {
            const cleanSn = String(availSn.sn).trim().toUpperCase();
            existingSnSet.add(cleanSn);
            addedCount++;
            addedNames.push(`${prodMatch.nama} (${cleanSn})`);

            newItems.push({
              id: `gds-${Date.now()}-${availSn.id}-${Math.random().toString(36).slice(2, 6)}`,
              item: `${prodMatch.nama} (SN: ${availSn.sn})`,
              qty: 1,
              satuan: prodMatch.satuan || "unit",
              harga: Number(prodMatch.hargaJual || prodMatch.harga || 0),
              kind: "GOODS",
              productId: Number(prodMatch.id),
              sku: prodMatch.sku || undefined,
              hasSerial: true,
              serialUnitIds: [Number(availSn.id)],
              serialNumbers: [String(availSn.sn)],
            });
            continue;
          } else {
            notFound.push(`${token} (Semua SN Di Gudang sudah terpakai)`);
            continue;
          }
        } else {
          // Non-SN / curah: tambahkan atau increment
          const existingIdx = items.findIndex((it) => Number(it.productId) === Number(prodMatch.id));
          if (existingIdx >= 0) {
            setItems((prev) =>
              prev.map((it, i) => (i === existingIdx ? { ...it, qty: Number(it.qty) + 1 } : it))
            );
            addedCount++;
            addedNames.push(`${prodMatch.nama} (+1)`);
            continue;
          } else {
            addedCount++;
            addedNames.push(`${prodMatch.nama}`);
            newItems.push({
              id: `gds-${Date.now()}-${prodMatch.id}`,
              item: prodMatch.nama,
              qty: 1,
              satuan: prodMatch.satuan || "unit",
              harga: Number(prodMatch.hargaJual || prodMatch.harga || 0),
              kind: "GOODS",
              productId: Number(prodMatch.id),
              sku: prodMatch.sku || undefined,
              hasSerial: false,
            });
            continue;
          }
        }
      }

      notFound.push(token);
    }

    if (newItems.length > 0) {
      setItems((prev) => [...prev, ...newItems]);
      setHasGoods(true);
    }

    if (addedCount > 0) {
      playScanBeep(true);
      let msg = `✓ ${addedCount} unit berhasil discan & terpilih otomatis: ${addedNames.slice(0, 3).join(", ")}${addedNames.length > 3 ? ` (+${addedNames.length - 3} lainnya)` : ""}`;
      if (dupSns.length > 0) msg += ` · (${dupSns.length} sudah di daftar)`;
      setScanFeedback({ type: "success", message: msg });
    } else if (dupSns.length > 0 && notFound.length === 0) {
      playScanBeep(false);
      setScanFeedback({
        type: "warning",
        message: `SN sudah ada di daftar barang: ${dupSns.join(", ")}`,
      });
    } else {
      playScanBeep(false);
      setScanFeedback({
        type: "error",
        message: `Tidak ditemukan di master: ${notFound.join(", ")}`,
      });
    }

    setScanInput("");
    setTimeout(() => {
      scanInputRef.current?.focus();
    }, 50);
  }

  async function submit(targetStatus?: "Menunggu pengiriman" | "Dikirim") {
    if (submitting) return;
    if (!editId && !selectedSo?.id) {
      toast("Sales Order (SO) wajib dipilih terlebih dahulu", "danger");
      return;
    }
    if (!tujuan.trim()) {
      toast("Tujuan wajib diisi", "danger");
      return;
    }
    if (!alasan.trim()) {
      toast("Alasan dinas/keluar kantor wajib diisi", "danger");
      return;
    }
    if (hasGoods && items.length === 0) {
      toast("Tambahkan minimal satu barang yang dibawa", "danger");
      return;
    }
    const signerError = validateSigners(signers);
    if (signerError) {
      toast(signerError, "danger");
      return;
    }
    const signerFields = signersPayload(signers, activeProject);

    setSubmitting(true);
    let fileId: number | undefined;
    try {
      fileId = (await fileHandle.current?.flush()) ?? undefined;
    } catch {
      setSubmitting(false);
      return;
    }

    const itemsSummary = items
      .map((it) => {
        const sns = Array.isArray(it.serialNumbers) && it.serialNumbers.length > 0 ? it.serialNumbers : [];
        const snSuffix = sns.length > 0 ? ` (SN: ${sns.join(", ")})` : "";
        return `${it.item} x ${it.qty}${it.satuan ? ` ${it.satuan}` : ""}${snSuffix}`;
      })
      .join(", ");

    const itemsList = items
      .filter((it) => (it.productId || it.kind === "GOODS") && !isServiceItem(it))
      .map((it) => {
        const sns = Array.isArray(it.serialNumbers) && it.serialNumbers.length > 0 ? it.serialNumbers : [];
        return {
          productId: it.productId ? Number(it.productId) : undefined,
          warehouseId: it.warehouseId ? Number(it.warehouseId) : undefined,
          qty: Number(it.qty) || 1,
          serials: sns.length > 0 ? sns.join(", ") : undefined,
          note: it.item,
        };
      })
      .filter((i) => i.productId && !Number.isNaN(i.productId));

    const soNum = selectedSo
      ? (selectedSo.nomorSo && selectedSo.nomorSo !== "-")
        ? selectedSo.nomorSo
        : (selectedSo.nomor || `SO #${selectedSo.id}`)
      : undefined;
    const invNum = selectedInvoice
      ? (selectedInvoice.nomor || `INV #${selectedInvoice.id}`)
      : undefined;
    // Kaitan SO / invoice dikirim sebagai clientPoId / invoiceId (tidak lagi diselipkan sebagai tag di alasan).
    const finalAlasan =
      alasan.trim() ||
      (selectedSo ? `Pengiriman Barang SO ${soNum}` : selectedInvoice ? `Pengiriman Barang Invoice ${invNum}` : "");

    const currentStatus = effectiveDnStatus;
    const isAlreadySentOrDelivered = currentStatus === "Dikirim" || currentStatus === "Diterima";
    const willShip = targetStatus === "Dikirim";

    if (editId && isCancelled) {
      toast("Surat jalan yang dibatalkan tidak dapat diubah", "danger");
      return;
    }

    if (hasGoods && deliverySnSummary.duplicateSns.length > 0) {
      toast(
        `Terdapat SN duplikat di daftar barang: ${deliverySnSummary.duplicateSns.slice(0, 3).map((d) => d.sn).join(", ")}. Hapus duplikat sebelum menyimpan.`,
        "danger",
      );
      return;
    }

    try {
      if (editId) {
        const nextStatus = isAlreadySentOrDelivered
          ? currentStatus
          : willShip
          ? "Dikirim"
          : (targetStatus === "Menunggu pengiriman" ? "Menunggu pengiriman" : currentStatus);

        const patchPayload: Record<string, any> = {
          tanggal: tanggalSj,
          tujuan,
          alasan: finalAlasan,
          project: activeProject?.nama || (selectedProject !== "-" ? selectedProject : "-"),
          projectId: activeProject?.id ? Number(activeProject.id) : null,
          soId: selectedSo?.id ? Number(selectedSo.id) : null,
          soNumber: soNum,
          clientPoId: selectedSo?.id ? Number(selectedSo.id) : null,
          invoiceId: selectedInvoice?.id ? Number(selectedInvoice.id) : null,
          invoiceNumber: invNum,
          status: nextStatus,
          ...signerFields,
          ...(fileId ? { fileId, scanFileId: Number(fileId) } : {}),
        };

        if (!isAlreadySentOrDelivered) {
          patchPayload.barang = hasGoods && items.length > 0 ? itemsSummary : "-";
          patchPayload.withGoods = hasGoods && items.length > 0;
          patchPayload.reportText = hasGoods && items.length > 0 ? itemsSummary : "";
          patchPayload.items = hasGoods ? itemsList : [];
        }

        const ok = await patchRow("delivery-notes", editId, patchPayload);
        if (!ok) return;

        if (willShip && !isAlreadySentOrDelivered) {
          const allSerials = itemsList
            .flatMap((i) => (i.serials ? i.serials.split(",") : []))
            .map((s) => s.trim())
            .filter(Boolean);
          try {
            await api("POST", `/delivery-notes/${editId}/goods`, {
              items: itemsList,
              serials: allSerials,
            });
          } catch (err: any) {
            toast(err?.message || "Gagal memotong stok gudang saat mengirim surat jalan", "danger");
            return;
          }
          await patchRow("delivery-notes", editId, { status: "Dikirim" }).catch(() => {});
          toast("Surat jalan diperbarui & barang berhasil dikirim (stok berkurang)!");
        } else {
          toast("Surat jalan berhasil diperbarui!");
        }

        await refreshModule("delivery-notes");
        await refreshModule("stock");
        await reload();
        router.replace(`/delivery-notes/${editId}` as any);
        return;
      }

      const row = {
        nomor: `SJ/${new Date().getFullYear()}/${Math.floor(Math.random() * 800) + 100}`,
        tanggal: tanggalSj,
        tujuan,
        alasan: finalAlasan,
        project: activeProject?.nama || (selectedProject !== "-" ? selectedProject : "-"),
        projectId: activeProject?.id ? Number(activeProject.id) : undefined,
        soId: selectedSo?.id ? Number(selectedSo.id) : undefined,
        soNumber: soNum,
        clientPoId: selectedSo?.id ? Number(selectedSo.id) : undefined,
        invoiceId: selectedInvoice?.id ? Number(selectedInvoice.id) : undefined,
        invoiceNumber: invNum,
        pembuat: user?.name || "Karyawan",
        barang: hasGoods && items.length > 0 ? itemsSummary : "-",
        withGoods: hasGoods && items.length > 0,
        reportText: hasGoods && items.length > 0 ? itemsSummary : undefined,
        items: hasGoods && itemsList.length > 0 ? itemsList : undefined,
        status: "Menunggu pengiriman",
        persetujuan: "Menunggu persetujuan",
        ...signerFields,
        fileId,
        scanFileId: fileId ? Number(fileId) : undefined,
      };

      const created = await addRow("delivery-notes", row);
      const newId = (created as any)?.id;
      toast("Surat jalan diajukan (menunggu persetujuan Finance/Bos)");

      if (selectedSo?.id) {
        pushHistory("po-client", String(selectedSo.id), `Surat jalan ${row.nomor} dibuat untuk pengiriman barang`);
      }
      if (selectedInvoice?.id) {
        pushHistory("invoices", String(selectedInvoice.id), `Surat jalan ${row.nomor} dibuat untuk pengiriman barang`);
      }
      if (activeProject?.id) {
        pushHistory("projects", String(activeProject.id), `Surat jalan ${row.nomor} dibuat`);
      }
      await refreshModule("delivery-notes");
      await refreshModule("stock");
      await reload();
      if (newId) {
        router.replace(`/delivery-notes/${newId}` as any);
      } else {
        router.replace("/delivery-notes");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View className="max-w-2xl self-center w-full gap-5">
      <PageHeader
        back
        title={editId ? "Edit Surat Jalan" : "Buat Surat Jalan"}
        subtitle={
          editId
            ? isStockLocked
              ? "Ubah info pengiriman, tujuan, pengirim, penerima, atau lampiran (barang & SN dikunci)"
              : "Ubah detail surat jalan, nomor SN barang, atau lampiran sebelum diberangkatkan"
            : "Untuk setiap aktivitas tugas kerja ke luar kantor"
        }
      />

      {isCancelled ? (
        <View className="bg-danger/10 border-danger/30 flex-row items-center gap-2 rounded-xl border p-3">
          <AlertCircle size={18} color={colors.danger} />
          <Text className="text-danger text-xs flex-1 font-medium">
            Surat jalan ini sudah berstatus Dibatalkan dan tidak dapat diubah lagi.
          </Text>
        </View>
      ) : null}

      <View className="bg-panel/40 border-border flex-row items-center gap-2 rounded-xl border p-3">
        <Info size={18} color={colors.info} />
        <Text className="text-text-secondary text-xs flex-1">
          Surat jalan dibuat setiap kali karyawan keluar untuk urusan pekerjaan (survey, meeting, antar barang, instalasi). Keluar hanya untuk beli makan atau jajan tidak perlu surat jalan.
        </Text>
      </View>

      <Panel title="Detail Tujuan & Alasan Tugas">
        <View className="gap-4">
          <FormField label="Tanggal Surat Jalan" required>
            <DatePicker
              value={tanggalSj}
              onChange={setTanggalSj}
              placeholder="Pilih tanggal"
            />
          </FormField>

          <FormField
            label="Sales Order (SO)"
            required={!editId}
            hint="Wajib pilih SO terlebih dahulu — tujuan, alasan, dan daftar barang akan terisi otomatis"
          >
            <PoClientSelect
              poId={selectedSo?.id}
              value={selectedSo ? (selectedSo.nomorSo || selectedSo.nomor || `SO #${selectedSo.id}`) : undefined}
              onChange={handleSelectSo}
              placeholder="Pilih Sales Order (SO)..."
              allowClear={Boolean(editId)}
              excludeIds={linkedSoIds}
            />
          </FormField>

          <FormField label="Lokasi Tujuan (Bisa lebih dari 1 lokasi)" required>
            <Input
              value={tujuan}
              onChangeText={setTujuan}
              placeholder="Contoh: Gedung Wisma Sudirman Lt. 8 & Ruko Bekasi"
            />
          </FormField>

          <FormField label="Alasan / Keperluan Kerja" required hint="Alasan wajib diisi secara jelas">
            <Textarea
              value={alasan}
              onChangeText={setAlasan}
              placeholder="Contoh: Instalasi reader access control lantai 3 & survey jalur kabel"
            />
          </FormField>

          <FormField label="Terkait Invoice Penjualan (Opsional)" hint="Hanya Invoice yang belum memiliki Surat Jalan yang ditampilkan">
            <InvoiceSelect
              invoiceId={selectedInvoice?.id}
              value={selectedInvoice ? (selectedInvoice.nomor || `INV #${selectedInvoice.id}`) : undefined}
              onChange={handleSelectInvoice}
              placeholder="Pilih Invoice jika ada..."
              allowClear
              excludeIds={linkedInvoiceIds}
            />
          </FormField>

          {isPackageEnabled("projects") ? (
            <FormField label="Terkait Project (Opsional)" hint="Pilih project jika penugasan ini untuk pekerjaan proyek tertentu">
              <ProjectSelect
                projectId={activeProject?.id}
                value={activeProject ? (activeProject.nama || activeProject.name) : (selectedProject !== "-" ? selectedProject : undefined)}
                onChange={handleSelectProject}
                placeholder="Pilih project jika ada..."
                allowClear
              />
            </FormField>
          ) : null}
        </View>
      </Panel>

      <DeliverySignersForm value={signers} onChange={setSigners} project={activeProject} />

      <Panel
        title="Barang yang Dibawa"
        subtitle={
          isStockLocked
            ? `Daftar barang & SN dikunci karena surat jalan sudah berstatus ${effectiveDnStatus}`
            : hasGoods
              ? "Surat jalan membawa barang fisik / unit ber-SN dari gudang"
              : "Surat jalan boleh dengan barang atau tanpa barang"
        }
        right={
          isStockLocked ? undefined : (
            <View className="flex-row items-center gap-2">
              {hasGoods && (
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => setPickerOpen(true)}
                  className="flex-row items-center gap-1.5 border-primary/40 bg-primary/5"
                >
                  <Plus size={14} color={colors.primary} />
                  <Text className="text-xs font-semibold text-primary">Pilih dari Stok</Text>
                </Button>
              )}
              <Button
                variant={hasGoods ? "outline" : "default"}
                size="sm"
                onPress={() => {
                  const next = !hasGoods;
                  setHasGoods(next);
                  if (!next) setItems([]);
                }}
              >
                <Text>{hasGoods ? "Tanpa Barang" : "Membawa Barang"}</Text>
              </Button>
            </View>
          )
        }
      >
        {isStockLocked ? (
          <View className="bg-amber-500/10 border-amber-500/30 flex-row items-center gap-2 rounded-xl border p-3 mb-3">
            <Info size={16} color={colors.warning} />
            <Text className="text-amber-800 dark:text-amber-300 text-xs flex-1">
              Daftar barang dan SN dikunci karena stok sudah diproses ({effectiveDnStatus}). Jika perlu mengganti barang, batalkan surat jalan ini terlebih dahulu lalu buat baru.
            </Text>
          </View>
        ) : null}
        {hasGoods ? (
          <View className="gap-3.5">
            {/* Checklist Kebutuhan Dokumen Sumber */}
            {!isStockLocked && checklistRequirements.length > 0 && (
              <View className="bg-card border border-border rounded-xl p-3.5 gap-2.5">
                <View className="flex-row flex-wrap items-center justify-between gap-1.5">
                  <View className="flex-row items-center gap-1.5 shrink-0">
                    <Package size={15} color={colors.primary} />
                    <Text className="text-xs font-bold text-foreground">
                      Target Kebutuhan Pengiriman ({checklistRequirements.length} item)
                    </Text>
                  </View>
                  <Text className="text-[11px] text-muted-foreground">
                    Scan SN atau pilih unit fisik di bawah hingga terpenuhi
                  </Text>
                </View>

                <View className="divide-y divide-border/60 border border-border/60 rounded-lg overflow-hidden">
                  {checklistRequirements.map((req, idx) => {
                    const picked = items
                      .filter(
                        (it) =>
                          (req.productId && Number(it.productId) === req.productId) ||
                          it.item.toLowerCase().includes(req.name.toLowerCase())
                      )
                      .reduce((sum, it) => sum + (Number(it.qty) || 1), 0);
                    const remaining = Math.max(0, req.targetQty - picked);
                    const isComplete = picked >= req.targetQty;

                    return (
                      <View key={idx} className="p-2.5 flex-row flex-wrap items-center justify-between gap-2 bg-card/40">
                        <View className="flex-1 min-w-[160px]">
                          <View className="flex-row items-center gap-2 flex-wrap">
                            <Text className="text-xs font-semibold text-foreground">{req.name}</Text>
                            {req.sku ? (
                              <View className="bg-panel border border-border/60 rounded px-1.5 py-0.5">
                                <Text className="text-[10px] font-mono text-muted-foreground">{req.sku}</Text>
                              </View>
                            ) : null}
                          </View>
                          <Text className="text-[11px] text-muted-foreground mt-0.5">
                            Target: {req.targetQty} {req.unit} · Terpilih: {picked} {req.unit}{" "}
                            {remaining > 0 ? `· Kurang: ${remaining} ${req.unit}` : ""}
                          </Text>
                        </View>

                        <View className="flex-row items-center gap-2 shrink-0">
                          <View
                            className={`px-2 py-0.5 rounded-full border ${
                              isComplete
                                ? "bg-emerald-500/10 border-emerald-500/30"
                                : "bg-amber-500/10 border-amber-500/30"
                            }`}
                          >
                            <Text
                              className={`text-[10px] font-semibold ${
                                isComplete
                                  ? "text-emerald-700 dark:text-emerald-300"
                                  : "text-amber-700 dark:text-amber-300"
                              }`}
                            >
                              {isComplete ? "✓ Terpenuhi" : `Kurang ${remaining}`}
                            </Text>
                          </View>

                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 flex-row items-center gap-1 border-primary/40 bg-primary/5"
                            onPress={() => {
                              setPickerFilterProductId(req.productId);
                              setPickerOpen(true);
                            }}
                          >
                            <Plus size={11} color={colors.primary} />
                            <Text className="text-[11px] font-semibold text-primary">Pilih Unit</Text>
                          </Button>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}

            {/* Box Scanner Langsung */}
            {!isStockLocked ? (
            <View className="p-3 rounded-xl border border-primary/40 bg-primary/5 gap-2">
              <View className="gap-1">
                <View className="flex-row items-start gap-1.5">
                  <ScanLine size={16} color={colors.primary} style={{ marginTop: 1, flexShrink: 0 }} />
                  <Text className="flex-1 text-xs font-bold text-primary">
                    Scan Barcode / SN Langsung (Barang Otomatis Terpilih)
                  </Text>
                </View>
                <Text className="text-[11px] text-muted-foreground">
                  Arahkan scanner ke barcode SN / ketik lalu Enter
                </Text>
              </View>

              <View className="gap-2">
                <View className="w-full bg-background border border-border focus:border-primary rounded-lg flex-row items-center px-3 h-10">
                  <ScanLine size={16} color={colors.muted} style={{ marginRight: 6 }} />
                  <TextInput
                    ref={scanInputRef}
                    value={scanInput}
                    onChangeText={setScanInput}
                    onSubmitEditing={() => handleQuickScan(scanInput)}
                    placeholder="Scan barcode SN / ketik SN langsung lalu Enter..."
                    placeholderTextColor={colors.muted}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    returnKeyType="done"
                    blurOnSubmit={false}
                    style={{ flex: 1, color: colors.text, fontSize: 13, outlineStyle: "none" } as any}
                  />
                  {scanInput.trim().length > 0 && (
                    <Pressable onPress={() => setScanInput("")} hitSlop={8} className="p-1">
                      <Text className="text-xs text-muted-foreground font-bold">✕</Text>
                    </Pressable>
                  )}
                </View>
                <Button
                  size="sm"
                  className="h-10 w-full px-4 bg-primary"
                  disabled={!scanInput.trim()}
                  onPress={() => handleQuickScan(scanInput)}
                >
                  <Text className="text-xs text-white font-semibold">Scan / Tambah</Text>
                </Button>
              </View>

              {scanFeedback && (
                <View
                  className={`flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-lg border ${
                    scanFeedback.type === "success"
                      ? "bg-emerald-500/10 border-emerald-500/30"
                      : scanFeedback.type === "warning"
                      ? "bg-amber-500/10 border-amber-500/30"
                      : "bg-danger/10 border-danger/30"
                  }`}
                >
                  {scanFeedback.type === "success" ? (
                    <CheckCircle2 size={13} color={colors.success} />
                  ) : (
                    <AlertCircle size={13} color={scanFeedback.type === "warning" ? colors.warning : colors.danger} />
                  )}
                  <Text
                    className={`text-xs flex-1 ${
                      scanFeedback.type === "success"
                        ? "text-emerald-700 dark:text-emerald-300 font-medium"
                        : scanFeedback.type === "warning"
                        ? "text-amber-700 dark:text-amber-300 font-medium"
                        : "text-danger font-medium"
                    }`}
                  >
                    {scanFeedback.message}
                  </Text>
                </View>
              )}

              <View className="flex-row flex-wrap items-center gap-1.5 pt-0.5">
                <View className="rounded-lg border border-border bg-background px-2 py-0.5">
                  <Text className="text-[11px] font-medium text-foreground">
                    Total Unit: {deliverySnSummary.totalUnits}
                  </Text>
                </View>
                <View className="rounded-lg border border-primary/30 bg-primary/10 px-2 py-0.5">
                  <Text className="text-[11px] font-semibold text-primary">
                    SN Ter-scan: {deliverySnSummary.scannedSnCount}
                  </Text>
                </View>
                <View
                  className={`rounded-lg border px-2 py-0.5 ${
                    deliverySnSummary.duplicateSns.length > 0
                      ? "border-rose-500/40 bg-rose-500/15"
                      : "border-border bg-background"
                  }`}
                >
                  <Text
                    className={`text-[11px] ${
                      deliverySnSummary.duplicateSns.length > 0
                        ? "font-semibold text-rose-600 dark:text-rose-400"
                        : "font-medium text-muted-foreground"
                    }`}
                  >
                    Duplikat SN: {deliverySnSummary.duplicateSns.length}
                  </Text>
                </View>
              </View>
              {deliverySnSummary.duplicateSns.length > 0 ? (
                <View className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5">
                  <Text className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                    SN duplikat terdeteksi:{" "}
                    {deliverySnSummary.duplicateSns.map((d) => `${d.sn} (${d.count}x)`).join(", ")}
                  </Text>
                </View>
              ) : null}
            </View>
            ) : null}

            {items.length === 0 ? (
              <View className="border border-dashed border-border/80 rounded-xl p-5 items-center justify-center gap-2 bg-muted/10">
                <View className="w-9 h-9 rounded-full bg-primary/10 items-center justify-center">
                  <Package size={18} color={colors.primary} />
                </View>
                <Text className="text-xs font-semibold text-foreground text-center">
                  Belum ada barang yang ditambahkan
                </Text>
                <Text className="text-[11px] text-muted-foreground text-center max-w-sm">
                  Langsung scan barcode SN di atas atau klik tombol di bawah untuk memilih dari master stok.
                </Text>
                <Button
                  size="sm"
                  variant="outline"
                  onPress={() => setPickerOpen(true)}
                  className="mt-1 flex-row items-center gap-1.5"
                >
                  <Plus size={13} color={colors.primary} />
                  <Text className="text-xs font-medium text-primary">Pilih Manual dari Stok Gudang</Text>
                </Button>
              </View>
            ) : (
              <View className="gap-2.5">
                <View className="flex-row items-center justify-between pb-1 border-b border-border/40">
                  <Text className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Daftar Barang & Jumlah ({items.length} item)
                  </Text>
                  {!isStockLocked ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 px-2.5 flex-row items-center gap-1"
                      onPress={() => setPickerOpen(true)}
                    >
                      <Plus size={12} color={colors.primary} />
                      <Text className="text-xs font-medium text-primary">Pilih dari Stok</Text>
                    </Button>
                  ) : null}
                </View>

                {(showAllItems ? items : items.slice(0, 10)).map((it, idx) => {
                  const prod = it.productId ? data.products.find((p) => Number(p.id) === Number(it.productId)) : null;
                  const isSerial = it.hasSerial || (Array.isArray(it.serialNumbers) && it.serialNumbers.length > 0);
                  const snList = Array.isArray(it.serialNumbers) && it.serialNumbers.length > 0 ? it.serialNumbers : [];

                  return (
                    <View
                      key={it.id || idx}
                      className="bg-card border-border/70 rounded-xl border p-3 gap-2"
                    >
                      <View className="flex-row items-center justify-between gap-3">
                        <View className="flex-1">
                          <View className="flex-row items-center gap-2 flex-wrap">
                            <Text className="text-sm font-semibold text-foreground">
                              {it.item}
                            </Text>
                            {prod?.merk ? (
                              <View className="bg-panel border-border/60 rounded px-1.5 py-0.5 border">
                                <Text className="text-[10px] font-medium text-muted-foreground">{prod.merk}</Text>
                              </View>
                            ) : null}
                            {it.sku ? (
                              <View className="bg-panel border-border/60 rounded px-1.5 py-0.5 border">
                                <Text className="text-[10px] font-mono text-muted-foreground">{it.sku}</Text>
                              </View>
                            ) : null}
                          </View>
                          <View className="flex-row items-center gap-2 mt-1 flex-wrap">
                            <Text className="text-xs text-muted-foreground">
                              Satuan: {it.satuan || "unit"} {isSerial ? "· Lacak SN" : "· Curah / Non-SN"}
                            </Text>
                            {snList.length > 0 && (
                              <StatusBadge status={`SN: ${snList.join(", ")}`} />
                            )}
                          </View>
                        </View>

                        <View className="flex-row items-center gap-2 shrink-0">
                          <Text className="text-xs text-muted-foreground">Qty:</Text>
                          {isStockLocked || (isSerial && snList.length > 0) ? (
                            <View className="w-14 h-8 items-center justify-center rounded-md bg-muted/40 border border-border/60">
                              <Text className="text-xs font-bold text-foreground">{it.qty}</Text>
                            </View>
                          ) : (
                            <Input
                              value={String(it.qty ?? 1)}
                              onChangeText={(v) => {
                                const q = Math.max(1, Number(v.replace(/\D/g, "")) || 1);
                                setItems((prev) =>
                                  prev.map((item, i) => (i === idx ? { ...item, qty: q } : item))
                                );
                              }}
                              keyboardType="numeric"
                              className="w-16 h-8 text-center text-xs font-semibold"
                            />
                          )}
                          {!isStockLocked ? (
                            <Pressable
                              onPress={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                              hitSlop={8}
                              className="size-8 items-center justify-center rounded-lg hover:bg-danger/10 active:bg-danger/10"
                            >
                              <Trash2 size={15} color={colors.danger} />
                            </Pressable>
                          ) : null}
                        </View>
                      </View>

                      {!isSerial && it.productId && (data.warehouses ?? []).length > 0 ? (() => {
                        const whList = (data.warehouses ?? []).map((w: any) => {
                          const sRow = (data.stockSummary ?? []).find(
                            (s: any) =>
                              String(s.productId) === String(it.productId) &&
                              String(s.warehouseId) === String(w.id),
                          );
                          return {
                            id: Number(w.id),
                            name: String(w.nama || w.name || `Gudang #${w.id}`),
                            qty: Number(sRow?.saldo ?? sRow?.qty ?? 0),
                          };
                        });
                        const curWh = it.warehouseId
                          ? whList.find((w) => w.id === Number(it.warehouseId)) ?? null
                          : null;
                        const unitLbl = it.satuan || prod?.satuan || "unit";
                        const insufficient = Boolean(curWh && Number(it.qty || 1) > curWh.qty);
                        return (
                          <View className="mt-1 pt-2 border-t border-border/40 gap-1.5">
                            <Text className="text-[11px] font-medium text-muted-foreground">
                              Gudang Asal (Barang Non-SN):
                            </Text>
                            {isStockLocked ? (
                              <Text className="text-xs font-semibold text-foreground">
                                {curWh?.name || it.warehouseName || "Otomatis"}
                              </Text>
                            ) : (
                              <SearchableSelect
                                value={
                                  curWh
                                    ? `${curWh.name} (${curWh.qty} ${unitLbl})`
                                    : "Otomatis (Gudang Cukup)"
                                }
                                options={[
                                  "Otomatis (Gudang Cukup)",
                                  ...whList.map((w) => `${w.name} (${w.qty} ${unitLbl})`),
                                ]}
                                onChange={(val) => {
                                  if (val === "Otomatis (Gudang Cukup)") {
                                    setItems((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, warehouseId: undefined, warehouseName: undefined }
                                          : item,
                                      ),
                                    );
                                    return;
                                  }
                                  const matched = whList.find(
                                    (w) => `${w.name} (${w.qty} ${unitLbl})` === val,
                                  );
                                  if (matched) {
                                    setItems((prev) =>
                                      prev.map((item, i) =>
                                        i === idx
                                          ? { ...item, warehouseId: matched.id, warehouseName: matched.name }
                                          : item,
                                      ),
                                    );
                                  }
                                }}
                              />
                            )}
                            {insufficient && curWh ? (
                              <Text className="text-[11px] font-medium text-danger">
                                Stok {curWh.name} hanya {curWh.qty} {unitLbl} (butuh {it.qty} {unitLbl}). Pilih gudang lain atau transfer stok terlebih dahulu.
                              </Text>
                            ) : null}
                          </View>
                        );
                      })() : null}

                      {isSerial && !isStockLocked && (
                        <View className="mt-1 pt-2 border-t border-border/40 gap-1.5">
                          <View className="flex-row items-center justify-between">
                            <Text className="text-[11px] font-medium text-muted-foreground">
                              Nomor Seri (SN) Fisik ({snList.length} dari {it.qty} unit terisi):
                            </Text>
                            {snList.length < Number(it.qty || 1) && (
                              <Text className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                                {snList.length === 0 ? "Belum di-scan (Bisa diisi nanti)" : `${Number(it.qty || 1) - snList.length} belum diisi`}
                              </Text>
                            )}
                          </View>
                          <Input
                            value={snList.join(", ")}
                            onChangeText={(v) => {
                              const parsed = v.split(",").map((s) => s.trim()).filter(Boolean);
                              setItems((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, serialNumbers: parsed } : item
                                )
                              );
                            }}
                            placeholder="Ketik atau scan nomor SN dipisah koma (cth: UNV-1001, UNV-1002)..."
                            className="text-xs h-8"
                          />
                        </View>
                      )}
                    </View>
                  );
                })}

                {items.length > 10 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 border border-border/60 rounded-lg flex-row items-center justify-center gap-1.5 mt-1"
                    onPress={() => setShowAllItems((v) => !v)}
                  >
                    <Text className="text-xs font-semibold text-primary">
                      {showAllItems ? "Sembunyikan" : `Lihat Semua (${items.length} item)`}
                    </Text>
                  </Button>
                )}
              </View>
            )}
          </View>
        ) : (
          <Text className="text-muted-foreground text-sm">
            Surat jalan ini tidak membawa barang (hanya keperluan dinas luar/meeting/survey).
          </Text>
        )}
      </Panel>

      <SerialItemPickerModal
        open={pickerOpen}
        mode="serial"
        onClose={() => {
          setPickerOpen(false);
          setPickerFilterProductId(undefined);
        }}
        currentProjectId={activeProject?.id}
        currentQuotationId={activeProject?.quotationId ?? selectedSo?.quotationId}
        allowedInvoiceIds={contextInvoiceIds}
        initialProductId={pickerFilterProductId}
        existingItems={items}
        onAddItems={(newItems) => {
          setPickerOpen(false);
          setPickerFilterProductId(undefined);
          const existingSnSet = new Set<string>();
          items.forEach((it) => {
            if (Array.isArray(it.serialNumbers)) it.serialNumbers.forEach((s) => existingSnSet.add(String(s).trim().toUpperCase()));
            const snVal = String(it.item).match(/\(SN:\s*([^\)]+)\)/i)?.[1]?.trim();
            if (snVal) existingSnSet.add(snVal.toUpperCase());
          });
          const valid: QuotationItem[] = [];
          const duplicates: string[] = [];
          newItems.forEach((it) => {
            const snList: string[] = [];
            if (Array.isArray(it.serialNumbers)) it.serialNumbers.forEach((s) => snList.push(String(s).trim().toUpperCase()));
            const snVal = String(it.item).match(/\(SN:\s*([^\)]+)\)/i)?.[1]?.trim();
            if (snVal) snList.push(snVal.toUpperCase());
            const hasDup = snList.some((s) => existingSnSet.has(s));
            if (hasDup) {
              duplicates.push(snList.join(", "));
            } else {
              snList.forEach((s) => existingSnSet.add(s));
              const reqMatch = !it.warehouseId && it.productId
                ? checklistRequirements.find((r) => r.productId === Number(it.productId) && r.warehouseId)
                : undefined;
              valid.push(
                reqMatch
                  ? { ...it, warehouseId: reqMatch.warehouseId, warehouseName: reqMatch.warehouseName }
                  : it,
              );
            }
          });
          if (duplicates.length > 0) {
            toast(`Item dengan SN (${duplicates.join(", ")}) sudah ada di daftar`, "danger");
          }
          if (valid.length > 0) {
            setItems((prev) => [...prev, ...valid]);
            setHasGoods(true);
          }
        }}
      />

      <Panel title="Lampiran / Surat Jalan Bertandatangan">
        <FileUploader
          label="Upload Dokumen Pendukung (Opsional)"
          kind="semua"
          category="surat-jalan"
          handleRef={(h) => { fileHandle.current = h; }}
        />
      </Panel>

      {editId ? (
        <View className="flex-row items-center gap-3">
          {isStockLocked ? (
            <Button
              size="lg"
              className="flex-1 bg-primary"
              onPress={() => submit()}
              loading={submitting}
              disabled={isCancelled}
            >
              <Check size={18} color="#ffffff" />
              <Text className="font-semibold text-white">
                {submitting ? "Memproses..." : "Simpan Perubahan Surat Jalan"}
              </Text>
            </Button>
          ) : (
            <>
              <Button
                size="lg"
                variant={initialExistingDn?.persetujuan === "Disetujui" ? "outline" : "default"}
                className={initialExistingDn?.persetujuan === "Disetujui" ? "flex-1 border-neutral-300" : "flex-1 bg-primary"}
                onPress={() => submit("Menunggu pengiriman")}
                loading={submitting}
                disabled={isCancelled}
              >
                <Text className={initialExistingDn?.persetujuan === "Disetujui" ? "text-neutral-700 font-medium" : "font-semibold text-white"}>
                  {submitting ? "Memproses..." : "Simpan Perubahan"}
                </Text>
              </Button>
              {initialExistingDn?.persetujuan === "Disetujui" && !isCancelled ? (
                <Button
                  size="lg"
                  className="flex-1 bg-primary"
                  onPress={() => submit("Dikirim")}
                  loading={submitting}
                >
                  <Check size={18} color="#ffffff" />
                  <Text className="font-semibold text-white">
                    {submitting ? "Memproses..." : "Simpan & Kirim Barang"}
                  </Text>
                </Button>
              ) : null}
            </>
          )}
        </View>
      ) : (
        <View className="flex-row items-center gap-3">
          <Button
            size="lg"
            className="flex-1 bg-primary"
            onPress={() => submit("Menunggu pengiriman")}
            loading={submitting}
          >
            <Check size={18} color="#ffffff" />
            <Text className="font-semibold text-white">
              {submitting ? "Memproses..." : "Ajukan Surat Jalan"}
            </Text>
          </Button>
        </View>
      )}
    </View>
  );
}
