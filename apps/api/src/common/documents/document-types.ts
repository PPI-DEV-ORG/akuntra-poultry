import {
  IsArray,
  IsBoolean,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";

export const DOCUMENT_TYPES = [
  "serah-terima",
  "surat-jalan",
  "penawaran",
  "po",
  "invoice",
  "transfer",
  "so",
] as const;

export type GeneratedDocType = (typeof DOCUMENT_TYPES)[number];

export class DocumentItemDto {
  @IsOptional() @IsString()
  sku?: string;

  @IsString()
  description!: string;

  @IsOptional() @IsString()
  serialNumber?: string;

  @Type(() => Number)
  @IsNumber({}, { message: "Qty harus berupa angka" })
  qty!: number;

  @IsOptional() @IsString()
  unit?: string;

  @IsOptional() @Type(() => Number) @IsNumber()
  unitPrice?: number;

  /** Diskon baris (Rp). */
  @IsOptional() @Type(() => Number) @IsNumber()
  discount?: number;

  @IsOptional() @IsString()
  condition?: string;

  @IsOptional() @IsString()
  remark?: string;
}

export class DocumentPartyDto {
  @IsOptional() @IsString() company?: string;
  @IsOptional() @IsString() pic?: string;
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() npwp?: string;
}

export class DocumentSignatureDto {
  @IsString()
  heading!: string;

  @IsOptional() @IsString()
  subtitle?: string;

  @IsOptional() @IsString()
  name?: string;

  @IsOptional() @IsString()
  title?: string;

  @IsOptional() @IsString()
  company?: string;
}

export class GenerateDocumentDto {
  @IsIn(DOCUMENT_TYPES, { message: "Jenis dokumen tidak dikenali" })
  docType!: GeneratedDocType;

  @IsString()
  docNumber!: string;

  /** Tanggal dokumen (teks bebas seperti "Bekasi, 3 Desember 2026" atau ISO YYYY-MM-DD). */
  @IsOptional() @IsString()
  dateText?: string;

  @IsOptional() @IsString()
  city?: string;

  /** Tampilkan kolom Serial Number. Bila true, baris tanpa SN dibiarkan kosong. */
  @IsOptional() @IsBoolean()
  showSerialColumn?: boolean;

  /** Metadata spesifik per dokumen */
  @IsOptional() @IsString() validUntil?: string;
  @IsOptional() @IsString() dueDate?: string;
  @IsOptional() @IsString() subject?: string;
  @IsOptional() @IsString() intro?: string;
  @IsOptional() @IsString() closing?: string;
  @IsOptional() @IsString() projectName?: string;
  @IsOptional() @IsString() refPoLabel?: string;
  @IsOptional() @IsString() refPoNumber?: string;
  @IsOptional() @IsString() refDeliveryNumber?: string;
  @IsOptional() @IsString() refVendorQuote?: string;
  @IsOptional() @IsString() transferReason?: string;
  @IsOptional() @IsString() vehicle?: string;
  @IsOptional() @IsString() driver?: string;
  @IsOptional() @IsString() deliveryDate?: string;
  @IsOptional() @IsString() paymentTerms?: string;
  @IsOptional() @IsString() noteText?: string;
  @IsOptional() @IsString() terbilangText?: string;

  /** Informasi pihak / gudang (kiri & kanan untuk box 2 kolom, atau tujuan tunggal) */
  @IsOptional() @ValidateNested() @Type(() => DocumentPartyDto)
  partyLeft?: DocumentPartyDto;

  @IsOptional() @ValidateNested() @Type(() => DocumentPartyDto)
  partyRight?: DocumentPartyDto;

  /** Daftar item barang / jasa */
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DocumentItemDto)
  items!: DocumentItemDto[];

  /** Keuangan (Penawaran, PO, Invoice, SO) */
  @IsOptional() @Type(() => Number) @IsNumber() discount?: number;
  @IsOptional() @Type(() => Number) @IsNumber() ppnRate?: number;
  @IsOptional() @IsBoolean() ppnIncluded?: boolean;
  @IsOptional() @Type(() => Number) @IsNumber() pphAmount?: number;
  @IsOptional() @IsString() pphLabel?: string;
  @IsOptional() @IsString() dpLabel?: string;
  @IsOptional() @Type(() => Number) @IsNumber() dpAmount?: number;

  /** Info rekening pembayaran (Invoice) */
  @IsOptional() @IsString() bankName?: string;
  @IsOptional() @IsString() bankAccount?: string;
  @IsOptional() @IsString() bankHolder?: string;

  /** Judul dokumen override (opsional, dari template independen) */
  @IsOptional() @IsString() customTitle?: string;

  /** Snapshot template dokumen yang sudah terbit (opsional) */
  @IsOptional() @IsObject() templateSnapshot?: Record<string, unknown>;

  /** Daftar catatan / syarat & ketentuan bernomor */
  @IsOptional() @IsArray() @IsString({ each: true })
  notes?: string[];

  /** Blok tanda tangan */
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => DocumentSignatureDto)
  signatures?: DocumentSignatureDto[];
}

export const DOC_TITLES: Record<GeneratedDocType, string> = {
  "serah-terima": "SURAT SERAH TERIMA BARANG",
  "surat-jalan": "SURAT JALAN",
  penawaran: "PENAWARAN HARGA",
  po: "PURCHASE ORDER",
  invoice: "INVOICE",
  transfer: "TRANSFER ANTAR GUDANG",
  so: "SALES ORDER",
};

export const DOC_FILE_PREFIX: Record<GeneratedDocType, string> = {
  "serah-terima": "Serah-Terima",
  "surat-jalan": "Surat-Jalan",
  penawaran: "Penawaran",
  po: "Purchase-Order",
  invoice: "Invoice",
  transfer: "Transfer-Gudang",
  so: "Sales-Order",
};

export const MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

/** Format tanggal WIB ke "D MMMM YYYY", mis. "3 Desember 2026". */
export function formatWibDateIndo(input?: Date | string | null): string {
  if (typeof input === "string" && input.trim()) {
    // Jika sudah berbentuk teks non-ISO (mis. "Bekasi, 10 Oktober 2026"), kembalikan apa adanya
    if (!/^\d{4}-\d{2}-\d{2}/.test(input.trim())) {
      return input.trim();
    }
    const [y, m, d] = input.trim().slice(0, 10).split("-").map(Number);
    if (y && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${d} ${MONTHS_ID[m - 1]} ${y}`;
    }
  }
  const base = input instanceof Date && !Number.isNaN(input.getTime()) ? input : new Date();
  const wib = new Date(base.getTime() + 7 * 60 * 60 * 1000);
  return `${wib.getUTCDate()} ${MONTHS_ID[wib.getUTCMonth()]} ${wib.getUTCFullYear()}`;
}

export function isPricedDoc(docType: GeneratedDocType): boolean {
  return docType === "penawaran" || docType === "po" || docType === "invoice" || docType === "so";
}

export function defaultShowSerialColumn(docType: GeneratedDocType, items: DocumentItemDto[]): boolean {
  if (docType === "serah-terima" || docType === "surat-jalan" || docType === "transfer") {
    return true;
  }
  return items.some((it) => Boolean(it.serialNumber?.trim()));
}

export function calcFinancials(dto: GenerateDocumentDto) {
  let subtotal = 0;
  const lineTotals: number[] = [];
  for (const it of dto.items) {
    const qty = Number(it.qty) || 0;
    const price = Number(it.unitPrice) || 0;
    const lineDisc = Math.max(0, Number(it.discount) || 0);
    const total = Math.max(0, Math.round(qty * price - lineDisc));
    lineTotals.push(total);
    subtotal += total;
  }
  const discount = Math.max(0, Math.round(Number(dto.discount) || 0));
  const netBeforeTax = Math.max(0, subtotal - discount);
  const ppnRate = dto.ppnRate !== undefined && Number.isFinite(Number(dto.ppnRate)) ? Number(dto.ppnRate) : 11;
  const ppnAmount =
    ppnRate > 0
      ? dto.ppnIncluded
        ? Math.round((netBeforeTax * ppnRate) / (100 + ppnRate))
        : Math.round((netBeforeTax * ppnRate) / 100)
      : 0;
  const pphAmount = Math.max(0, Math.round(Number(dto.pphAmount) || 0));
  const grandTotal = Math.max(0, netBeforeTax + (dto.ppnIncluded ? 0 : ppnAmount) - pphAmount);
  return {
    lineTotals,
    subtotal,
    discount,
    netBeforeTax,
    ppnRate,
    ppnAmount,
    pphAmount,
    grandTotal,
  };
}
