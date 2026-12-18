-- Tambah kolom biaya admin pada Pengeluaran & Petty Cash + mapping COA Biaya Adm Bank (7200.01)
ALTER TABLE `Expense`
  ADD COLUMN `adminFee` DECIMAL(18, 2) NULL;

ALTER TABLE `CashAdvance`
  ADD COLUMN `disburseAdminFee` DECIMAL(18, 2) NULL,
  ADD COLUMN `reimburseAdminFee` DECIMAL(18, 2) NULL;

-- Pastikan akun 7200 & 7200.01 tersedia sebelum membuat AccountMapping
INSERT IGNORE INTO `CoaAccount` (`code`, `name`, `category`, `normalBalance`, `parentCode`, `isPostable`, `isCash`, `isSystem`, `status`, `createdAt`, `updatedAt`)
VALUES
  ('7200', 'Beban Lain-lain', 'Beban Diluar Usaha', 'DEBIT', NULL, 1, 0, 0, 'AKTIF', NOW(3), NOW(3)),
  ('7200.01', 'Biaya Adm Bank', 'Beban Diluar Usaha', 'DEBIT', '7200', 1, 0, 1, 'AKTIF', NOW(3), NOW(3));

INSERT IGNORE INTO `AccountMapping` (`key`, `accountCode`, `updatedAt`)
VALUES ('BANK_ADMIN_FEE', '7200.01', NOW(3));
