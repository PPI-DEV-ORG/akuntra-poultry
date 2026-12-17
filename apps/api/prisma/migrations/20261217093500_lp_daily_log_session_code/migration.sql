-- Pisahkan laporan harian kandang per sesi (S1 = Pagi, S2 = Sore, FULL = data lama/gabungan)
ALTER TABLE `lp_daily_farm_logs`
  ADD COLUMN `sessionCode` VARCHAR(16) NOT NULL DEFAULT 'FULL' AFTER `logDate`;

-- Buat unique index baru terlebih dahulu agar FK batchId tetap memiliki index pendukung di MySQL
CREATE UNIQUE INDEX `lp_daily_farm_logs_batchId_logDate_sessionCode_key`
  ON `lp_daily_farm_logs`(`batchId`, `logDate`, `sessionCode`);

DROP INDEX `lp_daily_farm_logs_batchId_logDate_key` ON `lp_daily_farm_logs`;
