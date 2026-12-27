-- AlterTable: tambah kolom doFileId terpisah pada ClientPO agar upload File DO tidak menimpa File PO (fileId)
ALTER TABLE `ClientPO` ADD COLUMN `doFileId` INTEGER NULL;

-- CreateIndex
CREATE INDEX `ClientPO_doFileId_idx` ON `ClientPO`(`doFileId`);

-- AddForeignKey
ALTER TABLE `ClientPO` ADD CONSTRAINT `ClientPO_doFileId_fkey` FOREIGN KEY (`doFileId`) REFERENCES `File`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
