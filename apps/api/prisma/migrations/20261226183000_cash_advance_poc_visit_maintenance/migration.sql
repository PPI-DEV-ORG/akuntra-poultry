-- Extend CashAdvancePurpose enum with POC, KUNJUNGAN, MAINTENANCE
ALTER TABLE `CashAdvance`
  MODIFY `purpose` ENUM(
    'SURVEY',
    'PENGIRIMAN',
    'PROJECT',
    'POC',
    'KUNJUNGAN',
    'MAINTENANCE',
    'LAINNYA',
    'ISI_SALDO',
    'TARIK_SALDO'
  ) NOT NULL DEFAULT 'LAINNYA';

-- Add optional links to PocReport, VisitReport, MaintenanceReport
ALTER TABLE `CashAdvance`
  ADD COLUMN `pocReportId` INTEGER NULL,
  ADD COLUMN `visitReportId` INTEGER NULL,
  ADD COLUMN `maintenanceReportId` INTEGER NULL;

-- CreateIndex
CREATE INDEX `CashAdvance_pocReportId_idx` ON `CashAdvance`(`pocReportId`);
CREATE INDEX `CashAdvance_visitReportId_idx` ON `CashAdvance`(`visitReportId`);
CREATE INDEX `CashAdvance_maintenanceReportId_idx` ON `CashAdvance`(`maintenanceReportId`);

-- AddForeignKey
ALTER TABLE `CashAdvance` ADD CONSTRAINT `CashAdvance_pocReportId_fkey` FOREIGN KEY (`pocReportId`) REFERENCES `PocReport`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `CashAdvance` ADD CONSTRAINT `CashAdvance_visitReportId_fkey` FOREIGN KEY (`visitReportId`) REFERENCES `VisitReport`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `CashAdvance` ADD CONSTRAINT `CashAdvance_maintenanceReportId_fkey` FOREIGN KEY (`maintenanceReportId`) REFERENCES `MaintenanceReport`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
