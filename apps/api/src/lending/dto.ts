import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { Type } from "class-transformer";

export const LENDING_BORROWER_TYPES = ["INTERNAL", "EXTERNAL"] as const;
export const LENDING_CONDITIONS = ["BAIK", "RUSAK_RINGAN", "RUSAK_BERAT", "HILANG"] as const;
export const LENDING_STATUSES = [
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "ON_LOAN",
  "OVERDUE",
  "PARTIALLY_RETURNED",
  "RETURNED",
  "LOST_DAMAGED",
  "CANCELLED",
] as const;

export class LendingItemInputDto {
  @Type(() => Number)
  @IsInt({ message: "Produk wajib dipilih" })
  @Min(1)
  productId!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  warehouseId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  serialUnitId?: number;

  @IsOptional()
  @IsString()
  serialNumber?: string;

  @Type(() => Number)
  @IsInt({ message: "Jumlah pinjam harus berupa bilangan bulat" })
  @Min(1, { message: "Jumlah pinjam minimal 1" })
  qtyBorrowed!: number;

  @IsOptional()
  @IsIn(LENDING_CONDITIONS)
  conditionOut?: (typeof LENDING_CONDITIONS)[number];

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateLendingDto {
  @IsIn(LENDING_BORROWER_TYPES, { message: "Tipe peminjam harus INTERNAL atau EXTERNAL" })
  borrowerType!: (typeof LENDING_BORROWER_TYPES)[number];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  borrowerUserId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  borrowerCustomerId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  borrowerSupplierId?: number;

  @IsString({ message: "Nama peminjam wajib diisi" })
  @MinLength(2, { message: "Nama peminjam minimal 2 karakter" })
  borrowerName!: string;

  @IsOptional()
  @IsString()
  borrowerOrg?: string;

  @IsOptional()
  @IsString()
  picName?: string;

  @IsString({ message: "Kontak PIC wajib diisi" })
  @MinLength(4, { message: "Kontak PIC minimal 4 karakter" })
  picContact!: string;

  @IsOptional()
  @IsString()
  picIdentity?: string;

  @Type(() => Number)
  @IsInt({ message: "Gudang asal wajib dipilih" })
  @Min(1)
  warehouseId!: number;

  @IsString({ message: "Lokasi penggunaan wajib diisi" })
  @MinLength(2, { message: "Lokasi penggunaan wajib diisi" })
  usageLocation!: string;

  @IsString({ message: "Tujuan peminjaman wajib diisi" })
  @MinLength(3, { message: "Tujuan peminjaman minimal 3 karakter" })
  purpose!: string;

  @IsDateString({}, { message: "Tanggal mulai pinjam tidak valid" })
  loanDate!: string;

  @IsDateString({}, { message: "Tanggal jatuh tempo kembali tidak valid" })
  dueDate!: string;

  @IsOptional()
  @IsArray()
  supportingDocIds?: number[];

  @IsArray({ message: "Daftar barang wajib diisi" })
  @ArrayMinSize(1, { message: "Minimal pilih 1 barang untuk dipinjam" })
  @ValidateNested({ each: true })
  @Type(() => LendingItemInputDto)
  items!: LendingItemInputDto[];
}

export class UpdateLendingDto extends CreateLendingDto {}

export class DecideLendingDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

export class HandoverItemDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  lendingItemId!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  serialUnitId?: number;

  @IsOptional()
  @IsIn(LENDING_CONDITIONS)
  conditionOut?: (typeof LENDING_CONDITIONS)[number];

  @IsOptional()
  @IsString()
  notes?: string;
}

export class HandoverLendingDto {
  @IsOptional()
  @IsString()
  handoverNotes?: string;

  @IsOptional()
  @IsArray()
  handoverPhotoIds?: number[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => HandoverItemDto)
  items?: HandoverItemDto[];
}

export class ReturnItemInputDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  lendingItemId!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1, { message: "Jumlah kembali minimal 1" })
  qtyReturned!: number;

  @IsIn(LENDING_CONDITIONS, { message: "Kondisi barang saat kembali wajib dipilih" })
  conditionStatus!: (typeof LENDING_CONDITIONS)[number];

  @IsOptional()
  @IsString()
  damageNotes?: string;

  @IsOptional()
  @IsArray()
  photoFileIds?: number[];
}

export class RecordReturnDto {
  @IsOptional()
  @IsDateString({}, { message: "Tanggal pengembalian tidak valid" })
  returnDate?: string;

  @IsOptional()
  @IsString()
  remarks?: string;

  @IsOptional()
  @IsArray()
  attachmentFileIds?: number[];

  @IsArray()
  @ArrayMinSize(1, { message: "Pilih minimal 1 barang yang dikembalikan" })
  @ValidateNested({ each: true })
  @Type(() => ReturnItemInputDto)
  items!: ReturnItemInputDto[];
}

export class RequestExtensionDto {
  @IsDateString({}, { message: "Tanggal jatuh tempo baru tidak valid" })
  requestedDueDate!: string;

  @IsString({ message: "Alasan perpanjangan wajib diisi" })
  @MinLength(3, { message: "Alasan perpanjangan minimal 3 karakter" })
  reason!: string;
}

export class DecideExtensionDto {
  @IsIn(["APPROVED", "REJECTED"], { message: "Keputusan harus APPROVED atau REJECTED" })
  decision!: "APPROVED" | "REJECTED";

  @IsOptional()
  @IsString()
  note?: string;
}

export class LendingListQueryDto {
  @IsOptional() @IsString() status?: string;
  @IsOptional() @IsString() borrowerType?: string;
  @IsOptional() @Type(() => Number) @IsInt() warehouseId?: number;
  @IsOptional() @Type(() => Number) @IsInt() productId?: number;
  @IsOptional() @IsString() from?: string;
  @IsOptional() @IsString() to?: string;
  @IsOptional() @IsString() search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) limit?: number;
}
