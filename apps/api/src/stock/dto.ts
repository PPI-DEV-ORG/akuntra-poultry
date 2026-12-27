import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { PageQuery } from "../common/dto/page-query.js";

export class MovementListQuery extends PageQuery {
  @IsOptional() @Type(() => Number) @IsInt()
  productId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  warehouseId?: number;

  @IsOptional() @IsIn(["IN", "OUT", "TRANSFER"])
  type?: "IN" | "OUT" | "TRANSFER";

  @IsOptional() @IsString()
  category?: string;

  @IsOptional() @Type(() => Number) @IsInt()
  projectId?: number;

  @IsOptional() @IsDateString()
  from?: string;

  @IsOptional() @IsDateString()
  to?: string;
}

export class SummaryQuery extends PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5000)
  override limit = 500;

  @IsOptional() @Type(() => Number) @IsInt()
  warehouseId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  productId?: number;

  @IsOptional() @IsIn(["true", "false"])
  lowOnly?: "true" | "false";
}

export class TransferDto {
  @Type(() => Number) @IsInt()
  productId: number;

  @Type(() => Number) @IsInt()
  fromWarehouseId: number;

  @Type(() => Number) @IsInt()
  toWarehouseId: number;

  @Type(() => Number) @IsInt() @Min(1)
  qty: number;

  @IsOptional() @IsDateString()
  date?: string;

  @IsOptional() @IsArray() @IsString({ each: true })
  serials?: string[];

  @IsOptional() @IsString() @MinLength(3)
  reason?: string;

  @IsOptional() @Type(() => Number) @IsInt()
  deliveryNoteId?: number;
}

export class TransferBatchItemDto {
  @Type(() => Number) @IsInt()
  productId!: number;

  @Type(() => Number) @IsInt() @Min(1)
  qty!: number;

  @IsOptional() @IsArray() @IsString({ each: true })
  serials?: string[];
}

export class TransferBatchDto {
  @Type(() => Number) @IsInt()
  fromWarehouseId!: number;

  @Type(() => Number) @IsInt()
  toWarehouseId!: number;

  @IsOptional() @IsDateString()
  date?: string;

  @IsOptional() @IsString()
  reason?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TransferBatchItemDto)
  items!: TransferBatchItemDto[];
}

export class SerialListQuery extends PageQuery {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(10000)
  override limit = 1000;

  @IsOptional() @IsString()
  sn?: string;

  @IsOptional() @IsIn(["DI_GUDANG", "RESERVED", "DIKIRIM", "TERPASANG", "RETUR", "DIGANTI", "RUSAK", "DIPINJAM", "HILANG"])
  status?: "DI_GUDANG" | "RESERVED" | "DIKIRIM" | "TERPASANG" | "RETUR" | "DIGANTI" | "RUSAK" | "DIPINJAM" | "HILANG";

  @IsOptional() @Type(() => Number) @IsInt()
  productId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  warehouseId?: number;

  @IsOptional() @IsIn(["true", "false"])
  fifo?: "true" | "false";
}

export class CreateSerialBatchDto {
  @Type(() => Number) @IsInt()
  productId!: number;

  @IsOptional() @Type(() => Number) @IsInt()
  warehouseId?: number;

  @IsArray() @IsString({ each: true })
  serials!: string[];

  @IsOptional() @IsDateString()
  warrantyEndsAt?: string;

  @IsOptional() @IsString()
  note?: string;
}

export class AddNonSerialStockDto {
  @Type(() => Number) @IsInt({ message: "Produk wajib dipilih" })
  productId!: number;

  @IsOptional() @Type(() => Number) @IsInt({ message: "Gudang tidak valid" })
  warehouseId?: number;

  @Type(() => Number) @IsInt({ message: "Jumlah qty harus bilangan bulat" }) @Min(1, { message: "Jumlah qty minimal 1" })
  qty!: number;

  @IsOptional() @Type(() => Number) @IsNumber({}, { message: "Harga modal harus berupa angka" }) @Min(0, { message: "Harga modal tidak boleh negatif" })
  unitCost?: number;

  @IsOptional() @IsString()
  note?: string;
}

export class CheckSerialDuplicatesDto {
  @IsArray({ message: "Daftar serial number harus berupa array" })
  @ArrayMaxSize(500, { message: "Maksimal 500 serial number per pengecekan" })
  @IsString({ each: true, message: "Setiap serial number harus berupa teks" })
  serials!: string[];
}

export class UpdateSerialDto {
  @IsString({ message: "Serial number harus berupa teks" })
  @MinLength(1, { message: "Serial number wajib diisi" })
  sn!: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class SerialStatusDto {
  @Transform(({ value }) => {
    if (typeof value === "string") {
      const v = value.toUpperCase().trim().replace(/[\s\-]/g, "_");
      if (v === "DI_GUDANG" || v === "GUDANG" || v === "IN_WAREHOUSE") return "DI_GUDANG";
      if (v === "RESERVED" || v === "DIRESERVASI") return "RESERVED";
      if (v === "DIKIRIM" || v === "KIRIM" || v === "SHIPPED") return "DIKIRIM";
      if (v === "TERPASANG" || v === "PASANG" || v === "INSTALLED") return "TERPASANG";
      if (v === "RETUR" || v === "RETURN" || v === "RETURNED") return "RETUR";
      if (v === "DIGANTI" || v === "REPLACED") return "DIGANTI";
      if (v === "RUSAK" || v === "DAMAGED") return "RUSAK";
      return v;
    }
    return value;
  })
  @IsIn(["DI_GUDANG", "RESERVED", "DIKIRIM", "TERPASANG", "RETUR", "RUSAK"])
  status: "DI_GUDANG" | "RESERVED" | "DIKIRIM" | "TERPASANG" | "RETUR" | "RUSAK";

  @IsOptional() @IsString() @MinLength(3)
  note?: string;

  @IsOptional() @Type(() => Number) @IsInt()
  warehouseId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  projectId?: number;
}

export class ReplaceSerialDto {
  @IsString() @MinLength(1)
  newSn: string;

  @IsString() @MinLength(3)
  reason: string;

  @IsOptional() @IsDateString()
  warrantyEndsAt?: string;

  @IsOptional() @Type(() => Number) @IsInt()
  damageReportId?: number;
}

export class OpnameDetailDto {
  @Type(() => Number) @IsInt()
  productId: number;

  @Type(() => Number) @IsInt() @Min(0)
  countedQty: number;

  @IsOptional() @IsString()
  note?: string;
}

export class OpnameCreateDto {
  @Type(() => Number) @IsInt()
  warehouseId: number;

  @IsOptional() @IsDateString()
  date?: string;

  @IsOptional() @Type(() => Number) @IsInt()
  conductorId?: number;

  @IsOptional() @IsString()
  reason?: string;

  @IsArray() @ValidateNested({ each: true }) @Type(() => OpnameDetailDto)
  details: OpnameDetailDto[];
}

export class OpnameSubmitDto {
  @IsOptional() @IsString()
  reason?: string;
}

export class ReservationListQuery extends PageQuery {
  @IsOptional() @Type(() => Number) @IsInt()
  projectId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  quotationId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  invoiceId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  purchaseRequestId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  productId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  serialUnitId?: number;

  @IsOptional() @IsIn(["true", "false"])
  released?: "true" | "false";
}

export class ReservationCreateDto {
  @IsOptional() @Type(() => Number) @IsInt()
  projectId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  quotationId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  invoiceId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  purchaseRequestId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  productId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  serialUnitId?: number;

  @IsOptional() @IsArray()
  serialUnitIds?: number[];

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  qty?: number;
}

export class DamageCreateDto {
  @IsOptional() @IsDateString()
  date?: string;

  @IsOptional() @Type(() => Number) @IsInt()
  productId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  serialUnitId?: number;

  @Transform(({ value }) => {
    if (typeof value === "string") {
      const v = value.toUpperCase().trim().replace(/[\s\-]/g, "_");
      if (v === "RUSAK" || v === "BROKEN" || v === "DAMAGE") return "RUSAK";
      if (v === "SALAH_BARANG" || v === "WRONG_ITEM" || v === "SALAH") return "SALAH_BARANG";
      if (v === "KURANG" || v === "SHORTAGE" || v === "LESS") return "KURANG";
      return v;
    }
    return value;
  })
  @IsOptional() @IsIn(["RUSAK", "SALAH_BARANG", "KURANG"])
  type?: "RUSAK" | "SALAH_BARANG" | "KURANG";

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  qty?: number;

  @IsOptional() @IsString()
  description?: string;

  /** Jenis laporan (pengganti tag "[RETUR-PEMBELIAN]" / "[RETUR-PENJUALAN]" di deskripsi). */
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim().toUpperCase().replace(/[\s-]/g, "_") : value))
  @IsIn(["KERUSAKAN", "RETUR_PENJUALAN", "RETUR_PEMBELIAN"])
  category?: "KERUSAKAN" | "RETUR_PENJUALAN" | "RETUR_PEMBELIAN";

  /** PO supplier asal retur pembelian (pengganti tag "[PO: ...]"). */
  @IsOptional() @Type(() => Number) @IsInt()
  supplierPoId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  fileId?: number;

  @Transform(({ value }) => {
    if (typeof value === "string") {
      const v = value.toUpperCase().trim().replace(/[\s\-]/g, "_");
      if (v === "DILAPORKAN" || v === "REPORTED" || v === "LAPOR") return "DILAPORKAN";
      if (v === "DIPROSES" || v === "PROSES" || v === "IN_PROGRESS" || v === "PROCESSING") return "DIPROSES";
      if (v === "SELESAI" || v === "DONE" || v === "RESOLVED" || v === "CLOSED") return "SELESAI";
      return v;
    }
    return value;
  })
  @IsOptional() @IsIn(["DILAPORKAN", "DIPROSES", "SELESAI"])
  status?: "DILAPORKAN" | "DIPROSES" | "SELESAI";
}

export class DamageListQuery extends PageQuery {
  @Transform(({ value }) => {
    if (typeof value === "string") {
      const v = value.toUpperCase().trim().replace(/[\s\-]/g, "_");
      if (v === "DILAPORKAN" || v === "REPORTED" || v === "LAPOR") return "DILAPORKAN";
      if (v === "DIPROSES" || v === "PROSES" || v === "IN_PROGRESS" || v === "PROCESSING") return "DIPROSES";
      if (v === "SELESAI" || v === "DONE" || v === "RESOLVED" || v === "CLOSED") return "SELESAI";
      return v;
    }
    return value;
  })
  @IsOptional() @IsIn(["DILAPORKAN", "DIPROSES", "SELESAI"])
  status?: "DILAPORKAN" | "DIPROSES" | "SELESAI";

  @IsOptional() @Type(() => Number) @IsInt()
  productId?: number;
}

export class DamageStatusDto {
  @Transform(({ value }) => {
    if (typeof value === "string") {
      const v = value.toUpperCase().trim().replace(/[\s\-]/g, "_");
      if (v === "DILAPORKAN" || v === "REPORTED" || v === "LAPOR") return "DILAPORKAN";
      if (v === "DIPROSES" || v === "PROSES" || v === "IN_PROGRESS" || v === "PROCESSING") return "DIPROSES";
      if (v === "SELESAI" || v === "DONE" || v === "RESOLVED" || v === "CLOSED") return "SELESAI";
      return v;
    }
    return value;
  })
  @IsIn(["DILAPORKAN", "DIPROSES", "SELESAI"])
  status: "DILAPORKAN" | "DIPROSES" | "SELESAI";

  @IsOptional() @IsString()
  reason?: string;
}

export class DamageReplaceDto {
  @IsOptional() @IsString()
  newSn?: string;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  qty?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  warehouseId?: number;

  @IsOptional() @IsString()
  reason?: string;

  @IsOptional() @IsDateString()
  warrantyEndsAt?: string;
}

export class ValuateMovementDto {
  @Type(() => Number)
  @IsNumber({}, { message: "Harga modal per unit harus berupa angka" })
  @Min(1, { message: "Harga modal per unit harus lebih dari 0" })
  unitCost!: number;

  @IsOptional()
  @IsIn(["EQUITY_INITIAL", "ADJUSTMENT", "GRNI"], {
    message: "Akun lawan harus salah satu dari: EQUITY_INITIAL, ADJUSTMENT, GRNI",
  })
  contraMode?: "EQUITY_INITIAL" | "ADJUSTMENT" | "GRNI";

  @IsOptional()
  @IsString()
  note?: string;
}

const toBool = ({ value }: { value: unknown }) =>
  value === true || value === "true" || value === "1" || value === 1;

export class StockExportPdfQuery {
  @IsOptional() @Type(() => Number) @IsInt()
  warehouseId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  categoryId?: number;

  @IsOptional() @IsIn(["all", "sn", "non-sn"])
  itemType?: "all" | "sn" | "non-sn";

  @IsOptional() @Transform(toBool)
  lowStockOnly?: boolean;

  @IsOptional() @Transform(toBool)
  includeZeroStock?: boolean;

  @IsOptional() @Transform(toBool)
  includeSerials?: boolean;

  @IsOptional() @Transform(toBool)
  includeValuation?: boolean;

  @IsOptional() @IsString()
  q?: string;

  @IsOptional() @IsString()
  printedByName?: string;

  @IsOptional() @IsString()
  preparedByName?: string;

  @IsOptional() @IsString()
  preparedByTitle?: string;

  @IsOptional() @IsString()
  approvedByName?: string;

  @IsOptional() @IsString()
  approvedByTitle?: string;

  @IsOptional() @IsString()
  signCity?: string;
}

export class BulkDeleteSerialDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @Type(() => Number)
  @IsInt({ each: true })
  ids!: number[];
}
