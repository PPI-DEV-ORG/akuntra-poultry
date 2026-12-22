import * as React from "react";
import { View, ScrollView, Image, Pressable } from "react-native";
import { Eye, Palette, RotateCcw, Save, FileText, Hash, Building2 } from "lucide-react-native";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/text";
import { FormField } from "@/components/akuntra/basics";
import { FileUploader } from "@/components/akuntra/file-uploader";
import { useApp } from "@/store/app-store";
import { useBreakpoint } from "@/hooks/use-breakpoint";
import {
  authFileUrl,
  getDocumentTemplates,
  resetDocumentTemplate,
  updateDocumentTemplate,
  type DocumentTemplateConfig,
  type DocumentTemplateType,
  type NumberResetRule,
} from "@/services/api";
import { colors } from "@/tokens";
import { cn } from "@/lib/utils";

const DOC_TABS: { type: DocumentTemplateType; short: string; label: string }[] = [
  { type: "INVOICE", short: "Invoice", label: "Invoice (Faktur Tagihan)" },
  { type: "SURAT_JALAN", short: "Surat Jalan", label: "Surat Jalan (DO)" },
  { type: "QUOTATION", short: "Penawaran", label: "Penawaran Harga" },
  { type: "SO", short: "Sales Order", label: "Sales Order (SO)" },
  { type: "PO", short: "Purchase Order", label: "Purchase Order (PO)" },
  { type: "LENDING", short: "Peminjaman", label: "Bukti Peminjaman Barang" },
];

const COLOR_PRESETS = [
  { label: "Biru Tua", hex: "#1f2a6b" },
  { label: "Teal", hex: "#0f766e" },
  { label: "Emerald", hex: "#0f5132" },
  { label: "Marun", hex: "#7f1d1d" },
  { label: "Slate", hex: "#334155" },
  { label: "Ungu", hex: "#4c1d95" },
  { label: "Amber", hex: "#92400e" },
  { label: "Hitam", hex: "#111827" },
] as const;

const RESET_OPTIONS: { value: NumberResetRule; label: string; hint: string }[] = [
  { value: "MONTHLY", label: "Bulanan", hint: "Reset ke 1 tiap awal bulan" },
  { value: "YEARLY", label: "Tahunan", hint: "Reset ke 1 tiap awal tahun" },
  { value: "NEVER", label: "Tidak Pernah", hint: "Berjalan terus tanpa reset" },
];

const FORMAT_TOKENS = ["{YYYY}", "{YY}", "{MM}", "{ROMAN_MM}", "{0001}", "{NNN}"] as const;
const ROMAN_MONTHS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

function previewNumber(pattern: string, seq: number): string {
  const now = new Date();
  const yyyy = String(now.getFullYear());
  const yy = yyyy.slice(-2);
  const m = now.getMonth() + 1;
  const mm = String(m).padStart(2, "0");
  const roman = ROMAN_MONTHS[m - 1] ?? "I";
  const pad = (n: number, w: number) => String(n).padStart(w, "0");
  return (pattern || "")
    .replace(/\{TAHUN\}|\{YYYY\}|YYYY/g, yyyy)
    .replace(/\{YY\}|\bYY\b/g, yy)
    .replace(/\{BULAN_ROMAWI\}|\{ROMAN_MM\}|ROMAN_MM/g, roman)
    .replace(/\{BULAN\}|\{MM\}|MM/g, mm)
    .replace(/\{(0+1)\}/g, (_m, z: string) => pad(seq, z.length))
    .replace(/\{NNNN\}|\{SEQ4\}|N{4}/g, pad(seq, 4))
    .replace(/\{NNN\}|\{SEQ3\}|\{SEQ\}|N{3}/g, pad(seq, 3));
}

function normalizeHex(val: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim() : "#1f2a6b";
}

function DocumentLivePreview({
  form,
  fallbackCompany,
}: {
  form: DocumentTemplateConfig;
  fallbackCompany: {
    name?: string;
    address?: string;
    phone?: string;
    email?: string;
    logoFileId?: string;
  };
}) {
  const accent = normalizeHex(form.primaryColor);
  const compName = form.companyName.trim() || fallbackCompany.name || "CV. GHINA MULTI PRIMA";
  const compAddr = form.companyAddress.trim() || fallbackCompany.address || "Alamat perusahaan";
  const compContact = [
    form.companyPhone.trim() || fallbackCompany.phone,
    form.companyEmail.trim() || fallbackCompany.email,
  ]
    .filter(Boolean)
    .join(" · ");
  const logoId = form.logoFileId.trim() || fallbackCompany.logoFileId || "";
  const logoUri = logoId ? authFileUrl(logoId) : "";
  const sampleNo = previewNumber(form.numberFormat, (form.currentSequence ?? 0) + 1);
  const noteLines = (form.defaultNote || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  return (
    <View className="bg-white border border-border rounded-xl p-4 shadow-sm">
      <View className="flex-row items-center justify-between mb-2">
        <Text className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Pratinjau Langsung (Live Preview)
        </Text>
        <View className="px-2 py-0.5 rounded-full" style={{ backgroundColor: `${accent}18` }}>
          <Text className="text-[10px] font-semibold" style={{ color: accent }}>
            {form.documentType}
          </Text>
        </View>
      </View>

      {/* Header Dokumen */}
      <View
        className="flex-row items-start justify-between gap-3 pb-3 mb-3"
        style={{ borderBottomWidth: 2, borderBottomColor: accent }}
      >
        <View className="flex-row items-start gap-2.5 flex-1 min-w-0">
          {logoUri ? (
            <Image
              source={{ uri: logoUri }}
              style={{ width: 38, height: 38, borderRadius: 6 }}
              resizeMode="contain"
            />
          ) : (
            <View
              className="w-9 h-9 rounded-md items-center justify-center"
              style={{ backgroundColor: accent }}
            >
              <Text className="text-white font-bold text-xs">
                {compName.slice(0, 2).toUpperCase()}
              </Text>
            </View>
          )}
          <View className="flex-1 min-w-0">
            <Text className="text-sm font-bold" style={{ color: accent }} numberOfLines={1}>
              {compName}
            </Text>
            <Text className="text-[10px] text-slate-600" numberOfLines={2}>
              {compAddr}
            </Text>
            {compContact ? (
              <Text className="text-[10px] text-slate-500" numberOfLines={1}>
                {compContact}
              </Text>
            ) : null}
          </View>
        </View>

        <View className="items-end">
          <Text className="text-sm font-extrabold" style={{ color: accent }}>
            {form.title || form.documentType}
          </Text>
          {form.subtitle ? (
            <Text className="text-[10px] text-slate-500">{form.subtitle}</Text>
          ) : null}
          <Text className="text-[10px] font-mono font-semibold text-slate-800 mt-1">
            No: {sampleNo || "-"}
          </Text>
        </View>
      </View>

      {/* Contoh Tabel */}
      <View className="border border-slate-200 rounded-md overflow-hidden mb-3">
        <View className="flex-row px-2.5 py-1.5" style={{ backgroundColor: accent }}>
          <Text className="text-[10px] font-bold text-white w-7">No</Text>
          <Text className="text-[10px] font-bold text-white flex-1">Deskripsi Item</Text>
          <Text className="text-[10px] font-bold text-white w-12 text-right">Qty</Text>
          <Text className="text-[10px] font-bold text-white w-24 text-right">Nominal</Text>
        </View>
        <View className="flex-row px-2.5 py-1.5 border-b border-slate-100 bg-white">
          <Text className="text-[10px] text-slate-700 w-7">1</Text>
          <Text className="text-[10px] text-slate-800 flex-1">Contoh Item Barang / Jasa A</Text>
          <Text className="text-[10px] text-slate-700 w-12 text-right">2 Unit</Text>
          <Text className="text-[10px] text-slate-800 w-24 text-right">Rp 1.500.000</Text>
        </View>
        <View className="flex-row px-2.5 py-1.5 bg-slate-50">
          <Text className="text-[10px] text-slate-700 w-7">2</Text>
          <Text className="text-[10px] text-slate-800 flex-1">Contoh Item Barang / Jasa B</Text>
          <Text className="text-[10px] text-slate-700 w-12 text-right">1 Set</Text>
          <Text className="text-[10px] text-slate-800 w-24 text-right">Rp 750.000</Text>
        </View>
      </View>

      {/* Catatan / Footer */}
      <View
        className="rounded-md p-2.5"
        style={{ backgroundColor: `${accent}0D`, borderLeftWidth: 3, borderLeftColor: accent }}
      >
        <Text className="text-[10px] font-bold mb-1" style={{ color: accent }}>
          Catatan / Ketentuan Dokumen
        </Text>
        {noteLines.length > 0 ? (
          noteLines.map((line, i) => (
            <Text key={i} className="text-[10px] text-slate-700 leading-4">
              {i + 1}. {line}
            </Text>
          ))
        ) : (
          <Text className="text-[10px] italic text-slate-400">
            Belum ada catatan standar untuk dokumen ini.
          </Text>
        )}
      </View>
    </View>
  );
}

export function DocumentTemplatesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { companyProfile, toast } = useApp();
  const { isDesktop } = useBreakpoint();
  const [templates, setTemplates] = React.useState<DocumentTemplateConfig[]>([]);
  const [activeType, setActiveType] = React.useState<DocumentTemplateType>("INVOICE");
  const [form, setForm] = React.useState<DocumentTemplateConfig | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [mobilePreviewOpen, setMobilePreviewOpen] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getDocumentTemplates()
      .then((list) => {
        if (cancelled) return;
        setTemplates(list);
        setForm((prev) => {
          const target = prev?.documentType ?? activeType;
          const found = list.find((t) => t.documentType === target) ?? list[0] ?? null;
          return found ? { ...found } : null;
        });
      })
      .catch((e: unknown) => {
        if (!cancelled) toast((e as Error)?.message ?? "Gagal memuat template dokumen", "danger");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeType, toast]);

  function selectTab(docType: DocumentTemplateType) {
    setActiveType(docType);
    const found = templates.find((t) => t.documentType === docType);
    if (found) setForm({ ...found });
  }

  function updateField<K extends keyof DocumentTemplateConfig>(key: K, value: DocumentTemplateConfig[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  async function handleSave() {
    if (!form) return;
    setSaving(true);
    try {
      const saved = await updateDocumentTemplate(form.documentType, {
        title: form.title,
        subtitle: form.subtitle,
        logoFileId: form.logoFileId,
        letterheadFileId: form.letterheadFileId,
        companyName: form.companyName,
        companyAddress: form.companyAddress,
        companyPhone: form.companyPhone,
        companyEmail: form.companyEmail,
        companyWebsite: form.companyWebsite,
        companyNpwp: form.companyNpwp,
        defaultNote: form.defaultNote,
        primaryColor: form.primaryColor,
        numberFormat: form.numberFormat,
        resetRule: form.resetRule,
      });
      setTemplates((prev) => prev.map((t) => (t.documentType === saved.documentType ? saved : t)));
      setForm({ ...saved });
      toast(`Template ${saved.label} berhasil disimpan secara independen.`);
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Gagal menyimpan template dokumen", "danger");
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    if (!form) return;
    setSaving(true);
    try {
      const fresh = await resetDocumentTemplate(form.documentType);
      setTemplates((prev) => prev.map((t) => (t.documentType === fresh.documentType ? fresh : t)));
      setForm({ ...fresh });
      toast(`Template ${fresh.label} dikembalikan ke pengaturan default.`);
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Gagal mereset template", "danger");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="w-full max-w-[1280px] max-h-[92vh]"
        style={isDesktop ? { width: "94vw" as unknown as number, maxWidth: 1280 } : undefined}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>Pengaturan Template Dokumen Independen</DialogTitle>
          <Text className="text-xs text-muted-foreground">
            Atur header, warna tema, catatan footer, dan penomoran secara terpisah per jenis dokumen. Perubahan hanya berlaku untuk dokumen baru/draf (tidak mengubah dokumen lama yang sudah terbit).
          </Text>
        </DialogHeader>

        {/* Tab Jenis Dokumen — shrink-0 agar tidak terpotong secara vertikal */}
        <View className="shrink-0 py-1 border-b border-border/70">
          {isDesktop ? (
            <View className="flex-row flex-wrap gap-2 pb-1">
              {DOC_TABS.map((t) => {
                const active = activeType === t.type;
                const meta = templates.find((x) => x.documentType === t.type);
                return (
                  <Pressable
                    key={t.type}
                    onPress={() => selectTab(t.type)}
                    className={cn(
                      "px-3.5 py-2 rounded-lg border flex-row items-center gap-2",
                      active ? "bg-primary border-primary" : "bg-panel border-border",
                    )}
                  >
                    <View
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: active ? "#ffffff" : normalizeHex(meta?.primaryColor || "#1f2a6b") }}
                    />
                    <Text className={cn("text-xs font-semibold", active ? "text-primary-foreground" : "text-foreground")}>
                      {t.short}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ flexGrow: 0, flexShrink: 0 }}
              contentContainerStyle={{ gap: 8, paddingVertical: 4 }}
            >
              {DOC_TABS.map((t) => {
                const active = activeType === t.type;
                const meta = templates.find((x) => x.documentType === t.type);
                return (
                  <Pressable
                    key={t.type}
                    onPress={() => selectTab(t.type)}
                    className={cn(
                      "px-3.5 py-2 rounded-lg border flex-row items-center gap-2",
                      active ? "bg-primary border-primary" : "bg-panel border-border",
                    )}
                  >
                    <View
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: active ? "#ffffff" : normalizeHex(meta?.primaryColor || "#1f2a6b") }}
                    />
                    <Text className={cn("text-xs font-semibold", active ? "text-primary-foreground" : "text-foreground")}>
                      {t.short}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>

        {loading || !form ? (
          <View className="py-10 items-center">
            <Text className="text-sm text-muted-foreground">Memuat konfigurasi template...</Text>
          </View>
        ) : (
          <View className={cn("flex-1 min-h-0 gap-5", isDesktop ? "flex-row" : "flex-col")}>
            {/* Form Konfigurasi — scrollable mandiri (40% di desktop) */}
            <ScrollView
              className={cn("min-h-0", isDesktop ? "min-w-0 pr-2" : "flex-1 w-full")}
              style={isDesktop ? { flex: 2 } : undefined}
              contentContainerStyle={{ gap: 16, paddingBottom: 16 }}
              showsVerticalScrollIndicator
            >
                {!isDesktop ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => setMobilePreviewOpen((v) => !v)}
                    className="flex-row items-center justify-center gap-1.5"
                  >
                    <Eye size={14} color={colors.primary} />
                    <Text className="text-xs font-semibold text-primary">
                      {mobilePreviewOpen ? "Sembunyikan Pratinjau" : "Lihat Pratinjau Dokumen"}
                    </Text>
                  </Button>
                ) : null}

                {!isDesktop && mobilePreviewOpen ? (
                  <DocumentLivePreview form={form} fallbackCompany={companyProfile} />
                ) : null}

                {/* 1. Header Dokumen */}
                <View className="border border-border rounded-xl p-3.5 gap-3 bg-card">
                  <View className="flex-row items-center gap-2">
                    <Building2 size={15} color={colors.primary} />
                    <Text className="text-sm font-bold text-foreground">Header & Identitas Dokumen</Text>
                  </View>
                  <View className="flex-row flex-wrap gap-3">
                    <View className="flex-1 min-w-[160px]">
                      <FormField label="Judul Dokumen *">
                        <Input
                          value={form.title}
                          onChangeText={(v) => updateField("title", v)}
                          placeholder="mis. INVOICE / FAKTUR"
                        />
                      </FormField>
                    </View>
                    <View className="flex-1 min-w-[160px]">
                      <FormField label="Subjudul (Opsional)">
                        <Input
                          value={form.subtitle}
                          onChangeText={(v) => updateField("subtitle", v)}
                          placeholder="mis. Faktur Penagihan Resmi"
                        />
                      </FormField>
                    </View>
                  </View>

                  <View className="flex-row flex-wrap gap-3">
                    <View className="flex-1 min-w-[160px]">
                      <FormField label="Override Nama Perusahaan">
                        <Input
                          value={form.companyName}
                          onChangeText={(v) => updateField("companyName", v)}
                          placeholder={companyProfile.name || "CV. GHINA MULTI PRIMA"}
                        />
                      </FormField>
                    </View>
                    <View className="flex-1 min-w-[160px]">
                      <FormField label="Override Telepon / Kontak">
                        <Input
                          value={form.companyPhone}
                          onChangeText={(v) => updateField("companyPhone", v)}
                          placeholder={companyProfile.phone || "021-xxxx"}
                        />
                      </FormField>
                    </View>
                  </View>

                  <View className="flex-row flex-wrap gap-3">
                    <View className="flex-1 min-w-[160px]">
                      <FormField label="Override Email">
                        <Input
                          value={form.companyEmail}
                          onChangeText={(v) => updateField("companyEmail", v)}
                          placeholder={companyProfile.email || "finance@perusahaan.co.id"}
                        />
                      </FormField>
                    </View>
                    <View className="flex-1 min-w-[160px]">
                      <FormField label="Override NPWP">
                        <Input
                          value={form.companyNpwp}
                          onChangeText={(v) => updateField("companyNpwp", v)}
                          placeholder={companyProfile.npwp || "00.000.000.0-000.000"}
                        />
                      </FormField>
                    </View>
                  </View>

                  <FormField label="Override Alamat Perusahaan">
                    <Textarea
                      value={form.companyAddress}
                      onChangeText={(v) => updateField("companyAddress", v)}
                      placeholder={companyProfile.address || "Kosongkan untuk mengikuti alamat profil perusahaan"}
                      numberOfLines={2}
                    />
                  </FormField>

                  <FormField label="Logo Khusus Dokumen Ini (Opsional)">
                    <View className="gap-2">
                      <FileUploader
                        label="Pilih Logo Khusus (PNG/JPG)"
                        kind="foto"
                        autoFlush
                        onUploaded={(fileId) => {
                          updateField("logoFileId", String(fileId));
                          toast("Logo khusus dokumen berhasil diunggah.");
                        }}
                      />
                      {form.logoFileId ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onPress={() => updateField("logoFileId", "")}
                          className="self-start"
                        >
                          <Text className="text-xs text-destructive">Hapus Logo Khusus (Ikuti Global)</Text>
                        </Button>
                      ) : null}
                    </View>
                  </FormField>
                </View>

                {/* 2. Warna Tema */}
                <View className="border border-border rounded-xl p-3.5 gap-3 bg-card">
                  <View className="flex-row items-center gap-2">
                    <Palette size={15} color={colors.primary} />
                    <Text className="text-sm font-bold text-foreground">Warna Tema Dokumen</Text>
                  </View>
                  <View className="flex-row flex-wrap gap-2">
                    {COLOR_PRESETS.map((c) => {
                      const selected = form.primaryColor.toLowerCase() === c.hex.toLowerCase();
                      return (
                        <Pressable
                          key={c.hex}
                          onPress={() => updateField("primaryColor", c.hex)}
                          className={cn(
                            "flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-lg border",
                            selected ? "border-primary bg-primary/10" : "border-border bg-panel",
                          )}
                        >
                          <View className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: c.hex }} />
                          <Text className="text-xs text-foreground">{c.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <View className="flex-row items-center gap-3">
                    <View
                      className="w-9 h-9 rounded-lg border border-border"
                      style={{ backgroundColor: normalizeHex(form.primaryColor) }}
                    />
                    <View className="flex-1 max-w-[200px]">
                      <Input
                        value={form.primaryColor}
                        onChangeText={(v) => updateField("primaryColor", v)}
                        placeholder="#0F766E"
                        autoCapitalize="none"
                      />
                    </View>
                    <Text className="text-xs text-muted-foreground">Format hex #RRGGBB</Text>
                  </View>
                </View>

                {/* 3. Format Penomoran & Aturan Reset */}
                <View className="border border-border rounded-xl p-3.5 gap-3 bg-card">
                  <View className="flex-row items-center gap-2">
                    <Hash size={15} color={colors.primary} />
                    <Text className="text-sm font-bold text-foreground">Format Penomoran & Reset</Text>
                  </View>
                  <FormField label="Pola Format Nomor *">
                    <Input
                      value={form.numberFormat}
                      onChangeText={(v) => updateField("numberFormat", v)}
                      placeholder="INV/{YYYY}/{MM}/{0001}"
                      autoCapitalize="none"
                    />
                  </FormField>
                  <View className="flex-row flex-wrap gap-1.5">
                    {FORMAT_TOKENS.map((tok) => (
                      <Pressable
                        key={tok}
                        onPress={() => updateField("numberFormat", `${form.numberFormat}${tok}`)}
                        className="px-2 py-1 rounded-md bg-panel border border-border"
                      >
                        <Text className="text-[11px] font-mono text-primary">{tok}</Text>
                      </Pressable>
                    ))}
                  </View>

                  <FormField label="Reset Nomor Urut">
                    <View className="flex-row flex-wrap gap-2">
                      {RESET_OPTIONS.map((opt) => {
                        const selected = form.resetRule === opt.value;
                        return (
                          <Pressable
                            key={opt.value}
                            onPress={() => updateField("resetRule", opt.value)}
                            className={cn(
                              "px-3 py-2 rounded-lg border",
                              selected ? "border-primary bg-primary/10" : "border-border bg-panel",
                            )}
                          >
                            <Text className={cn("text-xs font-semibold", selected ? "text-primary" : "text-foreground")}>
                              {opt.label}
                            </Text>
                            <Text className="text-[10px] text-muted-foreground">{opt.hint}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </FormField>

                  <View className="flex-row flex-wrap items-center justify-between gap-2 bg-panel rounded-lg px-3 py-2">
                    <Text className="text-xs text-muted-foreground">
                      Nomor berjalan saat ini: <Text className="font-bold text-foreground">{form.currentSequence}</Text>
                    </Text>
                    <Text className="text-xs font-mono font-bold text-primary">
                      Berikutnya: {previewNumber(form.numberFormat, form.currentSequence + 1)}
                    </Text>
                  </View>
                </View>

                {/* 4. Template Note / Footer */}
                <View className="border border-border rounded-xl p-3.5 gap-3 bg-card">
                  <View className="flex-row items-center gap-2">
                    <FileText size={15} color={colors.primary} />
                    <Text className="text-sm font-bold text-foreground">Template Note / Footer</Text>
                  </View>
                  <Textarea
                    value={form.defaultNote}
                    onChangeText={(v) => updateField("defaultNote", v)}
                    placeholder="Tulis syarat & ketentuan, instruksi pembayaran, atau catatan pengiriman (pisahkan tiap poin dengan baris baru)..."
                    numberOfLines={4}
                  />
                </View>
            </ScrollView>

            {/* Live Preview Desktop — diam (still) di kanan (60% di desktop) */}
            {isDesktop ? (
              <View className="min-w-0 min-h-0" style={{ flex: 3 }}>
                <ScrollView showsVerticalScrollIndicator contentContainerStyle={{ paddingBottom: 16 }}>
                  <DocumentLivePreview form={form} fallbackCompany={companyProfile} />
                </ScrollView>
              </View>
            ) : null}
          </View>
        )}

        <DialogFooter className="flex-row flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
          <Button
            variant="outline"
            size="sm"
            disabled={saving || !form}
            onPress={handleReset}
            className="flex-row items-center gap-1.5"
          >
            <RotateCcw size={14} color={colors.text} />
            <Text className="text-xs">Reset Default Dokumen Ini</Text>
          </Button>
          <View className="flex-row gap-2">
            <Button variant="ghost" size="sm" onPress={() => onOpenChange(false)}>
              <Text className="text-xs">Tutup</Text>
            </Button>
            <Button
              size="sm"
              disabled={saving || !form}
              onPress={handleSave}
              className="flex-row items-center gap-1.5"
            >
              <Save size={14} color="#ffffff" />
              <Text className="text-xs font-semibold text-primary-foreground">
                {saving ? "Menyimpan..." : "Simpan Template"}
              </Text>
            </Button>
          </View>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
