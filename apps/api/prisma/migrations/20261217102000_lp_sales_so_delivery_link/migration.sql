-- Hubungkan Penjualan Telur (LpSalesOrder & LpDeliveryNote) ke SO (ClientPO) & Surat Jalan (DeliveryNote) umum
ALTER TABLE `lp_sales_orders`
  ADD COLUMN `clientPoId` INTEGER NULL AFTER `status`,
  ADD INDEX `lp_sales_orders_clientPoId_idx`(`clientPoId`),
  ADD CONSTRAINT `lp_sales_orders_clientPoId_fkey`
    FOREIGN KEY (`clientPoId`) REFERENCES `ClientPO`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `lp_delivery_notes`
  ADD COLUMN `deliveryNoteId` INTEGER NULL AFTER `invoiceOutId`,
  ADD INDEX `lp_delivery_notes_deliveryNoteId_idx`(`deliveryNoteId`),
  ADD CONSTRAINT `lp_delivery_notes_deliveryNoteId_fkey`
    FOREIGN KEY (`deliveryNoteId`) REFERENCES `DeliveryNote`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
