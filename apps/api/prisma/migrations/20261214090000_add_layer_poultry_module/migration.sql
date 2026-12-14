-- AlterTable: Product (poultry item metadata for Receiving bridge & weight conversion)
ALTER TABLE `Product`
    ADD COLUMN `poultryItemType` VARCHAR(24) NULL,
    ADD COLUMN `weightPerUnitKg` DECIMAL(18, 4) NULL;

CREATE INDEX `Product_poultryItemType_idx` ON `Product`(`poultryItemType`);

-- CreateTable: lp_coops
CREATE TABLE `lp_coops` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `code` VARCHAR(64) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `capacityBirds` INTEGER NOT NULL DEFAULT 5000,
    `warehouseId` INTEGER NULL,
    `status` ENUM('AKTIF', 'NONAKTIF') NOT NULL DEFAULT 'AKTIF',
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `lp_coops_code_key`(`code`),
    INDEX `lp_coops_warehouseId_idx`(`warehouseId`),
    INDEX `lp_coops_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_batches
CREATE TABLE `lp_batches` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `batchCode` VARCHAR(64) NOT NULL,
    `strainType` VARCHAR(64) NULL,
    `coopName` VARCHAR(191) NOT NULL,
    `coopId` INTEGER NULL,
    `warehouseId` INTEGER NOT NULL,
    `feedProductId` INTEGER NULL,
    `supplierId` INTEGER NULL,
    `intakeDate` DATE NOT NULL,
    `initPopulation` INTEGER NOT NULL,
    `livePopulation` INTEGER NOT NULL,
    `pulletUnitCost` DECIMAL(18, 2) NOT NULL,
    `totalPulletCost` DECIMAL(18, 2) NOT NULL,
    `estSalvageBirds` INTEGER NOT NULL,
    `estSalvagePrice` DECIMAL(18, 2) NOT NULL,
    `estSalvageValue` DECIMAL(18, 2) NOT NULL,
    `depreciableBase` DECIMAL(18, 2) NOT NULL,
    `weekIntake` INTEGER NOT NULL DEFAULT 13,
    `weekAdaptStart` INTEGER NOT NULL DEFAULT 17,
    `weekAdaptEnd` INTEGER NOT NULL DEFAULT 24,
    `weekPeakStart` INTEGER NOT NULL DEFAULT 25,
    `weekPeakEnd` INTEGER NOT NULL DEFAULT 110,
    `productiveDays` INTEGER NOT NULL,
    `dailyAmortAmount` DECIMAL(18, 2) NOT NULL,
    `accumulatedAmort` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `writtenOffAssetCost` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `writtenOffAccumAmort` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `acquisitionMode` VARCHAR(24) NOT NULL DEFAULT 'PAYABLE',
    `acquisitionAccountCode` VARCHAR(32) NULL,
    `intakeJournalEntryId` INTEGER NULL,
    `status` ENUM('ACTIVE', 'CLOSED') NOT NULL DEFAULT 'ACTIVE',
    `notes` TEXT NULL,
    `closedAt` DATETIME(3) NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `lp_batches_batchCode_key`(`batchCode`),
    INDEX `lp_batches_status_idx`(`status`),
    INDEX `lp_batches_coopId_idx`(`coopId`),
    INDEX `lp_batches_warehouseId_idx`(`warehouseId`),
    INDEX `lp_batches_feedProductId_idx`(`feedProductId`),
    INDEX `lp_batches_supplierId_idx`(`supplierId`),
    INDEX `lp_batches_intakeDate_idx`(`intakeDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_batch_schedule_histories
CREATE TABLE `lp_batch_schedule_histories` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `batchId` INTEGER NOT NULL,
    `oldWeekAdaptStart` INTEGER NOT NULL,
    `oldWeekAdaptEnd` INTEGER NOT NULL,
    `oldWeekPeakStart` INTEGER NOT NULL,
    `oldWeekPeakEnd` INTEGER NOT NULL,
    `newWeekAdaptStart` INTEGER NOT NULL,
    `newWeekAdaptEnd` INTEGER NOT NULL,
    `newWeekPeakStart` INTEGER NOT NULL,
    `newWeekPeakEnd` INTEGER NOT NULL,
    `oldDailyAmortAmount` DECIMAL(18, 2) NOT NULL,
    `newDailyAmortAmount` DECIMAL(18, 2) NOT NULL,
    `reason` TEXT NULL,
    `changedById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lp_batch_schedule_histories_batchId_createdAt_idx`(`batchId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_daily_farm_logs
CREATE TABLE `lp_daily_farm_logs` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `batchId` INTEGER NOT NULL,
    `logDate` DATE NOT NULL,
    `ageWeeks` INTEGER NOT NULL,
    `cyclePhase` VARCHAR(32) NOT NULL,
    `livePopulationStart` INTEGER NOT NULL,
    `mortalityCount` INTEGER NOT NULL DEFAULT 0,
    `cullCount` INTEGER NOT NULL DEFAULT 0,
    `sickCount` INTEGER NOT NULL DEFAULT 0,
    `mortalityReason` TEXT NULL,
    `livePopulationEnd` INTEGER NOT NULL,
    `s1GoodEggs` INTEGER NOT NULL DEFAULT 0,
    `s1BrokenEggs` INTEGER NOT NULL DEFAULT 0,
    `s1FeedKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `s1SubmittedAt` DATETIME(3) NULL,
    `s1SubmittedById` INTEGER NULL,
    `s2GoodEggs` INTEGER NOT NULL DEFAULT 0,
    `s2BrokenEggs` INTEGER NOT NULL DEFAULT 0,
    `s2FeedKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `s2SubmittedAt` DATETIME(3) NULL,
    `s2SubmittedById` INTEGER NULL,
    `totalGoodEggs` INTEGER NOT NULL DEFAULT 0,
    `totalBrokenEggs` INTEGER NOT NULL DEFAULT 0,
    `totalTrays` INTEGER NOT NULL DEFAULT 0,
    `remainderEggs` INTEGER NOT NULL DEFAULT 0,
    `totalFeedKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `feedGramPerBird` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `hdpPct` DECIMAL(8, 4) NOT NULL DEFAULT 0,
    `ovkCost` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `ovkProductId` INTEGER NULL,
    `ovkQty` DECIMAL(18, 4) NULL,
    `ovkNotes` TEXT NULL,
    `careChecklist` JSON NULL,
    `notes` TEXT NULL,
    `syncIdempotencyKey` VARCHAR(128) NULL,
    `status` ENUM('DRAFT', 'SUBMITTED', 'SORTED_LOCKED') NOT NULL DEFAULT 'DRAFT',
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `lp_daily_farm_logs_syncIdempotencyKey_key`(`syncIdempotencyKey`),
    UNIQUE INDEX `lp_daily_farm_logs_batchId_logDate_key`(`batchId`, `logDate`),
    INDEX `lp_daily_farm_logs_logDate_idx`(`logDate`),
    INDEX `lp_daily_farm_logs_status_idx`(`status`),
    INDEX `lp_daily_farm_logs_batchId_ageWeeks_idx`(`batchId`, `ageWeeks`),
    INDEX `lp_daily_farm_logs_ovkProductId_idx`(`ovkProductId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_warehouse_sortings
CREATE TABLE `lp_warehouse_sortings` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `dailyLogId` INTEGER NOT NULL,
    `batchId` INTEGER NOT NULL,
    `warehouseId` INTEGER NOT NULL,
    `sortingDate` DATE NOT NULL,
    `kgPerIkat` DECIMAL(18, 4) NOT NULL DEFAULT 15,
    `gradeAIkat` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `gradeBIkat` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `gradeAKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `gradeBKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `totalWeightKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `avgGramPerEgg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `dailyFcr` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `feedUnitCostKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `feedCostTotal` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `amortCostApplied` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `ovkCostApplied` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `totalProdCost` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `lockedHppPerKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `lockedHppPerIkat` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `lockedHppPerEgg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `isLocked` BOOLEAN NOT NULL DEFAULT true,
    `wipJournalEntryId` INTEGER NULL,
    `sortingJournalEntryId` INTEGER NULL,
    `notes` TEXT NULL,
    `lockedById` INTEGER NULL,
    `lockedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `lp_warehouse_sortings_dailyLogId_key`(`dailyLogId`),
    INDEX `lp_warehouse_sortings_batchId_sortingDate_idx`(`batchId`, `sortingDate`),
    INDEX `lp_warehouse_sortings_warehouseId_sortingDate_idx`(`warehouseId`, `sortingDate`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_egg_inventory_balances
CREATE TABLE `lp_egg_inventory_balances` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `warehouseId` INTEGER NOT NULL,
    `gradeType` ENUM('GRADE_A', 'GRADE_B') NOT NULL,
    `qtyKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `qtyIkat` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `movingAvgHppPerKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `totalValue` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `lp_egg_inventory_balances_warehouseId_gradeType_key`(`warehouseId`, `gradeType`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_egg_stock_movements
CREATE TABLE `lp_egg_stock_movements` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `warehouseId` INTEGER NOT NULL,
    `gradeType` ENUM('GRADE_A', 'GRADE_B') NOT NULL,
    `movementDate` DATE NOT NULL,
    `type` VARCHAR(32) NOT NULL,
    `qtyKg` DECIMAL(18, 4) NOT NULL,
    `qtyIkat` DECIMAL(18, 4) NOT NULL,
    `unitHppPerKg` DECIMAL(18, 4) NOT NULL,
    `totalValue` DECIMAL(18, 2) NOT NULL,
    `refType` VARCHAR(64) NULL,
    `refId` INTEGER NULL,
    `notes` TEXT NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lp_egg_stock_movements_warehouseId_gradeType_movementDate_idx`(`warehouseId`, `gradeType`, `movementDate`),
    INDEX `lp_egg_stock_movements_refType_refId_idx`(`refType`, `refId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_feed_balances
CREATE TABLE `lp_feed_balances` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `warehouseId` INTEGER NOT NULL,
    `productId` INTEGER NOT NULL,
    `qtyKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `movingAvgCostPerKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `totalValue` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `lp_feed_balances_warehouseId_productId_key`(`warehouseId`, `productId`),
    INDEX `lp_feed_balances_productId_idx`(`productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_feed_movements
CREATE TABLE `lp_feed_movements` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `warehouseId` INTEGER NOT NULL,
    `productId` INTEGER NOT NULL,
    `movementDate` DATE NOT NULL,
    `type` VARCHAR(32) NOT NULL,
    `qtyKg` DECIMAL(18, 4) NOT NULL,
    `unitCostPerKg` DECIMAL(18, 4) NOT NULL,
    `totalValue` DECIMAL(18, 2) NOT NULL,
    `refType` VARCHAR(64) NULL,
    `refId` INTEGER NULL,
    `notes` TEXT NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lp_feed_movements_warehouseId_productId_movementDate_idx`(`warehouseId`, `productId`, `movementDate`),
    INDEX `lp_feed_movements_productId_idx`(`productId`),
    INDEX `lp_feed_movements_refType_refId_idx`(`refType`, `refId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_sales_orders
CREATE TABLE `lp_sales_orders` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `poNumber` VARCHAR(64) NOT NULL,
    `customerId` INTEGER NOT NULL,
    `poDate` DATE NOT NULL,
    `pickupWindowDays` INTEGER NOT NULL DEFAULT 10,
    `maxPickupDate` DATE NOT NULL,
    `contractedGradeAIkat` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `deliveredGradeAIkat` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `priceGradeAPerKg` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `contractedGradeBIkat` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `deliveredGradeBIkat` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `priceGradeBPerKg` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `paymentTermDays` INTEGER NOT NULL DEFAULT 7,
    `status` ENUM('OPEN', 'PARTIAL', 'COMPLETED', 'EXPIRED', 'CANCELLED') NOT NULL DEFAULT 'OPEN',
    `notes` TEXT NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `lp_sales_orders_poNumber_key`(`poNumber`),
    INDEX `lp_sales_orders_customerId_idx`(`customerId`),
    INDEX `lp_sales_orders_poDate_idx`(`poDate`),
    INDEX `lp_sales_orders_maxPickupDate_idx`(`maxPickupDate`),
    INDEX `lp_sales_orders_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_delivery_notes
CREATE TABLE `lp_delivery_notes` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `sjNumber` VARCHAR(64) NOT NULL,
    `salesOrderId` INTEGER NOT NULL,
    `warehouseId` INTEGER NOT NULL,
    `sjDate` DATE NOT NULL,
    `dueDate` DATE NOT NULL,
    `gradeType` ENUM('GRADE_A', 'GRADE_B') NOT NULL,
    `qtyIkat` DECIMAL(18, 4) NOT NULL,
    `qtyKg` DECIMAL(18, 4) NOT NULL,
    `unitPriceKg` DECIMAL(18, 2) NOT NULL,
    `totalInvoiceAmount` DECIMAL(18, 2) NOT NULL,
    `unitCogsKg` DECIMAL(18, 4) NOT NULL,
    `cogsAmount` DECIMAL(18, 2) NOT NULL,
    `grossProfit` DECIMAL(18, 2) NOT NULL,
    `arStatus` VARCHAR(24) NOT NULL DEFAULT 'UNPAID',
    `invoiceOutId` INTEGER NULL,
    `journalEntryId` INTEGER NULL,
    `notes` TEXT NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `lp_delivery_notes_sjNumber_key`(`sjNumber`),
    INDEX `lp_delivery_notes_salesOrderId_idx`(`salesOrderId`),
    INDEX `lp_delivery_notes_warehouseId_idx`(`warehouseId`),
    INDEX `lp_delivery_notes_sjDate_idx`(`sjDate`),
    INDEX `lp_delivery_notes_dueDate_idx`(`dueDate`),
    INDEX `lp_delivery_notes_invoiceOutId_idx`(`invoiceOutId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_batch_disposals
CREATE TABLE `lp_batch_disposals` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `batchId` INTEGER NOT NULL,
    `disposalDate` DATE NOT NULL,
    `disposalWeek` INTEGER NOT NULL,
    `customerId` INTEGER NULL,
    `buyerName` VARCHAR(191) NOT NULL,
    `actualBirdsSold` INTEGER NOT NULL,
    `actualPricePerBird` DECIMAL(18, 2) NOT NULL,
    `totalDisposalRevenue` DECIMAL(18, 2) NOT NULL,
    `originalAssetCost` DECIMAL(18, 2) NOT NULL,
    `totalAccumulatedAmort` DECIMAL(18, 2) NOT NULL,
    `remainingBookValue` DECIMAL(18, 2) NOT NULL,
    `gainLossAmount` DECIMAL(18, 2) NOT NULL,
    `settlementMode` VARCHAR(24) NOT NULL DEFAULT 'CASH',
    `cashAccountCode` VARCHAR(32) NULL,
    `invoiceOutId` INTEGER NULL,
    `journalEntryId` INTEGER NULL,
    `notes` TEXT NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `lp_batch_disposals_batchId_key`(`batchId`),
    INDEX `lp_batch_disposals_disposalDate_idx`(`disposalDate`),
    INDEX `lp_batch_disposals_customerId_idx`(`customerId`),
    INDEX `lp_batch_disposals_invoiceOutId_idx`(`invoiceOutId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_batch_depletion_events (Addendum #6: Wabah / Afkir Parsial EVT-06)
CREATE TABLE `lp_batch_depletion_events` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `batchId` INTEGER NOT NULL,
    `eventDate` DATE NOT NULL,
    `eventType` ENUM('ABNORMAL_MORTALITY', 'PARTIAL_CULL_SALE') NOT NULL,
    `affectedBirds` INTEGER NOT NULL,
    `livePopBefore` INTEGER NOT NULL,
    `livePopAfter` INTEGER NOT NULL,
    `reason` TEXT NOT NULL,
    `grossAssetReduction` DECIMAL(18, 2) NOT NULL,
    `accumAmortReduction` DECIMAL(18, 2) NOT NULL,
    `bookValueWrittenOff` DECIMAL(18, 2) NOT NULL,
    `salePricePerBird` DECIMAL(18, 2) NULL,
    `revenueAmount` DECIMAL(18, 2) NULL,
    `gainLossAmount` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `oldEstSalvageValue` DECIMAL(18, 2) NOT NULL,
    `newEstSalvageValue` DECIMAL(18, 2) NOT NULL,
    `oldDailyAmort` DECIMAL(18, 2) NOT NULL,
    `newDailyAmort` DECIMAL(18, 2) NOT NULL,
    `settlementMode` VARCHAR(24) NULL,
    `cashAccountCode` VARCHAR(32) NULL,
    `customerId` INTEGER NULL,
    `buyerName` VARCHAR(191) NULL,
    `invoiceOutId` INTEGER NULL,
    `journalEntryId` INTEGER NULL,
    `createdById` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lp_batch_depletion_events_batchId_eventDate_idx`(`batchId`, `eventDate`),
    INDEX `lp_batch_depletion_events_eventType_idx`(`eventType`),
    INDEX `lp_batch_depletion_events_customerId_idx`(`customerId`),
    INDEX `lp_batch_depletion_events_invoiceOutId_idx`(`invoiceOutId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable: lp_daily_feed_items (Addendum #7: Multi-Jenis Pakan & Sak/Kg per Sesi)
CREATE TABLE `lp_daily_feed_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `dailyLogId` INTEGER NOT NULL,
    `session` VARCHAR(16) NOT NULL DEFAULT 'S1',
    `fedAtTime` VARCHAR(16) NULL,
    `productId` INTEGER NOT NULL,
    `inputUnit` VARCHAR(16) NOT NULL DEFAULT 'KG',
    `inputQty` DECIMAL(18, 4) NOT NULL,
    `weightPerUnitKg` DECIMAL(18, 4) NOT NULL DEFAULT 1,
    `qtyKg` DECIMAL(18, 4) NOT NULL,
    `unitCostPerKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
    `totalCost` DECIMAL(18, 2) NOT NULL DEFAULT 0,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `lp_daily_feed_items_dailyLogId_idx`(`dailyLogId`),
    INDEX `lp_daily_feed_items_productId_idx`(`productId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `lp_coops` ADD CONSTRAINT `lp_coops_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_batches` ADD CONSTRAINT `lp_batches_coopId_fkey` FOREIGN KEY (`coopId`) REFERENCES `lp_coops`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `lp_batches` ADD CONSTRAINT `lp_batches_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lp_batches` ADD CONSTRAINT `lp_batches_feedProductId_fkey` FOREIGN KEY (`feedProductId`) REFERENCES `Product`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `lp_batches` ADD CONSTRAINT `lp_batches_supplierId_fkey` FOREIGN KEY (`supplierId`) REFERENCES `Supplier`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_batch_schedule_histories` ADD CONSTRAINT `lp_batch_schedule_histories_batchId_fkey` FOREIGN KEY (`batchId`) REFERENCES `lp_batches`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_daily_farm_logs` ADD CONSTRAINT `lp_daily_farm_logs_batchId_fkey` FOREIGN KEY (`batchId`) REFERENCES `lp_batches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lp_daily_farm_logs` ADD CONSTRAINT `lp_daily_farm_logs_ovkProductId_fkey` FOREIGN KEY (`ovkProductId`) REFERENCES `Product`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_warehouse_sortings` ADD CONSTRAINT `lp_warehouse_sortings_dailyLogId_fkey` FOREIGN KEY (`dailyLogId`) REFERENCES `lp_daily_farm_logs`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lp_warehouse_sortings` ADD CONSTRAINT `lp_warehouse_sortings_batchId_fkey` FOREIGN KEY (`batchId`) REFERENCES `lp_batches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lp_warehouse_sortings` ADD CONSTRAINT `lp_warehouse_sortings_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_egg_inventory_balances` ADD CONSTRAINT `lp_egg_inventory_balances_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_egg_stock_movements` ADD CONSTRAINT `lp_egg_stock_movements_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_feed_balances` ADD CONSTRAINT `lp_feed_balances_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lp_feed_balances` ADD CONSTRAINT `lp_feed_balances_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_feed_movements` ADD CONSTRAINT `lp_feed_movements_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lp_feed_movements` ADD CONSTRAINT `lp_feed_movements_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_sales_orders` ADD CONSTRAINT `lp_sales_orders_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `Customer`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_delivery_notes` ADD CONSTRAINT `lp_delivery_notes_salesOrderId_fkey` FOREIGN KEY (`salesOrderId`) REFERENCES `lp_sales_orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lp_delivery_notes` ADD CONSTRAINT `lp_delivery_notes_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lp_delivery_notes` ADD CONSTRAINT `lp_delivery_notes_invoiceOutId_fkey` FOREIGN KEY (`invoiceOutId`) REFERENCES `InvoiceOut`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_batch_disposals` ADD CONSTRAINT `lp_batch_disposals_batchId_fkey` FOREIGN KEY (`batchId`) REFERENCES `lp_batches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lp_batch_disposals` ADD CONSTRAINT `lp_batch_disposals_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `Customer`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `lp_batch_disposals` ADD CONSTRAINT `lp_batch_disposals_invoiceOutId_fkey` FOREIGN KEY (`invoiceOutId`) REFERENCES `InvoiceOut`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_batch_depletion_events` ADD CONSTRAINT `lp_batch_depletion_events_batchId_fkey` FOREIGN KEY (`batchId`) REFERENCES `lp_batches`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lp_batch_depletion_events` ADD CONSTRAINT `lp_batch_depletion_events_customerId_fkey` FOREIGN KEY (`customerId`) REFERENCES `Customer`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `lp_batch_depletion_events` ADD CONSTRAINT `lp_batch_depletion_events_invoiceOutId_fkey` FOREIGN KEY (`invoiceOutId`) REFERENCES `InvoiceOut`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `lp_daily_feed_items` ADD CONSTRAINT `lp_daily_feed_items_dailyLogId_fkey` FOREIGN KEY (`dailyLogId`) REFERENCES `lp_daily_farm_logs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `lp_daily_feed_items` ADD CONSTRAINT `lp_daily_feed_items_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
