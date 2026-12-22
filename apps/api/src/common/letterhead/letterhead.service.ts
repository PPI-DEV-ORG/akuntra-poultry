import { Injectable, Optional } from "@nestjs/common";
import type ExcelJS from "exceljs";
import { SettingsService, type CompanyProfile } from "../../settings/settings.service.js";
import {
  DocumentTemplatesService,
  type DocumentTemplateSnapshot,
} from "../../settings/document-templates.service.js";
import { UploadService } from "../../upload/upload.service.js";
import type { DocumentTemplateType } from "../../generated/prisma/client.js";

export const DEFAULT_COMPANY_NAME = "CV. GHINA MULTI PRIMA";
export const DEFAULT_COMPANY_TAGLINE = "Perdagangan Umum & Jasa";
export const NAVY_HEX = "#1f2a6b";
export const NAVY_ARGB = "FF1F2A6B";
export const INK_HEX = "#1b1f33";
export const MUTED_HEX = "#5a6078";
export const LINE_HEX = "#c9cde0";
export const LINE_ARGB = "FFC9CDE0";
export const PANEL_HEX = "#eef0f8";
export const PANEL_ARGB = "FFEEF0F8";

export function normalizeAccentHex(input?: string | null): string {
  const raw = (input ?? "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw.toLowerCase() : NAVY_HEX;
}

export function hexToArgb(hex: string): string {
  return `FF${hex.replace(/^#/, "").toUpperCase()}`;
}

/** Hitung warna latar lembut (tint) yang serasi dengan warna tema utama. */
export function tintHexColor(hex: string, whiteRatio = 0.91): string {
  const clean = normalizeAccentHex(hex).slice(1);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * whiteRatio);
  const toHex = (c: number) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, "0");
  return `#${toHex(mix(r))}${toHex(mix(g))}${toHex(mix(b))}`;
}

export function resolveThemeColors(lh?: Pick<ResolvedLetterhead, "accentColor">) {
  const accentHex = normalizeAccentHex(lh?.accentColor);
  const panelHex = tintHexColor(accentHex, 0.91);
  return {
    accentHex,
    accentArgb: hexToArgb(accentHex),
    panelHex,
    panelArgb: hexToArgb(panelHex),
  };
}

export interface ResolvedImage {
  buffer: Buffer;
  ext: "png" | "jpeg";
  dataUrl: string;
  width?: number;
  height?: number;
}

export interface ResolvedLetterhead {
  companyName: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  npwp: string;
  city: string;
  bankName: string;
  bankAccount: string;
  bankHolder: string;
  signatoryName: string;
  signatoryTitle: string;
  poTerms: string;
  accentColor?: string;
  docTitle?: string;
  defaultNote?: string;
  letterheadImage?: ResolvedImage;
  logoImage?: ResolvedImage;
}

/** Deteksi format gambar PNG/JPEG beserta dimensi piksel untuk menjaga aspect ratio. */
export function detectImageMeta(buffer: Buffer): ResolvedImage | undefined {
  if (!buffer || buffer.length < 16) return undefined;

  // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    const width = buffer.length >= 24 ? buffer.readUInt32BE(16) : undefined;
    const height = buffer.length >= 24 ? buffer.readUInt32BE(20) : undefined;
    return {
      buffer,
      ext: "png",
      dataUrl: `data:image/png;base64,${buffer.toString("base64")}`,
      width: width && width > 0 ? width : undefined,
      height: height && height > 0 ? height : undefined,
    };
  }

  // JPEG magic bytes: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    let width: number | undefined;
    let height: number | undefined;
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) break;
      const marker = buffer[offset + 1];
      const len = buffer.readUInt16BE(offset + 2);
      if (
        marker === 0xc0 ||
        marker === 0xc1 ||
        marker === 0xc2
      ) {
        height = buffer.readUInt16BE(offset + 5);
        width = buffer.readUInt16BE(offset + 7);
        break;
      }
      if (len < 2) break;
      offset += 2 + len;
    }
    return {
      buffer,
      ext: "jpeg",
      dataUrl: `data:image/jpeg;base64,${buffer.toString("base64")}`,
      width,
      height,
    };
  }

  return undefined;
}

export function companyInitials(name: string): string {
  const cleaned = name
    .replace(/^(PT|CV|UD|PD|FA|YAYASAN)\.?\s+/i, "")
    .trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  if (parts.length === 1 && parts[0].length >= 2) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return "GM";
}

export function buildContactLine(lh: Pick<ResolvedLetterhead, "address" | "phone" | "email" | "website">): string {
  const parts: string[] = [];
  if (lh.address.trim()) parts.push(lh.address.trim());
  const contacts: string[] = [];
  if (lh.phone.trim()) contacts.push(`Telp: ${lh.phone.trim()}`);
  if (lh.email.trim()) contacts.push(`Email: ${lh.email.trim()}`);
  if (lh.website.trim()) contacts.push(lh.website.trim());
  if (contacts.length > 0) parts.push(contacts.join(" | "));
  return parts.join("\n");
}

/** Bangun blok kop surat pdfmake sesuai desain Template Dokumen CV. Ghina Multi Prima. */
export function buildPdfLetterhead(
  lh: ResolvedLetterhead,
  pageUsableWidth = 531,
): { content: Record<string, unknown>[]; images: Record<string, string> } {
  const images: Record<string, string> = {};
  const { accentHex } = resolveThemeColors(lh);

  if (lh.letterheadImage) {
    images.companyLetterhead = lh.letterheadImage.dataUrl;
    return {
      images,
      content: [
        {
          image: "companyLetterhead",
          fit: [pageUsableWidth, 90],
          alignment: "center",
          margin: [0, 0, 0, 6],
        },
        {
          canvas: [
            {
              type: "line",
              x1: 0,
              y1: 0,
              x2: pageUsableWidth,
              y2: 0,
              lineWidth: 2.2,
              lineColor: accentHex,
            },
          ],
          margin: [0, 0, 0, 10],
        },
      ],
    };
  }

  let leftCol: Record<string, unknown>;
  if (lh.logoImage) {
    images.companyLogo = lh.logoImage.dataUrl;
    leftCol = {
      width: 52,
      image: "companyLogo",
      fit: [46, 46],
      margin: [0, 0, 0, 0],
    };
  } else {
    const initials = companyInitials(lh.companyName);
    leftCol = {
      width: 52,
      table: {
        widths: [44],
        heights: [44],
        body: [
          [
            {
              text: initials,
              color: "#ffffff",
              bold: true,
              fontSize: 16,
              alignment: "center",
              fillColor: accentHex,
              margin: [0, 11, 0, 0],
            },
          ],
        ],
      },
      layout: "noBorders",
    };
  }

  const rightStack: Record<string, unknown>[] = [
    {
      text: lh.companyName.toUpperCase(),
      fontSize: 17,
      bold: true,
      color: accentHex,
      margin: [0, 1, 0, 1],
    },
  ];
  if (lh.tagline.trim()) {
    rightStack.push({
      text: lh.tagline.trim(),
      fontSize: 9.5,
      color: MUTED_HEX,
      margin: [0, 0, 0, 1],
    });
  }
  const contactLine = buildContactLine(lh);
  if (contactLine) {
    rightStack.push({
      text: contactLine,
      fontSize: 8,
      color: MUTED_HEX,
      lineHeight: 1.2,
    });
  }

  return {
    images,
    content: [
      {
        columns: [
          leftCol,
          {
            width: "*",
            stack: rightStack,
            margin: [6, 0, 0, 0],
          },
        ],
        columnGap: 6,
        margin: [0, 0, 0, 6],
      },
      {
        canvas: [
          {
            type: "line",
            x1: 0,
            y1: 0,
            x2: pageUsableWidth,
            y2: 0,
            lineWidth: 2.2,
            lineColor: accentHex,
          },
        ],
        margin: [0, 0, 0, 10],
      },
    ],
  };
}

/** Terapkan kop surat standar pada baris 1..4 worksheet ExcelJS. */
export function applyExcelLetterhead(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  lh: ResolvedLetterhead,
  colCount: number,
): void {
  const safeColCount = Math.max(4, colCount);
  const { accentArgb } = resolveThemeColors(lh);
  ws.getRow(1).height = 24;
  ws.getRow(2).height = 18;
  ws.getRow(3).height = 16;
  ws.getRow(4).height = 14;

  if (lh.letterheadImage) {
    ws.mergeCells(1, 1, 4, safeColCount);
    const imgId = wb.addImage({
      base64: lh.letterheadImage.dataUrl,
      extension: lh.letterheadImage.ext,
    });
    const maxW = 620;
    const maxH = 88;
    let width = maxW;
    let height = maxH;
    if (lh.letterheadImage.width && lh.letterheadImage.height) {
      const ratio = lh.letterheadImage.width / lh.letterheadImage.height;
      height = Math.min(maxH, Math.round(maxW / ratio));
      width = Math.round(height * ratio);
    }
    ws.addImage(imgId, {
      tl: { col: 0.1, row: 0.1 },
      ext: { width, height },
    });
  } else {
    const startCol = lh.logoImage ? 2 : 1;
    if (lh.logoImage) {
      ws.mergeCells(1, 1, 4, 1);
      const imgId = wb.addImage({
        base64: lh.logoImage.dataUrl,
        extension: lh.logoImage.ext,
      });
      ws.addImage(imgId, {
        tl: { col: 0.1, row: 0.15 },
        ext: { width: 58, height: 58 },
      });
    }

    ws.mergeCells(1, startCol, 1, safeColCount);
    const nameCell = ws.getCell(1, startCol);
    nameCell.value = lh.companyName.toUpperCase();
    nameCell.font = { name: "Calibri", size: 15, bold: true, color: { argb: accentArgb } };
    nameCell.alignment = { horizontal: "left", vertical: "middle" };

    ws.mergeCells(2, startCol, 2, safeColCount);
    const tagCell = ws.getCell(2, startCol);
    tagCell.value = lh.tagline.trim() || DEFAULT_COMPANY_TAGLINE;
    tagCell.font = { name: "Calibri", size: 10, color: { argb: "FF5A6078" } };
    tagCell.alignment = { horizontal: "left", vertical: "middle" };

    ws.mergeCells(3, startCol, 4, safeColCount);
    const contactCell = ws.getCell(3, startCol);
    contactCell.value = buildContactLine(lh);
    contactCell.font = { name: "Calibri", size: 9, color: { argb: "FF5A6078" } };
    contactCell.alignment = { horizontal: "left", vertical: "top", wrapText: true };
  }

  // Garis bawah navy tebal pada baris 4
  for (let c = 1; c <= safeColCount; c++) {
    const cell = ws.getCell(4, c);
    cell.border = {
      ...cell.border,
      bottom: { style: "medium", color: { argb: accentArgb } },
    };
  }
}

@Injectable()
export class LetterheadService {
  constructor(
    private readonly settings: SettingsService,
    private readonly upload: UploadService,
    @Optional() private readonly docTemplates?: DocumentTemplatesService,
  ) {}

  private async readImage(fileIdRaw?: string | number | null): Promise<ResolvedImage | undefined> {
    const id = Number(fileIdRaw || 0);
    if (!Number.isFinite(id) || id <= 0) return undefined;
    try {
      const res = await this.upload.read(id);
      return detectImageMeta(res.buffer);
    } catch {
      return undefined;
    }
  }

  /** Resolusi kop surat aktif: mengikuti Profil Perusahaan di Pengaturan, fallback CV. GHINA MULTI PRIMA. */
  async resolve(): Promise<ResolvedLetterhead> {
    let profile: CompanyProfile | null = null;
    try {
      profile = await this.settings.getCompanyProfile();
    } catch {
      profile = null;
    }

    const companyName = profile?.name?.trim() || DEFAULT_COMPANY_NAME;
    const tagline = profile?.tagline?.trim() || DEFAULT_COMPANY_TAGLINE;

    const [letterheadImage, logoImage] = await Promise.all([
      this.readImage(profile?.letterheadFileId),
      this.readImage(profile?.logoFileId),
    ]);

    return {
      companyName,
      tagline,
      address: profile?.address?.trim() || "",
      phone: profile?.phone?.trim() || "",
      email: profile?.email?.trim() || "",
      website: profile?.website?.trim() || "",
      npwp: profile?.npwp?.trim() || "",
      city: profile?.city?.trim() || "Bekasi",
      bankName: profile?.bankName?.trim() || "",
      bankAccount: profile?.bankAccount?.trim() || "",
      bankHolder: profile?.bankHolder?.trim() || companyName,
      signatoryName: profile?.signatoryName?.trim() || "",
      signatoryTitle: profile?.signatoryTitle?.trim() || "",
      poTerms: profile?.poTerms?.trim() || "",
      accentColor: normalizeAccentHex(profile?.accentColor),
      letterheadImage,
      logoImage,
    };
  }

  /** Resolusi kop surat & warna tema spesifik jenis dokumen (atau snapshot dokumen yang sudah terbit). */
  async resolveForTemplate(
    docType?: DocumentTemplateType,
    snapshot?: Partial<DocumentTemplateSnapshot> | null,
  ): Promise<ResolvedLetterhead> {
    const base = await this.resolve();
    if (!docType && !snapshot) return base;

    let src: Partial<DocumentTemplateSnapshot> | null = snapshot ?? null;
    if (!src && docType && this.docTemplates) {
      try {
        src = await this.docTemplates.getByType(docType);
      } catch {
        src = null;
      }
    }
    if (!src) return base;

    const [letterheadImage, logoImage] = await Promise.all([
      src.letterheadFileId ? this.readImage(src.letterheadFileId) : Promise.resolve(base.letterheadImage),
      src.logoFileId ? this.readImage(src.logoFileId) : Promise.resolve(base.logoImage),
    ]);

    return {
      ...base,
      companyName: src.companyName?.trim() || base.companyName,
      address: src.companyAddress?.trim() || base.address,
      phone: src.companyPhone?.trim() || base.phone,
      email: src.companyEmail?.trim() || base.email,
      website: src.companyWebsite?.trim() || base.website,
      npwp: src.companyNpwp?.trim() || base.npwp,
      accentColor: src.primaryColor ? normalizeAccentHex(src.primaryColor) : base.accentColor,
      docTitle: src.title?.trim() || undefined,
      defaultNote: src.defaultNote ?? undefined,
      letterheadImage,
      logoImage,
    };
  }
}
