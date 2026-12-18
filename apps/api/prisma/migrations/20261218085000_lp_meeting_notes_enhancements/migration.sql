-- AlterTable: Customer (creditLimit & paymentTermDays)
ALTER TABLE `Customer`
  ADD COLUMN `creditLimit` DECIMAL(18, 2) NULL,
  ADD COLUMN `paymentTermDays` INTEGER NOT NULL DEFAULT 7;

-- AlterTable: Product (ovkCategory, subUnit, subUnitsPerUnit)
ALTER TABLE `Product`
  ADD COLUMN `ovkCategory` VARCHAR(24) NULL,
  ADD COLUMN `subUnit` VARCHAR(24) NULL,
  ADD COLUMN `subUnitsPerUnit` DECIMAL(14, 4) NULL;

-- CreateTable: lp_strains
CREATE TABLE `lp_strains` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(64) NOT NULL,
  `name` VARCHAR(191) NOT NULL,
  `standardHdpPct` DECIMAL(6, 2) NULL,
  `standardFeedGrPerBird` DECIMAL(8, 2) NULL,
  `notes` TEXT NULL,
  `status` ENUM('AKTIF', 'NONAKTIF') NOT NULL DEFAULT 'AKTIF',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,

  UNIQUE INDEX `lp_strains_code_key`(`code`),
  INDEX `lp_strains_status_idx`(`status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable: lp_batches (strainId, capitalizedGrowerCost, default weekAdaptEnd=23 / weekPeakStart=24)
ALTER TABLE `lp_batches`
  ADD COLUMN `strainId` INTEGER NULL,
  ADD COLUMN `capitalizedGrowerCost` DECIMAL(18, 2) NOT NULL DEFAULT 0,
  MODIFY COLUMN `weekAdaptEnd` INTEGER NOT NULL DEFAULT 23,
  MODIFY COLUMN `weekPeakStart` INTEGER NOT NULL DEFAULT 24;

CREATE INDEX `lp_batches_strainId_idx` ON `lp_batches`(`strainId`);
ALTER TABLE `lp_batches`
  ADD CONSTRAINT `lp_batches_strainId_fkey`
  FOREIGN KEY (`strainId`) REFERENCES `lp_strains`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable: lp_warehouse_sortings
ALTER TABLE `lp_warehouse_sortings`
  ADD COLUMN `crackedEggsCount` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `crackedWeightKg` DECIMAL(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN `manualAvgGramPerEgg` DECIMAL(10, 2) NULL;

-- AlterEnum: LpEggGrade (GRADE_A, GRADE_B, CRACKED)
ALTER TABLE `lp_egg_inventory_balances`
  MODIFY COLUMN `gradeType` ENUM('GRADE_A', 'GRADE_B', 'CRACKED') NOT NULL;
ALTER TABLE `lp_egg_stock_movements`
  MODIFY COLUMN `gradeType` ENUM('GRADE_A', 'GRADE_B', 'CRACKED') NOT NULL;
ALTER TABLE `lp_delivery_notes`
  MODIFY COLUMN `gradeType` ENUM('GRADE_A', 'GRADE_B', 'CRACKED') NOT NULL;

-- AlterTable: lp_sales_orders
ALTER TABLE `lp_sales_orders`
  ADD COLUMN `contractedCrackedQty` DECIMAL(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN `deliveredCrackedQty` DECIMAL(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN `crackedUnitMode` VARCHAR(16) NOT NULL DEFAULT 'BUTIR',
  ADD COLUMN `priceCrackedPerUnit` DECIMAL(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `ppnRate` DECIMAL(5, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `ppnAmount` DECIMAL(18, 2) NOT NULL DEFAULT 0;

-- AlterTable: lp_delivery_notes
ALTER TABLE `lp_delivery_notes`
  ADD COLUMN `qtyButir` INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN `ppnRate` DECIMAL(5, 2) NOT NULL DEFAULT 0,
  ADD COLUMN `ppnAmount` DECIMAL(18, 2) NOT NULL DEFAULT 0;

-- CreateTable: lp_batch_amortization_logs
CREATE TABLE `lp_batch_amortization_logs` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `batchId` INTEGER NOT NULL,
  `amortDate` DATE NOT NULL,
  `amount` DECIMAL(18, 2) NOT NULL,
  `source` VARCHAR(24) NOT NULL DEFAULT 'SORTING',
  `journalEntryId` INTEGER NULL,
  `createdById` INTEGER NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  UNIQUE INDEX `lp_batch_amortization_logs_batchId_amortDate_key`(`batchId`, `amortDate`),
  INDEX `lp_batch_amortization_logs_amortDate_idx`(`amortDate`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `lp_batch_amortization_logs`
  ADD CONSTRAINT `lp_batch_amortization_logs_batchId_fkey`
  FOREIGN KEY (`batchId`) REFERENCES `lp_batches`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateTable: lp_ovk_balances
CREATE TABLE `lp_ovk_balances` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `warehouseId` INTEGER NOT NULL,
  `productId` INTEGER NOT NULL,
  `qtySubUnit` DECIMAL(18, 4) NOT NULL DEFAULT 0,
  `movingAvgPerSub` DECIMAL(18, 4) NOT NULL DEFAULT 0,
  `totalValue` DECIMAL(18, 2) NOT NULL DEFAULT 0,
  `updatedAt` DATETIME(3) NOT NULL,

  UNIQUE INDEX `lp_ovk_balances_warehouseId_productId_key`(`warehouseId`, `productId`),
  INDEX `lp_ovk_balances_productId_idx`(`productId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `lp_ovk_balances`
  ADD CONSTRAINT `lp_ovk_balances_warehouseId_fkey`
  FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `lp_ovk_balances`
  ADD CONSTRAINT `lp_ovk_balances_productId_fkey`
  FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateTable: lp_daily_ovk_items
CREATE TABLE `lp_daily_ovk_items` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `dailyLogId` INTEGER NOT NULL,
  `productId` INTEGER NULL,
  `customItemName` VARCHAR(191) NULL,
  `ovkCategory` VARCHAR(24) NOT NULL DEFAULT 'VITAMIN',
  `qtySubUnit` DECIMAL(18, 4) NOT NULL DEFAULT 0,
  `subUnit` VARCHAR(24) NOT NULL DEFAULT 'gram',
  `unitCost` DECIMAL(18, 4) NOT NULL DEFAULT 0,
  `totalCost` DECIMAL(18, 2) NOT NULL DEFAULT 0,
  `isNonMaster` BOOLEAN NOT NULL DEFAULT false,
  `notes` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `lp_daily_ovk_items_dailyLogId_idx`(`dailyLogId`),
  INDEX `lp_daily_ovk_items_productId_idx`(`productId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `lp_daily_ovk_items`
  ADD CONSTRAINT `lp_daily_ovk_items_dailyLogId_fkey`
  FOREIGN KEY (`dailyLogId`) REFERENCES `lp_daily_farm_logs`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `lp_daily_ovk_items`
  ADD CONSTRAINT `lp_daily_ovk_items_productId_fkey`
  FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
