import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from "class-validator";

export class CreateCoaAccountDto {
  @IsString()
  @MinLength(1)
  code!: string;

  @IsString()
  @MinLength(1)
  name!: string;

  @IsString()
  @MinLength(1)
  category!: string;

  @IsIn(["DEBIT", "KREDIT"])
  normalBalance!: "DEBIT" | "KREDIT";

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  parentCode?: string | null;

  @IsOptional()
  @IsBoolean()
  isPostable?: boolean;

  @IsOptional()
  @IsBoolean()
  isCash?: boolean;
}

export class UpdateCoaAccountDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsIn(["DEBIT", "KREDIT"])
  normalBalance?: "DEBIT" | "KREDIT";

  @IsOptional()
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  parentCode?: string | null;

  @IsOptional()
  @IsBoolean()
  isPostable?: boolean;

  @IsOptional()
  @IsBoolean()
  isCash?: boolean;

  @IsOptional()
  @IsIn(["AKTIF", "NONAKTIF"])
  status?: string;
}

export class ZeroOutCoaAccountDto {
  @IsString()
  @MinLength(1)
  counterAccountCode!: string;

  @IsOptional()
  @IsString()
  date?: string;

  @IsOptional()
  @IsString()
  memo?: string;
}

export class RemitWithholdingDto {
  @IsIn(["PPH21", "PPH23", "PPH42", "BPJS", "PPH25"])
  taxType!: "PPH21" | "PPH23" | "PPH42" | "BPJS" | "PPH25";

  @Type(() => Number)
  @IsNumber()
  @Min(1)
  amount!: number;

  @IsOptional()
  @IsString()
  date?: string;

  @IsString()
  @MinLength(1)
  payAccountCode!: string;

  @IsOptional()
  @IsString()
  memo?: string;
}

export class SalesReturnItemDto {
  @Type(() => Number)
  @IsInt()
  productId!: number;

  @Type(() => Number)
  @IsInt()
  warehouseId!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  quantity!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost?: number;
}

export class SalesReturnDto {
  @IsString()
  @MinLength(1)
  number!: string;

  @IsOptional()
  @IsString()
  date?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  dpp!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  ppn?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  total?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  costTotal?: number;

  @IsOptional()
  @IsBoolean()
  isCashRefund?: boolean;

  @IsOptional()
  @IsString()
  paidAccountCode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  customerId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  projectId?: number | null;

  @IsOptional()
  @IsBoolean()
  isProject?: boolean;

  @IsOptional()
  @IsString()
  memo?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalesReturnItemDto)
  items?: SalesReturnItemDto[];
}

export class PurchaseReturnItemDto {
  @Type(() => Number)
  @IsInt()
  productId!: number;

  @Type(() => Number)
  @IsInt()
  warehouseId!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0.0001)
  quantity!: number;
}

export class PurchaseReturnDto {
  @IsString()
  @MinLength(1)
  number!: string;

  @IsOptional()
  @IsString()
  date?: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  dpp!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  ppn?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  total?: number;

  @IsOptional()
  @IsBoolean()
  isCashRefund?: boolean;

  @IsOptional()
  @IsString()
  paidAccountCode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  supplierId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  projectId?: number | null;

  @IsOptional()
  @IsString()
  memo?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchaseReturnItemDto)
  items?: PurchaseReturnItemDto[];
}
