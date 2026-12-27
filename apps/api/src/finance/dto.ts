import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from "class-validator";
import { PageQuery } from "../common/dto/page-query.js";

export class FinanceListQuery extends PageQuery {
  @IsOptional() @IsString()
  status?: string;

  @IsOptional() @Type(() => Number) @IsInt()
  customerId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  supplierId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  projectId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  clientPoId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  reporterId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  surveyId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  deliveryNoteId?: number;

  @IsOptional() @IsDateString()
  from?: string;

  @IsOptional() @IsDateString()
  to?: string;
}

export class ClientPoDto {
  @IsOptional() @IsString()
  number?: string;

  @IsOptional() @IsString()
  soNumber?: string;

  @IsOptional() @IsString()
  poClientNumber?: string;

  @IsOptional() @IsString()
  docMode?: "SO" | "PO" | "BOTH";

  @IsOptional()
  @ValidateIf((o: any) => o.customerId != null && o.customerId !== "")
  @IsInt()
  customerId?: number | null;

  @IsOptional() @IsString()
  customer?: string;

  @IsOptional() @IsInt()
  supplierId?: number;

  @IsOptional() @IsInt()
  quotationId?: number;

  /** Prospek asal SO. Kosong = diambil dari penawaran (bila ada). */
  @IsOptional() @IsInt()
  leadId?: number;

  @IsOptional() @IsNumber() @Min(0)
  amount?: number;

  @IsOptional() @IsDateString()
  date?: string;

  @IsOptional() @IsInt()
  fileId?: number;

  @IsOptional() @IsInt()
  soFileId?: number;

  @IsOptional() @IsInt()
  doFileId?: number;

  @IsOptional() @IsArray()
  items?: any[];

  @IsOptional() @IsString()
  notes?: string;

  @IsOptional() @IsInt()
  projectId?: number;

  @IsOptional() @IsString()
  projectName?: string;

  @IsOptional() @IsNumber()
  ppn?: number;

  @IsOptional() @IsString()
  tipePpn?: string;

  @IsOptional() @IsString()
  ppnMode?: string;

  @IsOptional() @IsNumber()
  pph?: number;

  @IsOptional() @IsString()
  tipePph?: string;

  @IsOptional() @IsString()
  pphMode?: string;

  @IsOptional() @IsNumber()
  total?: number;
}

export class ClientPoDirectSettlementDto {
  @IsString()
  coaAccount!: string;

  @IsOptional() @IsInt()
  fileId?: number;

  @IsOptional() @IsString()
  notes?: string;

  @IsOptional() @IsDateString()
  date?: string;
}

export class InvoiceOutDto {
  @IsOptional() @IsString()
  number?: string;

  @IsOptional() @IsInt()
  clientPoId?: number;

  @IsOptional() @IsInt()
  quotationId?: number;

  @IsOptional() @IsString()
  quotation?: string;

  @IsOptional() @IsInt()
  leadId?: number;

  @IsOptional() @IsString()
  lead?: string;

  @IsOptional() @IsInt()
  projectId?: number;

  @IsOptional()
  @ValidateIf((o: any) => o.customerId != null && o.customerId !== "")
  @IsInt()
  customerId?: number | null;

  @IsOptional() @IsString()
  customer?: string;

  @IsOptional() @IsString()
  description?: string;

  @IsOptional() @IsString()
  paidAccountCode?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.toUpperCase().trim() : value))
  @IsIn(["DP", "TERMIN", "PELUNASAN"])
  type?: "DP" | "TERMIN" | "PELUNASAN";

  @IsOptional() @IsNumber() @Min(0)
  amount?: number;

  @IsOptional() @IsNumber() @Min(0)
  discount?: number;

  @IsOptional() @IsNumber() @Min(0)
  ppn?: number;

  @IsOptional() @IsNumber() @Min(0)
  pph?: number;

  @IsOptional() @IsString()
  pphMode?: string;

  @IsOptional() @IsString()
  tipePph?: string;

  @IsOptional() @IsNumber() @Min(0)
  total?: number;

  @IsOptional() @IsNumber() @Min(0)
  paidAmount?: number;

  @IsOptional() @IsDateString()
  date?: string;

  @IsOptional() @IsDateString()
  dueDate?: string;

  @IsOptional()
  @Transform(({ value }) => {
    if (typeof value === "string") {
      const v = value.toUpperCase().trim().replace(/[\s\-]/g, "_");
      if (v === "LUNAS") return "PAID";
      if (v === "TERKIRIM") return "SENT";
      if (v === "BELUM_DIKIRIM") return "DRAFT";
      if (v === "DIBATALKAN") return "BATAL";
      if (v === "TERLAMBAT") return "OVERDUE";
      if (v === "DIBAYAR_SEBAGIAN") return "PARTIAL";
      return v;
    }
    return value;
  })
  @IsIn(["DRAFT", "SENT", "PARTIAL", "PAID", "OVERDUE", "BATAL"])
  status?: "DRAFT" | "SENT" | "PARTIAL" | "PAID" | "OVERDUE" | "BATAL";

  @IsOptional() @IsInt()
  fileId?: number;

  @IsOptional() @IsInt()
  paidFileId?: number;

  @IsOptional() @IsInt()
  paymentFileId?: number;

  @IsOptional() @IsArray()
  items?: any[];

  @IsOptional() @IsString()
  subject?: string;

  @IsOptional() @IsString()
  intro?: string;

  @IsOptional() @IsArray()
  notesList?: string[];

  @IsOptional() @IsString()
  city?: string;

  @IsOptional() @IsString()
  kopText?: string;

  @IsOptional() @IsString()
  kopLogoUrl?: string;

  @IsOptional() @IsString()
  customerAddress?: string;

  @IsOptional() @IsString()
  signerName?: string;

  @IsOptional() @IsString()
  signerTitle?: string;

  @IsOptional() @IsString()
  dpLabel?: string;

  @IsOptional() @IsNumber()
  dpAmount?: number;

  @IsOptional() @IsNumber()
  dpApplied?: number;

  @IsOptional() @IsNumber()
  retentionPercent?: number;

  @IsOptional() @IsNumber()
  retentionAmount?: number;

  @IsOptional() @IsBoolean()
  isContinuation?: boolean;

  @IsOptional() @IsInt()
  parentInvoiceId?: number;

  /** Mode PPN invoice: exclude | include | none (dulu terbuang karena tidak ada di DTO -> invoice pelunasan salah PPN). */
  @IsOptional() @IsIn(["exclude", "include", "none"])
  ppnMode?: "exclude" | "include" | "none";

  @IsOptional() @IsString()
  tipePpn?: string;

  /** Proforma invoice: tidak dijurnal, tidak masuk piutang, tidak bisa dibayar. */
  @IsOptional() @IsBoolean()
  isProforma?: boolean;
}

/** Terbitkan invoice resmi dari proforma. */
export class ConvertProformaDto {
  @IsOptional() @IsString()
  date?: string;

  @IsOptional() @IsString()
  dueDate?: string;

  @IsOptional() @IsString()
  number?: string;

  /** Langsung kirim (SENT) atau simpan sebagai draft. Default SENT. */
  @IsOptional() @IsBoolean()
  send?: boolean;
}

export class InvoiceInDto {
  @IsOptional() @IsString()
  number?: string;

  @IsOptional() @IsInt()
  supplierId?: number;

  @IsOptional() @IsString()
  supplierName?: string;

  @IsOptional() @IsInt()
  supplierPoId?: number;

  @IsNumber() @Min(0)
  amount!: number;

  @IsOptional() @IsNumber() @Min(0)
  ppn?: number;

  @IsOptional() @IsNumber() @Min(0)
  pph?: number;

  @IsOptional() @IsString()
  pphMode?: string;

  @IsOptional() @IsString()
  tipePph?: string;

  @IsNumber() @Min(0)
  total!: number;

  @IsDateString()
  dueDate!: string;

  @IsOptional()
  date?: string;

  @IsOptional()
  data?: any;

  @IsOptional() @IsString()
  notes?: string;

  @IsOptional() @IsString()
  category?: string;

  @IsOptional() @IsString()
  debitAccount?: string;

  @IsOptional() @IsArray()
  items?: any[];

  @IsOptional() @IsInt()
  fileId?: number;

  @IsOptional() @IsInt()
  transferFileId?: number;

  /** File faktur pajak (e-Faktur) dari supplier. */
  @IsOptional() @IsInt()
  taxInvoiceFileId?: number;

  /** Nomor seri faktur pajak (NSFP). */
  @IsOptional() @IsString()
  taxInvoiceNumber?: string;

  @IsOptional() @IsBoolean()
  paid?: boolean;

  @IsOptional() @IsString()
  paymentMethod?: string;

  @IsOptional() @IsString()
  paymentReference?: string;

  @IsOptional() @IsString()
  coaAccount?: string;

  @IsOptional() @IsInt()
  paymentFileId?: number;
}

export class PaymentDto {
  @IsNumber() @Min(1)
  amount!: number;

  @IsOptional() @IsDateString()
  date?: string;

  @IsOptional() @IsIn(["TRANSFER", "TUNAI", "QRIS", "LAINNYA"])
  method?: "TRANSFER" | "TUNAI" | "QRIS" | "LAINNYA";

  @IsOptional() @IsString()
  reference?: string;

  @IsOptional() @IsString()
  coaAccount?: string;

  @IsOptional() @IsString()
  accountCode?: string;

  @IsOptional() @IsString()
  paidAccountCode?: string;

  @IsOptional() @IsNumber()
  pph23Amount?: number;

  @IsOptional() @IsInt()
  fileId?: number;
}

export class ExpenseDto {
  @IsOptional() @IsDateString()
  date?: string;

  @IsOptional() @IsInt()
  categoryId?: number;

  @IsOptional() @IsNumber() @Min(0)
  amount?: number;

  @IsOptional() @IsString()
  description?: string;

  @IsOptional() @IsInt()
  projectId?: number;

  @IsOptional() @IsInt()
  surveyId?: number;

  @IsOptional() @IsInt()
  deliveryNoteId?: number;

  @IsOptional() @IsInt()
  pocReportId?: number;

  @IsOptional() @IsInt()
  visitReportId?: number;

  @IsOptional() @IsInt()
  maintenanceReportId?: number;

  @IsOptional() @IsString()
  fundingSource?: string;

  @IsOptional() @IsString()
  reimbursementStatus?: string;

  @IsOptional() @IsString()
  paymentMethod?: string;

  @IsOptional() @IsNumber()
  approvedAmount?: number;

  @IsOptional() @IsNumber()
  paidAmount?: number;

  @IsOptional() @IsNumber() @Min(0)
  adminFee?: number;

  @IsOptional() @IsString()
  receiptFileIds?: string;

  @IsOptional() @IsInt()
  costCenterId?: number;

  @IsOptional() @IsInt()
  receiptFileId?: number;

  @IsOptional() @IsInt()
  paidFileId?: number;

  @IsOptional() @IsString()
  paidAccountCode?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.toUpperCase().trim() : value))
  @IsIn(["DILAPORKAN", "DISETUJUI", "DITOLAK", "DIBAYAR"])
  status?: "DILAPORKAN" | "DISETUJUI" | "DITOLAK" | "DIBAYAR";
}

export class ExpenseStatusDto {
  @Transform(({ value }) => (typeof value === "string" ? value.toUpperCase().trim() : value))
  @IsIn(["DILAPORKAN", "DISETUJUI", "DITOLAK", "DIBAYAR"])
  status!: "DILAPORKAN" | "DISETUJUI" | "DITOLAK" | "DIBAYAR";

  @IsOptional() @IsString()
  reason?: string;

  @IsOptional() @IsInt()
  paidFileId?: number;

  @IsOptional() @IsString()
  paymentMethod?: string;

  @IsOptional() @IsString()
  fundingSource?: string;

  @IsOptional() @IsString()
  paidAccountCode?: string;

  @IsOptional() @IsNumber() @Min(0)
  adminFee?: number;
}

export class BulkPayReimbursementDto {
  @IsArray()
  @ArrayMinSize(1, { message: "Pilih minimal 1 pengeluaran reimbursement" })
  @ArrayMaxSize(100, { message: "Maksimal 100 pengeluaran dalam satu pembayaran" })
  @Type(() => Number)
  @IsInt({ each: true })
  expenseIds!: number[];

  @IsString()
  paidAccountCode!: string;

  @IsOptional() @IsString()
  paymentMethod?: string;

  @IsOptional() @Type(() => Number) @IsInt()
  paidFileId?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  adminFee?: number;

  @IsOptional() @IsString() @MaxLength(500)
  note?: string;
}
