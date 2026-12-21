-- AlterTable
ALTER TABLE `DeliveryNoteItem` ADD COLUMN `warehouseId` INTEGER NULL;

-- CreateIndex
CREATE INDEX `DeliveryNoteItem_warehouseId_idx` ON `DeliveryNoteItem`(`warehouseId`);

-- AddForeignKey
ALTER TABLE `DeliveryNoteItem` ADD CONSTRAINT `DeliveryNoteItem_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `Warehouse`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
