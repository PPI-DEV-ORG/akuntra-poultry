import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from "class-validator";

export const CASH_ADVANCE_PURPOSES = ["SURVEY", "PENGIRIMAN", "PROJECT", "POC", "KUNJUNGAN", "MAINTENANCE", "LAINNYA"] as const;
export const CASH_ADVANCE_STATUSES = ["DIAJUKAN", "DISETUJUI", "DITOLAK", "DICAIRKAN", "DILAPORKAN", "SELESAI", "DIBATALKAN"] as const;

export class CashAdvanceListQuery {
  @IsOptional() @IsIn(CASH_ADVANCE_STATUSES)
  status?: (typeof CASH_ADVANCE_STATUSES)[number];

  @IsOptional() @Type(() => Number) @IsInt()
  employeeId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  surveyId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  deliveryNoteId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  projectId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  pocReportId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  visitReportId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  maintenanceReportId?: number;

  /** "1" = hanya milik saya (pemegang / pengaju) walau saya Finance. */
  @IsOptional() @IsString()
  mine?: string;
}

export class CreateCashAdvanceDto {
  @IsIn(CASH_ADVANCE_PURPOSES)
  purpose!: (typeof CASH_ADVANCE_PURPOSES)[number];

  @IsString() @MaxLength(2000)
  description!: string;

  @Type(() => Number) @IsNumber() @Min(1)
  amount!: number;

  /** Karyawan pemegang uang; default = pengaju. */
  @IsOptional() @Type(() => Number) @IsInt()
  employeeId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  surveyId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  deliveryNoteId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  projectId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  pocReportId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  visitReportId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  maintenanceReportId?: number;

  @IsOptional() @IsString()
  neededDate?: string;
}

export class UpdateCashAdvanceDto {
  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(1)
  amount?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  employeeId?: number;

  @IsOptional() @IsString()
  neededDate?: string;
}

export class ApproveCashAdvanceDto {
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1)
  approvedAmount?: number;
}

export class RejectCashAdvanceDto {
  @IsString() @MaxLength(1000)
  reason!: string;
}

export class DisburseCashAdvanceDto {
  /** Akun kas / bank sumber dana. */
  @IsString()
  accountCode!: string;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(1)
  amount?: number;

  /** Biaya admin transfer bank (opsional, masuk COA Biaya Adm Bank). */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  adminFee?: number;

  @IsOptional() @IsIn(["TRANSFER", "TUNAI"])
  method?: "TRANSFER" | "TUNAI";

  @IsOptional() @IsString()
  date?: string;

  /** Bukti transfer / foto serah terima uang. */
  @IsOptional() @Type(() => Number) @IsInt()
  fileId?: number;

  /** Uang diserahkan ke karyawan lain (mis. admin gudang / kurir). */
  @IsOptional() @Type(() => Number) @IsInt()
  employeeId?: number;
}

export class CashAdvanceItemDto {
  @IsOptional() @IsString()
  date?: string;

  @IsString() @MaxLength(255)
  description!: string;

  @Type(() => Number) @IsNumber() @Min(1)
  amount!: number;

  @IsOptional() @Type(() => Number) @IsInt()
  categoryId?: number;

  /** Foto nota / struk. */
  @IsOptional() @IsArray() @ArrayMaxSize(10) @IsInt({ each: true })
  receiptFileIds?: number[];
}

export class SubmitReportDto {
  @IsOptional() @IsString() @MaxLength(2000)
  note?: string;

  /** Izinkan kirim laporan tanpa nota (seluruh dana dikembalikan). */
  @IsOptional() @IsBoolean()
  allowEmpty?: boolean;
}

export class RevisionItemDto {
  @Type(() => Number) @IsInt()
  id!: number;

  /** Apa yang harus diperbaiki karyawan (wajib). */
  @IsString() @MaxLength(500)
  note!: string;
}

/** Finance mengembalikan laporan ke karyawan: nota tertentu harus direvisi lalu dilaporkan ulang. */
export class ReturnForRevisionDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => RevisionItemDto)
  items!: RevisionItemDto[];
}

/** Batalkan verifikasi yang keliru: jurnal dibalik, laporan kembali menunggu verifikasi. */
export class UnsettleCashAdvanceDto {
  @IsString() @MaxLength(500)
  reason!: string;
}

export class SettleCashAdvanceDto {
  /** Sisa uang: dikembalikan ke kas (RETURN) atau tetap di saldo petty cash karyawan untuk tugas berikutnya (KEEP). */
  @IsOptional() @IsIn(["RETURN", "KEEP"])
  leftoverAction?: "RETURN" | "KEEP";

  @IsOptional() @IsString()
  returnAccountCode?: string;

  /** Nominal sisa yang dikembalikan ke kas (opsional; default seluruh sisa bila kosong). */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  returnAmount?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  returnFileId?: number;

  /** Biaya melebihi petty cash: dibayar dari kas (CASH) atau dipotong dari saldo petty cash karyawan (WALLET). */
  @IsOptional() @IsIn(["CASH", "WALLET"])
  shortageFrom?: "CASH" | "WALLET";

  @IsOptional() @IsString()
  reimburseAccountCode?: string;

  /** Biaya admin transfer kekurangan ke karyawan (opsional, masuk COA Biaya Adm Bank). */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  adminFee?: number;

  /** Keputusan per nota. Nota yang tidak disebut dianggap sah penuh. */
  @IsOptional() @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => SettleItemReviewDto)
  items?: SettleItemReviewDto[];
}

export class SettleItemReviewDto {
  @Type(() => Number) @IsInt()
  id!: number;

  @IsOptional() @IsIn(["SAH", "DITOLAK"])
  status?: "SAH" | "DITOLAK";

  /** Nominal yang disahkan bila lebih kecil dari nota (disesuaikan). */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  approvedAmount?: number;

  @IsOptional() @IsString() @MaxLength(500)
  reason?: string;
}

/** Finance mengisi saldo petty cash karyawan (langsung, tanpa pengajuan). */
export class TopUpPettyCashDto {
  @Type(() => Number) @IsInt()
  employeeId!: number;

  @Type(() => Number) @IsNumber() @Min(1)
  amount!: number;

  /** Biaya admin transfer bank saat isi saldo (opsional, masuk COA Biaya Adm Bank). */
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0)
  adminFee?: number;

  /** Akun kas / bank sumber dana. */
  @IsString()
  accountCode!: string;

  @IsOptional() @IsString() @MaxLength(2000)
  description?: string;

  @IsOptional() @IsIn(["TRANSFER", "TUNAI"])
  method?: "TRANSFER" | "TUNAI";

  @IsOptional() @IsString()
  date?: string;

  /** Bukti transfer / foto serah terima uang. */
  @IsOptional() @Type(() => Number) @IsInt()
  fileId?: number;
}

/** Sisa saldo petty cash dikembalikan karyawan ke kas perusahaan. */
export class WithdrawPettyCashDto extends TopUpPettyCashDto {}
