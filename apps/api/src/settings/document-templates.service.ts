import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { SettingsService, type CompanyProfile } from "./settings.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import type { DocumentTemplateType, NumberResetRule } from "../generated/prisma/client.js";
import { toWibDateIso } from "../common/utils/wib.js";

export const DOCUMENT_TEMPLATE_TYPES: DocumentTemplateType[] = [
  "INVOICE",
  "SURAT_JALAN",
  "QUOTATION",
  "SO",
  "PO",
  "LENDING",
];

export interface DocumentTemplateSnapshot {
  documentType: DocumentTemplateType;
  title: string;
  subtitle: string;
  logoFileId: string;
  letterheadFileId: string;
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  companyWebsite: string;
  companyNpwp: string;
  defaultNote: string;
  primaryColor: string;
  capturedAt: string;
}

export interface ResolvedDocumentTemplate {
  documentType: DocumentTemplateType;
  label: string;
  title: string;
  subtitle: string;
  logoFileId: string;
  letterheadFileId: string;
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  companyEmail: string;
  companyWebsite: string;
  companyNpwp: string;
  defaultNote: string;
  primaryColor: string;
  numberFormat: string;
  resetRule: NumberResetRule;
  currentSequence: number;
  sampleNumber: string;
  isCustomized: boolean;
  updatedAt: string | null;
}

export interface UpsertDocumentTemplateInput {
  title?: string;
  subtitle?: string;
  logoFileId?: string;
  letterheadFileId?: string;
  companyName?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyEmail?: string;
  companyWebsite?: string;
  companyNpwp?: string;
  defaultNote?: string;
  primaryColor?: string;
  numberFormat?: string;
  resetRule?: NumberResetRule;
}

interface TemplateMeta {
  label: string;
  defaultTitle: string;
  defaultSubtitle: string;
  defaultFormat: string;
  docNumberType: string;
  legacyFormatKey: string;
  legacyNotesKey?: string;
}

export const TEMPLATE_META: Record<DocumentTemplateType, TemplateMeta> = {
  INVOICE: {
    label: "Invoice (Faktur Tagihan)",
    defaultTitle: "INVOICE",
    defaultSubtitle: "Faktur Penagihan Resmi",
    defaultFormat: "INV/{YYYY}/{MM}/{0001}",
    docNumberType: "invoiceOut",
    legacyFormatKey: "nomor.pelanggan",
    legacyNotesKey: "template.notes.invoice",
  },
  SURAT_JALAN: {
    label: "Surat Jalan (Delivery Order)",
    defaultTitle: "SURAT JALAN / DELIVERY ORDER",
    defaultSubtitle: "Dokumen Pengiriman & Serah Terima Barang",
    defaultFormat: "SJN/{YYYY}/{MM}/{0001}",
    docNumberType: "suratJalan",
    legacyFormatKey: "nomor.suratJalan",
    legacyNotesKey: "template.notes.suratJalan",
  },
  QUOTATION: {
    label: "Penawaran Harga (Quotation)",
    defaultTitle: "PENAWARAN HARGA",
    defaultSubtitle: "Quotation / Proposal Penawaran",
    defaultFormat: "PNW/{YYYY}/{MM}/{0001}",
    docNumberType: "penawaran",
    legacyFormatKey: "nomor.penawaran",
    legacyNotesKey: "template.notes.quotation",
  },
  SO: {
    label: "Sales Order (SO)",
    defaultTitle: "SALES ORDER",
    defaultSubtitle: "Konfirmasi Pesanan Pelanggan",
    defaultFormat: "SO/{YYYY}/{MM}/{0001}",
    docNumberType: "clientPO",
    legacyFormatKey: "nomor.clientPO",
    legacyNotesKey: "template.notes.so",
  },
  PO: {
    label: "Purchase Order (PO)",
    defaultTitle: "PURCHASE ORDER",
    defaultSubtitle: "Surat Pemesanan Barang / Jasa",
    defaultFormat: "PO/{YYYY}/{MM}/{0001}",
    docNumberType: "pesanan",
    legacyFormatKey: "nomor.pesanan",
    legacyNotesKey: "template.notes.po",
  },
  LENDING: {
    label: "Bukti Peminjaman Barang",
    defaultTitle: "FORM PEMINJAMAN & SERAH TERIMA BARANG",
    defaultSubtitle: "Dokumen Peminjaman Aset / Inventaris",
    defaultFormat: "LND/{YYYY}/{MM}/{0001}",
    docNumberType: "peminjaman",
    legacyFormatKey: "nomor.peminjaman",
  },
};

const ROMAN_MONTHS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

export function computeResetPeriodKey(resetRule: NumberResetRule, at: Date = new Date()): string {
  const iso = toWibDateIso(at); // YYYY-MM-DD dalam WIB
  const yyyy = iso.slice(0, 4);
  const mm = iso.slice(5, 7);
  if (resetRule === "NEVER") return "ALL";
  if (resetRule === "YEARLY") return yyyy;
  return `${yyyy}-${mm}`;
}

export function formatDocumentNumberPattern(pattern: string, seq: number, at: Date = new Date()): string {
  const iso = toWibDateIso(at);
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  const yy = String(year).slice(-2);
  const romanMonth = ROMAN_MONTHS[Math.max(0, Math.min(11, month - 1))] || "I";
  const pad = (n: number, w: number) => String(n).padStart(w, "0");

  return (pattern || "")
    .replace(/\{TAHUN\}|\{YYYY\}|YYYY/g, String(year))
    .replace(/\{YY\}|\bYY\b/g, yy)
    .replace(/\{BULAN_ROMAWI\}|\{ROMAN_MM\}|ROMAN_MM/g, romanMonth)
    .replace(/\{BULAN\}|\{MM\}|MM/g, pad(month, 2))
    .replace(/\{(0+1)\}/g, (_m, zeros: string) => pad(seq, zeros.length))
    .replace(/\{NNNN\}|\{SEQ4\}|N{4}/g, pad(seq, 4))
    .replace(/\{NNN\}|\{SEQ3\}|\{SEQ\}|N{3}/g, pad(seq, 3))
    .replace(/###/g, pad(seq, 3))
    .replace(/##/g, pad(seq, 2));
}

export function hasSequenceToken(pattern: string): boolean {
  return /(\{0+1\}|\{NNNN\}|\{NNN\}|\{SEQ4\}|\{SEQ3\}|\{SEQ\}|N{3,4}|#{2,3})/.test(pattern);
}

@Injectable()
export class DocumentTemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  private normalizeDocType(raw: string): DocumentTemplateType {
    const upper = String(raw || "").trim().toUpperCase().replace(/-/g, "_");
    const alias: Record<string, DocumentTemplateType> = {
      INVOICE: "INVOICE",
      INVOICE_OUT: "INVOICE",
      SURAT_JALAN: "SURAT_JALAN",
      DO: "SURAT_JALAN",
      QUOTATION: "QUOTATION",
      PENAWARAN: "QUOTATION",
      SO: "SO",
      SALES_ORDER: "SO",
      CLIENT_PO: "SO",
      PO: "PO",
      PURCHASE_ORDER: "PO",
      SUPPLIER_PO: "PO",
      LENDING: "LENDING",
      PEMINJAMAN: "LENDING",
    };
    const resolved = alias[upper];
    if (!resolved) {
      throw new BadRequestException(`Jenis dokumen "${raw}" tidak dikenali`);
    }
    return resolved;
  }

  private async getSafeSetting(key?: string): Promise<string> {
    if (!key) return "";
    try {
      return await this.settings.getValue(key);
    } catch {
      return "";
    }
  }

  private async resolveOne(
    docType: DocumentTemplateType,
    company: CompanyProfile,
    row?: Awaited<ReturnType<PrismaService["main"]["documentTemplate"]["findUnique"]>>,
  ): Promise<ResolvedDocumentTemplate> {
    const meta = TEMPLATE_META[docType];
    const [legacyFormat, legacyNote] = await Promise.all([
      row?.numberFormat ? Promise.resolve(row.numberFormat) : this.getSafeSetting(meta.legacyFormatKey),
      row?.defaultNote !== undefined && row?.defaultNote !== null
        ? Promise.resolve(row.defaultNote)
        : this.getSafeSetting(meta.legacyNotesKey),
    ]);

    const numberFormat = (row?.numberFormat || legacyFormat || meta.defaultFormat).trim();
    const resetRule: NumberResetRule = row?.resetRule ?? "MONTHLY";
    const period = computeResetPeriodKey(resetRule);

    const seqRow = await this.prisma.main.documentNumber.findUnique({
      where: { docType_period: { docType: meta.docNumberType, period } },
    });
    const currentSequence = seqRow?.seq ?? 0;

    const primaryColor =
      row?.primaryColor && /^#[0-9a-fA-F]{6}$/.test(row.primaryColor)
        ? row.primaryColor
        : company.accentColor || "#1f2a6b";

    return {
      documentType: docType,
      label: meta.label,
      title: row?.title?.trim() || meta.defaultTitle,
      subtitle: row?.subtitle ?? meta.defaultSubtitle,
      logoFileId: row?.logoFileId ?? "",
      letterheadFileId: row?.letterheadFileId ?? "",
      companyName: row?.companyName ?? "",
      companyAddress: row?.companyAddress ?? "",
      companyPhone: row?.companyPhone ?? "",
      companyEmail: row?.companyEmail ?? "",
      companyWebsite: row?.companyWebsite ?? "",
      companyNpwp: row?.companyNpwp ?? "",
      defaultNote: row?.defaultNote !== undefined && row?.defaultNote !== null ? row.defaultNote : legacyNote,
      primaryColor,
      numberFormat,
      resetRule,
      currentSequence,
      sampleNumber: formatDocumentNumberPattern(numberFormat, currentSequence + 1),
      isCustomized: Boolean(row),
      updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
    };
  }

  async listAll(): Promise<ResolvedDocumentTemplate[]> {
    const [company, rows] = await Promise.all([
      this.settings.getCompanyProfile(),
      this.prisma.main.documentTemplate.findMany(),
    ]);
    const map = new Map(rows.map((r) => [r.documentType, r]));
    return Promise.all(DOCUMENT_TEMPLATE_TYPES.map((t) => this.resolveOne(t, company, map.get(t) ?? null)));
  }

  async getByType(rawDocType: string): Promise<ResolvedDocumentTemplate> {
    const docType = this.normalizeDocType(rawDocType);
    const [company, row] = await Promise.all([
      this.settings.getCompanyProfile(),
      this.prisma.main.documentTemplate.findUnique({ where: { documentType: docType } }),
    ]);
    return this.resolveOne(docType, company, row);
  }

  async upsert(
    rawDocType: string,
    input: UpsertDocumentTemplateInput,
    user: RequestUser,
  ): Promise<ResolvedDocumentTemplate> {
    const docType = this.normalizeDocType(rawDocType);
    const meta = TEMPLATE_META[docType];

    if (input.primaryColor !== undefined && input.primaryColor !== "") {
      if (!/^#[0-9a-fA-F]{6}$/.test(input.primaryColor.trim())) {
        throw new BadRequestException("Warna tema harus berformat hex #RRGGBB (contoh: #0F766E)");
      }
    }
    if (input.numberFormat !== undefined) {
      const fmt = input.numberFormat.trim();
      if (!fmt) {
        throw new BadRequestException("Format penomoran tidak boleh kosong");
      }
      if (!hasSequenceToken(fmt)) {
        throw new BadRequestException(
          "Format penomoran wajib menyertakan token urutan seperti {0001}, {NNNN}, atau {NNN}",
        );
      }
    }

    const existing = await this.getByType(docType);
    const nextTitle = (input.title !== undefined ? input.title : existing.title).trim() || meta.defaultTitle;
    const nextNumberFormat = (input.numberFormat !== undefined ? input.numberFormat : existing.numberFormat).trim();
    const nextPrimaryColor = (input.primaryColor !== undefined ? input.primaryColor : existing.primaryColor).trim() || "#1f2a6b";
    const nextResetRule: NumberResetRule = input.resetRule ?? existing.resetRule;
    const nextDefaultNote = input.defaultNote !== undefined ? input.defaultNote : existing.defaultNote;

    const data = {
      title: nextTitle,
      subtitle: input.subtitle !== undefined ? input.subtitle.trim() : existing.subtitle,
      logoFileId: input.logoFileId !== undefined ? input.logoFileId.trim() : existing.logoFileId,
      letterheadFileId: input.letterheadFileId !== undefined ? input.letterheadFileId.trim() : existing.letterheadFileId,
      companyName: input.companyName !== undefined ? input.companyName.trim() : existing.companyName,
      companyAddress: input.companyAddress !== undefined ? input.companyAddress.trim() : existing.companyAddress,
      companyPhone: input.companyPhone !== undefined ? input.companyPhone.trim() : existing.companyPhone,
      companyEmail: input.companyEmail !== undefined ? input.companyEmail.trim() : existing.companyEmail,
      companyWebsite: input.companyWebsite !== undefined ? input.companyWebsite.trim() : existing.companyWebsite,
      companyNpwp: input.companyNpwp !== undefined ? input.companyNpwp.trim() : existing.companyNpwp,
      defaultNote: nextDefaultNote,
      primaryColor: nextPrimaryColor,
      numberFormat: nextNumberFormat,
      resetRule: nextResetRule,
      updatedById: user.id,
    };

    await this.prisma.main.documentTemplate.upsert({
      where: { documentType: docType },
      create: { documentType: docType, ...data },
      update: data,
    });

    // Sinkronkan ke SystemSetting agar kode lama yang membaca nomor.* / template.notes.* tetap selaras
    await this.settings.set(meta.legacyFormatKey, nextNumberFormat, user, `Format penomoran ${meta.label}`);
    if (meta.legacyNotesKey) {
      await this.settings.set(meta.legacyNotesKey, nextDefaultNote, user, `Catatan template ${meta.label}`);
    }

    return this.getByType(docType);
  }

  async resetToDefault(rawDocType: string, user: RequestUser): Promise<ResolvedDocumentTemplate> {
    const docType = this.normalizeDocType(rawDocType);
    const meta = TEMPLATE_META[docType];
    await this.prisma.main.documentTemplate.deleteMany({ where: { documentType: docType } });
    await this.settings.set(meta.legacyFormatKey, meta.defaultFormat, user, `Reset format penomoran ${meta.label}`);
    return this.getByType(docType);
  }

  /** Bangun snapshot tampilan dokumen saat diterbitkan agar perubahan template di masa depan tidak mengubah dokumen lama. */
  async buildSnapshot(rawDocType: string): Promise<DocumentTemplateSnapshot> {
    const docType = this.normalizeDocType(rawDocType);
    const [tpl, company] = await Promise.all([
      this.getByType(docType),
      this.settings.getCompanyProfile(),
    ]);
    return {
      documentType: docType,
      title: tpl.title,
      subtitle: tpl.subtitle,
      logoFileId: tpl.logoFileId || company.logoFileId || "",
      letterheadFileId: tpl.letterheadFileId || company.letterheadFileId || "",
      companyName: tpl.companyName || company.name || "",
      companyAddress: tpl.companyAddress || company.address || "",
      companyPhone: tpl.companyPhone || company.phone || "",
      companyEmail: tpl.companyEmail || company.email || "",
      companyWebsite: tpl.companyWebsite || company.website || "",
      companyNpwp: tpl.companyNpwp || company.npwp || "",
      defaultNote: tpl.defaultNote || "",
      primaryColor: tpl.primaryColor || company.accentColor || "#1f2a6b",
      capturedAt: new Date().toISOString(),
    };
  }
}
