import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { CurrentUser, type RequestUser } from "../decorators/current-user.decorator.js";
import { can, type ModuleKey } from "../../rbac/permissions.js";
import { LetterheadService } from "../letterhead/letterhead.service.js";
import { SettingsService } from "../../settings/settings.service.js";
import { DocumentNumberService, type DocType } from "../../document-number/document-number.service.js";
import { toWibDateIso } from "../utils/wib.js";
import {
  DOC_FILE_PREFIX,
  DOCUMENT_TYPES,
  GenerateDocumentDto,
  type GeneratedDocType,
} from "./document-types.js";
import type { DocumentTemplateType } from "../../generated/prisma/client.js";
import type { DocumentTemplateSnapshot } from "../../settings/document-templates.service.js";
import { buildUnifiedDocumentPdf } from "./document-pdf.builder.js";
import { buildUnifiedDocumentExcel } from "./document-excel.builder.js";

const DOC_TEMPLATE_MAP: Partial<Record<GeneratedDocType, DocumentTemplateType>> = {
  invoice: "INVOICE",
  "surat-jalan": "SURAT_JALAN",
  penawaran: "QUOTATION",
  so: "SO",
  po: "PO",
};

const DOC_RBAC_MODULE: Record<GeneratedDocType, ModuleKey> = {
  "serah-terima": "delivery",
  "surat-jalan": "delivery",
  penawaran: "quotations",
  po: "procurement",
  invoice: "financeOut",
  transfer: "stock",
  so: "poClient",
};

const DOC_NUMBER_MAP: Partial<Record<GeneratedDocType, DocType>> = {
  "surat-jalan": "suratJalan",
  penawaran: "penawaran",
  po: "pesanan",
  invoice: "invoiceOut",
  so: "clientPO",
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

function sanitizeFilename(s: string): string {
  return s.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
}

function splitLines(text?: string): string[] {
  if (!text) return [];
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

@Controller("documents")
export class DocumentGeneratorController {
  constructor(
    private readonly letterhead: LetterheadService,
    private readonly settings: SettingsService,
    private readonly docnum: DocumentNumberService,
  ) {}

  private assertAccess(user: RequestUser, docType: GeneratedDocType): void {
    const mod = DOC_RBAC_MODULE[docType];
    if (docType === "serah-terima" && (can(user.role, "delivery", "L") || can(user.role, "lending", "L"))) {
      return;
    }
    if (!can(user.role, mod, "L")) {
      throw new ForbiddenException("Anda tidak memiliki izin untuk mengunduh jenis dokumen ini");
    }
  }

  @Post("generate/pdf")
  async generatePdf(
    @Body() dto: GenerateDocumentDto,
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    this.assertAccess(user, dto.docType);
    const lh = await this.letterhead.resolveForTemplate(
      DOC_TEMPLATE_MAP[dto.docType],
      dto.templateSnapshot as Partial<DocumentTemplateSnapshot> | undefined,
    );
    const buffer = await buildUnifiedDocumentPdf(dto, lh);
    const prefix = DOC_FILE_PREFIX[dto.docType];
    const safeNo = sanitizeFilename(dto.docNumber || toWibDateIso());
    const filename = `${prefix}-${safeNo}.pdf`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Length", buffer.length);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
    res.end(buffer);
  }

  @Post("generate/excel")
  async generateExcel(
    @Body() dto: GenerateDocumentDto,
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    this.assertAccess(user, dto.docType);
    const lh = await this.letterhead.resolveForTemplate(
      DOC_TEMPLATE_MAP[dto.docType],
      dto.templateSnapshot as Partial<DocumentTemplateSnapshot> | undefined,
    );
    const buffer = await buildUnifiedDocumentExcel(dto, lh);
    const prefix = DOC_FILE_PREFIX[dto.docType];
    const safeNo = sanitizeFilename(dto.docNumber || toWibDateIso());
    const filename = `${prefix}-${safeNo}.xlsx`;
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Length", buffer.length);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
    res.end(buffer);
  }

  /** Unduh Template Excel (.xlsx) kosong siap isi manual dengan nomor suggest(), tanggal WIB, & notes terpusat. */
  @Get("template-excel/:docType")
  async downloadTemplateExcel(
    @Param("docType") rawDocType: string,
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    if (!(DOCUMENT_TYPES as readonly string[]).includes(rawDocType)) {
      throw new BadRequestException("Jenis dokumen template tidak dikenali");
    }
    const docType = rawDocType as GeneratedDocType;
    this.assertAccess(user, docType);

    const [lh, allNotes] = await Promise.all([
      this.letterhead.resolve(),
      this.settings.getTemplateNotes(),
    ]);

    const numKey = DOC_NUMBER_MAP[docType];
    const todayIso = toWibDateIso();
    let suggestedNo = "";
    if (numKey) {
      try {
        suggestedNo = await this.docnum.suggest(numKey);
      } catch {
        suggestedNo = `${DOC_FILE_PREFIX[docType].toUpperCase()}/${todayIso.slice(0, 7).replace("-", "/")}/001`;
      }
    } else if (docType === "serah-terima") {
      suggestedNo = `ST/GM/${todayIso.slice(5, 7)}/${todayIso.slice(2, 4)}/00001`;
    } else {
      suggestedNo = `TG/GM/${todayIso.slice(5, 7)}/${todayIso.slice(2, 4)}/00001`;
    }

    const notes = splitLines(allNotes[DOC_NOTES_KEY[docType]]);
    const priced = docType === "penawaran" || docType === "po" || docType === "invoice" || docType === "so";

    const dto: GenerateDocumentDto = {
      docType,
      docNumber: suggestedNo,
      dateText: todayIso,
      city: lh.city || "Bekasi",
      showSerialColumn: docType === "serah-terima" || docType === "surat-jalan" || docType === "transfer",
      partyLeft:
        docType === "serah-terima"
          ? { company: lh.companyName, pic: "", title: "" }
          : { company: "Nama Perusahaan / Pihak Terkait", pic: "Nama PIC", address: "Alamat" },
      partyRight:
        docType === "po"
          ? { company: lh.companyName, address: lh.address, pic: lh.signatoryName }
          : { company: "Pihak Kedua / Gudang Tujuan", pic: "Nama PIC", address: "Alamat" },
      items: priced
        ? [
            { sku: "SKU-001", description: "Contoh Barang / Jasa 1 (Edit di Excel)", qty: 1, unit: "Unit", unitPrice: 1000000 },
            { sku: "SKU-002", description: "Contoh Barang / Jasa 2 (Edit di Excel)", qty: 2, unit: "Pcs", unitPrice: 250000 },
          ]
        : [
            { sku: "SKU-001", description: "Contoh Barang 1 (Edit di Excel)", serialNumber: "", qty: 1, unit: "Unit", condition: "Baik", remark: "" },
            { sku: "SKU-002", description: "Contoh Barang 2 (Edit di Excel)", serialNumber: "", qty: 2, unit: "Pcs", condition: "Baik", remark: "" },
          ],
      ppnRate: 11,
      bankName: lh.bankName,
      bankAccount: lh.bankAccount,
      bankHolder: lh.bankHolder || lh.companyName,
      notes,
    };

    const buffer = await buildUnifiedDocumentExcel(dto, lh);
    const prefix = DOC_FILE_PREFIX[docType];
    const safeNo = sanitizeFilename(suggestedNo);
    const filename = `Template-${prefix}-${safeNo}.xlsx`;
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Length", buffer.length);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
    res.end(buffer);
  }
}
