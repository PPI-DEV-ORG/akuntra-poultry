import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from "class-validator";

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export class CreateLpCoopDto {
  @IsString({ message: "Kode kandang wajib berupa teks." })
  @IsNotEmpty({ message: "Kode kandang wajib diisi." })
  code!: string;

  @IsString({ message: "Nama kandang wajib berupa teks." })
  @IsNotEmpty({ message: "Nama kandang wajib diisi." })
  name!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "Kapasitas ayam harus berupa bilangan bulat." })
  @Min(1, { message: "Kapasitas ayam minimal 1 ekor." })
  capacityBirds?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "ID gudang harus berupa bilangan bulat." })
  warehouseId?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateLpCoopDto {
  @IsOptional()
  @IsString({ message: "Kode kandang wajib berupa teks." })
  @IsNotEmpty({ message: "Kode kandang tidak boleh kosong." })
  code?: string;

  @IsOptional()
  @IsString({ message: "Nama kandang wajib berupa teks." })
  @IsNotEmpty({ message: "Nama kandang tidak boleh kosong." })
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "Kapasitas ayam harus berupa bilangan bulat." })
  @Min(1, { message: "Kapasitas ayam minimal 1 ekor." })
  capacityBirds?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "ID gudang harus berupa bilangan bulat." })
  warehouseId?: number | null;

  @IsOptional()
  @IsIn(["AKTIF", "NONAKTIF"])
  status?: "AKTIF" | "NONAKTIF";

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateLpStrainDto {
  @IsString({ message: "Kode strain wajib berupa teks." })
  @IsNotEmpty({ message: "Kode strain wajib diisi." })
  code!: string;

  @IsString({ message: "Nama strain wajib berupa teks." })
  @IsNotEmpty({ message: "Nama strain wajib diisi." })
  name!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  standardHdpPct?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  standardFeedGrPerBird?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateLpStrainDto {
  @IsOptional()
  @IsString()
  code?: string;

  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  standardHdpPct?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  standardFeedGrPerBird?: number;

  @IsOptional()
  @IsIn(["AKTIF", "NONAKTIF"])
  status?: "AKTIF" | "NONAKTIF";

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateFlockNumberSettingsDto {
  @IsOptional()
  @IsString()
  prefix?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(8)
  digits?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  nextNumber?: number;
}

export class CreateLpBatchDto {
  @IsOptional()
  @IsString({ message: "Kode batch wajib berupa teks." })
  batchCode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  strainId?: number;

  @IsOptional()
  @IsString()
  strainType?: string;

  @IsString({ message: "Nama kandang wajib diisi." })
  @IsNotEmpty({ message: "Nama kandang wajib diisi." })
  coopName!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  coopId?: number;

  @Type(() => Number)
  @IsInt({ message: "Gudang wajib dipilih." })
  warehouseId!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  feedProductId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  supplierId?: number;

  @Matches(ISO_DATE_REGEX, { message: "Tanggal pullet masuk harus berformat YYYY-MM-DD." })
  intakeDate!: string;

  @Type(() => Number)
  @IsInt({ message: "Populasi awal harus bilangan bulat." })
  @Min(1, { message: "Populasi awal minimal 1 ekor." })
  initPopulation!: number;

  @Type(() => Number)
  @IsNumber({}, { message: "Harga beli per ekor harus berupa angka." })
  @Min(0, { message: "Harga beli per ekor tidak boleh negatif." })
  pulletUnitCost!: number;

  @Type(() => Number)
  @IsInt({ message: "Estimasi ekor afkir harus bilangan bulat." })
  @Min(0, { message: "Estimasi ekor afkir tidak boleh negatif." })
  estSalvageBirds!: number;

  @Type(() => Number)
  @IsNumber({}, { message: "Estimasi harga jual afkir per ekor harus berupa angka." })
  @Min(0, { message: "Estimasi harga jual afkir tidak boleh negatif." })
  estSalvagePrice!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  estSalvageValueOverride?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  dailyAmortAmountOverride?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  weekIntake?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  weekAdaptStart?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  weekAdaptEnd?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  weekPeakStart?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  weekPeakEnd?: number;

  @IsOptional()
  @IsIn(["PAYABLE", "CASH", "OPENING_EQUITY"], {
    message: "Metode perolehan harus PAYABLE, CASH, atau OPENING_EQUITY.",
  })
  acquisitionMode?: "PAYABLE" | "CASH" | "OPENING_EQUITY";

  @IsOptional()
  @IsString()
  acquisitionAccountCode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  openingFeedKg?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  openingFeedCostPerKg?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateLpBatchScheduleDto {
  @Type(() => Number)
  @IsInt({ message: "Minggu awal adaptasi harus bilangan bulat." })
  @Min(1)
  weekAdaptStart!: number;

  @Type(() => Number)
  @IsInt({ message: "Minggu akhir adaptasi harus bilangan bulat." })
  @Min(1)
  weekAdaptEnd!: number;

  @Type(() => Number)
  @IsInt({ message: "Minggu awal puncak harus bilangan bulat." })
  @Min(1)
  weekPeakStart!: number;

  @Type(() => Number)
  @IsInt({ message: "Minggu akhir puncak harus bilangan bulat." })
  @Min(1)
  weekPeakEnd!: number;

  @IsOptional()
  @IsString()
  reason?: string;
}

export class CreateLpDepletionEventDto {
  @Matches(ISO_DATE_REGEX, { message: "Tanggal kejadian harus berformat YYYY-MM-DD." })
  eventDate!: string;

  @IsIn(["ABNORMAL_MORTALITY", "PARTIAL_CULL_SALE"], {
    message: "Tipe kejadian harus ABNORMAL_MORTALITY atau PARTIAL_CULL_SALE.",
  })
  eventType!: "ABNORMAL_MORTALITY" | "PARTIAL_CULL_SALE";

  @Type(() => Number)
  @IsInt({ message: "Jumlah ayam terdampak harus bilangan bulat." })
  @Min(1, { message: "Jumlah ayam terdampak minimal 1 ekor." })
  affectedBirds!: number;

  @IsString({ message: "Alasan kejadian wajib diisi." })
  @IsNotEmpty({ message: "Alasan kejadian wajib diisi." })
  reason!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: "Harga jual per ekor harus berupa angka." })
  @Min(0)
  salePricePerBird?: number;

  @IsOptional()
  @IsIn(["CASH", "RECEIVABLE"], { message: "Mode penyelesaian harus CASH atau RECEIVABLE." })
  settlementMode?: "CASH" | "RECEIVABLE";

  @IsOptional()
  @IsString()
  cashAccountCode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  customerId?: number;

  @IsOptional()
  @IsString()
  buyerName?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(30)
  paymentTermDays?: number;
}

export class CloseLpBatchAfkirDto {
  @Matches(ISO_DATE_REGEX, { message: "Tanggal afkir harus berformat YYYY-MM-DD." })
  disposalDate!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  customerId?: number;

  @IsString({ message: "Nama pembeli afkir wajib diisi." })
  @IsNotEmpty({ message: "Nama pembeli afkir wajib diisi." })
  buyerName!: string;

  @Type(() => Number)
  @IsInt({ message: "Jumlah ekor terjual harus bilangan bulat." })
  @Min(0, { message: "Jumlah ekor terjual tidak boleh negatif." })
  actualBirdsSold!: number;

  @Type(() => Number)
  @IsNumber({}, { message: "Harga jual aktual per ekor harus berupa angka." })
  @Min(0, { message: "Harga jual aktual per ekor tidak boleh negatif." })
  actualPricePerBird!: number;

  @IsOptional()
  @IsIn(["CASH", "RECEIVABLE"], { message: "Mode penyelesaian harus CASH atau RECEIVABLE." })
  settlementMode?: "CASH" | "RECEIVABLE";

  @IsOptional()
  @IsString()
  cashAccountCode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(30)
  paymentTermDays?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class DailyFeedItemInputDto {
  @IsOptional()
  @IsIn(["S1", "S2", "PAGI", "SORE"])
  session?: "S1" | "S2" | "PAGI" | "SORE";

  @IsOptional()
  @IsString()
  fedAtTime?: string;

  @Type(() => Number)
  @IsInt({ message: "Produk pakan wajib dipilih." })
  productId!: number;

  @IsOptional()
  @IsIn(["SAK", "KG"], { message: "Satuan input pakan harus SAK atau KG." })
  inputUnit?: "SAK" | "KG";

  @Type(() => Number)
  @IsNumber({}, { message: "Jumlah pakan harus berupa angka." })
  @Min(0, { message: "Jumlah pakan tidak boleh negatif." })
  inputQty!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  weightPerUnitKg?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class DailyOvkItemInputDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  productId?: number;

  @IsOptional()
  @IsString()
  customItemName?: string;

  @IsOptional()
  @IsIn(["VITAMIN", "VAKSIN", "DESINFEKTAN"])
  ovkCategory?: "VITAMIN" | "VAKSIN" | "DESINFEKTAN";

  @Type(() => Number)
  @IsNumber({}, { message: "Jumlah OVK/Vitamin harus berupa angka." })
  @Min(0.0001, { message: "Jumlah OVK/Vitamin harus lebih dari 0." })
  qtySubUnit!: number;

  @IsOptional()
  @IsString()
  subUnit?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  unitCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  totalCost?: number;

  @IsOptional()
  @IsBoolean()
  isNonMaster?: boolean;

  @IsOptional()
  @IsBoolean()
  saveToMaster?: boolean;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CareChecklistItemDto {
  @IsString()
  @IsNotEmpty()
  key!: string;

  @IsString()
  @IsNotEmpty()
  label!: string;

  @IsBoolean()
  done!: boolean;

  @IsOptional()
  @IsString()
  time?: string;

  @IsOptional()
  @IsString()
  note?: string;
}

export class CreateLpDailyLogDto {
  @Type(() => Number)
  @IsInt({ message: "Batch wajib dipilih." })
  batchId!: number;

  @Matches(ISO_DATE_REGEX, { message: "Tanggal pencatatan harus berformat YYYY-MM-DD." })
  logDate!: string;

  @IsOptional()
  @IsIn(["S1", "S2", "FULL"])
  sessionCode?: "S1" | "S2" | "FULL";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  mortalityCount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  cullCount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sickCount?: number;

  @IsOptional()
  @IsString()
  mortalityReason?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  s1GoodEggs?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  s1BrokenEggs?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  s1FeedKg?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  s1FeedSak?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  s2GoodEggs?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  s2BrokenEggs?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  s2FeedKg?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  s2FeedSak?: number;

  @IsOptional()
  @IsIn(["S1", "S2", "BOTH"])
  submittedSession?: "S1" | "S2" | "BOTH";

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DailyFeedItemInputDto)
  feedItems?: DailyFeedItemInputDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CareChecklistItemDto)
  careChecklist?: CareChecklistItemDto[];

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  ovkCost?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  ovkProductId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  ovkQty?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DailyOvkItemInputDto)
  ovkItems?: DailyOvkItemInputDto[];

  @IsOptional()
  @IsIn(["ALL", "FEED_CARE", "HARVEST"])
  entryScope?: "ALL" | "FEED_CARE" | "HARVEST";

  @IsOptional()
  @IsString()
  ovkNotes?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  syncIdempotencyKey?: string;
}

export class CreateLpWarehouseSortingDto {
  @Type(() => Number)
  @IsInt({ message: "Log harian kandang wajib dipilih." })
  dailyLogId!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  warehouseId?: number;

  @IsOptional()
  @Matches(ISO_DATE_REGEX, { message: "Tanggal sortir harus berformat YYYY-MM-DD." })
  sortingDate?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.1, { message: "Konversi Kg per Ikat harus lebih dari 0." })
  kgPerIkat?: number;

  @Type(() => Number)
  @IsNumber({}, { message: "Jumlah Ikat Grade A harus berupa angka." })
  @Min(0, { message: "Jumlah Ikat Grade A tidak boleh negatif." })
  gradeAIkat!: number;

  @Type(() => Number)
  @IsNumber({}, { message: "Jumlah Ikat Grade B harus berupa angka." })
  @Min(0, { message: "Jumlah Ikat Grade B tidak boleh negatif." })
  gradeBIkat!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  crackedEggsCount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  crackedWeightKg?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  manualAvgGramPerEgg?: number;

  @IsOptional()
  @IsBoolean()
  closeWithoutEggs?: boolean;

  @IsOptional()
  @IsBoolean()
  ovkFromCash?: boolean;

  @IsOptional()
  @IsString()
  cashAccountCode?: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateLpSalesOrderDto {
  @IsOptional()
  @IsString()
  poNumber?: string;

  @Type(() => Number)
  @IsInt({ message: "Pelanggan (Off-Taker) wajib dipilih." })
  customerId!: number;

  @Matches(ISO_DATE_REGEX, { message: "Tanggal PO harus berformat YYYY-MM-DD." })
  poDate!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "Masa pengambilan harus berupa bilangan bulat hari." })
  @Min(1, { message: "Masa pengambilan minimal 1 hari." })
  @Max(30, { message: "Masa pengambilan maksimal 30 hari." })
  pickupWindowDays?: number;

  @Type(() => Number)
  @IsInt({ message: "Tempo pembayaran harus berupa bilangan bulat hari." })
  @Min(0, { message: "Tempo pembayaran tidak boleh negatif." })
  @Max(7, { message: "Tempo pembayaran PO tidak boleh melebihi 7 hari." })
  paymentTermDays!: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  contractedGradeAIkat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  priceGradeAPerKg?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  contractedGradeBIkat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  priceGradeBPerKg?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  contractedCrackedQty?: number;

  @IsOptional()
  @IsIn(["BUTIR", "KG"])
  crackedUnitMode?: "BUTIR" | "KG";

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  priceCrackedPerUnit?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(100)
  ppnRate?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class LpDeliveryGradeItemDto {
  @IsIn(["GRADE_A", "GRADE_B", "CRACKED"])
  gradeType!: "GRADE_A" | "GRADE_B" | "CRACKED";

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  qtyIkat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  qtyButir?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  qtyKg?: number;
}

export class LpDeliveryExtraItemDto {
  @Type(() => Number)
  @IsInt()
  productId!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  qty!: number;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  pricePerUnit!: number;
}

export class CreateLpDeliveryNoteDto {
  @IsOptional()
  @IsString()
  sjNumber?: string;

  @Type(() => Number)
  @IsInt({ message: "Nota Induk PO wajib dipilih." })
  salesOrderId!: number;

  @Type(() => Number)
  @IsInt({ message: "Gudang pengiriman wajib dipilih." })
  warehouseId!: number;

  @Matches(ISO_DATE_REGEX, { message: "Tanggal Surat Jalan harus berformat YYYY-MM-DD." })
  sjDate!: string;

  @IsOptional()
  @IsIn(["GRADE_A", "GRADE_B", "CRACKED"], { message: "Grade telur harus GRADE_A, GRADE_B, atau CRACKED." })
  gradeType?: "GRADE_A" | "GRADE_B" | "CRACKED";

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: "Jumlah ikat harus berupa angka." })
  @Min(0)
  qtyIkat?: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LpDeliveryGradeItemDto)
  items?: LpDeliveryGradeItemDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LpDeliveryExtraItemDto)
  extraItems?: LpDeliveryExtraItemDto[];

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0.1)
  kgPerIkat?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class ManualAmortizeLpBatchDto {
  @Matches(ISO_DATE_REGEX, { message: "Tanggal amortisasi harus berformat YYYY-MM-DD." })
  amortDate!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: "Nominal amortisasi harus berupa angka." })
  @Min(1, { message: "Nominal amortisasi minimal Rp 1." })
  amount?: number;

  @IsOptional()
  @IsString()
  notes?: string;
}
