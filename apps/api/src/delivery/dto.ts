import { Transform, Type } from "class-transformer";
import {
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MinLength,
  ValidateNested,
} from "class-validator";
import { PageQuery } from "../common/dto/page-query.js";

export class DeliveryListQuery extends PageQuery {
  @IsOptional()
  @Transform(({ value }) => {
    if (typeof value === "string") {
      const v = value.toUpperCase().trim().replace(/[\s\-]/g, "_");
      if (v === "TERIMA" || v === "SELESAI" || v === "SAMPAI") return "DITERIMA";
      if (v === "KIRIM") return "DIKIRIM";
      if (v === "BATAL") return "DIBATALKAN";
      return v;
    }
    return value;
  })
  @IsIn(["PENDING", "DIKIRIM", "DITERIMA", "DIBATALKAN"])
  status?: "PENDING" | "DIKIRIM" | "DITERIMA" | "DIBATALKAN";

  @IsOptional() @IsIn(["true", "false"])
  withGoods?: "true" | "false";

  @IsOptional() @Type(() => Number) @IsInt()
  creatorId?: number;

  @IsOptional() @IsDateString()
  from?: string;

  @IsOptional() @IsDateString()
  to?: string;
}

export class LocationDto {
  @IsString() @MinLength(1)
  destination: string;

  @IsString() @MinLength(1)
  reason: string;

  @IsOptional()
  @Transform(({ value }) => (value === null || value === "" ? null : value !== undefined ? Number(value) : undefined))
  @IsInt()
  projectId?: number | null;
}

export class DeliveryItemDto {
  @Type(() => Number)
  @IsInt()
  productId: number;

  @IsOptional()
  @Transform(({ value }) => (value === null || value === "" ? null : value !== undefined ? Number(value) : undefined))
  @IsInt()
  warehouseId?: number | null;

  @Type(() => Number)
  @IsInt()
  qty: number;

  @IsOptional()
  @Transform(({ value }) => (Array.isArray(value) ? value.join(", ") : typeof value === "string" ? value : undefined))
  @IsString()
  serials?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class DeliveryCreateDto {
  @IsOptional() @IsDateString()
  date?: string;

  @IsOptional() @IsIn(["true", "false", true, false])
  withGoods?: boolean | "true" | "false";

  @IsOptional() @IsString()
  number?: string;

  @IsOptional() @Type(() => Number) @IsInt()
  warehouseId?: number;

  @IsOptional()
  @Transform(({ value }) => {
    if (typeof value === "string") {
      const v = value.toUpperCase().trim().replace(/[\s\-]/g, "_");
      if (v === "TERIMA" || v === "SELESAI" || v === "SAMPAI") return "DITERIMA";
      if (v === "KIRIM") return "DIKIRIM";
      if (v === "BATAL") return "DIBATALKAN";
      return v;
    }
    return value;
  })
  @IsIn(["PENDING", "DIKIRIM", "DITERIMA", "DIBATALKAN"])
  status?: "PENDING" | "DIKIRIM" | "DITERIMA" | "DIBATALKAN";

  @IsOptional() @IsString()
  reason?: string;

  @IsOptional() @IsString()
  reportText?: string;

  @IsOptional() @Type(() => Number) @IsInt()
  reportFileId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  scanFileId?: number;

  @IsOptional() @Type(() => Number) @IsInt()
  fileId?: number;

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => LocationDto)
  locations?: LocationDto[];

  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => DeliveryItemDto)
  items?: DeliveryItemDto[];

  /** Sales Order yang dikirim (dulu tag "[so:id]" di alasan). "soId" diterima sebagai alias. */
  @IsOptional()
  @Transform(({ value }) => (value === null || value === "" ? null : value !== undefined ? Number(value) : undefined))
  @IsInt()
  clientPoId?: number | null;

  @IsOptional()
  @Transform(({ value }) => (value === null || value === "" ? null : value !== undefined ? Number(value) : undefined))
  @IsInt()
  soId?: number | null;

  /** Invoice yang dikirim (dulu tag "[inv:id]"). */
  @IsOptional()
  @Transform(({ value }) => (value === null || value === "" ? null : value !== undefined ? Number(value) : undefined))
  @IsInt()
  invoiceId?: number | null;

  /** Pengirim: karyawan, atau nama ekspedisi / kurir luar. */
  @IsOptional() @Type(() => Number) @IsInt()
  senderId?: number | null;

  @IsOptional() @IsString()
  senderName?: string | null;

  @IsOptional() @IsString()
  vehicleNo?: string | null;

  /** Petugas gudang yang mengeluarkan barang (tanda tangan "Dikeluarkan oleh"). */
  @IsOptional() @Type(() => Number) @IsInt()
  warehouseStaffId?: number | null;

  /** Penerima di lokasi. Surat jalan project: PM project (otomatis bila kosong). */
  @IsOptional() @Type(() => Number) @IsInt()
  recipientUserId?: number | null;

  @IsOptional() @IsString()
  recipientName?: string | null;

  @IsOptional() @IsString()
  recipientTitle?: string | null;

  @IsOptional() @IsString()
  recipientPhone?: string | null;
}

export class GoodsDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  serials?: string[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DeliveryItemDto)
  items?: DeliveryItemDto[];
}

export class DeliveryStatusDto {
  @Transform(({ value }) => {
    if (typeof value === "string") {
      const v = value.toUpperCase().trim().replace(/[\s\-]/g, "_");
      if (v === "TERIMA" || v === "SELESAI" || v === "SAMPAI") return "DITERIMA";
      if (v === "KIRIM") return "DIKIRIM";
      if (v === "BATAL") return "DIBATALKAN";
      return v;
    }
    return value;
  })
  @IsIn(["PENDING", "DIKIRIM", "DITERIMA", "DIBATALKAN"])
  status: "PENDING" | "DIKIRIM" | "DITERIMA" | "DIBATALKAN";

  @IsOptional() @IsString()
  reason?: string;

  @IsOptional() @Type(() => Number) @IsInt()
  scanFileId?: number;
}

export class DeliveryReportDto {
  @IsString() @MinLength(1)
  reportText: string;

  @IsOptional() @Type(() => Number) @IsInt()
  reportFileId?: number;
}
