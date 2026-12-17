import * as React from "react";
import { View, ScrollView, Pressable } from "react-native";
import { FileDown, FileSpreadsheet, Plus, RotateCcw, Trash2, Check } from "lucide-react-native";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/text";
import { SearchableSelect } from "@/components/akuntra/dialogs";
import { openFilePreview } from "@/components/akuntra/file-preview-modal";
import { useApp } from "@/store/app-store";
import {
  generateDocumentFile,
  generateDocumentPreview,
  getTemplateNotes,
  type DocumentGeneratePayload,
  type DocumentItemPayload,
  type DocumentPartyPayload,
  type DocumentSignaturePayload,
  type GeneratedDocType,
} from "@/services/api";
import { getStorageItem, setStorageItem } from "@/lib/storage";
import { rupiah } from "@/lib/format";
import { colors } from "@/tokens";

const DOC_LABELS: Record<GeneratedDocType, string> = {
  "serah-terima": "Surat Serah Terima Barang",
  "surat-jalan": "Surat Jalan",
  penawaran: "Penawaran Harga",
  po: "Purchase Order (PO)",
  invoice: "Invoice",
  transfer: "Transfer Antar Gudang",
  so: "Sales Order (SO)",
};

const DOC_NOTES_KEY: Record<GeneratedDocType, string> = {
  "serah-terima": "serahTerima",
  "surat-jalan": "suratJalan",
  penawaran: "quotation",
  po: "po",
  invoice: "invoice",
  transfer: "transfer",
  so: "so",
};

const DEFAULT_DOC_NOTES: Record<GeneratedDocType, string[]> = {
  penawaran: [
    "Harga ... termasuk PPN.",
    "Pembayaran: .....",
    "Waktu pengiriman: .... hari kerja setelah PO diterima.",
    "Garansi: ....",
    "Penawaran berlaku ... hari sejak tanggal surat ini.",
  ],
  po: [
    "Tanggal pengiriman diminta: ....",
    "Syarat pembayaran: .....",
    "Barang harus sesuai spesifikasi; barang cacat atau tidak sesuai dapat dikembalikan.",
    "Cantumkan nomor PO ini pada surat jalan dan invoice.",
  ],
  "serah-terima": [
    "Barang telah diserahkan dan diterima sesuai dengan rincian yang tercantum dalam dokumen ini.",
    "Kondisi dan kelengkapan barang diperiksa oleh PIHAK KEDUA pada saat penerimaan.",
    "Catatan atau ketidaksesuaian (jika ada): ....",
  ],
  "surat-jalan": [
    "Barang telah diperiksa dan diterima dalam kondisi baik dan jumlah sesuai, kecuali dicatat lain: ....",
  ],
  invoice: [
    "Cantumkan nomor invoice pada berita transfer.",
    "Denda keterlambatan atau catatan lain: ....",
  ],
  transfer: [
    "Catatan atau selisih saat penerimaan: ....",
  ],
  so: [
    "Syarat pembayaran: .....",
    "Waktu pengiriman: .... hari kerja setelah pesanan dikonfirmasi.",
  ],
};

function isPriced(t: GeneratedDocType): boolean {
  return t === "penawaran" || t === "po" || t === "invoice" || t === "so";
}

function hasSkuField(t: GeneratedDocType): boolean {
  return t === "po" || t === "transfer";
}

function defaultSnToggle(t: GeneratedDocType, items: DocumentItemPayload[]): boolean {
  if (t === "serah-terima" || t === "surat-jalan" || t === "transfer") return true;
  return items.some((it) => Boolean(it.serialNumber?.trim()));
}

function defaultSignaturesFor(
  t: GeneratedDocType,
  companyName: string,
  partyLeft?: DocumentPartyPayload,
  partyRight?: DocumentPartyPayload,
  driver?: string,
): DocumentSignaturePayload[] {
  switch (t) {
    case "serah-terima":
      return [
        { heading: "PIHAK PERTAMA", subtitle: "Yang Menyerahkan", name: partyLeft?.pic || "", title: partyLeft?.title || "", company: partyLeft?.company || companyName },
        { heading: "PIHAK KEDUA", subtitle: "Yang Menerima", name: partyRight?.pic || "", title: partyRight?.title || "", company: partyRight?.company || "" },
        { heading: "Mengetahui", subtitle: "", name: "", title: "", company: companyName },
      ];
    case "surat-jalan": {
      const cleanDriver = driver?.trim() || "";
      return [
        { heading: "Dikeluarkan oleh", subtitle: "Gudang", name: "", title: "", company: companyName },
        ...(cleanDriver ? [{ heading: "Dikirim oleh", subtitle: "", name: cleanDriver, title: "", company: "" }] : []),
        { heading: "Diterima oleh", subtitle: "Stempel dan tanggal terima", name: partyLeft?.pic || "", title: "", company: partyLeft?.company || "" },
      ];
    }
    case "penawaran":
      return [{ heading: "Hormat kami", subtitle: "", name: "", title: "Sales", company: companyName }];
    case "invoice":
      return [{ heading: "Hormat kami", subtitle: "", name: "", title: "", company: companyName }];
    case "po":
      return [
        { heading: "Dibuat oleh", subtitle: "", name: "", title: "Procurement", company: companyName },
        { heading: "Disetujui oleh", subtitle: "", name: "", title: "Finance", company: companyName },
      ];
    case "so":
      return [
        { heading: "Diterbitkan oleh", subtitle: "", name: "", title: "", company: companyName },
        { heading: "Disetujui / Dikonfirmasi oleh", subtitle: "", name: partyLeft?.pic || "", title: "", company: partyLeft?.company || "" },
      ];
    case "transfer":
      return [
        { heading: "Dibuat oleh", subtitle: "", name: "", title: "", company: "" },
        { heading: "Dikirim oleh", subtitle: "Gudang asal", name: partyLeft?.pic || "", title: "", company: "" },
        { heading: "Diterima oleh", subtitle: "Gudang tujuan", name: partyRight?.pic || "", title: "", company: "" },
        { heading: "Disetujui oleh", subtitle: "", name: "", title: "", company: "" },
      ];
  }
}

export interface DocumentGeneratorModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPayload: DocumentGeneratePayload;
  /**
   * Opsional: bila diisi (khusus Penawaran & Invoice), perubahan teks/draft
   * disimpan otomatis ke localStorage pada perangkat ini.
   */
  persistDraftKey?: string;
}

export function DocumentGeneratorModal({
  open,
  onOpenChange,
  initialPayload,
  persistDraftKey,
}: DocumentGeneratorModalProps) {
  const { data, companyProfile, toast } = useApp();
  const warehouseOptions = React.useMemo(
    () => (data.warehouses ?? []).map((w: any) => String(w.nama || w.name || "")).filter(Boolean),
    [data.warehouses],
  );
  const poSoLookup = React.useMemo(() => {
    const entries: { label: string; docNo: string }[] = [];
    const seen = new Set<string>();
    for (const so of data["po-client"] ?? []) {
      const soNo = String((so as any).nomorSo || (so as any).nomor || "").trim();
      const poClientNo = String((so as any).nomorPoClient || "").trim();
      const cust = String((so as any).customer || "").trim();
      if (soNo && !seen.has(`so:${soNo}`)) {
        seen.add(`so:${soNo}`);
        entries.push({ label: cust ? `SO · ${soNo} (${cust})` : `SO · ${soNo}`, docNo: soNo });
      }
      if (poClientNo && poClientNo !== "-" && poClientNo !== soNo && !seen.has(`poc:${poClientNo}`)) {
        seen.add(`poc:${poClientNo}`);
        entries.push({ label: cust ? `PO Klien · ${poClientNo} (${cust})` : `PO Klien · ${poClientNo}`, docNo: poClientNo });
      }
    }
    for (const po of data["supplier-pos"] ?? []) {
      const poNo = String((po as any).nomor || (po as any).number || "").trim();
      const sup = String((po as any).supplier || "").trim();
      if (poNo && !seen.has(`po:${poNo}`)) {
        seen.add(`po:${poNo}`);
        entries.push({ label: sup ? `PO · ${poNo} (${sup})` : `PO · ${poNo}`, docNo: poNo });
      }
    }
    return entries;
  }, [data]);
  const poSoOptions = React.useMemo(() => poSoLookup.map((e) => e.label), [poSoLookup]);
  const [form, setForm] = React.useState<DocumentGeneratePayload>(initialPayload);
  const [notesText, setNotesText] = React.useState<string>((initialPayload.notes ?? []).join("\n"));
  const [generating, setGenerating] = React.useState<"pdf" | "excel" | null>(null);
  const [hasDraft, setHasDraft] = React.useState(false);

  const compName = companyProfile?.name?.trim() || "CV. GHINA MULTI PRIMA";

  const buildFresh = React.useCallback(
    (base: DocumentGeneratePayload, defaultNotesFromSettings?: string): DocumentGeneratePayload => {
      const items =
        base.items && base.items.length > 0
          ? base.items
          : [{ description: "", qty: 1, unit: "Unit", serialNumber: "" }];
      const notes =
        base.notes && base.notes.length > 0
          ? base.notes
          : defaultNotesFromSettings?.trim()
            ? defaultNotesFromSettings
                .split(/\r?\n/)
                .map((l) => l.trim())
                .filter(Boolean)
            : DEFAULT_DOC_NOTES[base.docType];
      return {
        ...base,
        city: base.city || companyProfile?.city || "Bekasi",
        showSerialColumn: base.showSerialColumn ?? defaultSnToggle(base.docType, items),
        bankName: base.bankName ?? companyProfile?.bankName ?? "",
        bankAccount: base.bankAccount ?? companyProfile?.bankAccount ?? "",
        bankHolder: base.bankHolder ?? companyProfile?.bankHolder ?? compName,
        items,
        notes,
        signatures:
          base.signatures && base.signatures.length > 0
            ? base.signatures
            : defaultSignaturesFor(base.docType, compName, base.partyLeft, base.partyRight, base.driver),
      };
    },
    [companyProfile, compName],
  );

  const wasOpenRef = React.useRef(false);
  const notesDirtyRef = React.useRef(false);
  const initialPayloadRef = React.useRef(initialPayload);
  const buildFreshRef = React.useRef(buildFresh);

  React.useEffect(() => {
    initialPayloadRef.current = initialPayload;
    buildFreshRef.current = buildFresh;
  });

  // Inisialisasi HANYA sekali saat modal berubah dari tertutup -> terbuka agar re-render parent / polling tidak mereset input user
  React.useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;
    notesDirtyRef.current = false;

    const basePayload = initialPayloadRef.current;
    const fresh = buildFreshRef.current(basePayload);
    let restoredDraft = false;

    if (persistDraftKey) {
      try {
        const raw = getStorageItem(persistDraftKey);
        if (raw) {
          const saved = JSON.parse(raw) as Partial<DocumentGeneratePayload>;
          const merged: DocumentGeneratePayload = {
            ...fresh,
            ...saved,
            docType: fresh.docType,
            items: Array.isArray(saved.items) && saved.items.length > 0 ? saved.items : fresh.items,
            signatures:
              Array.isArray(saved.signatures) && saved.signatures.length > 0
                ? saved.signatures
                : fresh.signatures,
          };
          setForm(merged);
          setNotesText((merged.notes ?? []).join("\n"));
          setHasDraft(true);
          restoredDraft = true;
        }
      } catch {}
    }

    if (!restoredDraft) {
      setForm(fresh);
      setNotesText((fresh.notes ?? []).join("\n"));
      setHasDraft(false);
    }

    // Muat catatan default dari Pengaturan di latar belakang tanpa menimpa field lain yang sudah diketik user
    if (restoredDraft || (basePayload.notes && basePayload.notes.length > 0)) return;
    let active = true;
    void (async () => {
      try {
        const allNotes = await getTemplateNotes();
        const settingsNotes = allNotes[DOC_NOTES_KEY[basePayload.docType]] ?? "";
        if (!active || notesDirtyRef.current || !settingsNotes.trim()) return;
        const parsedNotes = settingsNotes
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (parsedNotes.length === 0) return;
        setForm((prev) => ({ ...prev, notes: parsedNotes }));
        setNotesText(parsedNotes.join("\n"));
      } catch {
        // Fallback tanpa error bila offline
      }
    })();

    return () => {
      active = false;
    };
  }, [open, persistDraftKey]);

  const persistIfEnabled = React.useCallback(
    (next: DocumentGeneratePayload) => {
      if (!persistDraftKey) return;
      try {
        setStorageItem(persistDraftKey, JSON.stringify(next));
        setHasDraft(true);
      } catch {}
    },
    [persistDraftKey],
  );

  function updateField<K extends keyof DocumentGeneratePayload>(key: K, val: DocumentGeneratePayload[K]) {
    setForm((prev) => {
      const next = { ...prev, [key]: val };
      persistIfEnabled(next);
      return next;
    });
  }

  function updateParty(side: "partyLeft" | "partyRight", key: keyof DocumentPartyPayload, val: string) {
    setForm((prev) => {
      const next = { ...prev, [side]: { ...(prev[side] ?? {}), [key]: val } };
      persistIfEnabled(next);
      return next;
    });
  }

  function updateItem(idx: number, patch: Partial<DocumentItemPayload>) {
    setForm((prev) => {
      const nextItems = prev.items.map((it, i) => (i === idx ? { ...it, ...patch } : it));
      const next = { ...prev, items: nextItems };
      persistIfEnabled(next);
      return next;
    });
  }

  function addItem() {
    setForm((prev) => {
      const next = {
        ...prev,
        items: [
          ...prev.items,
          {
            sku: "",
            description: "",
            serialNumber: "",
            qty: 1,
            unit: "Unit",
            unitPrice: 0,
            condition: "Baik",
            remark: "",
          },
        ],
      };
      persistIfEnabled(next);
      return next;
    });
  }

  function removeItem(idx: number) {
    setForm((prev) => {
      if (prev.items.length <= 1) return prev;
      const next = { ...prev, items: prev.items.filter((_, i) => i !== idx) };
      persistIfEnabled(next);
      return next;
    });
  }

  function updateSignature(idx: number, patch: Partial<DocumentSignaturePayload>) {
    setForm((prev) => {
      const sigs = (prev.signatures ?? []).map((s, i) => (i === idx ? { ...s, ...patch } : s));
      const next = { ...prev, signatures: sigs };
      persistIfEnabled(next);
      return next;
    });
  }

  function addSignature() {
    setForm((prev) => {
      const current = prev.signatures ?? [];
      if (current.length >= 4) return prev;
      const next = {
        ...prev,
        signatures: [
          ...current,
          { heading: "Mengetahui", subtitle: "", name: "", title: "", company: "" },
        ],
      };
      persistIfEnabled(next);
      return next;
    });
  }

  function removeSignature(idx: number) {
    setForm((prev) => {
      const current = prev.signatures ?? [];
      if (current.length <= 1) return prev;
      const next = { ...prev, signatures: current.filter((_, i) => i !== idx) };
      persistIfEnabled(next);
      return next;
    });
  }

  function handleResetDraft() {
    if (persistDraftKey) {
      setStorageItem(persistDraftKey, "");
    }
    const fresh = buildFresh(initialPayload);
    setForm(fresh);
    setNotesText((fresh.notes ?? []).join("\n"));
    setHasDraft(false);
    toast("Isi dokumen dikembalikan ke data default ERP");
  }

  const priced = isPriced(form.docType);
  const skuShown = hasSkuField(form.docType);

  const totals = React.useMemo(() => {
    const subtotal = form.items.reduce(
      (sum, it) => sum + Math.max(0, Math.round((Number(it.qty) || 0) * (Number(it.unitPrice) || 0) - (Number(it.discount) || 0))),
      0,
    );
    const disc = Math.max(0, Math.round(Number(form.discount) || 0));
    const net = Math.max(0, subtotal - disc);
    const ppnRate = form.ppnRate !== undefined ? Number(form.ppnRate) : 11;
    const ppn = ppnRate > 0 ? (form.ppnIncluded ? Math.round((net * ppnRate) / (100 + ppnRate)) : Math.round((net * ppnRate) / 100)) : 0;
    const pph = Math.max(0, Math.round(Number(form.pphAmount) || 0));
    const grandTotal = Math.max(0, net + (form.ppnIncluded ? 0 : ppn) - pph);
    return { subtotal, disc, ppnRate, ppn, pph, grandTotal };
  }, [form.items, form.discount, form.ppnRate, form.ppnIncluded, form.pphAmount]);

  async function handleGenerate(format: "pdf" | "excel") {
    const notesArr = notesText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const payload: DocumentGeneratePayload = {
      ...form,
      notes: notesArr,
      items: form.items.map((it) => ({
        ...it,
        qty: Number(it.qty) || 0,
        unitPrice: it.unitPrice !== undefined ? Number(it.unitPrice) || 0 : undefined,
        discount: it.discount !== undefined ? Number(it.discount) || 0 : undefined,
      })),
    };
    persistIfEnabled(payload);
    setGenerating(format);
    try {
      if (format === "pdf") {
        const preview = await generateDocumentPreview("pdf", payload);
        openFilePreview({
          url: preview.url,
          fileName: preview.filename,
          mimeType: preview.mimeType,
          title: DOC_LABELS[form.docType],
          revokeOnClose: preview.revokeOnClose,
        });
      } else {
        const filename = await generateDocumentFile("excel", payload);
        toast(`Excel berhasil dibuat: ${filename}`);
      }
    } catch (err: unknown) {
      toast(err instanceof Error ? err.message : "Gagal menghasilkan file dokumen", "danger");
    } finally {
      setGenerating(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[96vw] max-w-3xl max-h-[92vh] p-4 sm:p-5">
        <DialogHeader className="pr-8">
          <DialogTitle>Generate {DOC_LABELS[form.docType]}</DialogTitle>
          <Text className="text-xs text-muted-foreground mt-0.5">
            Kop surat otomatis mengikuti Profil Perusahaan ({compName}). Anda bebas mengubah teks & menambah/mengedit barang sebelum generate.
          </Text>
        </DialogHeader>

        <ScrollView style={{ maxHeight: 540 }} contentContainerClassName="gap-4 pr-1 py-1">
          {/* 1. IDENTITAS DOKUMEN */}
          <View className="bg-panel/60 border border-border rounded-xl p-3 gap-2.5">
            <View className="flex-row items-center justify-between flex-wrap gap-2">
              <Text className="text-xs font-bold text-primary uppercase tracking-wide">
                1. Identitas Dokumen
              </Text>
              {persistDraftKey && hasDraft ? (
                <Button size="sm" variant="outline" onPress={handleResetDraft} className="h-7 px-2.5">
                  <RotateCcw size={12} color={colors.textSecondary} />
                  <Text className="text-[11px]">Reset ke Default</Text>
                </Button>
              ) : null}
            </View>
            <View className="flex-row flex-wrap gap-2.5">
              <View className="flex-1 min-w-[180px] gap-1">
                <Text className="text-xs font-semibold">Nomor Dokumen</Text>
                <Input value={form.docNumber} onChangeText={(v) => updateField("docNumber", v)} />
              </View>
              <View className="flex-1 min-w-[150px] gap-1">
                <Text className="text-xs font-semibold">Kota</Text>
                <Input value={form.city || ""} onChangeText={(v) => updateField("city", v)} placeholder="Bekasi" />
              </View>
              <View className="flex-1 min-w-[160px] gap-1">
                <Text className="text-xs font-semibold">Tanggal Dokumen</Text>
                <Input
                  value={form.dateText || ""}
                  onChangeText={(v) => updateField("dateText", v)}
                  placeholder="YYYY-MM-DD atau teks bebas"
                />
              </View>
            </View>

            {/* Field metadata spesifik */}
            <View className="flex-row flex-wrap gap-2.5">
              {form.docType === "penawaran" ? (
                <>
                  <View className="flex-1 min-w-[180px] gap-1">
                    <Text className="text-xs font-semibold">Perihal</Text>
                    <Input value={form.subject || ""} onChangeText={(v) => updateField("subject", v)} placeholder="Penawaran Harga ..." />
                  </View>
                  <View className="flex-1 min-w-[150px] gap-1">
                    <Text className="text-xs font-semibold">Berlaku Hingga</Text>
                    <Input value={form.validUntil || ""} onChangeText={(v) => updateField("validUntil", v)} placeholder="Tanggal" />
                  </View>
                </>
              ) : null}
              {form.docType === "invoice" ? (
                <>
                  <View className="flex-1 min-w-[140px] gap-1">
                    <Text className="text-xs font-semibold">Jatuh Tempo</Text>
                    <Input value={form.dueDate || ""} onChangeText={(v) => updateField("dueDate", v)} placeholder="Tanggal" />
                  </View>
                  <View className="flex-1 min-w-[160px] gap-1">
                    <View className="flex-row items-center justify-between gap-1">
                      <Text className="text-xs font-semibold">{form.refPoLabel || "Ref. SO"}</Text>
                      <View className="flex-row items-center gap-1">
                        {(["Ref. SO", "Ref. PO"] as const).map((lbl) => {
                          const active = (form.refPoLabel || "Ref. SO") === lbl;
                          return (
                            <Pressable
                              key={lbl}
                              onPress={() => updateField("refPoLabel", lbl)}
                              className={`px-1.5 py-0.5 rounded border ${active ? "bg-primary/15 border-primary" : "bg-card border-border"}`}
                            >
                              <Text className={`text-[10px] font-semibold ${active ? "text-primary" : "text-muted-foreground"}`}>{lbl}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                    <Input value={form.refPoNumber || ""} onChangeText={(v) => updateField("refPoNumber", v)} placeholder="Nomor SO / PO" />
                  </View>
                  <View className="flex-1 min-w-[140px] gap-1">
                    <Text className="text-xs font-semibold">Ref. Surat Jalan</Text>
                    <Input value={form.refDeliveryNumber || ""} onChangeText={(v) => updateField("refDeliveryNumber", v)} placeholder="Nomor SJ" />
                  </View>
                </>
              ) : null}
              {form.docType === "po" ? (
                <View className="flex-1 min-w-[180px] gap-1">
                  <Text className="text-xs font-semibold">Referensi Penawaran Vendor</Text>
                  <Input value={form.refVendorQuote || ""} onChangeText={(v) => updateField("refVendorQuote", v)} placeholder="Nomor penawaran vendor" />
                </View>
              ) : null}
              {(form.docType === "serah-terima" || form.docType === "so") ? (
                <>
                  <View className="flex-1 min-w-[160px] gap-1">
                    <Text className="text-xs font-semibold">Nama Proyek</Text>
                    <Input value={form.projectName || ""} onChangeText={(v) => updateField("projectName", v)} placeholder="Nama proyek" />
                  </View>
                  <View className="flex-1 min-w-[160px] gap-1">
                    <View className="flex-row items-center justify-between gap-1">
                      <Text className="text-xs font-semibold">
                        {form.docType === "so" ? (form.refPoLabel || "Ref. PO Pelanggan") : (form.refPoLabel || "Ref. SO")}
                      </Text>
                      {form.docType === "serah-terima" ? (
                        <View className="flex-row items-center gap-1">
                          {(["Ref. SO", "Ref. PO"] as const).map((lbl) => {
                            const active = (form.refPoLabel || "Ref. SO") === lbl;
                            return (
                              <Pressable
                                key={lbl}
                                onPress={() => updateField("refPoLabel", lbl)}
                                className={`px-1.5 py-0.5 rounded border ${active ? "bg-primary/15 border-primary" : "bg-card border-border"}`}
                              >
                                <Text className={`text-[10px] font-semibold ${active ? "text-primary" : "text-muted-foreground"}`}>{lbl}</Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                    <Input value={form.refPoNumber || ""} onChangeText={(v) => updateField("refPoNumber", v)} placeholder="Nomor SO / PO" />
                  </View>
                </>
              ) : null}
              {(form.docType === "surat-jalan" || form.docType === "transfer") ? (
                <>
                  {form.docType === "surat-jalan" ? (
                    <View className="flex-1 min-w-[200px] gap-1.5">
                      <View className="flex-row items-center justify-between gap-1">
                        <Text className="text-xs font-semibold">{form.refPoLabel || "Ref. SO"} (Opsional)</Text>
                        <View className="flex-row items-center gap-1">
                          {(["Ref. SO", "Ref. PO"] as const).map((lbl) => {
                            const active = (form.refPoLabel || "Ref. SO") === lbl;
                            return (
                              <Pressable
                                key={lbl}
                                onPress={() => updateField("refPoLabel", lbl)}
                                className={`px-1.5 py-0.5 rounded border ${active ? "bg-primary/15 border-primary" : "bg-card border-border"}`}
                              >
                                <Text className={`text-[10px] font-semibold ${active ? "text-primary" : "text-muted-foreground"}`}>{lbl}</Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      </View>
                      {poSoOptions.length > 0 ? (
                        <SearchableSelect
                          value={poSoLookup.find((e) => e.docNo === form.refPoNumber)?.label ?? ""}
                          onChange={(pickedLabel) => {
                            const found = poSoLookup.find((e) => e.label === pickedLabel);
                            updateField("refPoNumber", found ? found.docNo : pickedLabel);
                          }}
                          options={poSoOptions}
                          placeholder="Pilih dari SO / PO (opsional)..."
                        />
                      ) : null}
                      <Input
                        value={form.refPoNumber || ""}
                        onChangeText={(v) => updateField("refPoNumber", v)}
                        placeholder="Atau ketik / ubah nomor SO / PO..."
                      />
                    </View>
                  ) : (
                    <View className="flex-1 min-w-[150px] gap-1">
                      <Text className="text-xs font-semibold">Alasan Transfer</Text>
                      <Input value={form.transferReason || ""} onChangeText={(v) => updateField("transferReason", v)} placeholder="Kebutuhan proyek / restock" />
                    </View>
                  )}
                  <View className="flex-1 min-w-[140px] gap-1">
                    <Text className="text-xs font-semibold">Kendaraan / No. Polisi</Text>
                    <Input value={form.vehicle || ""} onChangeText={(v) => updateField("vehicle", v)} />
                  </View>
                  <View className="flex-1 min-w-[140px] gap-1">
                    <Text className="text-xs font-semibold">Pengemudi / Kurir</Text>
                    <Input value={form.driver || ""} onChangeText={(v) => updateField("driver", v)} />
                  </View>
                </>
              ) : null}
            </View>
          </View>

          {/* 2. PIHAK TERKAIT / GUDANG */}
          <View className="bg-panel/60 border border-border rounded-xl p-3 gap-2.5">
            <Text className="text-xs font-bold text-primary uppercase tracking-wide">
              2. {form.docType === "transfer" ? "Gudang Asal & Gudang Tujuan" : "Pihak Terkait"}
            </Text>
            <View className="flex-row flex-wrap gap-3">
              <View className="flex-1 min-w-[220px] gap-2">
                <Text className="text-xs font-bold text-foreground">
                  {form.docType === "serah-terima"
                    ? "Pihak Pertama (Menyerahkan)"
                    : form.docType === "po"
                      ? "Kepada (Vendor)"
                      : form.docType === "transfer"
                        ? "Gudang Asal"
                        : "Penerima / Pelanggan"}
                </Text>
                {form.docType === "transfer" && warehouseOptions.length > 0 ? (
                  <SearchableSelect
                    value={form.partyLeft?.company || ""}
                    options={warehouseOptions}
                    placeholder="Pilih gudang asal"
                    onChange={(val) => {
                      const wh = (data.warehouses ?? []).find((w: any) => String(w.nama || w.name) === val);
                      const whPic = wh?.pic || (wh?.staf && wh.staf !== "-" ? wh.staf : "");
                      setForm((prev) => {
                        const next = {
                          ...prev,
                          partyLeft: {
                            ...(prev.partyLeft ?? {}),
                            company: val,
                            ...(whPic ? { pic: String(whPic) } : {}),
                            ...(wh?.kota ? { address: String(wh.kota) } : {}),
                          },
                        };
                        persistIfEnabled(next);
                        return next;
                      });
                    }}
                  />
                ) : (
                  <Input
                    value={form.partyLeft?.company || ""}
                    onChangeText={(v) => updateParty("partyLeft", "company", v)}
                    placeholder="Nama perusahaan / gudang"
                  />
                )}
                <Input
                  value={form.partyLeft?.pic || ""}
                  onChangeText={(v) => updateParty("partyLeft", "pic", v)}
                  placeholder="Nama PIC"
                />
                {form.docType === "serah-terima" ? (
                  <Input
                    value={form.partyLeft?.title || ""}
                    onChangeText={(v) => updateParty("partyLeft", "title", v)}
                    placeholder="Jabatan"
                  />
                ) : (
                  <Input
                    value={form.partyLeft?.address || ""}
                    onChangeText={(v) => updateParty("partyLeft", "address", v)}
                    placeholder="Alamat"
                  />
                )}
                {form.docType === "invoice" ? (
                  <Input
                    value={form.partyLeft?.npwp || ""}
                    onChangeText={(v) => updateParty("partyLeft", "npwp", v)}
                    placeholder="NPWP Pelanggan (opsional)"
                  />
                ) : null}
              </View>

              {(form.docType === "serah-terima" || form.docType === "po" || form.docType === "transfer") ? (
                <View className="flex-1 min-w-[220px] gap-2">
                  <Text className="text-xs font-bold text-foreground">
                    {form.docType === "serah-terima"
                      ? "Pihak Kedua (Menerima)"
                      : form.docType === "po"
                        ? "Dikirim ke"
                        : "Gudang Tujuan"}
                  </Text>
                  {form.docType === "transfer" && warehouseOptions.length > 0 ? (
                    <SearchableSelect
                      value={form.partyRight?.company || ""}
                      options={warehouseOptions}
                      placeholder="Pilih gudang tujuan"
                      onChange={(val) => {
                        const wh = (data.warehouses ?? []).find((w: any) => String(w.nama || w.name) === val);
                        const whPic = wh?.pic || (wh?.staf && wh.staf !== "-" ? wh.staf : "");
                        setForm((prev) => {
                          const next = {
                            ...prev,
                            partyRight: {
                              ...(prev.partyRight ?? {}),
                              company: val,
                              ...(whPic ? { pic: String(whPic) } : {}),
                              ...(wh?.kota ? { address: String(wh.kota) } : {}),
                            },
                          };
                          persistIfEnabled(next);
                          return next;
                        });
                      }}
                    />
                  ) : (
                    <Input
                      value={form.partyRight?.company || ""}
                      onChangeText={(v) => updateParty("partyRight", "company", v)}
                      placeholder="Nama perusahaan / lokasi"
                    />
                  )}
                  <Input
                    value={form.partyRight?.pic || ""}
                    onChangeText={(v) => updateParty("partyRight", "pic", v)}
                    placeholder="Nama PIC"
                  />
                  {form.docType === "serah-terima" ? (
                    <Input
                      value={form.partyRight?.title || ""}
                      onChangeText={(v) => updateParty("partyRight", "title", v)}
                      placeholder="Jabatan"
                    />
                  ) : (
                    <Input
                      value={form.partyRight?.address || ""}
                      onChangeText={(v) => updateParty("partyRight", "address", v)}
                      placeholder="Alamat"
                    />
                  )}
                </View>
              ) : null}
            </View>
          </View>

          {/* 3. DAFTAR BARANG / JASA */}
          <View className="bg-panel/60 border border-border rounded-xl p-3 gap-2.5">
            <View className="flex-row items-center justify-between flex-wrap gap-2">
              <Text className="text-xs font-bold text-primary uppercase tracking-wide">
                3. Daftar Barang / Jasa ({form.items.length})
              </Text>
              <View className="flex-row items-center flex-wrap gap-2">
                <Pressable
                  onPress={() => updateField("showSerialColumn", !form.showSerialColumn)}
                  className="flex-row items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-card"
                >
                  <View
                    className="w-4 h-4 rounded items-center justify-center border"
                    style={{
                      backgroundColor: form.showSerialColumn ? colors.primary : "transparent",
                      borderColor: form.showSerialColumn ? colors.primary : colors.textSecondary,
                    }}
                  >
                    {form.showSerialColumn ? <Check size={11} color="#fff" /> : null}
                  </View>
                  <Text className="text-[11px] font-medium">Kolom Serial Number</Text>
                </Pressable>
                <Button size="sm" variant="outline" onPress={addItem} className="h-7 px-2.5">
                  <Plus size={13} color={colors.primary} />
                  <Text className="text-[11px]">Tambah Barang</Text>
                </Button>
              </View>
            </View>
            <Text className="text-[11px] text-muted-foreground">
              {form.showSerialColumn
                ? "Kolom Serial Number aktif: barang tanpa SN tetap tampil dengan kolom SN kosong."
                : "Kolom Serial Number disembunyikan dari dokumen."}
            </Text>

            <View className="gap-2">
              {form.items.map((it, idx) => (
                <View key={idx} className="bg-card border border-border rounded-lg p-2.5 gap-2">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[11px] font-bold text-muted-foreground">Item #{idx + 1}</Text>
                    {form.items.length > 1 ? (
                      <Pressable onPress={() => removeItem(idx)} className="p-1">
                        <Trash2 size={14} color={colors.danger} />
                      </Pressable>
                    ) : null}
                  </View>
                  <View className="flex-row flex-wrap gap-2">
                    {skuShown ? (
                      <View className="w-28 gap-1">
                        <Text className="text-[11px] text-muted-foreground">Kode/SKU</Text>
                        <Input
                          value={it.sku || ""}
                          onChangeText={(v) => updateItem(idx, { sku: v })}
                          placeholder="SKU"
                        />
                      </View>
                    ) : null}
                    <View className="flex-1 min-w-[180px] gap-1">
                      <Text className="text-[11px] text-muted-foreground">Deskripsi Barang / Jasa</Text>
                      <Input
                        value={it.description}
                        onChangeText={(v) => updateItem(idx, { description: v })}
                        placeholder="Nama barang / jasa"
                      />
                    </View>
                    {form.showSerialColumn ? (
                      <View className="flex-1 min-w-[140px] gap-1">
                        <Text className="text-[11px] text-muted-foreground">Serial Number (opsional)</Text>
                        <Input
                          value={it.serialNumber || ""}
                          onChangeText={(v) => updateItem(idx, { serialNumber: v })}
                          placeholder="Kosongkan jika tidak ada"
                        />
                      </View>
                    ) : null}
                  </View>

                  <View className="flex-row flex-wrap gap-2">
                    <View className="w-20 gap-1">
                      <Text className="text-[11px] text-muted-foreground">Qty</Text>
                      <Input
                        keyboardType="numeric"
                        value={String(it.qty ?? "")}
                        onChangeText={(v) => updateItem(idx, { qty: Number(v.replace(/[^\d.]/g, "")) || 0 })}
                      />
                    </View>
                    <View className="w-24 gap-1">
                      <Text className="text-[11px] text-muted-foreground">Satuan</Text>
                      <Input
                        value={it.unit || ""}
                        onChangeText={(v) => updateItem(idx, { unit: v })}
                        placeholder="Unit"
                      />
                    </View>
                    {priced ? (
                      <View className="flex-1 min-w-[130px] gap-1">
                        <Text className="text-[11px] text-muted-foreground">Harga Satuan (Rp)</Text>
                        <Input
                          keyboardType="numeric"
                          value={String(it.unitPrice ?? 0)}
                          onChangeText={(v) => updateItem(idx, { unitPrice: Number(v.replace(/[^\d]/g, "")) || 0 })}
                        />
                      </View>
                    ) : form.docType === "surat-jalan" ? (
                      <View className="flex-1 min-w-[130px] gap-1">
                        <Text className="text-[11px] text-muted-foreground">Keterangan</Text>
                        <Input
                          value={it.remark || ""}
                          onChangeText={(v) => updateItem(idx, { remark: v })}
                          placeholder="Keterangan"
                        />
                      </View>
                    ) : (
                      <View className="flex-1 min-w-[130px] gap-1">
                        <Text className="text-[11px] text-muted-foreground">Kondisi</Text>
                        <Input
                          value={it.condition || ""}
                          onChangeText={(v) => updateItem(idx, { condition: v })}
                          placeholder="Baik"
                        />
                      </View>
                    )}
                  </View>
                </View>
              ))}
            </View>

            {/* Ringkasan Keuangan */}
            {priced ? (
              <View className="bg-card border border-border rounded-lg p-3 gap-2 mt-1">
                <View className="flex-row flex-wrap gap-2">
                  <View className="flex-1 min-w-[120px] gap-1">
                    <Text className="text-[11px] text-muted-foreground">Diskon (Rp)</Text>
                    <Input
                      keyboardType="numeric"
                      value={String(form.discount ?? 0)}
                      onChangeText={(v) => updateField("discount", Number(v.replace(/[^\d]/g, "")) || 0)}
                    />
                  </View>
                  <View className="w-24 gap-1">
                    <Text className="text-[11px] text-muted-foreground">PPN (%)</Text>
                    <Input
                      keyboardType="numeric"
                      value={String(form.ppnRate ?? 11)}
                      onChangeText={(v) => updateField("ppnRate", Number(v.replace(/[^\d.]/g, "")) || 0)}
                    />
                  </View>
                  <View className="flex-1 min-w-[120px] gap-1">
                    <Text className="text-[11px] text-muted-foreground">Potongan PPh (Rp)</Text>
                    <Input
                      keyboardType="numeric"
                      value={String(form.pphAmount ?? 0)}
                      onChangeText={(v) => updateField("pphAmount", Number(v.replace(/[^\d]/g, "")) || 0)}
                    />
                  </View>
                </View>
                <View className="border-t border-border pt-2 gap-1">
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-muted-foreground">Subtotal</Text>
                    <Text className="text-xs font-semibold">{rupiah(totals.subtotal)}</Text>
                  </View>
                  {totals.disc > 0 ? (
                    <View className="flex-row justify-between">
                      <Text className="text-xs text-muted-foreground">Diskon</Text>
                      <Text className="text-xs font-semibold">-{rupiah(totals.disc)}</Text>
                    </View>
                  ) : null}
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-muted-foreground">PPN {totals.ppnRate}%</Text>
                    <Text className="text-xs font-semibold">{rupiah(totals.ppn)}</Text>
                  </View>
                  <View className="flex-row justify-between">
                    <Text className="text-sm font-bold text-primary">TOTAL</Text>
                    <Text className="text-sm font-bold text-primary">{rupiah(totals.grandTotal)}</Text>
                  </View>
                </View>
              </View>
            ) : null}
          </View>

          {/* 4. REKENING (INVOICE) & CATATAN / KETENTUAN */}
          <View className="bg-panel/60 border border-border rounded-xl p-3 gap-2.5">
            <Text className="text-xs font-bold text-primary uppercase tracking-wide">
              4. {form.docType === "invoice" ? "Informasi Pembayaran & Catatan" : "Catatan / Syarat & Ketentuan"}
            </Text>
            {form.docType === "invoice" ? (
              <View className="flex-row flex-wrap gap-2">
                <View className="flex-1 min-w-[120px] gap-1">
                  <Text className="text-xs font-semibold">Bank</Text>
                  <Input value={form.bankName || ""} onChangeText={(v) => updateField("bankName", v)} placeholder="BCA / Mandiri" />
                </View>
                <View className="flex-1 min-w-[140px] gap-1">
                  <Text className="text-xs font-semibold">No. Rekening</Text>
                  <Input value={form.bankAccount || ""} onChangeText={(v) => updateField("bankAccount", v)} />
                </View>
                <View className="flex-1 min-w-[160px] gap-1">
                  <Text className="text-xs font-semibold">Atas Nama</Text>
                  <Input value={form.bankHolder || ""} onChangeText={(v) => updateField("bankHolder", v)} />
                </View>
              </View>
            ) : null}
            <View className="gap-1">
              <Text className="text-xs font-semibold">Poin Catatan / Ketentuan (1 baris = 1 poin bernomor)</Text>
              <Textarea
                value={notesText}
                onChangeText={(v) => {
                  notesDirtyRef.current = true;
                  setNotesText(v);
                  const arr = v
                    .split(/\r?\n/)
                    .map((l) => l.trim())
                    .filter(Boolean);
                  updateField("notes", arr);
                }}
                placeholder="Tulis syarat, ketentuan, atau catatan dokumen..."
              />
            </View>
            <View className="gap-1">
              <Text className="text-xs font-semibold">Catatan Tambahan (opsional)</Text>
              <Input
                value={form.noteText || ""}
                onChangeText={(v) => updateField("noteText", v)}
                placeholder="Catatan singkat tambahan"
              />
            </View>
          </View>

          {/* 5. PENANDA TANGAN */}
          <View className="bg-panel/60 border border-border rounded-xl p-3 gap-2">
            <View className="flex-row items-center justify-between gap-2">
              <Text className="text-xs font-bold text-primary uppercase tracking-wide">
                5. Tanda Tangan ({(form.signatures ?? []).length}/4)
              </Text>
              {(form.signatures ?? []).length < 4 ? (
                <Button size="sm" variant="outline" onPress={addSignature} className="h-7 px-2.5">
                  <Plus size={12} color={colors.primary} />
                  <Text className="text-[11px] font-semibold text-primary">Tambah TTD</Text>
                </Button>
              ) : null}
            </View>
            <View className="flex-row flex-wrap gap-2.5">
              {(form.signatures ?? []).map((sig, i) => (
                <View key={i} className="flex-1 min-w-[180px] bg-card border border-border rounded-lg p-2 gap-1.5">
                  <View className="flex-row items-center gap-1.5">
                    <View className="flex-1">
                      <Input
                        value={sig.heading || ""}
                        onChangeText={(v) => updateSignature(i, { heading: v })}
                        placeholder="Judul TTD (cth: Dibuat oleh)"
                      />
                    </View>
                    {(form.signatures ?? []).length > 1 ? (
                      <Pressable
                        onPress={() => removeSignature(i)}
                        hitSlop={8}
                        className="size-8 items-center justify-center rounded-lg bg-danger/10"
                      >
                        <Trash2 size={14} color={colors.danger} />
                      </Pressable>
                    ) : null}
                  </View>
                  <Input
                    value={sig.subtitle || ""}
                    onChangeText={(v) => updateSignature(i, { subtitle: v })}
                    placeholder="Subjudul (opsional)"
                  />
                  <Input
                    value={sig.name || ""}
                    onChangeText={(v) => updateSignature(i, { name: v })}
                    placeholder="Nama lengkap"
                  />
                  <Input
                    value={sig.title || ""}
                    onChangeText={(v) => updateSignature(i, { title: v })}
                    placeholder="Jabatan (opsional)"
                  />
                  <Input
                    value={sig.company || ""}
                    onChangeText={(v) => updateSignature(i, { company: v })}
                    placeholder="Perusahaan / Instansi (opsional)"
                  />
                </View>
              ))}
            </View>
          </View>
        </ScrollView>

        <DialogFooter className="flex-row flex-wrap justify-end gap-2 pt-2 border-t border-border">
          <Button variant="outline" onPress={() => onOpenChange(false)} disabled={generating !== null}>
            <Text>Tutup</Text>
          </Button>
          <Button variant="outline" onPress={() => void handleGenerate("excel")} disabled={generating !== null}>
            <FileSpreadsheet size={15} color={colors.success} />
            <Text>{generating === "excel" ? "Membuat Excel..." : "Generate Excel (.xlsx)"}</Text>
          </Button>
          <Button onPress={() => void handleGenerate("pdf")} disabled={generating !== null}>
            <FileDown size={15} color="#fff" />
            <Text>{generating === "pdf" ? "Membuat PDF..." : "Generate PDF"}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
