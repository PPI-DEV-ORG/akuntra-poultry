export interface LpStrain {
  id: number;
  code: string;
  name: string;
  standardHdpPct?: number | null;
  standardFeedGrPerBird?: number | null;
  status: string;
  notes?: string | null;
  _count?: { batches: number };
}

export interface LpCoop {
  id: number;
  code: string;
  name: string;
  capacityBirds: number;
  warehouseId?: number | null;
  warehouse?: { id: number; name: string; city?: string | null } | null;
  status: string;
  notes?: string | null;
  _count?: { batches: number };
}

export interface LpBatch {
  id: number;
  batchCode: string;
  strainType?: string | null;
  coopName: string;
  coopId?: number | null;
  warehouseId: number;
  warehouse?: { id: number; name: string };
  feedProductId?: number | null;
  feedProduct?: { id: number; sku: string; name: string; unit: string; weightPerUnitKg?: number | null } | null;
  supplierId?: number | null;
  supplier?: { id: number; name: string } | null;
  intakeDate: string;
  initPopulation: number;
  livePopulation: number;
  pulletUnitCost?: number;
  totalPulletCost?: number;
  estSalvageBirds: number;
  estSalvagePrice?: number;
  estSalvageValue?: number;
  depreciableBase?: number;
  weekIntake: number;
  weekAdaptStart: number;
  weekAdaptEnd: number;
  weekPeakStart: number;
  weekPeakEnd: number;
  productiveDays: number;
  dailyAmortAmount?: number;
  accumulatedAmort?: number;
  writtenOffAssetCost?: number;
  writtenOffAccumAmort?: number;
  netOriginalCost?: number;
  netAccumAmort?: number;
  remainingBookValue?: number;
  currentAgeWeeks?: number;
  currentCyclePhase?: string;
  status: "ACTIVE" | "CLOSED";
  notes?: string | null;
}

export interface CareChecklistItem {
  key: string;
  label: string;
  done: boolean;
  time?: string;
  note?: string;
}

export interface LpDailyFeedItem {
  id?: number;
  session: "S1" | "S2" | "PAGI" | "SORE";
  fedAtTime?: string | null;
  productId: number;
  product?: { id: number; sku: string; name: string; unit: string; weightPerUnitKg?: number | null };
  inputUnit: "SAK" | "KG";
  inputQty: number;
  weightPerUnitKg?: number;
  qtyKg?: number;
  notes?: string | null;
}

export interface LpDailyOvkItem {
  id?: number;
  productId?: number | null;
  customItemName?: string | null;
  ovkCategory: "VITAMIN" | "VAKSIN" | "DESINFEKTAN" | string;
  qtySubUnit: number;
  subUnit: string;
  unitCost?: number;
  totalCost?: number;
  isNonMaster?: boolean;
  notes?: string | null;
  product?: {
    id: number;
    sku: string;
    name: string;
    unit: string;
    subUnit?: string | null;
    ovkCategory?: string | null;
  } | null;
}

export interface LpDailyFarmLog {
  id: number;
  batchId: number;
  batch?: { id: number; batchCode: string; coopName: string; strainType?: string | null; warehouseId: number };
  logDate: string;
  sessionCode?: "S1" | "S2" | "FULL" | string;
  ageWeeks: number;
  cyclePhase: string;
  livePopulationStart: number;
  mortalityCount: number;
  cullCount: number;
  sickCount: number;
  mortalityReason?: string | null;
  livePopulationEnd: number;
  s1GoodEggs: number;
  s1BrokenEggs: number;
  s1FeedKg: number;
  s2GoodEggs: number;
  s2BrokenEggs: number;
  s2FeedKg: number;
  totalGoodEggs: number;
  totalBrokenEggs: number;
  totalTrays: number;
  remainderEggs: number;
  totalFeedKg: number;
  feedGramPerBird: number;
  hdpPct: number;
  ovkCost?: number;
  ovkNotes?: string | null;
  careChecklist?: CareChecklistItem[] | null;
  feedItems?: LpDailyFeedItem[];
  ovkItems?: LpDailyOvkItem[];
  notes?: string | null;
  status: "DRAFT" | "SUBMITTED" | "SORTED_LOCKED";
  sorting?: LpWarehouseSorting | null;
}

export interface LpWarehouseSorting {
  id: number;
  dailyLogId: number;
  batchId: number;
  batch?: { id: number; batchCode: string; coopName: string };
  warehouseId: number;
  warehouse?: { id: number; name: string };
  sortingDate: string;
  kgPerIkat: number;
  gradeAIkat: number;
  gradeBIkat: number;
  gradeAKg: number;
  gradeBKg: number;
  totalWeightKg: number;
  avgGramPerEgg: number;
  dailyFcr: number;
  feedUnitCostKg?: number;
  feedCostTotal?: number;
  amortCostApplied?: number;
  ovkCostApplied?: number;
  totalProdCost?: number;
  lockedHppPerKg?: number;
  lockedHppPerIkat?: number;
  lockedHppPerEgg?: number;
  wipJournalEntryId?: number | null;
  sortingJournalEntryId?: number | null;
  dailyLog?: {
    id: number;
    logDate: string;
    sessionCode?: "S1" | "S2" | "FULL" | string;
    ageWeeks: number;
    cyclePhase: string;
    totalGoodEggs: number;
    totalBrokenEggs?: number;
    totalFeedKg: number;
    hdpPct: number;
  };
}

export interface LpInventorySnapshot {
  eggs: {
    id: number;
    warehouseId: number;
    warehouse?: { id: number; name: string };
    gradeType: "GRADE_A" | "GRADE_B";
    qtyKg: number;
    qtyIkat: number;
    movingAvgHppPerKg?: number;
    totalValue?: number;
  }[];
  feeds: {
    id: number;
    warehouseId: number;
    warehouse?: { id: number; name: string };
    productId: number;
    product?: {
      id: number;
      sku: string;
      name: string;
      unit: string;
      poultryItemType?: string | null;
      weightPerUnitKg?: number | null;
    };
    qtyKg: number;
    estUnitsRemaining: number;
    movingAvgCostPerKg?: number;
    totalValue?: number;
  }[];
  summary: {
    totalFeedStockKg: number;
    avgDailyFeedKg: number;
    daysOfFeedLeft: number | null;
    totalBrokenEggs?: number;
  };
}

export interface LpSalesOrder {
  id: number;
  poNumber: string;
  customerId: number;
  customer?: { id: number; name: string; company?: string | null };
  poDate: string;
  pickupWindowDays: number;
  maxPickupDate: string;
  contractedGradeAIkat: number;
  deliveredGradeAIkat: number;
  remainingGradeAIkat?: number;
  priceGradeAPerKg?: number;
  contractedGradeBIkat: number;
  deliveredGradeBIkat: number;
  remainingGradeBIkat?: number;
  priceGradeBPerKg?: number;
  paymentTermDays: number;
  status: "OPEN" | "PARTIAL" | "COMPLETED" | "EXPIRED" | "CANCELLED";
  daysLeft?: number;
  isExpired?: boolean;
  notes?: string | null;
  deliveryNotes?: LpDeliveryNote[];
}

export interface LpDeliveryNote {
  id: number;
  sjNumber: string;
  salesOrderId: number;
  salesOrder?: {
    id: number;
    poNumber: string;
    paymentTermDays: number;
    customer?: { id: number; name: string };
  };
  warehouseId: number;
  warehouse?: { id: number; name: string };
  sjDate: string;
  dueDate: string;
  gradeType: "GRADE_A" | "GRADE_B";
  qtyIkat: number;
  qtyKg: number;
  unitPriceKg?: number;
  totalInvoiceAmount?: number;
  unitCogsKg?: number;
  cogsAmount?: number;
  grossProfit?: number;
  arStatus: "UNPAID" | "PARTIAL" | "PAID";
  invoiceOutId?: number | null;
  invoiceOut?: {
    id: number;
    number: string;
    status: string;
    total?: number;
    paidAmount?: number;
    dueDate: string;
  } | null;
  journalEntryId?: number | null;
}

export interface LpBatchAnalytics {
  batch: {
    id: number;
    batchCode: string;
    strainType?: string | null;
    coopName: string;
    warehouseId: number;
    warehouseName: string;
    intakeDate: string;
    status: "ACTIVE" | "CLOSED";
    initPopulation: number;
    livePopulation: number;
    weekIntake: number;
    weekAdaptStart: number;
    weekAdaptEnd: number;
    weekPeakStart: number;
    weekPeakEnd: number;
    productiveDays: number;
  };
  kpi: {
    currentAgeWeeks: number;
    currentCyclePhase: string;
    survivalRatePct: number;
    totalMortality: number;
    totalCull: number;
    totalDepletionBirds: number;
    totalGoodEggs: number;
    totalBrokenEggs: number;
    totalFeedKg: number;
    totalEggWeightKg: number;
    totalGradeAKg: number;
    totalGradeBKg: number;
    avgHdpPct: number;
    avgFeedGramPerBird: number;
    avgFcr: number;
    avgGramPerEgg: number;
    totalFeedStockKg: number;
    daysOfFeedLeft: number | null;
    eggStockGradeAKg: number;
    eggStockGradeBKg: number;
    dailyAmortAmount?: number;
    netOriginalCost?: number;
    netAccumAmort?: number;
    remainingBookValue?: number;
    latestHppPerKg?: number;
    latestHppPerIkat?: number;
    latestHppPerEgg?: number;
    arOutstanding?: number;
  };
  weeklyRollup: {
    week: number;
    phase: string;
    daysLogged: number;
    endPopulation: number;
    mortality: number;
    goodEggs: number;
    brokenEggs: number;
    feedKg: number;
    eggWeightKg: number;
    avgHdpPct: number;
    fcr: number;
    gramPerEgg: number;
    feedCost?: number;
    amortCost?: number;
    ovkCost?: number;
    totalProdCost?: number;
    hppPerKg?: number;
  }[];
  phaseSummary?: {
    phase: string;
    label: string;
    weekRange: string;
    amortActive: boolean;
    amortNote: string;
    avgHdpPct: number;
  }[];
  profitAndLoss: {
    totalEggSalesRevenue: number;
    totalEggCogs: number;
    growingPeriodCost: number;
    grossEggProfit: number;
    totalFeedCost: number;
    totalAmortCost: number;
    totalOvkCost: number;
    totalProductionCost: number;
    mortalityWriteOffLoss: number;
    partialCullGainLoss: number;
    finalAfkirRevenue: number;
    finalAfkirGainLoss: number;
    netCycleProfit: number;
  } | null;
  disposal: any | null;
  depletionEvents: any[];
}
