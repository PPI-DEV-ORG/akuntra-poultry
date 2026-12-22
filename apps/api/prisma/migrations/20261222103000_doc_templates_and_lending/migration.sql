-- 1. Perluasan Enum Existing (additive only)
ALTER TABLE `StockMovement`
  MODIFY `category` ENUM(
    'PENERIMAAN_SUPPLIER',
    'KELUAR_PROJECT',
    'KELUAR_SURAT_JALAN',
    'TRANSFER',
    'RETUR_PROJECT',
    'BARANG_TERPAKAI',
    'PENGGANTIAN',
    'PENYESUAIAN_OPNAME',
    'SALDO_AWAL',
    'PEMINJAMAN_KELUAR',
    'PENGEMBALIAN_PINJAM',
    'LAINNYA'
  ) NOT NULL;

ALTER TABLE `SerialUnit`
  MODIFY `status` ENUM(
    'DI_GUDANG',
    'RESERVED',
    'DIKIRIM',
    'TERPASANG',
    'RETUR',
    'DIGANTI',
    'RUSAK',
    'DIPINJAM',
    'HILANG'
  ) NOT NULL DEFAULT 'DI_GUDANG';

ALTER TABLE `SerialUnitHistory`
  MODIFY `status` ENUM(
    'DI_GUDANG',
    'RESERVED',
    'DIKIRIM',
    'TERPASANG',
    'RETUR',
    'DIGANTI',
    'RUSAK',
    'DIPINJAM',
    'HILANG'
  ) NOT NULL;

ALTER TABLE `Approval`
  MODIFY `kind` ENUM(
    'PENAWARAN',
    'PERMINTAAN_SURVEY',
    'PURCHASE_REQUEST',
    'SUPPLIER_PO',
    'INVOICE_IN',
    'PENERIMAAN',
    'SURAT_JALAN',
    'PENGELUARAN',
    'OPNAME',
    'PEMINJAMAN_BARANG'
  ) NOT NULL;

-- 2. Kolom templateSnapshot pada 5 dokumen utama (isolasi tampilan dokumen terbit)
ALTER TABLE `Quotation` ADD COLUMN `templateSnapshot` JSON NULL;
ALTER TABLE `ClientPO` ADD COLUMN `templateSnapshot` JSON NULL;
ALTER TABLE `InvoiceOut` ADD COLUMN `templateSnapshot` JSON NULL;
ALTER TABLE `SupplierPO` ADD COLUMN `templateSnapshot` JSON NULL;
ALTER TABLE `DeliveryNote` ADD COLUMN `templateSnapshot` JSON NULL;

-- 3. Tabel Pengaturan Template Dokumen Independen
CREATE TABLE `document_templates` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `documentType` ENUM('INVOICE', 'SURAT_JALAN', 'QUOTATION', 'SO', 'PO', 'LENDING') NOT NULL,
  `title` VARCHAR(191) NOT NULL,
  `subtitle` VARCHAR(255) NULL,
  `logoFileId` VARCHAR(191) NULL,
  `letterheadFileId` VARCHAR(191) NULL,
  `companyName` VARCHAR(191) NULL,
  `companyAddress` TEXT NULL,
  `companyPhone` VARCHAR(100) NULL,
  `companyEmail` VARCHAR(191) NULL,
  `companyWebsite` VARCHAR(191) NULL,
  `companyNpwp` VARCHAR(100) NULL,
  `defaultNote` TEXT NULL,
  `primaryColor` VARCHAR(16) NOT NULL DEFAULT '#1f2a6b',
  `numberFormat` VARCHAR(120) NOT NULL,
  `resetRule` ENUM('MONTHLY', 'YEARLY', 'NEVER') NOT NULL DEFAULT 'MONTHLY',
  `updatedById` INTEGER NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,

  UNIQUE INDEX `document_templates_documentType_key`(`documentType`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `document_templates`
  ADD CONSTRAINT `document_templates_updatedById_fkey`
  FOREIGN KEY (`updatedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- 4. Tabel Modul Manajemen Peminjaman Barang
CREATE TABLE `lending_transactions` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `loanNumber` VARCHAR(64) NOT NULL,
  `borrowerType` ENUM('INTERNAL', 'EXTERNAL') NOT NULL,
  `borrowerUserId` INTEGER NULL,
  `borrowerCustomerId` INTEGER NULL,
  `borrowerSupplierId` INTEGER NULL,
  `borrowerName` VARCHAR(191) NOT NULL,
  `borrowerOrg` VARCHAR(191) NULL,
  `picName` VARCHAR(191) NULL,
  `picContact` VARCHAR(120) NOT NULL,
  `picIdentity` VARCHAR(120) NULL,
  `warehouseId` INTEGER NOT NULL,
  `usageLocation` VARCHAR(255) NOT NULL,
  `purpose` TEXT NOT NULL,
  `loanDate` DATE NOT NULL,
  `dueDate` DATE NOT NULL,
  `originalDueDate` DATE NOT NULL,
  `status` ENUM('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ON_LOAN', 'OVERDUE', 'PARTIALLY_RETURNED', 'RETURNED', 'LOST_DAMAGED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
  `handoverNotes` TEXT NULL,
  `handoverAt` DATETIME(3) NULL,
  `handoverById` INTEGER NULL,
  `handoverPhotoIds` JSON NULL,
  `supportingDocIds` JSON NULL,
  `approvedById` INTEGER NULL,
  `approvedAt` DATETIME(3) NULL,
  `rejectionReason` TEXT NULL,
  `lastReminderAt` DATETIME(3) NULL,
  `templateSnapshot` JSON NULL,
  `createdById` INTEGER NOT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,

  UNIQUE INDEX `lending_transactions_loanNumber_key`(`loanNumber`),
  INDEX `lending_transactions_status_idx`(`status`),
  INDEX `lending_transactions_borrowerType_idx`(`borrowerType`),
  INDEX `lending_transactions_borrowerUserId_idx`(`borrowerUserId`),
  INDEX `lending_transactions_warehouseId_idx`(`warehouseId`),
  INDEX `lending_transactions_dueDate_idx`(`dueDate`),
  INDEX `lending_transactions_createdById_idx`(`createdById`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `lending_items` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `transactionId` INTEGER NOT NULL,
  `productId` INTEGER NOT NULL,
  `warehouseId` INTEGER NOT NULL,
  `serialUnitId` INTEGER NULL,
  `serialNumber` VARCHAR(191) NULL,
  `qtyBorrowed` INTEGER NOT NULL,
  `qtyReturned` INTEGER NOT NULL DEFAULT 0,
  `qtyLostDamaged` INTEGER NOT NULL DEFAULT 0,
  `conditionOut` ENUM('BAIK', 'RUSAK_RINGAN', 'RUSAK_BERAT', 'HILANG') NOT NULL DEFAULT 'BAIK',
  `conditionIn` ENUM('BAIK', 'RUSAK_RINGAN', 'RUSAK_BERAT', 'HILANG') NULL,
  `notes` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,

  INDEX `lending_items_transactionId_idx`(`transactionId`),
  INDEX `lending_items_productId_idx`(`productId`),
  INDEX `lending_items_warehouseId_idx`(`warehouseId`),
  INDEX `lending_items_serialUnitId_idx`(`serialUnitId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `lending_returns` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `transactionId` INTEGER NOT NULL,
  `returnNumber` VARCHAR(64) NOT NULL,
  `returnDate` DATE NOT NULL,
  `receivedById` INTEGER NOT NULL,
  `remarks` TEXT NULL,
  `attachmentFileIds` JSON NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `lending_returns_transactionId_idx`(`transactionId`),
  INDEX `lending_returns_returnDate_idx`(`returnDate`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `lending_return_items` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `returnId` INTEGER NOT NULL,
  `lendingItemId` INTEGER NOT NULL,
  `qtyReturned` INTEGER NOT NULL,
  `conditionStatus` ENUM('BAIK', 'RUSAK_RINGAN', 'RUSAK_BERAT', 'HILANG') NOT NULL,
  `damageNotes` TEXT NULL,
  `photoFileIds` JSON NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `lending_return_items_returnId_idx`(`returnId`),
  INDEX `lending_return_items_lendingItemId_idx`(`lendingItemId`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `lending_extensions` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `transactionId` INTEGER NOT NULL,
  `previousDueDate` DATE NOT NULL,
  `requestedDueDate` DATE NOT NULL,
  `reason` TEXT NOT NULL,
  `status` ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING',
  `requestedById` INTEGER NOT NULL,
  `approvedById` INTEGER NULL,
  `approvedAt` DATETIME(3) NULL,
  `decisionNote` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `lending_extensions_transactionId_idx`(`transactionId`),
  INDEX `lending_extensions_status_idx`(`status`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `lending_audit_logs` (
  `id` INTEGER NOT NULL AUTO_INCREMENT,
  `transactionId` INTEGER NOT NULL,
  `action` VARCHAR(80) NOT NULL,
  `performedById` INTEGER NULL,
  `oldValue` JSON NULL,
  `newValue` JSON NULL,
  `note` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

  INDEX `lending_audit_logs_transactionId_idx`(`transactionId`),
  INDEX `lending_audit_logs_createdAt_idx`(`createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- 5. Relasi StockReservation ke LendingTransaction
ALTER TABLE `StockReservation` ADD COLUMN `lendingTransactionId` INTEGER NULL;
CREATE INDEX `StockReservation_lendingTransactionId_idx` ON `StockReservation`(`lendingTransactionId`);

-- Foreign Keys Lending
ALTER TABLE `lending_transactions`
  ADD CONSTRAINT `lending_transactions_borrowerUserId_fkey` FOREIGN KEY (`borrowerUserId`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_transactions_borrowerCustomerId_fkey` FOREIGN KEY (`borrowerCustomerId`) REFERENCES `Customer`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_transactions_borrowerSupplierId_fkey` FOREIGN KEY (`borrowerSupplierId`) REFERENCES `Supplier`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_transactions_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_transactions_handoverById_fkey` FOREIGN KEY (`handoverById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_transactions_approvedById_fkey` FOREIGN KEY (`approvedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_transactions_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `lending_items`
  ADD CONSTRAINT `lending_items_transactionId_fkey` FOREIGN KEY (`transactionId`) REFERENCES `lending_transactions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_items_productId_fkey` FOREIGN KEY (`productId`) REFERENCES `Product`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_items_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_items_serialUnitId_fkey` FOREIGN KEY (`serialUnitId`) REFERENCES `SerialUnit`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `lending_returns`
  ADD CONSTRAINT `lending_returns_transactionId_fkey` FOREIGN KEY (`transactionId`) REFERENCES `lending_transactions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_returns_receivedById_fkey` FOREIGN KEY (`receivedById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `lending_return_items`
  ADD CONSTRAINT `lending_return_items_returnId_fkey` FOREIGN KEY (`returnId`) REFERENCES `lending_returns`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_return_items_lendingItemId_fkey` FOREIGN KEY (`lendingItemId`) REFERENCES `lending_items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `lending_extensions`
  ADD CONSTRAINT `lending_extensions_transactionId_fkey` FOREIGN KEY (`transactionId`) REFERENCES `lending_transactions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_extensions_requestedById_fkey` FOREIGN KEY (`requestedById`) REFERENCES `User`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_extensions_approvedById_fkey` FOREIGN KEY (`approvedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `lending_audit_logs`
  ADD CONSTRAINT `lending_audit_logs_transactionId_fkey` FOREIGN KEY (`transactionId`) REFERENCES `lending_transactions`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT `lending_audit_logs_performedById_fkey` FOREIGN KEY (`performedById`) REFERENCES `User`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `StockReservation`
  ADD CONSTRAINT `StockReservation_lendingTransactionId_fkey` FOREIGN KEY (`lendingTransactionId`) REFERENCES `lending_transactions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
