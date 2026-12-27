import * as React from "react";
import { View, Pressable, ScrollView, Platform } from "react-native";
import { NativeTextInput as TextInput } from "@/components/ui/native-text-input";
import {
  Package,
  Layers,
  Wrench,
  Plus,
  Check,
  Zap,
  RefreshCw,
  TriangleAlert,
  Info,
  ScanLine,
  ClipboardList,
  CheckCircle2,
  AlertCircle,
  Trash2,
} from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { FormField } from "@/components/akuntra/basics";
import { SearchableSelect, ProductSelect } from "@/components/akuntra/dialogs";
import {
  analyzeSerialInput,
  dedupeSerialText,
  useSerialDbCheck,
  SerialCheckSummary,
} from "@/components/akuntra/serial-checker";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { useApp } from "@/store/app-store";
import { useProductSerials } from "@/lib/use-product-serials";
import { api } from "@/services/api";
import { colors } from "@/tokens";
import { formatThousands, formatDecimalId, parseDecimalId, rupiah } from "@/lib/format";
import { pphModeToTipe, type PphMode } from "@/modules/quotation/lib";
import type { QuotationItem } from "@/modules/quotation/types";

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

type Props = {
  open: boolean;
  onClose: () => void;
  onAddItems: (items: QuotationItem[]) => void;
  currentInvoiceId?: string | number | null;
  currentQuotationId?: string | number | null;
  currentProjectId?: string | number | null;
  allowedInvoiceIds?: (string | number)[] | Set<string>;
  initialProductId?: string | number | null;
  existingItems?: any[];
  mode?: "qty" | "serial";
};

export function SerialItemPickerModal({
  open,
  onClose,
  onAddItems,
  currentInvoiceId,
  currentQuotationId,
  currentProjectId,
  allowedInvoiceIds,
  initialProductId,
  existingItems,
  mode = "qty",
}: Props) {
  const { data, can, reload, toast, refreshModule } = useApp();
  const hidePrice = !(can("products", "P") || can("quotations", "L") || can("invoices", "L"));

  const [tab, setTab] = React.useState<"GOODS" | "BUNDLE" | "SERVICE">("GOODS");
  const [bundles, setBundles] = React.useState<any[]>([]);
  const [bundlesLoading, setBundlesLoading] = React.useState(false);
  const [selectedBundleId, setSelectedBundleId] = React.useState<string>("");
  const [bundleDetailOpen, setBundleDetailOpen] = React.useState(false);
  const [bundleQtyInput, setBundleQtyInput] = React.useState<string>("1");
  const [bundleWarehouseId, setBundleWarehouseId] = React.useState<string>("");
  const [bundleSearch, setBundleSearch] = React.useState<string>("");
  const [bundleDraftItems, setBundleDraftItems] = React.useState<
    Array<{
      key: string;
      productId: number;
      sku: string;
      name: string;
      brand: string;
      unit: string;
      hasSerial: boolean;
      isService: boolean;
      qty: string;
      unitPrice: string;
    }>
  >([]);
  const [selectedProductId, setSelectedProductId] = React.useState<string>(() => (initialProductId ? String(initialProductId) : ""));
  const [selectedWarehouseId, setSelectedWarehouseId] = React.useState<string>("");
  const [prevOpenAndInitial, setPrevOpenAndInitial] = React.useState(`${open}:${initialProductId ?? ""}`);
  const [snSearch, setSnSearch] = React.useState("");
  const [selectedSerialIds, setSelectedSerialIds] = React.useState<number[]>([]);
  const [splitMode, setSplitMode] = React.useState<"PER_SN" | "COMBINED" | "QTY_ONLY">("PER_SN");
  const [fifoCountInput, setFifoCountInput] = React.useState("1");
  const [goodsQty, setGoodsQty] = React.useState("1");
  const [goodsUnit, setGoodsUnit] = React.useState("Unit");
  const [goodsPrice, setGoodsPrice] = React.useState("");
  const [customItemLabel, setCustomItemLabel] = React.useState("");
  const [goodsPphMode, setGoodsPphMode] = React.useState<PphMode>("none");
  const [goodsDiscType, setGoodsDiscType] = React.useState<"percent" | "nominal">("percent");
  const [goodsDiscInput, setGoodsDiscInput] = React.useState("");

  const allowedInvSet = React.useMemo(() => {
    const set = new Set<string>();
    if (currentInvoiceId != null && String(currentInvoiceId).trim()) {
      set.add(String(currentInvoiceId).toLowerCase());
    }
    if (allowedInvoiceIds) {
      if (allowedInvoiceIds instanceof Set) {
        allowedInvoiceIds.forEach((id) => set.add(String(id).toLowerCase()));
      } else if (Array.isArray(allowedInvoiceIds)) {
        allowedInvoiceIds.forEach((id) => set.add(String(id).toLowerCase()));
      }
    }
    return set;
  }, [currentInvoiceId, allowedInvoiceIds]);

  // Service tab states
  const [serviceName, setServiceName] = React.useState("");
  const [serviceQty, setServiceQty] = React.useState("1");
  const [serviceUnit, setServiceUnit] = React.useState("Lot");
  const [servicePrice, setServicePrice] = React.useState("");
  const [servicePphMode, setServicePphMode] = React.useState<PphMode>("none");
  const [serviceDiscType, setServiceDiscType] = React.useState<"percent" | "nominal">("percent");
  const [serviceDiscInput, setServiceDiscInput] = React.useState("");

  // Quick batch register modal inside picker
  const [batchRegisterOpen, setBatchRegisterOpen] = React.useState(false);
  const [fallbackSerials, setFallbackSerials] = React.useState<any[]>([]);

  // Scanner barcode & multi-scan states
  const [scanInput, setScanInput] = React.useState("");
  const [scanFeedback, setScanFeedback] = React.useState<{
    type: "success" | "warning" | "error";
    message: string;
  } | null>(null);
  const [multiScanModalOpen, setMultiScanModalOpen] = React.useState(false);
  const [multiScanText, setMultiScanText] = React.useState("");
  const scanInputRef = React.useRef<React.ComponentRef<typeof TextInput>>(null);

  const openAndInitialKey = `${open}:${initialProductId ?? ""}`;
  if (openAndInitialKey !== prevOpenAndInitial) {
    setPrevOpenAndInitial(openAndInitialKey);
    if (open && initialProductId) {
      setSelectedProductId(String(initialProductId));
      setSelectedWarehouseId("");
      setSelectedSerialIds([]);
      setSnSearch("");
      setScanInput("");
      setScanFeedback(null);
      setMultiScanText("");
    }
  }

  const handleClose = () => {
    setGoodsPphMode("none");
    setSelectedWarehouseId("");
    setServicePphMode("none");
    setGoodsDiscInput("");
    setServiceDiscInput("");
    setSelectedBundleId("");
    setBundleDetailOpen(false);
    setBundleDraftItems([]);
    setBundleQtyInput("1");
    setBundleWarehouseId("");
    setBundleSearch("");
    onClose();
  };

  React.useEffect(() => {
    if (!open) return;
    if (refreshModule) {
      void Promise.all([refreshModule("products"), refreshModule("serials"), refreshModule("warehouses")]);
    }
    let cancelled = false;
    api<any>("GET", "/product-bundles/options")
      .then((res) => {
        if (!cancelled) setBundles(Array.isArray(res) ? res : []);
      })
      .catch(() => {
        if (!cancelled) setBundles([]);
      })
      .finally(() => {
        if (!cancelled) setBundlesLoading(false);
      });
    api<any>("GET", "/serials?limit=500")
      .then((res) => {
        const items = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
        if (items.length > 0) {
          setFallbackSerials(
            items.map((s: any) => ({
              ...s,
              id: String(s.id),
              sn: s.sn ?? "",
              sku: s.product?.sku ?? s.sku ?? "",
              produk: s.product?.name ?? s.produk ?? "",
              productId: s.product?.id != null ? String(s.product.id) : (s.productId != null ? String(s.productId) : null),
              gudang: s.warehouse?.name ?? s.gudang ?? "-",
              rawStatus: s.status ?? "DI_GUDANG",
              status: s.status === "DI_GUDANG" ? "Di gudang" : s.status,
              reservations: Array.isArray(s.reservations) ? s.reservations : [],
            }))
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, refreshModule]);

  const products = React.useMemo(() => (data.products ?? []) as any[], [data.products]);
  const serials = React.useMemo(() => {
    const fromStore = (data.serials ?? []) as any[];
    if (fromStore.length > 0) return fromStore;
    return fallbackSerials;
  }, [data.serials, fallbackSerials]);

  const selectedProduct = React.useMemo(
    () => products.find((p) => String(p.id) === String(selectedProductId)) ?? null,
    [products, selectedProductId],
  );

  const filteredBundles = React.useMemo(() => {
    const q = bundleSearch.trim().toLowerCase();
    if (!q) return bundles;
    return bundles.filter((b) => {
      const text = [
        b.code,
        b.name,
        b.description,
        ...(Array.isArray(b.items) ? b.items.map((it: any) => it.product?.name || "") : []),
      ]
        .join(" ")
        .toLowerCase();
      return text.includes(q);
    });
  }, [bundles, bundleSearch]);

  const selectedBundle = React.useMemo(
    () => bundles.find((b) => String(b.id) === String(selectedBundleId)) ?? null,
    [bundles, selectedBundleId],
  );

  const bundleMultiplier = Math.max(1, Math.floor(Number(bundleQtyInput) || 1));

  const bundleWarehouseObj = React.useMemo(() => {
    if (!bundleWarehouseId) return null;
    const whs = (data.warehouses ?? []) as any[];
    const found = whs.find((w) => String(w.id) === String(bundleWarehouseId));
    return found ? { id: Number(found.id), name: String(found.nama || found.name || "") } : null;
  }, [bundleWarehouseId, data.warehouses]);

  const openBundleDetail = (b: any) => {
    setSelectedBundleId(String(b.id));
    setBundleQtyInput("1");
    const itemsArr = Array.isArray(b.items) ? b.items : [];
    setBundleDraftItems(
      itemsArr.map((it: any, idx: number) => {
        const prod = it.product || {};
        const masterProd = products.find((p) => String(p.id) === String(it.productId));
        const fallbackPrice = Number(
          prod.purchasePrice ??
            masterProd?.hargaJual ??
            masterProd?.hargaBeli ??
            masterProd?.purchasePrice ??
            0,
        );
        const unitPriceNum =
          it.unitPrice != null ? Number(it.unitPrice) : fallbackPrice;
        return {
          key: `bd-${b.id}-${idx}-${it.productId}`,
          productId: Number(it.productId),
          sku: String(prod.sku || masterProd?.sku || ""),
          name: String(prod.name || masterProd?.nama || "Item Paket"),
          brand: String(prod.brand || masterProd?.brand || ""),
          unit: String(prod.unit || masterProd?.satuan || (prod.type === "JASA" ? "Lot" : "Unit")),
          hasSerial: !!prod.hasSerial,
          isService: prod.type === "JASA",
          qty: String(it.qty ?? 1),
          unitPrice: unitPriceNum > 0 ? formatDecimalId(unitPriceNum) : "",
        };
      }),
    );
    setBundleDetailOpen(true);
  };

  const handleAddBundleExtraProduct = (prod: any) => {
    if (!prod) return;
    const pid = Number(prod.id);
    if (!pid) return;
    const existsIdx = bundleDraftItems.findIndex((d) => d.productId === pid);
    if (existsIdx >= 0) {
      setBundleDraftItems((prev) =>
        prev.map((d, idx) =>
          idx === existsIdx ? { ...d, qty: String((Number(d.qty) || 0) + 1) } : d,
        ),
      );
      return;
    }
    const defaultPrice = Number(prod.hargaJual ?? prod.hargaBeli ?? prod.purchasePrice ?? 0);
    setBundleDraftItems((prev) => [
      ...prev,
      {
        key: `bd-extra-${Date.now()}-${pid}`,
        productId: pid,
        sku: String(prod.sku || ""),
        name: String(prod.nama || prod.name || ""),
        brand: String(prod.brand || prod.merek || ""),
        unit: String(prod.satuan || prod.unit || "unit"),
        hasSerial: !!(prod.berSN ?? prod.hasSerial),
        isService: prod.type === "JASA" || prod.jenisItem === "Jasa",
        qty: "1",
        unitPrice: defaultPrice > 0 ? formatDecimalId(defaultPrice) : "",
      },
    ]);
  };

  const bundleDraftTotal = React.useMemo(() => {
    return bundleDraftItems.reduce((sum, it) => {
      const qty = Math.max(0, Number(String(it.qty).replace(",", ".")) || 0) * bundleMultiplier;
      const price = Math.max(0, parseDecimalId(it.unitPrice));
      return sum + qty * price;
    }, 0);
  }, [bundleDraftItems, bundleMultiplier]);

  // Sinkronkan nama tampilan, satuan, dan harga setiap kali modal dibuka atau produk terpilih berganti
  const productSyncKey = open && selectedProduct ? `${open}:${selectedProduct.id}` : "";
  const [prevProductSyncKey, setPrevProductSyncKey] = React.useState("");
  if (productSyncKey !== prevProductSyncKey) {
    setPrevProductSyncKey(productSyncKey);
    if (open && selectedProduct) {
      setCustomItemLabel(String(selectedProduct.nama || selectedProduct.name || ""));
      setGoodsUnit(String(selectedProduct.satuan || selectedProduct.unit || "Unit"));
      const rawPrice = Number(
        selectedProduct.hargaJual ||
          selectedProduct.price ||
          selectedProduct.harga ||
          selectedProduct.hargaBeli ||
          selectedProduct.purchasePrice ||
          0,
      );
      setGoodsPrice(rawPrice > 0 ? formatDecimalId(rawPrice) : "");
      setSelectedSerialIds([]);
      setSelectedWarehouseId("");
      setSnSearch("");
    }
  }

  const { serials: remoteProductSerials } = useProductSerials({
    productId: selectedProduct?.rawId ?? selectedProduct?.id,
    status: "",
    enabled: open && Boolean(selectedProduct && (selectedProduct.berSN || selectedProduct.hasSerial)),
  });

  const effectiveSerials =
    remoteProductSerials && remoteProductSerials.length > 0 ? remoteProductSerials : serials;

  // Filter SNs for selected product, sorted FIFO (ID ascending)
  const warehouseStockOptions = React.useMemo(() => {
    const whs = (data.warehouses ?? []) as any[];
    const sumMap = new Map<string, number>();
    if (selectedProduct) {
      for (const s of (data.stockSummary ?? []) as any[]) {
        if (String(s.productId) === String(selectedProduct.id)) {
          sumMap.set(String(s.warehouseId), Number(s.saldo ?? s.qty ?? 0));
        }
      }
    }
    return whs.map((w) => ({
      id: String(w.id),
      name: String(w.nama || w.name || `Gudang #${w.id}`),
      qty: sumMap.get(String(w.id)) ?? 0,
    }));
  }, [data.warehouses, data.stockSummary, selectedProduct]);

  const selectedWarehouseObj = React.useMemo(
    () => warehouseStockOptions.find((w) => w.id === selectedWarehouseId) ?? null,
    [warehouseStockOptions, selectedWarehouseId],
  );

  // Serials for selected product (filtered by selectedWarehouseObj if chosen)
  const productSerials = React.useMemo(() => {
    if (!selectedProduct) return [];
    const selId = String(selectedProduct.rawId ?? selectedProduct.id);
    const selSku = String(selectedProduct.sku || "").trim().toLowerCase();
    const selName = String(selectedProduct.nama || "").trim().toLowerCase();

    const list = effectiveSerials
      .filter((s: any) => {
        const rawSt = String(s.rawStatus || s.status || "").toUpperCase();
        // Sembunyikan SN yang sudah dikirim, terpasang, dipinjam, atau hilang
        if (
          rawSt === "DIKIRIM" ||
          rawSt === "TERPASANG" ||
          rawSt === "DIPINJAM" ||
          rawSt === "HILANG" ||
          s.status === "Dikirim" ||
          s.status === "Terpasang"
        ) {
          return false;
        }
        if (selectedWarehouseObj) {
          const targetName = selectedWarehouseObj.name.toLowerCase();
          const whMatch =
            (s.warehouseId != null && String(s.warehouseId) === selectedWarehouseObj.id) ||
            String(s.gudang || "").toLowerCase() === targetName;
          if (!whMatch) return false;
        }
        const pIdMatch = s.productId != null && String(s.productId) === selId;
        const skuMatch = selSku && s.sku && String(s.sku).trim().toLowerCase() === selSku;
        const nameMatch = selName && s.produk && String(s.produk).trim().toLowerCase() === selName;
        return pIdMatch || skuMatch || nameMatch;
      })
      .sort((a, b) => Number(a.id) - Number(b.id));

    if (!snSearch.trim()) return list;
    const q = snSearch.trim().toLowerCase();
    return list.filter(
      (s) =>
        String(s.sn || "").toLowerCase().includes(q) ||
        String(s.gudang || "").toLowerCase().includes(q) ||
        String(s.status || "").toLowerCase().includes(q),
    );
  }, [effectiveSerials, selectedProduct, snSearch, selectedWarehouseObj]);

  const existingSns = React.useMemo(() => {
    const set = new Set<string>();
    if (!Array.isArray(existingItems)) return set;
    for (const it of existingItems) {
      if (!it) continue;
      if (it.sn) set.add(String(it.sn).trim().toUpperCase());
      if (it.serialNumber) set.add(String(it.serialNumber).trim().toUpperCase());
      if (Array.isArray(it.serialNumbers)) {
        it.serialNumbers.forEach((s: any) => set.add(String(s).trim().toUpperCase()));
      }
      const snStr = String(it.item || it.name || "").match(/\(SN:\s*([^\)]+)\)/i)?.[1];
      if (snStr) {
        snStr.split(",").forEach((s) => set.add(s.trim().toUpperCase()));
      }
    }
    return set;
  }, [existingItems]);

  const getSerialAvailability = React.useCallback(
    (snRow: any) => {
      const cleanSn = String(snRow.sn || "").trim().toUpperCase();
      if (cleanSn && existingSns.has(cleanSn)) {
        return {
          selectable: false,
          badge: "Sudah Ada di Dokumen",
          tone: "Ditolak",
        };
      }

      const rawSt = String(snRow.rawStatus || snRow.status || "").toUpperCase();
      const activeRes: any[] = Array.isArray(snRow.reservations) ? snRow.reservations : [];

      // Cek apakah direserve untuk dokumen ini (Project / SO / Invoice ini)
      const isReservedForThisDoc = (() => {
        if (currentProjectId != null) {
          if (snRow.projectId != null && String(snRow.projectId) === String(currentProjectId)) return true;
          if (activeRes.some((rv) => String(rv.projectId) === String(currentProjectId))) return true;
          if (activeRes.some((rv) => rv.invoice?.projectId != null && String(rv.invoice.projectId) === String(currentProjectId))) return true;
        }
        if (currentQuotationId != null) {
          if (activeRes.some((rv) => String(rv.quotationId) === String(currentQuotationId))) return true;
          if (activeRes.some((rv) => rv.invoice?.quotationId != null && String(rv.invoice.quotationId) === String(currentQuotationId))) return true;
        }
        if (allowedInvSet.size > 0) {
          for (const rv of activeRes) {
            if (rv.invoiceId != null && allowedInvSet.has(String(rv.invoiceId))) return true;
            const invNum = rv.invoice?.number ? String(rv.invoice.number).toLowerCase() : "";
            if (invNum && allowedInvSet.has(invNum)) return true;
          }
          if (snRow.reservedFor && typeof snRow.reservedFor === "string") {
            const lower = snRow.reservedFor.toLowerCase();
            for (const invKey of Array.from(allowedInvSet)) {
              if (lower.includes(invKey)) return true;
            }
          }
        }
        return false;
      })();

      if (isReservedForThisDoc) {
        return {
          selectable: true,
          badge: "Direserve untuk Dokumen Ini",
          tone: "Berjalan",
        };
      }

      const reservedByOtherInvoice = activeRes.find(
        (rv) => rv.invoiceId != null,
      );
      if (reservedByOtherInvoice) {
        const invNo = reservedByOtherInvoice.invoice?.number || `#${reservedByOtherInvoice.invoiceId}`;
        return {
          selectable: false,
          badge: `Reserved Invoice ${invNo}`,
          tone: "Ditolak",
        };
      }

      if (["DIKIRIM", "TERPASANG", "RUSAK", "DIGANTI", "RETUR"].includes(rawSt)) {
        return {
          selectable: false,
          badge: snRow.status || rawSt,
          tone: snRow.status || "Nonaktif",
        };
      }

      const reservedByQuotation = activeRes.find(
        (rv) => rv.quotationId != null && String(rv.quotationId) !== String(currentQuotationId ?? ""),
      );
      if (reservedByQuotation) {
        const quoNo = reservedByQuotation.quotation?.number || `#${reservedByQuotation.quotationId}`;
        return {
          selectable: true,
          badge: `Penawaran ${quoNo} (Auto-Swap FIFO)`,
          tone: "Menunggu",
        };
      }

      if (rawSt === "RESERVED") {
        return {
          selectable: false,
          badge: snRow.reservedFor && snRow.reservedFor !== "-" ? `Reserved (${snRow.reservedFor})` : "Reserved",
          tone: "Menunggu",
        };
      }

      return {
        selectable: true,
        badge: "Di gudang",
        tone: "Tersedia",
      };
    },
    [currentProjectId, currentQuotationId, allowedInvSet, existingSns],
  );

  const availableFifoSerials = React.useMemo(() => {
    return productSerials.filter((s) => {
      const av = getSerialAvailability(s);
      const rawSt = String(s.rawStatus || "").toUpperCase();
      return (
        av.selectable &&
        (rawSt === "DI_GUDANG" || s.status === "Di gudang" || av.badge?.includes("Direserve"))
      );
    });
  }, [productSerials, getSerialAvailability]);

  const toggleSerial = (id: number) => {
    const snObj = serials.find((s) => Number(s.id) === id);
    if (snObj) {
      const cleanSn = String(snObj.sn || "").trim().toUpperCase();
      if (cleanSn && existingSns.has(cleanSn)) {
        toast(`Barang/item dengan SN ${snObj.sn} sudah ada di daftar dokumen ini.`, "danger");
        return;
      }
    }
    setSelectedSerialIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleAutoPickFifo = () => {
    const count = Math.max(1, parseInt(fifoCountInput, 10) || 1);
    const picked = availableFifoSerials.slice(0, count).map((s) => Number(s.id));
    if (picked.length === 0) {
      toast("Tidak ada unit SN berstatus Di Gudang untuk produk ini.", "danger");
      return;
    }
    setSelectedSerialIds(picked);
    if (picked.length < count) {
      toast(`Hanya tersedia ${picked.length} unit SN Di Gudang (diurutkan FIFO).`);
    } else {
      toast(`${picked.length} unit SN dipilih otomatis secara FIFO.`);
    }
  };

  const processScannedText = (rawText: string) => {
    const tokens = rawText
      .split(/[\r\n,;\s]+/)
      .map((t) => t.trim().toUpperCase())
      .filter((t) => t.length > 0);

    if (tokens.length === 0) return;

    let addedCount = 0;
    let alreadySelectedCount = 0;
    const notFoundTokens: string[] = [];
    const unavailableTokens: string[] = [];
    const newSelected = new Set(selectedSerialIds);

    for (const token of tokens) {
      let match = productSerials.find(
        (s) => String(s.sn || "").trim().toUpperCase() === token
      );

      if (!match) {
        const anyMatch = serials.find((s) => String(s.sn || "").trim().toUpperCase() === token);
        if (anyMatch) {
          if (!selectedProductId || selectedProductId !== String(anyMatch.productId)) {
            setSelectedProductId(String(anyMatch.productId));
            const prod = products.find((p) => Number(p.id) === Number(anyMatch.productId));
            if (prod) {
              setCustomItemLabel(prod.nama);
              setGoodsUnit(prod.satuan || "Unit");
              setGoodsPrice(String(prod.hargaJual || prod.harga || ""));
            }
          }
          match = anyMatch;
        } else {
          const prodMatch = products.find(
            (p) =>
              String(p.sku || "").trim().toUpperCase() === token ||
              String(p.kode || "").trim().toUpperCase() === token
          );
          if (prodMatch) {
            setSelectedProductId(String(prodMatch.id));
            setCustomItemLabel(prodMatch.nama);
            setGoodsUnit(prodMatch.satuan || "Unit");
            setGoodsPrice(String(prodMatch.hargaJual || prodMatch.harga || ""));
            if (prodMatch.berSN) {
              const avail = serials.find(
                (s) =>
                  String(s.productId) === String(prodMatch.id) &&
                  !existingSns.has(String(s.sn).trim().toUpperCase()) &&
                  !newSelected.has(Number(s.id)) &&
                  (s.rawStatus === "DI_GUDANG" || s.rawStatus === "RESERVED" || s.status === "Di gudang" || s.status === "Reserved")
              );
              if (avail) {
                match = avail;
              } else {
                unavailableTokens.push(`${token} (Semua SN Di Gudang sudah terpakai)`);
                continue;
              }
            } else {
              setGoodsQty((prev) => String((Number(prev) || 1) + 1));
              addedCount++;
              continue;
            }
          } else {
            notFoundTokens.push(token);
            continue;
          }
        }
      }

      const matchId = Number(match.id);
      if (newSelected.has(matchId)) {
        alreadySelectedCount++;
        continue;
      }

      const cleanSn = String(match.sn || "").trim().toUpperCase();
      if (existingSns.has(cleanSn)) {
        unavailableTokens.push(`${cleanSn} (sudah di dokumen)`);
        continue;
      }

      const avail = getSerialAvailability(match);
      if (!avail.selectable) {
        unavailableTokens.push(`${cleanSn} (${avail.badge})`);
        continue;
      }

      newSelected.add(matchId);
      addedCount++;
    }

    if (addedCount > 0) {
      setSelectedSerialIds(Array.from(newSelected));
      playScanBeep(true);
      let msg = `✓ ${addedCount} unit SN berhasil diselect.`;
      if (alreadySelectedCount > 0) msg += ` (${alreadySelectedCount} sudah terpilih)`;
      if (notFoundTokens.length > 0) msg += ` (${notFoundTokens.length} tidak cocok)`;
      setScanFeedback({ type: "success", message: msg });
    } else if (alreadySelectedCount > 0 && notFoundTokens.length === 0 && unavailableTokens.length === 0) {
      playScanBeep(false);
      setScanFeedback({
        type: "warning",
        message: `Semua SN yang discan sudah terpilih (${alreadySelectedCount} unit).`,
      });
    } else {
      playScanBeep(false);
      const errors = [...notFoundTokens, ...unavailableTokens];
      setScanFeedback({
        type: "error",
        message: `Gagal select: ${errors.slice(0, 3).join(", ")}${errors.length > 3 ? ` (+${errors.length - 3} lainnya)` : ""}`,
      });
    }

    setScanInput("");
    setTimeout(() => {
      scanInputRef.current?.focus();
    }, 50);
  };

  const multiScanAnalysis = React.useMemo(() => {
    if (!multiScanText.trim() || !selectedProduct) return null;
    const tokens = multiScanText
      .split(/[\r\n,;\s]+/)
      .map((t) => t.trim().toUpperCase())
      .filter((t) => t.length > 0);

    const tokenCounts = new Map<string, number>();
    for (const t of tokens) {
      tokenCounts.set(t, (tokenCounts.get(t) ?? 0) + 1);
    }
    const inputDuplicates = Array.from(tokenCounts.entries())
      .filter(([, count]) => count > 1)
      .map(([sn, count]) => ({ sn, count }));
    const uniqueTokens = Array.from(tokenCounts.keys());
    const matchedAvailable: number[] = [];
    const alreadySelected: number[] = [];
    const unavailable: string[] = [];
    const notFound: string[] = [];

    const currentSelectedSet = new Set(selectedSerialIds);

    for (const token of uniqueTokens) {
      const match = productSerials.find(
        (s) => String(s.sn || "").trim().toUpperCase() === token
      );
      if (!match) {
        notFound.push(token);
        continue;
      }
      const matchId = Number(match.id);
      if (currentSelectedSet.has(matchId)) {
        alreadySelected.push(matchId);
        continue;
      }
      const cleanSn = String(match.sn || "").trim().toUpperCase();
      if (existingSns.has(cleanSn)) {
        unavailable.push(`${cleanSn} (sudah di dokumen)`);
        continue;
      }
      const avail = getSerialAvailability(match);
      if (!avail.selectable) {
        unavailable.push(`${cleanSn} (${avail.badge})`);
        continue;
      }
      matchedAvailable.push(matchId);
    }

    return {
      rawCount: tokens.length,
      tokens: uniqueTokens,
      inputDuplicates,
      inputDuplicateCount: tokens.length - uniqueTokens.length,
      matchedAvailable,
      alreadySelected,
      unavailable,
      notFound,
    };
  }, [multiScanText, selectedProduct, productSerials, selectedSerialIds, existingSns, getSerialAvailability]);

  const handleConfirmAdd = () => {
    if (tab === "BUNDLE") {
      if (!selectedBundle) {
        toast("Pilih paket produk dari tabel terlebih dahulu.", "danger");
        return;
      }
      if (bundleDraftItems.length === 0) {
        toast("Paket ini belum memiliki komponen barang/jasa.", "danger");
        return;
      }
      const mult = Math.max(1, Number(bundleQtyInput) || 1);
      const now = Date.now();
      const expanded: QuotationItem[] = bundleDraftItems.map((it, idx) => {
        const unitPrice = hidePrice ? 0 : Math.max(0, parseDecimalId(it.unitPrice));
        const qty = Math.max(0.0001, (Number(String(it.qty).replace(",", ".")) || 1) * mult);
        return {
          id: `bnd-${now}-${selectedBundle.id}-${idx}-${it.productId}`,
          item: it.name || "Item Paket",
          qty,
          satuan: it.unit || (it.isService ? "Lot" : "Unit"),
          harga: unitPrice,
          kind: it.isService ? "SERVICE" : "GOODS",
          productId: Number(it.productId),
          ...(!it.isService && bundleWarehouseObj
            ? {
                warehouseId: bundleWarehouseObj.id,
                warehouseName: bundleWarehouseObj.name,
              }
            : {}),
          sku: it.sku || undefined,
          hasSerial: !it.isService && it.hasSerial,
          ...(!it.isService && it.hasSerial ? { serialUnitIds: [], serialNumbers: [] } : {}),
          pphMode: "none",
          tipePph: pphModeToTipe("none"),
        };
      });
      onAddItems(expanded);
      toast(
        `Berhasil menambahkan ${expanded.length} komponen dari "${selectedBundle.name}"${mult > 1 ? ` (×${mult} paket)` : ""}.`,
        "success",
      );
      handleClose();
      return;
    }

    if (tab === "SERVICE") {
      if (!serviceName.trim()) {
        toast("Masukkan nama jasa / pekerjaan terlebih dahulu.", "danger");
        return;
      }
      const qty = Math.max(1, Number(serviceQty) || 1);
      const harga = Math.max(0, parseDecimalId(servicePrice));
      const srvGross = qty * harga;
      const srvDiscPct =
        serviceDiscType === "percent"
          ? Math.min(100, Math.max(0, parseFloat(serviceDiscInput.replace(",", ".")) || 0))
          : 0;
      const srvDiscAmt =
        serviceDiscType === "percent"
          ? Math.round((srvGross * srvDiscPct) / 100)
          : Math.min(srvGross, Number(String(serviceDiscInput).replace(/\D/g, "")) || 0);
      onAddItems([
        {
          id: `srv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          item: serviceName.trim(),
          qty,
          satuan: serviceUnit.trim() || "Lot",
          harga,
          kind: "SERVICE",
          hasSerial: false,
          pphMode: servicePphMode,
          tipePph: pphModeToTipe(servicePphMode),
          ...(srvDiscAmt > 0 ? { diskon: srvDiscAmt } : {}),
          ...(srvDiscPct > 0 ? { diskonPct: srvDiscPct } : {}),
        },
      ]);
      setServiceName("");
      setServiceQty("1");
      setServicePrice("");
      setServicePphMode("none");
      setServiceDiscInput("");
      onClose();
      return;
    }

    if (!selectedProduct) {
      toast("Pilih produk dari daftar stok terlebih dahulu.", "danger");
      return;
    }

    const harga = Math.max(0, parseDecimalId(goodsPrice));
    const satuan = goodsUnit.trim() || selectedProduct.satuan || "Unit";
    const baseName = customItemLabel.trim() || selectedProduct.nama;
    const isSerialProduct = !!selectedProduct.berSN;
    const isSerialSelectionActive = mode === "serial" && isSerialProduct;
    const gdsDiscPct =
      goodsDiscType === "percent"
        ? Math.min(100, Math.max(0, parseFloat(goodsDiscInput.replace(",", ".")) || 0))
        : 0;
    const gdsDiscRawNom = Number(String(goodsDiscInput).replace(/\D/g, "")) || 0;

    if (isSerialSelectionActive) {
      if (splitMode === "QTY_ONLY") {
        const qty = Math.max(1, Number(goodsQty) || 1);
        const gross = qty * harga;
        const discAmt =
          goodsDiscType === "percent"
            ? Math.round((gross * gdsDiscPct) / 100)
            : Math.min(gross, gdsDiscRawNom);
        onAddItems([
          {
            id: `gds-${Date.now()}-${selectedProduct.id}`,
            item: baseName,
            qty,
            satuan,
            harga,
            kind: "GOODS",
            productId: Number(selectedProduct.id),
            warehouseId: selectedWarehouseObj ? Number(selectedWarehouseObj.id) : undefined,
            warehouseName: selectedWarehouseObj ? selectedWarehouseObj.name : undefined,
            sku: selectedProduct.sku || undefined,
            hasSerial: true,
            serialUnitIds: [],
            serialNumbers: [],
            pphMode: goodsPphMode,
            tipePph: pphModeToTipe(goodsPphMode),
            ...(discAmt > 0 ? { diskon: discAmt } : {}),
            ...(gdsDiscPct > 0 ? { diskonPct: gdsDiscPct } : {}),
          },
        ]);
        setGoodsQty("1");
        handleClose();
        return;
      }

      if (selectedSerialIds.length === 0) {
        toast("Pilih minimal 1 Serial Number (SN) untuk barang ber-SN ini.", "danger");
        return;
      }
      const chosenRows = selectedSerialIds
        .map((id) => productSerials.find((s) => Number(s.id) === id))
        .filter(Boolean);

      const duplicateSns = chosenRows
        .map((sRow) => String(sRow.sn || "").trim())
        .filter((sn) => existingSns.has(sn.toUpperCase()));
      if (duplicateSns.length > 0) {
        toast(`Barang/item dengan SN (${duplicateSns.join(", ")}) sudah ada di daftar!`, "danger");
        return;
      }

      if (splitMode === "PER_SN") {
        const perUnitDiscAmt =
          goodsDiscType === "percent"
            ? Math.round((harga * gdsDiscPct) / 100)
            : Math.min(harga, Math.round(gdsDiscRawNom / Math.max(1, chosenRows.length)));
        const newItems: QuotationItem[] = chosenRows.map((sRow, idx) => ({
          id: `gds-${Date.now()}-${idx}-${sRow.id}`,
          item: `${baseName} (SN: ${sRow.sn})`,
          qty: 1,
          satuan,
          harga,
          kind: "GOODS",
          productId: Number(selectedProduct.id),
          warehouseId: selectedWarehouseObj ? Number(selectedWarehouseObj.id) : undefined,
          warehouseName: selectedWarehouseObj ? selectedWarehouseObj.name : undefined,
          sku: selectedProduct.sku || undefined,
          hasSerial: true,
          serialUnitIds: [Number(sRow.id)],
          serialNumbers: [String(sRow.sn)],
          pphMode: goodsPphMode,
          tipePph: pphModeToTipe(goodsPphMode),
          ...(perUnitDiscAmt > 0 ? { diskon: perUnitDiscAmt } : {}),
          ...(gdsDiscPct > 0 ? { diskonPct: gdsDiscPct } : {}),
        }));
        onAddItems(newItems);
      } else {
        const sns = chosenRows.map((s) => String(s.sn));
        const sIds = chosenRows.map((s) => Number(s.id));
        const gross = sns.length * harga;
        const discAmt =
          goodsDiscType === "percent"
            ? Math.round((gross * gdsDiscPct) / 100)
            : Math.min(gross, gdsDiscRawNom);
        onAddItems([
          {
            id: `gds-${Date.now()}-${selectedProduct.id}`,
            item: baseName,
            qty: sns.length,
            satuan,
            harga,
            kind: "GOODS",
            productId: Number(selectedProduct.id),
            warehouseId: selectedWarehouseObj ? Number(selectedWarehouseObj.id) : undefined,
            warehouseName: selectedWarehouseObj ? selectedWarehouseObj.name : undefined,
            sku: selectedProduct.sku || undefined,
            hasSerial: true,
            serialUnitIds: sIds,
            serialNumbers: sns,
            pphMode: goodsPphMode,
            tipePph: pphModeToTipe(goodsPphMode),
            ...(discAmt > 0 ? { diskon: discAmt } : {}),
            ...(gdsDiscPct > 0 ? { diskonPct: gdsDiscPct } : {}),
          },
        ]);
      }
    } else {
      const qty = Math.max(1, Number(goodsQty) || 1);
      const gross = qty * harga;
      const discAmt =
        goodsDiscType === "percent"
          ? Math.round((gross * gdsDiscPct) / 100)
          : Math.min(gross, gdsDiscRawNom);
      onAddItems([
        {
          id: `gds-${Date.now()}-${selectedProduct.id}`,
          item: baseName,
          qty,
          satuan,
          harga,
          kind: "GOODS",
          productId: Number(selectedProduct.id),
          warehouseId: selectedWarehouseObj ? Number(selectedWarehouseObj.id) : undefined,
          warehouseName: selectedWarehouseObj ? selectedWarehouseObj.name : undefined,
          sku: selectedProduct.sku || undefined,
          hasSerial: isSerialProduct,
          pphMode: goodsPphMode,
          tipePph: pphModeToTipe(goodsPphMode),
          ...(discAmt > 0 ? { diskon: discAmt } : {}),
          ...(gdsDiscPct > 0 ? { diskonPct: gdsDiscPct } : {}),
        },
      ]);
    }

    handleClose();
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(v) => !v && handleClose()}>
        <DialogContent scrollable className="sm:max-w-2xl md:max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {mode === "serial"
                ? "Pilih Unit SN Fisik (Surat Jalan)"
                : "Tambah Item (Produk Master / Jasa)"}
            </DialogTitle>
          </DialogHeader>

          <View className="gap-4 py-1">
            {/* Mode Switcher */}
            <View className="flex-row gap-1.5 p-1 rounded-xl bg-muted/40 border border-border">
              <Pressable
                onPress={() => setTab("GOODS")}
                className={`flex-1 flex-row items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg ${
                  tab === "GOODS" ? "bg-card border border-primary/40 shadow-sm" : ""
                }`}
              >
                <Package size={14} color={tab === "GOODS" ? colors.primary : colors.muted} />
                <Text
                  className={`text-xs font-semibold ${
                    tab === "GOODS" ? "text-primary" : "text-muted-foreground"
                  }`}
                >
                  {mode === "serial" ? "Stok & SN" : "Master Stok"}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setTab("BUNDLE")}
                className={`flex-1 flex-row items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg ${
                  tab === "BUNDLE" ? "bg-card border border-primary/40 shadow-sm" : ""
                }`}
              >
                <Layers size={14} color={tab === "BUNDLE" ? colors.primary : colors.muted} />
                <Text
                  className={`text-xs font-semibold ${
                    tab === "BUNDLE" ? "text-primary" : "text-muted-foreground"
                  }`}
                >
                  Paket Produk
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setTab("SERVICE")}
                className={`flex-1 flex-row items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg ${
                  tab === "SERVICE" ? "bg-card border border-primary/40 shadow-sm" : ""
                }`}
              >
                <Wrench size={14} color={tab === "SERVICE" ? colors.primary : colors.muted} />
                <Text
                  className={`text-xs font-semibold ${
                    tab === "SERVICE" ? "text-primary" : "text-muted-foreground"
                  }`}
                >
                  Jasa / Non-Barang
                </Text>
              </Pressable>
            </View>

            {tab === "BUNDLE" ? (
              <View className="gap-3 p-3.5 rounded-xl border border-border bg-card">
                <View className="flex-row items-center gap-2">
                  <Info size={14} color={colors.primary} />
                  <Text className="text-xs text-muted-foreground flex-1">
                    Klik salah satu paket di tabel untuk membuka detail, menyesuaikan barang/harga, lalu menambahkan semua komponennya sekaligus.
                  </Text>
                </View>

                <Input
                  value={bundleSearch}
                  onChangeText={setBundleSearch}
                  placeholder="Cari kode paket, nama paket, atau isi barang..."
                />

                {bundlesLoading ? (
                  <Text className="text-xs text-muted-foreground py-4 text-center">
                    Memuat daftar paket produk...
                  </Text>
                ) : filteredBundles.length === 0 ? (
                  <View className="py-6 px-3 rounded-lg border border-dashed border-border items-center">
                    <Text className="text-xs text-muted-foreground text-center">
                      {bundles.length === 0
                        ? "Belum ada paket produk aktif. Buat terlebih dahulu di Master Data → Master Paket Produk."
                        : "Tidak ada paket yang cocok dengan pencarian."}
                    </Text>
                  </View>
                ) : (
                  <View className="rounded-xl border border-border overflow-hidden">
                    <View className="flex-row items-center bg-muted/40 px-3 py-2 border-b border-border">
                      <Text className="w-24 text-[11px] font-semibold text-muted-foreground">
                        Kode
                      </Text>
                      <Text className="flex-[1.6] text-[11px] font-semibold text-muted-foreground">
                        Nama Paket
                      </Text>
                      <Text className="flex-[2] text-[11px] font-semibold text-muted-foreground">
                        Isi Komponen
                      </Text>
                      {!hidePrice ? (
                        <Text className="w-28 text-right text-[11px] font-semibold text-muted-foreground">
                          Harga Paket
                        </Text>
                      ) : null}
                    </View>
                    <ScrollView style={{ maxHeight: 260 }} nestedScrollEnabled>
                      {filteredBundles.map((b: any) => {
                        const active = String(b.id) === String(selectedBundleId);
                        const itemsArr = Array.isArray(b.items) ? b.items : [];
                        const summaryText = itemsArr
                          .map((it: any) => `${it.qty}x ${it.product?.name || "-"}`)
                          .join(", ");
                        return (
                          <Pressable
                            key={b.id}
                            onPress={() => openBundleDetail(b)}
                            className={`flex-row items-center px-3 py-2.5 border-b border-border/60 ${
                              active ? "bg-primary/5" : "bg-background"
                            }`}
                          >
                            <Text className="w-24 text-xs font-mono text-muted-foreground pr-2">
                              {b.code}
                            </Text>
                            <View className="flex-[1.6] pr-2">
                              <Text className="text-xs font-bold text-foreground" numberOfLines={1}>
                                {b.name}
                              </Text>
                              <Text className="text-[11px] text-muted-foreground">
                                {itemsArr.length} komponen
                              </Text>
                            </View>
                            <Text
                              className="flex-[2] text-[11px] text-muted-foreground pr-2"
                              numberOfLines={2}
                            >
                              {summaryText || "-"}
                            </Text>
                            {!hidePrice ? (
                              <Text className="w-28 text-right text-xs font-bold text-primary">
                                {b.totalPrice != null ? rupiah(b.totalPrice) : "-"}
                              </Text>
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </ScrollView>
                  </View>
                )}

                {selectedBundle && !bundleDetailOpen ? (
                  <View className="flex-row items-center justify-between gap-2 p-2.5 rounded-lg border border-primary/30 bg-primary/5">
                    <View className="flex-1">
                      <Text className="text-xs font-semibold text-foreground">
                        Terpilih: {selectedBundle.name} ({bundleDraftItems.length} komponen
                        {bundleMultiplier > 1 ? ` × ${bundleMultiplier} paket` : ""})
                      </Text>
                      {!hidePrice ? (
                        <Text className="text-[11px] font-bold text-primary">
                          Total: {rupiah(Math.round(bundleDraftTotal))}
                        </Text>
                      ) : null}
                    </View>
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => setBundleDetailOpen(true)}
                    >
                      <Text className="text-xs">Edit Detail</Text>
                    </Button>
                  </View>
                ) : null}
              </View>
            ) : tab === "SERVICE" ? (
              <View className="gap-3 p-3.5 rounded-xl border border-border bg-card">
                <View className="flex-row items-center gap-2">
                  <Info size={14} color={colors.primary} />
                  <Text className="text-xs text-muted-foreground flex-1">
                    Pilih dari Katalog Master Jasa atau ketik manual untuk pemasangan, instalasi, tarik kabel, konfigurasi, atau layanan lainnya.
                  </Text>
                </View>
                {products.some((p) => p.type === "JASA" || p.jenisItem === "Jasa") ? (
                  <FormField label="Pilih dari Katalog Master Jasa (Opsional)">
                    <SearchableSelect
                      value={serviceName}
                      options={products
                        .filter((p) => p.type === "JASA" || p.jenisItem === "Jasa")
                        .map((p) => `${p.nama} (${p.sku})`)}
                      onChange={(val) => {
                        const clean = (val.split(" (")[0] ?? val).trim();
                        const found = products.find(
                          (p) => `${p.nama} (${p.sku})` === val || p.nama === clean || p.sku === clean,
                        );
                        setServiceName(found?.nama || clean);
                        if (found?.satuan) setServiceUnit(found.satuan);
                        const sPrice = found?.hargaBeli ?? found?.purchasePrice ?? found?.price ?? found?.harga ?? 0;
                        if (sPrice > 0) setServicePrice(formatDecimalId(sPrice));
                      }}
                      placeholder="Pilih dari katalog jasa terdaftar..."
                    />
                  </FormField>
                ) : null}
                <FormField label="Deskripsi Jasa / Pekerjaan (Atau Ketik Bebas)" required>
                  <Input
                    value={serviceName}
                    onChangeText={setServiceName}
                    placeholder="Contoh: Jasa Instalasi & Pemasangan Kamera CCTV"
                  />
                </FormField>
                <View className="flex-row gap-2">
                  <View className="w-24">
                    <FormField label="Qty">
                      <Input
                        value={serviceQty}
                        onChangeText={setServiceQty}
                        keyboardType="numeric"
                      />
                    </FormField>
                  </View>
                  <View className="w-28">
                    <FormField label="Satuan">
                      <Input
                        value={serviceUnit}
                        onChangeText={setServiceUnit}
                        placeholder="Lot / Titik"
                      />
                    </FormField>
                  </View>
                  {!hidePrice ? (
                    <View className="flex-1">
                      <FormField label="Harga Satuan (Rp)">
                        <Input
                          value={servicePrice}
                          onChangeText={(v) => setServicePrice(formatDecimalId(v))}
                          keyboardType="decimal-pad"
                          placeholder="1.500.000"
                        />
                      </FormField>
                    </View>
                  ) : null}
                </View>

                {!hidePrice ? (
                <View className="gap-1.5 pt-1">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-xs text-muted-foreground font-medium">Diskon Item Ini (Opsional)</Text>
                    <View className="flex-row rounded-lg bg-panel p-0.5 border border-border">
                      {([
                        { id: "percent", label: "Persen (%)" },
                        { id: "nominal", label: "Nominal (Rp)" },
                      ] as const).map((opt) => {
                        const active = serviceDiscType === opt.id;
                        const srvGross = Math.round((Math.max(1, Number(serviceQty) || 1)) * parseDecimalId(servicePrice));
                        const srvPct = Math.min(100, Math.max(0, parseFloat(serviceDiscInput.replace(",", ".")) || 0));
                        const srvAmt = serviceDiscType === "percent" ? Math.round((srvGross * srvPct) / 100) : Math.min(srvGross, Number(String(serviceDiscInput).replace(/\D/g, "")) || 0);
                        return (
                          <Pressable
                            key={opt.id}
                            onPress={() => {
                              if (active) return;
                              if (opt.id === "nominal") setServiceDiscInput(srvAmt > 0 ? formatThousands(srvAmt) : "");
                              else setServiceDiscInput(srvGross > 0 && srvAmt > 0 ? String(Math.round((srvAmt / srvGross) * 1000) / 10) : "");
                              setServiceDiscType(opt.id);
                            }}
                            className={`h-6 px-2.5 rounded-md items-center justify-center ${active ? "bg-primary" : ""}`}
                          >
                            <Text className={`text-xs ${active ? "text-primary-foreground font-semibold" : "text-muted-foreground"}`}>
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                  <Input
                    value={serviceDiscInput}
                    onChangeText={(v) =>
                      setServiceDiscInput(serviceDiscType === "percent" ? v.replace(/[^\d.,]/g, "") : formatThousands(v))
                    }
                    keyboardType="numeric"
                    placeholder={serviceDiscType === "percent" ? "Contoh: 10" : "Contoh: 250.000"}
                  />
                </View>
                ) : null}

                {!hidePrice ? (
                <View className="gap-1.5 pt-1">
                  <Text className="text-xs text-muted-foreground font-medium">Tarif Pajak PPh Jasa</Text>
                  <View className="flex-row items-center gap-1.5 flex-wrap">
                    {([
                      { id: "none", label: "Non-PPh" },
                      { id: "pph21", label: "PPh 21 (0.5%)" },
                      { id: "pph23", label: "PPh 23 (2%)" },
                      { id: "pph4_2", label: "PPh 4(2) (1.75%)" },
                      { id: "pph22", label: "PPh 22 (1.5%)" },
                    ] as const).map((opt) => {
                      const active = servicePphMode === opt.id;
                      return (
                        <Pressable
                          key={opt.id}
                          onPress={() => setServicePphMode(opt.id)}
                          className={`px-2 py-1 rounded-md border ${
                            active ? "bg-primary/10 border-primary" : "bg-muted/40 border-border/60"
                          }`}
                        >
                          <Text className={`text-xs ${active ? "text-primary font-bold" : "text-muted-foreground"}`}>
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
                ) : null}
              </View>
            ) : (
              <View className="gap-3.5">
                {/* Scanner Barcode Langsung (Hanya saat Surat Jalan / Mode Serial) */}
                {mode === "serial" ? (
                  <View className="p-3 rounded-xl border border-primary/40 bg-primary/5 gap-2.5">
                    <View className="gap-2">
                      <View className="flex-row items-start gap-1.5">
                        <ScanLine size={16} color={colors.primary} style={{ marginTop: 1, flexShrink: 0 }} />
                        <Text className="flex-1 text-xs font-bold text-primary">
                          Scan Barcode / SN Langsung (Auto-Pilih Produk)
                        </Text>
                      </View>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 self-start px-2.5 flex-row items-center gap-1 bg-background"
                        onPress={() => setMultiScanModalOpen(true)}
                      >
                        <ClipboardList size={12} color={colors.text} />
                        <Text className="text-[11px] font-medium">Paste / Multi-Scan Banyak SN</Text>
                      </Button>
                    </View>

                    <View className="gap-2">
                      <View className="w-full bg-background border border-border focus:border-primary rounded-lg flex-row items-center px-2.5 h-10">
                        <ScanLine size={15} color={colors.muted} style={{ marginRight: 6 }} />
                        <TextInput
                          ref={scanInputRef}
                          value={scanInput}
                          onChangeText={setScanInput}
                          onSubmitEditing={() => processScannedText(scanInput)}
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
                        className="h-10 w-full px-3.5 bg-primary"
                        disabled={!scanInput.trim()}
                        onPress={() => processScannedText(scanInput)}
                      >
                        <Text className="text-xs text-white font-semibold">Scan / Select</Text>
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
                        <Pressable onPress={() => setScanFeedback(null)} hitSlop={6}>
                          <Text className="text-[11px] text-muted-foreground font-bold">✕</Text>
                        </Pressable>
                      </View>
                    )}
                  </View>
                ) : null}

                <FormField label="Pilih Produk dari Master Stok" required>
                  <ProductSelect
                    productId={selectedProductId}
                    onChange={(p) => {
                      if (p) {
                        setSelectedProductId(String(p.id));
                        setSelectedWarehouseId("");
                        setSelectedSerialIds([]);
                        setScanInput("");
                        setScanFeedback(null);
                        setMultiScanText("");
                        setCustomItemLabel(String(p.nama || p.name || ""));
                        setGoodsUnit(String(p.satuan || p.unit || "Unit"));
                        const rawPrice = Number(
                          p.hargaJual || p.price || p.harga || p.hargaBeli || p.purchasePrice || 0,
                        );
                        setGoodsPrice(rawPrice > 0 ? formatDecimalId(rawPrice) : "");
                      } else {
                        setSelectedProductId("");
                        setSelectedWarehouseId("");
                        setSelectedSerialIds([]);
                        setCustomItemLabel("");
                        setGoodsUnit("Unit");
                        setGoodsPrice("");
                      }
                    }}
                    placeholder="Cari / pilih kamera, NVR, perangkat, atau material..."
                  />
                </FormField>

                {selectedProduct && (
                  <View className="p-3 rounded-xl border border-border bg-card gap-3">
                    <View className="flex-row items-center justify-between flex-wrap gap-2">
                      <View className="flex-row items-center gap-2 flex-wrap">
                        <StatusBadge status={selectedProduct.sku || "SKU"} />
                        <StatusBadge
                          status={
                            selectedProduct.berSN
                              ? "Barang Ber-SN (Unik per Unit)"
                              : "Barang Non-SN"
                          }
                        />
                      </View>
                      {mode === "serial" && selectedProduct.berSN && (
                        <Button
                          size="sm"
                          variant="outline"
                          onPress={() => setBatchRegisterOpen(true)}
                        >
                          <Plus size={14} color={colors.text} />
                          <Text className="text-xs">Tambah / Registrasi SN Baru</Text>
                        </Button>
                      )}
                    </View>

                    <View className="gap-2.5">
                      <FormField label="Nama Tampilan di Dokumen">
                        <Input
                          value={customItemLabel}
                          onChangeText={setCustomItemLabel}
                        />
                      </FormField>
                      <View className="flex-row gap-2">
                        <View className={hidePrice ? "flex-1" : "w-28"}>
                          <FormField label="Satuan">
                            <Input value={goodsUnit} onChangeText={setGoodsUnit} />
                          </FormField>
                        </View>
                        {!hidePrice ? (
                          <View className="flex-1">
                            <FormField label="Harga Satuan (Rp)">
                              <Input
                                value={goodsPrice}
                                onChangeText={(v) => setGoodsPrice(formatDecimalId(v))}
                                keyboardType="decimal-pad"
                                placeholder="0"
                              />
                            </FormField>
                          </View>
                        ) : null}
                      </View>
                    </View>

                    {!hidePrice && parseDecimalId(goodsPrice) <= 0 ? (
                      <View className="flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-lg border bg-danger/10 border-danger/30">
                        <AlertCircle size={13} color={colors.danger} />
                        <Text className="text-xs text-danger font-medium flex-1">
                          Harga barang masih Rp 0 (barang baru / belum ada harga di katalog). Pastikan mengisi harga satuan.
                        </Text>
                      </View>
                    ) : null}

                    {!hidePrice ? (
                    <View className="gap-1.5">
                      <View className="flex-row items-center justify-between">
                        <Text className="text-xs text-muted-foreground font-medium">Diskon Item Ini (Opsional)</Text>
                        <View className="flex-row rounded-lg bg-panel p-0.5 border border-border">
                          {([
                            { id: "percent", label: "Persen (%)" },
                            { id: "nominal", label: "Nominal (Rp)" },
                          ] as const).map((opt) => {
                            const active = goodsDiscType === opt.id;
                            const gdsQtyNum = Math.max(1, Number(goodsQty) || 1);
                            const gdsPriceNum = parseDecimalId(goodsPrice);
                            const gdsGross = gdsQtyNum * gdsPriceNum;
                            const gdsPct = Math.min(100, Math.max(0, parseFloat(goodsDiscInput.replace(",", ".")) || 0));
                            const gdsAmt = goodsDiscType === "percent" ? Math.round((gdsGross * gdsPct) / 100) : Math.min(gdsGross, Number(String(goodsDiscInput).replace(/\D/g, "")) || 0);
                            return (
                              <Pressable
                                key={opt.id}
                                onPress={() => {
                                  if (active) return;
                                  if (opt.id === "nominal") setGoodsDiscInput(gdsAmt > 0 ? formatThousands(gdsAmt) : "");
                                  else setGoodsDiscInput(gdsGross > 0 && gdsAmt > 0 ? String(Math.round((gdsAmt / gdsGross) * 1000) / 10) : "");
                                  setGoodsDiscType(opt.id);
                                }}
                                className={`h-6 px-2.5 rounded-md items-center justify-center ${active ? "bg-primary" : ""}`}
                              >
                                <Text className={`text-xs ${active ? "text-primary-foreground font-semibold" : "text-muted-foreground"}`}>
                                  {opt.label}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                      <Input
                        value={goodsDiscInput}
                        onChangeText={(v) =>
                          setGoodsDiscInput(goodsDiscType === "percent" ? v.replace(/[^\d.,]/g, "") : formatThousands(v))
                        }
                        keyboardType="numeric"
                        placeholder={goodsDiscType === "percent" ? "Contoh: 10" : "Contoh: 250.000"}
                      />
                      {(() => {
                        const gdsQtyNum = Math.max(1, Number(goodsQty) || 1);
                        const gdsPriceNum = parseDecimalId(goodsPrice);
                        const gdsGross = gdsQtyNum * gdsPriceNum;
                        const gdsPct = Math.min(100, Math.max(0, parseFloat(goodsDiscInput.replace(",", ".")) || 0));
                        const gdsAmt = goodsDiscType === "percent" ? Math.round((gdsGross * gdsPct) / 100) : Math.min(gdsGross, Number(String(goodsDiscInput).replace(/\D/g, "")) || 0);
                        if (gdsAmt <= 0) return null;
                        return (
                          <Text className="text-[11px] text-muted-foreground">
                            {goodsDiscType === "percent"
                              ? `Potongan ${rupiah(gdsAmt)} untuk ${gdsQtyNum} ${goodsUnit}`
                              : `Setara ${gdsGross > 0 ? Math.round((gdsAmt / gdsGross) * 1000) / 10 : 0}% dari nilai baris`}
                          </Text>
                        );
                      })()}
                    </View>
                    ) : null}

                    {!hidePrice ? (
                    <View className="gap-1.5">
                      <Text className="text-xs text-muted-foreground font-medium">Tarif Pajak PPh Barang</Text>
                      <View className="flex-row items-center gap-1.5 flex-wrap">
                        {([
                          { id: "none", label: "Non-PPh" },
                          { id: "pph21", label: "PPh 21 (0.5%)" },
                          { id: "pph23", label: "PPh 23 (2%)" },
                          { id: "pph4_2", label: "PPh 4(2) (1.75%)" },
                          { id: "pph22", label: "PPh 22 (1.5%)" },
                        ] as const).map((opt) => {
                          const active = goodsPphMode === opt.id;
                          return (
                            <Pressable
                              key={opt.id}
                              onPress={() => setGoodsPphMode(opt.id)}
                              className={`px-2 py-1 rounded-md border ${
                                active ? "bg-primary/10 border-primary" : "bg-muted/40 border-border/60"
                              }`}
                            >
                              <Text className={`text-xs ${active ? "text-primary font-bold" : "text-muted-foreground"}`}>
                                {opt.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                    ) : null}

                    {warehouseStockOptions.length > 0 ? (
                      <FormField
                        label="Gudang Asal (Opsional)"
                        hint={
                          selectedProduct.berSN
                            ? "Memfilter daftar SN yang tersedia di gudang tersebut"
                            : "Stok Non-SN akan dipotong dari gudang ini saat Surat Jalan dikirim"
                        }
                      >
                        <SearchableSelect
                          value={
                            selectedWarehouseObj
                              ? `${selectedWarehouseObj.name} (${selectedWarehouseObj.qty} ${goodsUnit || selectedProduct.satuan || "unit"})`
                              : "Semua / Otomatis"
                          }
                          options={[
                            "Semua / Otomatis",
                            ...warehouseStockOptions.map(
                              (w) =>
                                `${w.name} (${w.qty} ${goodsUnit || selectedProduct.satuan || "unit"})`,
                            ),
                          ]}
                          onChange={(val) => {
                            if (val === "Semua / Otomatis") {
                              setSelectedWarehouseId("");
                              return;
                            }
                            const found = warehouseStockOptions.find(
                              (w) =>
                                `${w.name} (${w.qty} ${goodsUnit || selectedProduct.satuan || "unit"})` ===
                                val,
                            );
                            setSelectedWarehouseId(found ? found.id : "");
                          }}
                        />
                        {selectedWarehouseObj &&
                        !selectedProduct.berSN &&
                        (Math.max(1, Number(goodsQty) || 1) > selectedWarehouseObj.qty) ? (
                          <View className="mt-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-2">
                            <Text className="text-[11px] text-amber-700 dark:text-amber-400">
                              Stok di {selectedWarehouseObj.name} hanya {selectedWarehouseObj.qty}{" "}
                              {goodsUnit || selectedProduct.satuan || "unit"} (kurang{" "}
                              {Math.max(0, (Math.max(1, Number(goodsQty) || 1)) - selectedWarehouseObj.qty)}). Anda tetap bisa menambahkan item ini, namun saat kirim Surat Jalan perlu transfer stok atau bagi ke 2 baris gudang.
                            </Text>
                          </View>
                        ) : null}
                      </FormField>
                    ) : null}

                    {mode !== "serial" || !selectedProduct.berSN ? (
                      <View className="flex-row items-center gap-3 pt-1">
                        <View className="w-32">
                          <FormField label="Jumlah (Qty)" required>
                            <Input
                              value={goodsQty}
                              onChangeText={setGoodsQty}
                              keyboardType="numeric"
                            />
                          </FormField>
                        </View>
                        {selectedProduct.berSN ? (
                          <View className="flex-1 p-2.5 rounded-lg bg-muted/40 border border-border">
                            <Text className="text-xs text-muted-foreground">
                              ℹ️ Barang Ber-SN. Unit SN fisik gudang dialokasikan saat penerbitan Surat Jalan.
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    ) : (
                      <View className="gap-3 pt-2 border-t border-border">
                        <View className="gap-1.5">
                          <Text className="text-xs font-semibold text-foreground">
                            Cara Memasukkan SN ke Daftar Item:
                          </Text>
                          <View className="flex-row gap-2 flex-wrap">
                            <Pressable
                              onPress={() => setSplitMode("PER_SN")}
                              className={`flex-1 min-w-[150px] p-2.5 rounded-lg border ${
                                splitMode === "PER_SN"
                                  ? "border-primary bg-primary/10"
                                  : "border-border bg-background"
                              }`}
                            >
                              <Text
                                className={`text-xs font-bold ${
                                  splitMode === "PER_SN" ? "text-primary" : "text-foreground"
                                }`}
                              >
                                1 SN = 1 Item (Satuan)
                              </Text>
                              <Text className="text-[11px] text-muted-foreground mt-0.5">
                                Setiap kamera dengan SN unik masuk sebagai 1 baris item tersendiri (Qty 1).
                              </Text>
                            </Pressable>
                            <Pressable
                              onPress={() => setSplitMode("COMBINED")}
                              className={`flex-1 min-w-[150px] p-2.5 rounded-lg border ${
                                splitMode === "COMBINED"
                                  ? "border-primary bg-primary/10"
                                  : "border-border bg-background"
                              }`}
                            >
                              <Text
                                className={`text-xs font-bold ${
                                  splitMode === "COMBINED" ? "text-primary" : "text-foreground"
                                }`}
                              >
                                Banyak Sekaligus (1 Baris)
                              </Text>
                              <Text className="text-[11px] text-muted-foreground mt-0.5">
                                Gabung semua SN terpilih dalam 1 baris item ({selectedSerialIds.length || "N"} unit).
                              </Text>
                            </Pressable>
                            <Pressable
                              onPress={() => setSplitMode("QTY_ONLY")}
                              className={`flex-1 min-w-[150px] p-2.5 rounded-lg border ${
                                splitMode === "QTY_ONLY"
                                  ? "border-primary bg-primary/10"
                                  : "border-border bg-background"
                              }`}
                            >
                              <Text
                                className={`text-xs font-bold ${
                                  splitMode === "QTY_ONLY" ? "text-primary" : "text-foreground"
                                }`}
                              >
                                Input Qty Saja (Tanpa Scan)
                              </Text>
                              <Text className="text-[11px] text-muted-foreground mt-0.5">
                                Kirim dulu tanpa scan, nomor SN diinput nanti saat edit surat jalan.
                              </Text>
                            </Pressable>
                          </View>
                        </View>

                        {splitMode === "QTY_ONLY" ? (
                          <View className="gap-2.5 pt-1">
                            <View className="flex-row items-center gap-3">
                              <View className="w-32">
                                <FormField label="Jumlah (Qty)" required>
                                  <Input
                                    value={goodsQty}
                                    onChangeText={setGoodsQty}
                                    keyboardType="numeric"
                                    placeholder="Contoh: 5"
                                  />
                                </FormField>
                              </View>
                              <View className="flex-1 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
                                <Text className="text-xs text-amber-700 dark:text-amber-300 leading-relaxed font-medium">
                                  Barang ber-SN ini akan ditambahkan dengan jumlah Qty saja tanpa nomor seri. Surat jalan dapat langsung dikirim, dan nomor seri (SN) fisik dapat dilengkapi belakangan saat edit surat jalan.
                                </Text>
                              </View>
                            </View>
                          </View>
                        ) : (
                          <>
                            <View className="flex-row items-end gap-2 flex-wrap">
                              <View className="flex-1 min-w-[160px]">
                                <FormField
                                  label={`Daftar Unit SN (${selectedSerialIds.length > 0 ? `${selectedSerialIds.length} Terpilih · ` : ""}${availableFifoSerials.length} Di Gudang dari ${productSerials.length} unit)`}
                                >
                                  <Input
                                    value={snSearch}
                                    onChangeText={setSnSearch}
                                    placeholder="Cari nomor SN / gudang..."
                                  />
                                </FormField>
                              </View>
                              <View className="w-20">
                                <FormField label="Jml FIFO">
                                  <Input
                                    value={fifoCountInput}
                                    onChangeText={setFifoCountInput}
                                    keyboardType="numeric"
                                  />
                                </FormField>
                              </View>
                              <Button size="sm" variant="outline" onPress={handleAutoPickFifo}>
                                <Zap size={14} color={colors.primary} />
                                <Text className="text-xs">Pilih FIFO</Text>
                              </Button>
                              {selectedSerialIds.length > 0 && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onPress={() => setSelectedSerialIds([])}
                                >
                                  <Text className="text-xs">Reset ({selectedSerialIds.length})</Text>
                                </Button>
                              )}
                            </View>

                            <ScrollView nestedScrollEnabled className="max-h-56 rounded-lg border border-border bg-background">
                              {productSerials.length === 0 ? (
                                <View className="p-5 items-center gap-2">
                                  <Text className="text-xs text-muted-foreground text-center">
                                    Belum ada unit Serial Number (SN) terdaftar untuk {selectedProduct.nama}.
                                  </Text>
                                  <Button
                                    size="sm"
                                    onPress={() => setBatchRegisterOpen(true)}
                                  >
                                    <Plus size={14} color={colors.background} />
                                    <Text className="text-xs">Tambah Daftar SN Sekarang</Text>
                                  </Button>
                                </View>
                              ) : (
                                productSerials.map((snRow, idx) => {
                                  const idNum = Number(snRow.id);
                                  const checked = selectedSerialIds.includes(idNum);
                                  const avail = getSerialAvailability(snRow);
                                  return (
                                    <Pressable
                                      key={snRow.id}
                                      disabled={!avail.selectable}
                                      onPress={() => toggleSerial(idNum)}
                                      className={`flex-row items-start gap-2.5 px-3 py-2.5 border-b border-border ${
                                        checked
                                          ? "bg-primary/10"
                                          : !avail.selectable
                                          ? "opacity-50 bg-muted/20"
                                          : ""
                                      }`}
                                    >
                                      <View
                                        className={`w-4 h-4 mt-0.5 rounded items-center justify-center border shrink-0 ${
                                          checked
                                            ? "bg-primary border-primary"
                                            : "border-border"
                                        }`}
                                      >
                                        {checked && <Check size={11} color="#ffffff" />}
                                      </View>
                                      <View className="flex-1 min-w-0 gap-1">
                                        <Text className="text-xs font-mono font-bold text-foreground">
                                          {snRow.sn}
                                        </Text>
                                        <View className="flex-row flex-wrap items-center justify-between gap-1.5">
                                          <Text className="text-[11px] text-muted-foreground flex-1 min-w-[120px]">
                                            #{idx + 1} · {snRow.gudang || "Gudang Utama"}
                                          </Text>
                                          <StatusBadge status={avail.badge} />
                                        </View>
                                      </View>
                                    </Pressable>
                                  );
                                })
                              )}
                            </ScrollView>
                          </>
                        )}
                      </View>
                    )}
                  </View>
                )}
              </View>
            )}
          </View>

          <DialogFooter>
            <Button variant="outline" onPress={handleClose}>
              <Text>Batal</Text>
            </Button>
            <Button onPress={handleConfirmAdd}>
              <Plus size={15} color={colors.background} />
              <Text>
                {tab === "BUNDLE"
                  ? selectedBundle
                    ? `Tambah Paket (${bundleDraftItems.length} Komponen)`
                    : "Tambah Paket Produk"
                  : tab === "SERVICE"
                  ? "Tambah Jasa / Non-Barang"
                  : mode === "serial" && selectedProduct?.berSN
                  ? splitMode === "QTY_ONLY"
                    ? `Tambah ${Number(goodsQty) || 1} Unit (SN Menyusul)`
                    : splitMode === "PER_SN"
                    ? `Tambah ${selectedSerialIds.length} Item per-SN`
                    : `Tambah 1 Baris (${selectedSerialIds.length} SN)`
                  : "Tambah Barang Stok"}
              </Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bundleDetailOpen && !!selectedBundle} onOpenChange={setBundleDetailOpen}>
        <DialogContent scrollable className="sm:max-w-2xl md:max-w-3xl max-h-[90vh]">
          <DialogHeader>
            <DialogTitle>
              Detail & Sesuaikan Paket: {selectedBundle?.name || ""}
            </DialogTitle>
          </DialogHeader>
          <View className="gap-4 py-1">
            <View className="flex-row flex-wrap gap-3">
              <View className="w-32">
                <FormField label="Jumlah Paket">
                  <Input
                    value={bundleQtyInput}
                    onChangeText={(v) => setBundleQtyInput(v.replace(/[^\d]/g, ""))}
                    keyboardType="numeric"
                    placeholder="1"
                  />
                </FormField>
              </View>
              <View className="flex-1 min-w-[180px]">
                <FormField label="Gudang Sumber Default (Opsional)">
                  <SearchableSelect
                    value={bundleWarehouseObj?.name || ""}
                    options={((data.warehouses ?? []) as any[]).map((w) =>
                      String(w.nama || w.name || ""),
                    )}
                    onChange={(val) => {
                      const found = ((data.warehouses ?? []) as any[]).find(
                        (w) => String(w.nama || w.name || "") === val,
                      );
                      setBundleWarehouseId(found ? String(found.id) : "");
                    }}
                    placeholder="Pilih gudang asal barang..."
                  />
                </FormField>
              </View>
            </View>

            <View className="gap-2.5 p-3 rounded-xl border border-border bg-muted/20">
              <View className="flex-row items-center justify-between gap-2">
                <Text className="text-xs font-semibold text-foreground">
                  Komponen Barang & Harga ({bundleDraftItems.length} item
                  {bundleMultiplier > 1 ? ` × ${bundleMultiplier} paket` : ""})
                </Text>
                {!hidePrice ? (
                  <Text className="text-xs font-bold text-primary">
                    Total: {rupiah(Math.round(bundleDraftTotal))}
                  </Text>
                ) : null}
              </View>

              <ProductSelect
                value=""
                filterNonService={false}
                onChange={handleAddBundleExtraProduct}
                placeholder="+ Tambah barang/jasa lain ke paket ini..."
              />

              <ScrollView
                style={{ maxHeight: 280 }}
                nestedScrollEnabled
                contentContainerStyle={{ gap: 8 }}
              >
                {bundleDraftItems.map((it, idx) => (
                  <View
                    key={it.key}
                    className="p-2.5 rounded-lg border border-border bg-card gap-2"
                  >
                    <View className="flex-row items-start justify-between gap-2">
                      <View className="flex-1">
                        <Text className="text-xs font-semibold text-foreground">
                          {idx + 1}. {it.name}
                        </Text>
                        <Text className="text-[11px] text-muted-foreground">
                          {it.sku || "-"} · {it.brand || "Tanpa Brand"} ·{" "}
                          {it.isService ? "Jasa" : it.hasSerial ? "Ber-SN" : "Non-SN"}
                        </Text>
                      </View>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7 rounded-lg"
                        onPress={() =>
                          setBundleDraftItems((prev) => prev.filter((x) => x.key !== it.key))
                        }
                      >
                        <Trash2 size={14} color={colors.danger} />
                      </Button>
                    </View>
                    <View className="flex-row flex-wrap gap-2">
                      <View className="w-28">
                        <Text className="text-[11px] text-muted-foreground mb-1">
                          Qty / Paket ({it.unit})
                        </Text>
                        <Input
                          value={it.qty}
                          onChangeText={(v) =>
                            setBundleDraftItems((prev) =>
                              prev.map((x) => (x.key === it.key ? { ...x, qty: v } : x)),
                            )
                          }
                          keyboardType="numeric"
                          placeholder="1"
                        />
                      </View>
                      {!hidePrice ? (
                        <View className="flex-1 min-w-[160px]">
                          <Text className="text-[11px] text-muted-foreground mb-1">
                            Harga Satuan (Rp)
                          </Text>
                          <Input
                            value={it.unitPrice}
                            onChangeText={(v) =>
                              setBundleDraftItems((prev) =>
                                prev.map((x) =>
                                  x.key === it.key
                                    ? { ...x, unitPrice: formatDecimalId(v) }
                                    : x,
                                ),
                              )
                            }
                            keyboardType="numeric"
                            placeholder="0"
                          />
                        </View>
                      ) : null}
                    </View>
                  </View>
                ))}
              </ScrollView>

              {mode === "serial" ? (
                <Text className="text-[11px] text-muted-foreground">
                  Catatan: Barang ber-SN akan masuk sebagai Qty dulu; nomor seri (SN) fisik bisa dipilih pada tiap baris setelah ditambahkan.
                </Text>
              ) : null}
            </View>
          </View>
          <DialogFooter>
            <Button variant="outline" onPress={() => setBundleDetailOpen(false)}>
              <Text>Kembali ke Daftar</Text>
            </Button>
            <Button
              disabled={bundleDraftItems.length === 0}
              onPress={handleConfirmAdd}
            >
              <Plus size={15} color={colors.background} />
              <Text>Tambah Paket ({bundleDraftItems.length} Komponen)</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {selectedProduct && (
        <BatchSerialRegisterModal
          open={batchRegisterOpen}
          onClose={() => setBatchRegisterOpen(false)}
          defaultProductId={String(selectedProduct.id)}
          onSuccess={async (createdUnits) => {
            await reload();
            if (Array.isArray(createdUnits) && createdUnits.length > 0) {
              const newIds = createdUnits
                .map((u: any) => Number(u.id))
                .filter((n) => !Number.isNaN(n));
              setSelectedSerialIds((prev) => Array.from(new Set([...prev, ...newIds])));
            }
          }}
        />
      )}

      {/* Dialog Multi-Scan / Paste SN Sekaligus */}
      <Dialog open={multiScanModalOpen} onOpenChange={setMultiScanModalOpen}>
        <DialogContent className="max-w-md w-full">
          <DialogHeader>
            <DialogTitle className="flex-row items-center gap-2">
              <ScanLine size={18} color={colors.primary} />
              <Text className="text-base font-bold text-foreground">
                Multi-Scan / Paste Daftar SN Sekaligus
              </Text>
            </DialogTitle>
          </DialogHeader>
          <View className="gap-3 py-2">
            <Text className="text-xs text-muted-foreground">
              Scan barcode satu per satu secara beruntun (scanner otomatis enter), atau paste daftar SN yang disalin dari dokumen/catatan fisik:
            </Text>
            <Textarea
              value={multiScanText}
              onChangeText={setMultiScanText}
              placeholder={`Contoh:\nUNV-0001\nUNV-0002\nUNV-0003`}
              numberOfLines={6}
              style={{ minHeight: 120, fontFamily: "monospace", fontSize: 12 }}
            />
            {multiScanAnalysis && (
              <View className="bg-panel/70 border border-border/80 rounded-lg p-2.5 gap-2">
                <View className="flex-row items-center gap-1.5 flex-wrap">
                  <View className="bg-muted px-2 py-0.5 rounded">
                    <Text className="text-[11px] font-semibold text-foreground">
                      Di-scan: {multiScanAnalysis.rawCount}
                    </Text>
                  </View>
                  <View className="bg-primary/10 px-2 py-0.5 rounded">
                    <Text className="text-[11px] font-bold text-primary">
                      {multiScanAnalysis.tokens.length} SN Unik
                    </Text>
                  </View>
                  {multiScanAnalysis.inputDuplicateCount > 0 && (
                    <View className="bg-amber-500/15 px-2 py-0.5 rounded">
                      <Text className="text-[11px] font-bold text-amber-600">
                        {multiScanAnalysis.inputDuplicateCount} Duplikat
                      </Text>
                    </View>
                  )}
                  <View className="bg-emerald-500/10 px-2 py-0.5 rounded">
                    <Text className="text-[11px] font-bold text-emerald-600">
                      {multiScanAnalysis.matchedAvailable.length} Cocok & Siap Select
                    </Text>
                  </View>
                  {multiScanAnalysis.alreadySelected.length > 0 && (
                    <View className="bg-muted px-2 py-0.5 rounded">
                      <Text className="text-[11px] text-muted-foreground">
                        {multiScanAnalysis.alreadySelected.length} Sudah terpilih
                      </Text>
                    </View>
                  )}
                  {multiScanAnalysis.notFound.length > 0 && (
                    <View className="bg-danger/10 px-2 py-0.5 rounded">
                      <Text className="text-[11px] font-bold text-danger">
                        {multiScanAnalysis.notFound.length} Tidak ada di stok
                      </Text>
                    </View>
                  )}
                  {multiScanAnalysis.unavailable.length > 0 && (
                    <View className="bg-amber-500/10 px-2 py-0.5 rounded">
                      <Text className="text-[11px] font-bold text-amber-600">
                        {multiScanAnalysis.unavailable.length} Tidak tersedia
                      </Text>
                    </View>
                  )}
                </View>

                {multiScanAnalysis.inputDuplicates.length > 0 && (
                  <View className="flex-row items-center justify-between gap-2 flex-wrap">
                    <Text className="text-[10px] text-amber-600 font-mono flex-1">
                      Duplikat input: {multiScanAnalysis.inputDuplicates.slice(0, 6).map((d) => `${d.sn} (${d.count}x)`).join(", ")}
                      {multiScanAnalysis.inputDuplicates.length > 6 ? ` (+${multiScanAnalysis.inputDuplicates.length - 6})` : ""}
                    </Text>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-6 px-2"
                      onPress={() => setMultiScanText((prev) => dedupeSerialText(prev))}
                    >
                      <Text className="text-[10px]">Hapus Duplikat</Text>
                    </Button>
                  </View>
                )}
                {multiScanAnalysis.matchedAvailable.length > 0 && (
                  <Text className="text-[11px] text-emerald-600 font-medium">
                    ✓ Klik &quot;Terapkan Selection&quot; untuk langsung memilih semua unit ini.
                  </Text>
                )}
              </View>
            )}
          </View>
          <DialogFooter className="flex-row justify-end gap-2">
            <Button variant="outline" onPress={() => setMultiScanModalOpen(false)}>
              <Text>Batal</Text>
            </Button>
            <Button
              className="bg-primary"
              disabled={!multiScanAnalysis || multiScanAnalysis.matchedAvailable.length === 0}
              onPress={() => {
                if (multiScanAnalysis && multiScanAnalysis.matchedAvailable.length > 0) {
                  const newSet = new Set(selectedSerialIds);
                  multiScanAnalysis.matchedAvailable.forEach((id) => newSet.add(id));
                  setSelectedSerialIds(Array.from(newSet));
                  playScanBeep(true);
                  toast(`${multiScanAnalysis.matchedAvailable.length} unit SN berhasil diselect.`);
                  setMultiScanText("");
                  setMultiScanModalOpen(false);
                }
              }}
            >
              <Text className="text-white font-semibold">
                Terapkan Selection ({multiScanAnalysis?.matchedAvailable.length ?? 0} SN)
              </Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

type BatchModalProps = {
  open: boolean;
  onClose: () => void;
  defaultProductId?: string;
  allowNonSerial?: boolean;
  onSuccess?: (createdUnits: any[]) => void;
};

export function BatchSerialRegisterModal({
  open,
  onClose,
  defaultProductId,
  allowNonSerial = false,
  onSuccess,
}: BatchModalProps) {
  const { data, can, reload, refreshModule, toast } = useApp();
  const canPrice = can("products", "P");

  React.useEffect(() => {
    if (!open) return;
    if (!data.products || data.products.length === 0) void refreshModule("products");
    if (!data.warehouses || data.warehouses.length === 0) void refreshModule("warehouses");
    if (!data.serials || data.serials.length === 0) void refreshModule("serials");
  }, [open, data.products, data.warehouses, data.serials, refreshModule]);

  const availableProducts = React.useMemo(
    () =>
      ((data.products ?? []) as any[]).filter((p) => {
        if (p.type === "JASA" || p.jenisItem === "Jasa") return false;
        return allowNonSerial ? true : Boolean(p.berSN || p.hasSerial);
      }),
    [data.products, allowNonSerial],
  );
  const warehouses = React.useMemo(() => (data.warehouses ?? []) as any[], [data.warehouses]);

  const [productId, setProductId] = React.useState<string>(defaultProductId || "");
  const [warehouseId, setWarehouseId] = React.useState<string>(
    warehouses[0]?.id ? String(warehouses[0].id) : "1",
  );
  const [genPrefix, setGenPrefix] = React.useState(() => {
    const found = availableProducts.find((p) => String(p.id) === String(defaultProductId));
    return found?.sku ? `${found.sku}-` : "UNV-CAM-";
  });
  const [genCount, setGenCount] = React.useState("10");
  const [snText, setSnText] = React.useState("");
  const [nonSnQty, setNonSnQty] = React.useState("1");
  const [nonSnCost, setNonSnCost] = React.useState("");
  const [nonSnNote, setNonSnNote] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const [prevSyncKey, setPrevSyncKey] = React.useState<string>("");
  const currentSyncKey = open ? `${open}:${defaultProductId || ""}` : "";
  if (open && currentSyncKey !== prevSyncKey) {
    setPrevSyncKey(currentSyncKey);
    const nextPid = defaultProductId || "";
    setProductId(nextPid);
    const found = availableProducts.find((p) => String(p.id) === String(nextPid));
    setGenPrefix(found?.sku ? `${found.sku}-` : "UNV-CAM-");
    const masterCost = Number(found?.avgCost || found?.hargaBeli || found?.purchasePrice || 0);
    setNonSnCost(masterCost > 0 ? formatDecimalId(String(masterCost)) : "");
    setNonSnQty("1");
    setNonSnNote("");
    if (warehouses[0]?.id && !warehouses.some((w) => String(w.id) === String(warehouseId))) {
      setWarehouseId(String(warehouses[0].id));
    }
  } else if (!open && prevSyncKey !== "") {
    setPrevSyncKey("");
  }

  const selectedProduct = React.useMemo(
    () => availableProducts.find((p) => String(p.id) === String(productId)) ?? null,
    [availableProducts, productId],
  );
  const isSelectedSerial = Boolean(selectedProduct && (selectedProduct.berSN || selectedProduct.hasSerial));
  const isSelectedNonSerial = Boolean(selectedProduct && !isSelectedSerial);

  const nonSnQtyNum = React.useMemo(
    () => Math.max(0, Math.floor(Number(String(nonSnQty).replace(/\D/g, "")) || 0)),
    [nonSnQty],
  );
  const nonSnCostNum = React.useMemo(() => parseDecimalId(nonSnCost), [nonSnCost]);
  const nonSnTotalValue = nonSnQtyNum * nonSnCostNum;

  const snAnalysis = React.useMemo(() => analyzeSerialInput(snText), [snText]);
  const { dbMatches, checkingDb } = useSerialDbCheck(
    snAnalysis.uniqueSerials,
    open && (!allowNonSerial || !isSelectedNonSerial),
  );
  const dbMatchLowerSet = React.useMemo(
    () => new Set(dbMatches.map((m) => m.sn.toLowerCase())),
    [dbMatches],
  );
  const parsedSnList = React.useMemo(
    () => snAnalysis.uniqueSerials.filter((sn) => !dbMatchLowerSet.has(sn.toLowerCase())),
    [snAnalysis.uniqueSerials, dbMatchLowerSet],
  );
  const targetQtyNum = React.useMemo(() => {
    const parsed = parseInt(genCount, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }, [genCount]);

  const handleAutoGenerate = () => {
    const cnt = Math.min(200, Math.max(1, parseInt(genCount, 10) || 10));
    const skuPrefix =
      genPrefix.trim() ||
      (selectedProduct?.sku ? `${selectedProduct.sku}-` : "SN-");
    const stamp = Date.now().toString().slice(-4);
    const generated: string[] = [];
    for (let i = 1; i <= cnt; i++) {
      generated.push(`${skuPrefix}${stamp}-${String(i).padStart(3, "0")}`);
    }
    setSnText((prev) =>
      prev.trim() ? `${prev.trim()}\n${generated.join("\n")}` : generated.join("\n"),
    );
  };

  const handleSaveBatch = async () => {
    const pid = Number(productId || selectedProduct?.id);
    if (!pid) {
      toast(
        allowNonSerial ? "Pilih produk terlebih dahulu." : "Pilih produk ber-SN terlebih dahulu.",
        "danger",
      );
      return;
    }
    const wid = Number(warehouseId || warehouses[0]?.id || 1);

    if (isSelectedNonSerial) {
      if (nonSnQtyNum < 1) {
        toast("Jumlah stok masuk minimal 1.", "danger");
        return;
      }
      setSaving(true);
      try {
        const res = await api<any>("POST", "/movements/stock-in", {
          productId: pid,
          warehouseId: wid,
          qty: nonSnQtyNum,
          ...(canPrice && nonSnCostNum > 0 ? { unitCost: nonSnCostNum } : {}),
          ...(nonSnNote.trim() ? { note: nonSnNote.trim() } : {}),
        });
        // Refresh stockSummary secara spesifik agar cepat & tidak tertahan reload semua modul di PC lambat
        await refreshModule("stock");
        void refreshModule("movements");
        const unitLabel = res?.unit || selectedProduct?.satuan || "unit";
        toast(
          res?.journalId
            ? `Berhasil menambahkan ${nonSnQtyNum} ${unitLabel} ${selectedProduct?.nama || "produk"} & otomatis tercatat di COA.`
            : res?.needsValuation
              ? `Berhasil menambahkan ${nonSnQtyNum} ${unitLabel} ${selectedProduct?.nama || "produk"}. Menunggu valuasi HPP di menu Akuntansi.`
              : `Berhasil menambahkan ${nonSnQtyNum} ${unitLabel} ${selectedProduct?.nama || "produk"}.`,
        );
        setNonSnQty("1");
        setNonSnNote("");
        onSuccess?.([]);
        onClose();
      } catch (e: any) {
        toast(e?.message || "Gagal menambah stok barang non-SN", "danger");
      } finally {
        setSaving(false);
      }
      return;
    }

    if (parsedSnList.length === 0) {
      toast("Masukkan minimal 1 Serial Number (SN).", "danger");
      return;
    }
    setSaving(true);
    try {
      const res = await api<any>("POST", "/serials/batch", {
        productId: pid,
        warehouseId: wid,
        serials: parsedSnList,
      });
      await Promise.all([refreshModule("stock"), refreshModule("serials")]);
      void refreshModule("movements");
      toast(
        `Berhasil menambahkan ${res?.addedCount ?? res?.createdCount ?? parsedSnList.length} unit SN untuk ${selectedProduct?.nama || "produk"}.`,
      );
      setSnText("");
      onSuccess?.(res?.units ?? res?.items ?? []);
      onClose();
    } catch (e: any) {
      toast(e?.message || "Gagal menyimpan daftar SN", "danger");
    } finally {
      setSaving(false);
    }
  };

  const canSubmit = isSelectedNonSerial
    ? !saving && Boolean(selectedProduct) && nonSnQtyNum >= 1
    : !saving && parsedSnList.length > 0;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent scrollable className="sm:max-w-xl md:max-w-2xl max-h-[88vh]">
        <DialogHeader>
          <DialogTitle>
            {allowNonSerial
              ? "Tambah Stok Barang (Ber-SN & Non-SN)"
              : "Tambah Daftar Barang per-SN (Multi-Unit Sekaligus)"}
          </DialogTitle>
        </DialogHeader>

        <ScrollView
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-3.5 py-1"
        >
          <View className="p-3 rounded-xl bg-primary/10 border border-primary/30">
            <Text className="text-xs text-foreground">
              {isSelectedNonSerial
                ? "Stok barang Non-SN langsung ditambahkan ke gudang terpilih dan otomatis dijurnal ke COA Persediaan (Dr) & Ekuitas Saldo Awal (Cr) apabila harga modal tersedia."
                : allowNonSerial
                  ? "Pilih produk Ber-SN untuk input multi-SN sekaligus, atau pilih produk Non-SN untuk menambah jumlah stok langsung ke gudang & COA."
                  : "Setiap Serial Number (SN) yang Anda masukkan di bawah akan tercatat sebagai 1 unit item tersendiri di dalam daftar stok produk (contoh: 10 kamera UNV dengan 10 SN berbeda)."}
            </Text>
          </View>

          <View className="flex-row flex-wrap gap-2">
            <View className="flex-1 min-w-[200px]">
              <FormField label={allowNonSerial ? "Produk (Ber-SN / Non-SN)" : "Produk Ber-SN"} required>
                <ProductSelect
                  onlySerial={!allowNonSerial}
                  filterNonService
                  productId={productId}
                  value={selectedProduct ? `${selectedProduct.nama} (${selectedProduct.sku})` : ""}
                  onChange={(found) => {
                    if (found) {
                      setProductId(String(found.id));
                      setGenPrefix(`${found.sku || "SN"}-`);
                      const masterCost = Number(
                        (found as any).avgCost ||
                          (found as any).hargaBeli ||
                          (found as any).purchasePrice ||
                          0,
                      );
                      setNonSnCost(masterCost > 0 ? formatDecimalId(String(masterCost)) : "");
                    } else {
                      setProductId("");
                      setNonSnCost("");
                    }
                  }}
                  placeholder={
                    allowNonSerial
                      ? "Pilih produk ber-SN atau non-SN dari tabel master..."
                      : "Pilih produk ber-SN dari tabel master..."
                  }
                />
              </FormField>
            </View>
            <View className="w-full sm:w-44">
              <FormField label="Lokasi Gudang" required>
                <SearchableSelect
                  value={
                    warehouses.find((w) => String(w.id) === String(warehouseId))?.nama ||
                    warehouses[0]?.nama ||
                    ""
                  }
                  options={warehouses.map((w) => String(w.nama))}
                  onChange={(val) => {
                    const found = warehouses.find((w) => w.nama === val);
                    if (found) setWarehouseId(String(found.id));
                  }}
                />
              </FormField>
            </View>
          </View>

          {isSelectedNonSerial ? (
            <View className="gap-3">
              <View className="flex-row flex-wrap gap-3">
                <View className="flex-1 min-w-[140px]">
                  <FormField
                    label={`Jumlah Stok Masuk (${selectedProduct?.satuan || "unit"})`}
                    required
                  >
                    <Input
                      value={nonSnQty}
                      onChangeText={setNonSnQty}
                      keyboardType="numeric"
                      placeholder="Contoh: 100"
                    />
                  </FormField>
                </View>
                {canPrice ? (
                  <View className="flex-1 min-w-[160px]">
                    <FormField
                      label="Harga Modal / Unit (Rp)"
                      hint="Opsional; otomatis terisi dari master produk"
                    >
                      <Input
                        value={nonSnCost}
                        onChangeText={(value) => setNonSnCost(formatDecimalId(value))}
                        keyboardType="decimal-pad"
                        placeholder="0"
                      />
                    </FormField>
                  </View>
                ) : null}
              </View>

              <FormField label="Catatan (Opsional)">
                <Input
                  value={nonSnNote}
                  onChangeText={setNonSnNote}
                  placeholder="Contoh: Saldo awal gudang / stok tambahan non-SN"
                />
              </FormField>

              {canPrice ? (
                <View className="bg-card border-border rounded-xl border p-3 gap-1">
                  <View className="flex-row items-center justify-between gap-2">
                    <Text className="text-muted-foreground text-xs">Estimasi nilai jurnal COA</Text>
                    <Text className="text-foreground text-sm font-semibold">
                      {rupiah(nonSnTotalValue)}
                    </Text>
                  </View>
                  <Text className="text-muted-foreground text-[11px]">
                    {nonSnTotalValue > 0
                      ? "Otomatis dijurnal ke COA Persediaan (Dr) dan Ekuitas Saldo Awal (Cr)."
                      : "Jika harga modal kosong/Rp 0, stok fisik tetap masuk dan diteruskan ke antrean Akuntansi → Valuasi Stok."}
                  </Text>
                </View>
              ) : (
                <View className="bg-card border-border rounded-xl border p-3">
                  <Text className="text-muted-foreground text-[11px]">
                    Stok fisik langsung masuk ke gudang. Jurnal COA otomatis mengikuti HPP master produk (atau diteruskan ke tim Akuntansi bila HPP belum diisi).
                  </Text>
                </View>
              )}
            </View>
          ) : (
            <>
              <View className="p-3 rounded-xl border border-border bg-card gap-2">
                <Text className="text-xs font-semibold text-foreground">
                  Bantuan Generate Cepat (Opsional):
                </Text>
                <FormField label="Prefix SN">
                  <Input
                    value={genPrefix}
                    onChangeText={setGenPrefix}
                    placeholder="UNV-IPC-"
                  />
                </FormField>
                <View className="flex-row items-end gap-2">
                  <View className="flex-1">
                    <FormField label="Jumlah Unit">
                      <Input
                        value={genCount}
                        onChangeText={setGenCount}
                        keyboardType="numeric"
                      />
                    </FormField>
                  </View>
                  <Button size="sm" variant="outline" onPress={handleAutoGenerate}>
                    <Zap size={14} color={colors.primary} />
                    <Text className="text-xs">Buat {genCount || 10} SN</Text>
                  </Button>
                </View>
              </View>

              <FormField
                label="Daftar Serial Number (1 baris = 1 unit item SN)"
                required
              >
                <View className="gap-2">
                  <SerialCheckSummary
                    analysis={snAnalysis}
                    dbMatches={dbMatches}
                    checkingDb={checkingDb}
                    targetQty={targetQtyNum}
                    onRemoveDuplicates={() => setSnText((prev) => dedupeSerialText(prev))}
                    onRemoveExistingDb={() =>
                      setSnText((prev) => dedupeSerialText(prev, dbMatchLowerSet))
                    }
                  />
                  <Textarea
                    value={snText}
                    onChangeText={setSnText}
                    placeholder={
                      "Ketik atau tempel (paste) daftar SN di sini, pisahkan dengan baris baru (Enter) atau koma:\nUNV-CAM-001\nUNV-CAM-002\nUNV-CAM-003"
                    }
                    numberOfLines={6}
                  />
                </View>
              </FormField>
            </>
          )}
        </ScrollView>

        <DialogFooter>
          <Button variant="outline" onPress={onClose}>
            <Text>Batal</Text>
          </Button>
          <Button disabled={!canSubmit} onPress={handleSaveBatch}>
            <Check size={15} color={colors.background} />
            <Text>
              {saving
                ? "Menyimpan..."
                : isSelectedNonSerial
                  ? `Simpan ${nonSnQtyNum} ${selectedProduct?.satuan || "Unit"}`
                  : `Simpan ${parsedSnList.length} Unit SN`}
            </Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConflictAndSwapBanner({ row }: { row: any }) {
  const hasConflict = !!row?.stockConflictFlag;
  const conflictMsg = row?.stockConflictMessage;
  const emergencyPrNumber = row?.emergencyPrNumber;
  const swapLogs: any[] = Array.isArray(row?.autoSwapLogs) ? row.autoSwapLogs : [];

  if (!hasConflict && swapLogs.length === 0) return null;

  return (
    <View className="gap-2.5 mb-3">
      {hasConflict && (
        <View className="p-3.5 rounded-xl border border-rose-500/50 bg-rose-500/10 gap-1.5">
          <View className="flex-row items-center justify-between flex-wrap gap-2">
            <View className="flex-row items-center gap-2">
              <TriangleAlert size={16} color="#e11d48" />
              <Text className="text-xs font-bold text-rose-500">
                FLAG KONFLIK STOK SN — STOK PENGGANTI HABIS
              </Text>
            </View>
            {emergencyPrNumber ? (
              <StatusBadge status={`Auto-PR Darurat: ${emergencyPrNumber}`} />
            ) : null}
          </View>
          <Text className="text-xs text-foreground leading-relaxed">
            {conflictMsg ||
              "Unit SN pada dokumen ini telah terpakai oleh Faktur lain yang sudah Lunas, dan stok SN pengganti model yang sama sedang kosong di gudang. Sistem telah membuat Permintaan Barang Darurat secara otomatis."}
          </Text>
        </View>
      )}

      {swapLogs.length > 0 && (
        <View className="p-3 rounded-xl border border-amber-500/50 bg-amber-500/10 gap-1.5">
          <View className="flex-row items-center gap-2">
            <RefreshCw size={14} color="#f59e0b" />
            <Text className="text-xs font-bold text-amber-500">
              Riwayat Auto-Swap SN Otomatis (FIFO Anti-Tabrakan)
            </Text>
          </View>
          {swapLogs.slice(-5).map((log, i) => (
            <View key={i} className="flex-row items-start gap-1.5 pl-1">
              <Text className="text-[11px] text-amber-500">•</Text>
              <Text className="text-[11px] text-foreground flex-1">
                <Text className="font-semibold">{log.productName || "Produk"}</Text>: SN{" "}
                <Text className="font-mono font-bold line-through text-muted-foreground">
                  {log.oldSn}
                </Text>{" "}
                {log.newSn ? (
                  <>
                    diganti otomatis secara FIFO ke SN{" "}
                    <Text className="font-mono font-bold text-emerald-500">
                      {log.newSn}
                    </Text>
                  </>
                ) : (
                  <Text className="font-bold text-rose-500">
                    (Stok Habis — Menunggu PR {log.emergencyPrNumber || "Darurat"})
                  </Text>
                )}{" "}
                karena Invoice {log.triggeredByInvoice} telah dibayar lunas.
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

