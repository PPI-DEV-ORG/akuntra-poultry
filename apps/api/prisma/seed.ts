import dotenv from "dotenv";
dotenv.config({ path: new URL("../.env", import.meta.url) });
dotenv.config();
import { PrismaClient } from "../src/generated/prisma/client.js";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import bcrypt from "bcryptjs";
import { ROLE_MATRIX_VERSION, STANDARD_ROLES } from "../src/rbac/role-matrix.js";

function adapter(url: string | undefined) {
  if (!url) throw new Error("DATABASE_URL tidak di-set");
  const u = new URL(url);
  if (!u.searchParams.has("allowPublicKeyRetrieval")) {
    u.searchParams.set("allowPublicKeyRetrieval", "true");
  }
  return new PrismaMariaDb(u.toString());
}

async function main() {
  const prisma = new PrismaClient({ adapter: adapter(process.env["DATABASE_URL"]) });

  // Pastikan kolom dan tabel baru ada sebelum query Prisma dilakukan (Railway / fresh db safety)
  const schemaPatches = [
    "ALTER TABLE `User` MODIFY COLUMN `role` ENUM('SUPER_ADMIN','ADMIN','BOS','SALES','PM','TEKNISI','PROCUREMENT','FINANCE','GUDANG','SE','HR') NOT NULL",
    "ALTER TABLE `Notification` MODIFY COLUMN `targetRole` ENUM('SUPER_ADMIN','ADMIN','BOS','SALES','PM','TEKNISI','PROCUREMENT','FINANCE','GUDANG','SE','HR') NULL",
    "ALTER TABLE `ApprovalStep` MODIFY COLUMN `approverRole` ENUM('SUPER_ADMIN','ADMIN','BOS','SALES','PM','TEKNISI','PROCUREMENT','FINANCE','GUDANG','SE','HR') NOT NULL",
    "ALTER TABLE `StockReservation` MODIFY COLUMN `projectId` INT NULL",
    "ALTER TABLE `StockReservation` ADD COLUMN `quotationId` INT NULL",
    "ALTER TABLE `StockReservation` ADD COLUMN `invoiceId` INT NULL",
    "ALTER TABLE `StockReservation` ADD COLUMN `purchaseRequestId` INT NULL",
    "ALTER TABLE `ProjectRequirement` ADD COLUMN `serials` TEXT NULL",
    "ALTER TABLE `PurchaseRequestItem` ADD COLUMN `serials` TEXT NULL",
    "ALTER TABLE `PurchaseRequest` ADD COLUMN `doFileId` INT NULL",
    "ALTER TABLE `Project` ADD COLUMN `boqFileId` INT NULL",
    "ALTER TABLE `Supplier` ADD COLUMN `taxStatus` VARCHAR(32) NOT NULL DEFAULT 'NON_PKP'",
    "CREATE TABLE IF NOT EXISTS `SupplierItemTag` (`id` INT NOT NULL AUTO_INCREMENT, `supplierId` INT NOT NULL, `itemName` VARCHAR(191) NOT NULL, `price` DECIMAL(18,2) NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`), INDEX `SupplierItemTag_supplierId_idx` (`supplierId`), INDEX `SupplierItemTag_itemName_idx` (`itemName`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `Attendance` (`id` INT NOT NULL AUTO_INCREMENT, `userId` INT NOT NULL, `date` DATE NOT NULL, `checkIn` DATETIME(3) NULL, `checkOut` DATETIME(3) NULL, `status` VARCHAR(191) NOT NULL DEFAULT 'HADIR', `overtimeHours` DECIMAL(6,2) NOT NULL DEFAULT 0, `notes` VARCHAR(191) NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`), UNIQUE INDEX `Attendance_userId_date_key` (`userId`, `date`), INDEX `Attendance_date_idx` (`date`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `SalaryConfig` (`userId` INT NOT NULL, `basicSalary` DECIMAL(18,2) NOT NULL DEFAULT 0, `allowance` DECIMAL(18,2) NOT NULL DEFAULT 0, `ptkp` VARCHAR(191) NOT NULL DEFAULT 'TK/0', `hasNpwp` BOOLEAN NOT NULL DEFAULT true, `pph21Rate` DECIMAL(6,3) NULL, `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`userId`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `PayrollSlip` (`id` INT NOT NULL AUTO_INCREMENT, `period` VARCHAR(191) NOT NULL, `userId` INT NOT NULL, `basicSalary` DECIMAL(18,2) NOT NULL DEFAULT 0, `allowance` DECIMAL(18,2) NOT NULL DEFAULT 0, `overtimePay` DECIMAL(18,2) NOT NULL DEFAULT 0, `absentDeduct` DECIMAL(18,2) NOT NULL DEFAULT 0, `grossSalary` DECIMAL(18,2) NOT NULL DEFAULT 0, `bpjs` DECIMAL(18,2) NOT NULL DEFAULT 0, `pph21` DECIMAL(18,2) NOT NULL DEFAULT 0, `netSalary` DECIMAL(18,2) NOT NULL DEFAULT 0, `workDays` INT NOT NULL DEFAULT 0, `presentDays` INT NOT NULL DEFAULT 0, `absentDays` INT NOT NULL DEFAULT 0, `lateCount` INT NOT NULL DEFAULT 0, `status` VARCHAR(191) NOT NULL DEFAULT 'DRAFT', `paidAt` DATETIME(3) NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`), UNIQUE INDEX `PayrollSlip_period_userId_key` (`period`, `userId`), INDEX `PayrollSlip_period_idx` (`period`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `VisitActivityType` (`id` INT NOT NULL AUTO_INCREMENT, `name` VARCHAR(191) NOT NULL, `status` VARCHAR(32) NOT NULL DEFAULT 'AKTIF', PRIMARY KEY (`id`), UNIQUE INDEX `VisitActivityType_name_key` (`name`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `VisitReport` (`id` INT NOT NULL AUTO_INCREMENT, `number` VARCHAR(191) NOT NULL, `title` VARCHAR(191) NOT NULL, `activityTypeId` INT NULL, `activityTypeName` VARCHAR(191) NULL, `status` VARCHAR(191) NOT NULL DEFAULT 'Planned', `date` DATE NOT NULL, `endDate` DATE NULL, `location` VARCHAR(191) NULL, `clientName` VARCHAR(191) NULL, `clientContact` VARCHAR(191) NULL, `customerId` INT NULL, `leadId` INT NULL, `projectId` INT NULL, `purpose` TEXT NULL, `description` TEXT NULL, `summary` TEXT NULL, `clientNeeds` TEXT NULL, `productsIntroduced` TEXT NULL, `clientFeedback` TEXT NULL, `agreements` TEXT NULL, `potentialOpportunities` TEXT NULL, `obstacles` TEXT NULL, `conclusion` TEXT NULL, `companyHeader` VARCHAR(191) NULL, `logoFileId` INT NULL, `documentFileId` INT NULL, `ownerId` INT NOT NULL, `createdById` INT NOT NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`), UNIQUE INDEX `VisitReport_number_key` (`number`), INDEX `VisitReport_status_idx` (`status`), INDEX `VisitReport_date_idx` (`date`), INDEX `VisitReport_ownerId_idx` (`ownerId`), INDEX `VisitReport_projectId_idx` (`projectId`), INDEX `VisitReport_customerId_idx` (`customerId`), INDEX `VisitReport_leadId_idx` (`leadId`), INDEX `VisitReport_activityTypeId_idx` (`activityTypeId`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `VisitMember` (`id` INT NOT NULL AUTO_INCREMENT, `visitReportId` INT NOT NULL, `userId` INT NOT NULL, PRIMARY KEY (`id`), UNIQUE INDEX `VisitMember_visitReportId_userId_key` (`visitReportId`, `userId`), INDEX `VisitMember_visitReportId_idx` (`visitReportId`), INDEX `VisitMember_userId_idx` (`userId`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `VisitActionItem` (`id` INT NOT NULL AUTO_INCREMENT, `visitReportId` INT NOT NULL, `task` TEXT NOT NULL, `assigneeId` INT NULL, `dueDate` DATE NULL, `status` VARCHAR(191) NOT NULL DEFAULT 'Open', `notes` TEXT NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`), INDEX `VisitActionItem_visitReportId_idx` (`visitReportId`), INDEX `VisitActionItem_assigneeId_idx` (`assigneeId`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `PocReport` (`id` INT NOT NULL AUTO_INCREMENT, `number` VARCHAR(191) NOT NULL, `title` VARCHAR(191) NOT NULL, `description` TEXT NULL, `date` DATE NOT NULL, `endDate` DATE NULL, `location` VARCHAR(191) NULL, `type` VARCHAR(191) NOT NULL DEFAULT 'DEMO_CLIENT', `status` VARCHAR(191) NOT NULL DEFAULT 'Draft', `resultStatus` VARCHAR(191) NULL, `clientName` VARCHAR(191) NULL, `customerId` INT NULL, `projectId` INT NULL, `leadId` INT NULL, `targetCriteria` TEXT NULL, `productsTested` TEXT NULL, `budget` DECIMAL(18,2) NOT NULL DEFAULT 0, `actualCost` DECIMAL(18,2) NOT NULL DEFAULT 0, `actualExecutionDate` DATE NULL, `actualAttendees` TEXT NULL, `activitiesDone` TEXT NULL, `testResults` TEXT NULL, `issuesFound` TEXT NULL, `followUpNeeded` TEXT NULL, `conclusion` TEXT NULL, `recommendations` TEXT NULL, `companyHeader` VARCHAR(191) NULL, `logoFileId` INT NULL, `documentFileId` INT NULL, `ownerId` INT NOT NULL, `createdById` INT NOT NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`), UNIQUE INDEX `PocReport_number_key` (`number`), INDEX `PocReport_status_idx` (`status`), INDEX `PocReport_date_idx` (`date`), INDEX `PocReport_ownerId_idx` (`ownerId`), INDEX `PocReport_projectId_idx` (`projectId`), INDEX `PocReport_customerId_idx` (`customerId`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `PocMember` (`id` INT NOT NULL AUTO_INCREMENT, `pocReportId` INT NOT NULL, `userId` INT NOT NULL, PRIMARY KEY (`id`), UNIQUE INDEX `PocMember_pocReportId_userId_key` (`pocReportId`, `userId`), INDEX `PocMember_pocReportId_idx` (`pocReportId`), INDEX `PocMember_userId_idx` (`userId`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "CREATE TABLE IF NOT EXISTS `PocChecklist` (`id` INT NOT NULL AUTO_INCREMENT, `pocReportId` INT NOT NULL, `title` VARCHAR(191) NOT NULL, `isDone` BOOLEAN NOT NULL DEFAULT false, `dueDate` DATE NULL, `assigneeId` INT NULL, `notes` VARCHAR(191) NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`), INDEX `PocChecklist_pocReportId_idx` (`pocReportId`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "ALTER TABLE `Expense` ADD COLUMN `pocReportId` INT NULL",
    "ALTER TABLE `Expense` ADD COLUMN `visitReportId` INT NULL",
    "ALTER TABLE `Expense` ADD COLUMN `fundingSource` VARCHAR(191) NOT NULL DEFAULT 'PERUSAHAAN'",
    "ALTER TABLE `Expense` ADD COLUMN `reimbursementStatus` VARCHAR(191) NULL",
    "ALTER TABLE `Expense` ADD COLUMN `paymentMethod` VARCHAR(191) NULL",
    "ALTER TABLE `Expense` ADD COLUMN `approvedAmount` DECIMAL(18,2) NULL",
    "ALTER TABLE `Expense` ADD COLUMN `paidAmount` DECIMAL(18,2) NULL",
    "ALTER TABLE `Expense` ADD COLUMN `paidById` INT NULL",
    "ALTER TABLE `Expense` ADD COLUMN `receiptFileIds` TEXT NULL",
    "CREATE TABLE IF NOT EXISTS `CalendarEvent` (`id` INT NOT NULL AUTO_INCREMENT, `number` VARCHAR(191) NOT NULL, `title` VARCHAR(191) NOT NULL, `description` TEXT NULL, `category` VARCHAR(191) NOT NULL DEFAULT 'MEETING', `status` VARCHAR(191) NOT NULL DEFAULT 'NOT_STARTED', `priority` VARCHAR(191) NOT NULL DEFAULT 'MEDIUM', `startDate` DATETIME(3) NOT NULL, `endDate` DATETIME(3) NULL, `isAllDay` BOOLEAN NOT NULL DEFAULT false, `recurrence` VARCHAR(191) NOT NULL DEFAULT 'NONE', `recurrenceUntil` DATETIME(3) NULL, `reminderMinutes` INT NULL, `lastRemindedAt` DATETIME(3) NULL, `completionNote` TEXT NULL, `creatorId` INT NOT NULL, `assigneeId` INT NULL, `customerId` INT NULL, `projectId` INT NULL, `leadId` INT NULL, `invoiceId` INT NULL, `supplierId` INT NULL, `excludedDates` TEXT NULL, `overdueNotifiedAt` DATETIME(3) NULL, `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`), UNIQUE INDEX `CalendarEvent_number_key` (`number`), INDEX `CalendarEvent_startDate_idx` (`startDate`), INDEX `CalendarEvent_assigneeId_idx` (`assigneeId`), INDEX `CalendarEvent_creatorId_idx` (`creatorId`), INDEX `CalendarEvent_category_idx` (`category`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "ALTER TABLE `CalendarEvent` ADD COLUMN `invoiceId` INT NULL",
    "ALTER TABLE `CalendarEvent` ADD COLUMN `supplierId` INT NULL",
    "ALTER TABLE `CalendarEvent` ADD COLUMN `excludedDates` TEXT NULL",
    "ALTER TABLE `CalendarEvent` ADD COLUMN `overdueNotifiedAt` DATETIME(3) NULL",
    "CREATE TABLE IF NOT EXISTS `CalendarAttendee` (`id` INT NOT NULL AUTO_INCREMENT, `eventId` INT NOT NULL, `userId` INT NOT NULL, PRIMARY KEY (`id`), UNIQUE INDEX `CalendarAttendee_eventId_userId_key` (`eventId`, `userId`), INDEX `CalendarAttendee_userId_idx` (`userId`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "ALTER TABLE `FollowUp` ADD COLUMN `pocReportId` INT NULL",
    "ALTER TABLE `FollowUp` ADD COLUMN `visitReportId` INT NULL",
    "CREATE TABLE IF NOT EXISTS `CoaAccount` (`id` INT NOT NULL AUTO_INCREMENT, `code` VARCHAR(64) NOT NULL, `name` VARCHAR(191) NOT NULL, `category` VARCHAR(191) NOT NULL, `normalBalance` VARCHAR(32) NOT NULL DEFAULT 'DEBIT', `type` VARCHAR(64) NULL, `parentCode` VARCHAR(64) NULL, `status` VARCHAR(32) NOT NULL DEFAULT 'AKTIF', `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), `updatedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY (`id`), UNIQUE INDEX `CoaAccount_code_key` (`code`), INDEX `CoaAccount_parentCode_idx` (`parentCode`), INDEX `CoaAccount_category_idx` (`category`)) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci",
    "ALTER TABLE `PurchaseRequest` ADD COLUMN `dueDate` DATE NULL",
    "ALTER TABLE `ProjectRequirement` MODIFY COLUMN `serials` LONGTEXT NULL",
    "ALTER TABLE `PurchaseRequestItem` MODIFY COLUMN `serials` LONGTEXT NULL",
    "ALTER TABLE `Receiving` MODIFY COLUMN `conditionNote` TEXT NULL",
    "ALTER TABLE `ReceivingItem` MODIFY COLUMN `serials` LONGTEXT NULL",
    "ALTER TABLE `ReceivingItem` MODIFY COLUMN `note` TEXT NULL",
    "ALTER TABLE `DeliveryNote` MODIFY COLUMN `reportText` LONGTEXT NULL",
    "ALTER TABLE `DeliveryNoteItem` MODIFY COLUMN `serials` LONGTEXT NULL",
  ];
  for (const sql of schemaPatches) {
    await prisma.$executeRawUnsafe(sql).catch(() => {});
  }

  // ─── Migrasi Pemisahan Data: Pindahkan PO dari ClientPO ke SupplierPO ───
  // Memastikan ClientPO murni berisi Sales Order (SO) dan SupplierPO menjadi tabel PO tunggal
  const dataMigrationSqls = [
    `INSERT INTO \`SupplierPO\` (\`number\`, \`supplierId\`, \`total\`, \`date\`, \`paymentTerms\`, \`status\`, \`shipmentStatus\`, \`fileId\`, \`createdById\`, \`createdAt\`, \`updatedAt\`)
     SELECT 
       c.number,
       COALESCE(c.supplierId, (SELECT id FROM \`Supplier\` WHERE status = 'AKTIF' ORDER BY id ASC LIMIT 1), (SELECT id FROM \`Supplier\` ORDER BY id ASC LIMIT 1)),
       c.amount,
       c.date,
       'Tempo / Utang',
       'DI_SUPPLIER',
       'DI_SUPPLIER',
       c.fileId,
       (SELECT id FROM \`User\` WHERE role IN ('ADMIN', 'BOS', 'PROCUREMENT', 'FINANCE') ORDER BY id ASC LIMIT 1),
       c.createdAt,
       c.updatedAt
     FROM \`ClientPO\` c
     WHERE (c.number LIKE 'PO/%' OR c.number LIKE 'POD/%' OR c.number LIKE 'PO-%')
       AND c.number NOT IN (SELECT number FROM \`SupplierPO\`)`,
    `UPDATE \`InvoiceOut\` 
     SET \`clientPoId\` = NULL 
     WHERE \`clientPoId\` IN (
       SELECT id FROM (SELECT id FROM \`ClientPO\` WHERE number LIKE 'PO/%' OR number LIKE 'POD/%' OR number LIKE 'PO-%') as tmp
     )`,
    `DELETE FROM \`ClientPO\` WHERE number LIKE 'PO/%' OR number LIKE 'POD/%' OR number LIKE 'PO-%'`,
  ];
  for (const sql of dataMigrationSqls) {
    await prisma.$executeRawUnsafe(sql).catch(() => {});
  }

  const passwordHash = await bcrypt.hash("akuntra123", 10);

  const bos = await prisma.user.upsert({
    where: { email: "hendra@akuntra.co.id" },
    update: { passwordHash },
    create: {
      email: "hendra@akuntra.co.id",
      passwordHash,
      name: "Hendra",
      position: "Owner",
      role: "BOS",
      status: "AKTIF",
    },
  });

  const admin = await prisma.user.upsert({
    where: { email: "admin@akuntra.co.id" },
    update: { passwordHash },
    create: {
      email: "admin@akuntra.co.id",
      passwordHash,
      name: "Admin",
      position: "Administrator",
      role: "ADMIN",
      status: "AKTIF",
    },
  });

  const superAdmin = await prisma.user.upsert({
    where: { email: "superadmin@akuntra.co.id" },
    update: { passwordHash },
    create: {
      email: "superadmin@akuntra.co.id",
      passwordHash,
      name: "Super Admin",
      position: "Super Administrator",
      role: "SUPER_ADMIN",
      status: "AKTIF",
    },
  });

  console.log(`Seed OK: ${superAdmin.email} (SUPER_ADMIN, id=${superAdmin.id}), ${bos.email} (BOS, id=${bos.id}), ${admin.email} (ADMIN, id=${admin.id})`);

  // ─── Sumber Lead (LeadSource) sesuai PRD ───
  const leadSources = [
    "Social Media",
    "Website",
    "Cold Call",
    "Referral",
    "Event",
    "Distributor",
    "Other",
  ];
  for (const name of leadSources) {
    await prisma.leadSource.upsert({
      where: { name },
      update: {},
      create: { name, status: "AKTIF" },
    });
  }
  console.log(`Seed OK: ${leadSources.length} Sumber Lead`);

  // ─── Alasan Gagal / Lost (LostReason) sesuai PRD ───
  const lostReasons = [
    "Belum ada follow-up",
    "Client tidak ada kabar",
    "Sales/PM lupa follow-up",
    "Dibatalkan oleh client",
    "Harga terlalu tinggi",
    "Kalah spesifikasi",
    "Budget dibatalkan",
  ];
  for (const name of lostReasons) {
    await prisma.lostReason.upsert({
      where: { name },
      update: {},
      create: { name, status: "AKTIF" },
    });
  }
  console.log(`Seed OK: ${lostReasons.length} Alasan Gagal`);

  // ─── Jenis Aktivitas Kunjungan (VisitActivityType) sesuai PRD ───
  const visitActivityTypes = [
    "Product Introduction",
    "Product Presentation / Demo",
    "Business Meeting",
    "Project Coordination",
    "Negotiation",
    "Follow-up Meeting",
    "Other",
  ];
  for (const name of visitActivityTypes) {
    await prisma.visitActivityType.upsert({
      where: { name },
      update: {},
      create: { name, status: "AKTIF" },
    });
  }
  console.log(`Seed OK: ${visitActivityTypes.length} Jenis Aktivitas Kunjungan`);

  // ─── Kategori Pengeluaran (ExpenseCategory) sesuai PRD ───
  const expenseCategories = [
    "Bensin",
    "Makan",
    "Transport",
    "Akomodasi",
    "Parkir & Tol",
    "ATK & Operasional",
    "Lainnya",
  ];
  for (const name of expenseCategories) {
    await prisma.expenseCategory.upsert({
      where: { name },
      update: {},
      create: { name, status: "AKTIF" },
    });
  }
  console.log(`Seed OK: ${expenseCategories.length} Kategori Pengeluaran`);

  // ─── Cost Center (CostCenter) sesuai PRD ───
  const costCenters = [
    "CC-001 - Operasional Umum",
    "CC-002 - Sales & Marketing",
    "CC-003 - Project & Survey",
    "CC-004 - Gudang & Logistik",
    "CC-005 - IT & R&D",
  ];
  for (const name of costCenters) {
    await prisma.costCenter.upsert({
      where: { name },
      update: {},
      create: { name, status: "AKTIF" },
    });
  }
  console.log(`Seed OK: ${costCenters.length} Cost Center`);

  // ─── Customer & Lead Contoh dengan Tipe SI (Sistem Integrator) ───
  const existingCustomersSI = await prisma.customer.findMany({
    where: { name: "PT Integrasi Sistem Solusindo" },
    orderBy: { id: "asc" },
  });
  let customerSI = existingCustomersSI[0];
  if (!customerSI) {
    customerSI = await prisma.customer.create({
      data: {
        name: "PT Integrasi Sistem Solusindo",
        company: "PT Integrasi Sistem Solusindo",
        pic: "Bambang Wijaya",
        email: "bambang@solusindo-si.co.id",
        phone: "08123456789",
        city: "Jakarta Barat",
        notes: "Sistem Integrator (SI) Partner",
        status: "AKTIF",
      },
    });
  }

  const existingLeadsSI = await prisma.lead.findMany({
    where: { name: "Pengadaan Access Control & CCTV Gedung" },
    orderBy: { id: "asc" },
  });
  if (existingLeadsSI.length === 0) {
    await prisma.lead.create({
      data: {
        name: "Pengadaan Access Control & CCTV Gedung",
        customer: { connect: { id: customerSI.id } },
        clientType: "SI" as any,
        contactName: "Bambang Wijaya",
        estimatedValue: 125000000,
        probability: 60,
        owner: { connect: { id: superAdmin.id } },
        need: "Kebutuhan paket integrasi CCTV dan Turnstile untuk klien SI",
        stage: "PROSPECTING",
      },
    });
  } else if (existingLeadsSI.length > 1) {
    const duplicateLeadIds = existingLeadsSI.slice(1).map((l) => l.id);
    await prisma.lead.deleteMany({ where: { id: { in: duplicateLeadIds } } }).catch(() => {});
  }
  console.log("Seed OK: Lead & Customer tipe SI (Sistem Integrator)");

  // ─── Contoh Project & Tugas dengan Deskripsi Detail ───
  const existingProjects = await prisma.project.findMany({
    where: { name: "Instalasi Jaringan & CCTV Kantor Pusat" },
    orderBy: { id: "asc" },
  });
  let sampleProject = existingProjects[0];
  if (!sampleProject) {
    sampleProject = await prisma.project.create({
      data: {
        name: "Instalasi Jaringan & CCTV Kantor Pusat",
        type: "CUSTOMER",
        customer: { connect: { id: customerSI.id } },
        pic: { connect: { id: superAdmin.id } },
        startDate: new Date(),
        status: "BERJALAN",
        progress: 25,
      },
    });
  } else if (existingProjects.length > 1) {
    const duplicateProjectIds = existingProjects.slice(1).map((p) => p.id);
    await prisma.task.deleteMany({ where: { projectId: { in: duplicateProjectIds } } }).catch(() => {});
    await prisma.project.deleteMany({ where: { id: { in: duplicateProjectIds } } }).catch(() => {});
  }

  if (existingCustomersSI.length > 1) {
    const duplicateCustIds = existingCustomersSI.slice(1).map((c) => c.id);
    await prisma.customer.deleteMany({ where: { id: { in: duplicateCustIds } } }).catch(() => {});
  }

  const existingTask = await prisma.task.findFirst({
    where: {
      projectId: sampleProject.id,
      name: "Penarikan Kabel UTP & Conduit Lantai 2-3",
    },
  });
  if (!existingTask) {
    await prisma.task.create({
      data: {
        project: { connect: { id: sampleProject.id } },
        name: "Penarikan Kabel UTP & Conduit Lantai 2-3",
        description: "Tarik kabel UTP Cat6 dari ruang server lt 1 ke access point dan kamera CCTV lorong lt 2 & 3. Pastikan kabel diberi label penanda dan masuk ke dalam conduit.",
        assignee: { connect: { id: superAdmin.id } },
        dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        priority: "TINGGI",
        status: "IN_PROGRESS",
        progress: 40,
      },
    });
  }
  console.log("Seed OK: Project Task dengan deskripsi instruksi kerja");

  // ─── Gudang Master (Warehouse) ───
  let wh = await prisma.warehouse.findFirst({ where: { name: "Gudang Utama Jakarta" } });
  if (!wh) {
    wh = await prisma.warehouse.create({
      data: {
        name: "Gudang Utama Jakarta",
        city: "Jakarta",
        status: "AKTIF",
      },
    });
  }
  console.log("Seed OK: Gudang Utama Jakarta");

  // ─── Master Kategori & Produk (Serialized vs Bulk Items) ───
  const categoriesData = [
    { name: "Kamera CCTV", prefix: "CAM", description: "Perangkat IP Camera, Dome, Bullet, PTZ & CCTV Analog" },
    { name: "Kabel & Jaringan", prefix: "CBL", description: "Kabel UTP Cat5e/Cat6, Fiber Optic, Patchcord, Pigtail" },
    { name: "Perekam (NVR/DVR)", prefix: "NVR", description: "Network Video Recorder, Digital Video Recorder, HDD Surveillance" },
    { name: "Switch & Networking", prefix: "NET", description: "PoE Switch, Gigabit Switch, Router, Access Point WiFi" },
    { name: "Akses Kontrol & Biometrik", prefix: "ACS", description: "Mesin Absensi, Face Recognition, RFID Reader, Magnetic Lock, Dropbolt" },
    { name: "Power & Kelistrikan", prefix: "PWR", description: "Power Supply Box, Adaptor 12V, UPS Backup, PDU Rak" },
    { name: "Aksesoris & Konektor", prefix: "ACC", description: "Konektor RJ45, BNC, DC Jack, Sambungan FO, Cable Ties, Box Panel" },
    { name: "Pipa Conduit & Tray", prefix: "CND", description: "Pipa Conduit 20mm, Flexible Conduit, Tray Kabel, Klem & Soket" },
    { name: "Server & Storage", prefix: "SRV", description: "Server Rakmount, NAS Storage, Harddisk Enterprise, Rak Server" },
    { name: "Perlengkapan & Tools", prefix: "TLS", description: "Crimping Tool, Tang Kupas, OTDR/Optical Power Meter, Tangga, Tester" },
  ];

  const catMap = new Map<string, number>();
  for (const c of categoriesData) {
    const saved = await prisma.productCategory.upsert({
      where: { name: c.name },
      update: { prefix: c.prefix, description: c.description },
      create: { name: c.name, prefix: c.prefix, description: c.description, status: "AKTIF" },
    });
    catMap.set(c.name, saved.id);
  }

  const sampleProducts = [
    {
      sku: "CAM-UNV-4K",
      name: "IP Camera 4MP Bullet UNV",
      brand: "Uniview",
      description: "IP Camera Outdoor 4MP, IR 30m, PoE, WDR",
      categoryName: "Kamera CCTV",
      unit: "unit",
      hasSerial: true,
      minStock: 5,
      warrantyMonths: 24,
      purchasePrice: 750000,
    },
    {
      sku: "CAM-HIK-2MP",
      name: "IP Camera 2MP Dome Hikvision",
      brand: "Hikvision",
      description: "IP Camera Indoor 2MP Dome, IR 20m, PoE",
      categoryName: "Kamera CCTV",
      unit: "unit",
      hasSerial: true,
      minStock: 5,
      warrantyMonths: 12,
      purchasePrice: 500000,
    },
    {
      sku: "CBL-CAT6-BELDEN",
      name: "Kabel UTP Cat6 305M Belden",
      brand: "Belden",
      description: "Kabel UTP Cat6 23AWG 1 roll 305 meter",
      categoryName: "Kabel & Jaringan",
      unit: "roll",
      hasSerial: false,
      minStock: 3,
      warrantyMonths: 0,
      purchasePrice: 1850000,
    },
    {
      sku: "CBL-FO-4C",
      name: "Kabel Fiber Optic 4 Core Dropcore",
      brand: "Fiberstar",
      description: "Kabel Dropcore Single Mode 4 Core per meter",
      categoryName: "Kabel & Jaringan",
      unit: "meter",
      hasSerial: false,
      minStock: 200,
      warrantyMonths: 0,
      purchasePrice: 2500,
    },
    {
      sku: "ACC-RJ45-COMM",
      name: "Konektor RJ45 Cat6 Commscope",
      brand: "Commscope",
      description: "Konektor RJ45 Cat6 Original 100 pcs per box",
      categoryName: "Aksesoris & Konektor",
      unit: "box",
      hasSerial: false,
      minStock: 2,
      warrantyMonths: 0,
      purchasePrice: 250000,
    },
  ];

  for (const p of sampleProducts) {
    const categoryId = catMap.get(p.categoryName);
    await prisma.product.upsert({
      where: { sku: p.sku },
      update: {
        name: p.name,
        brand: p.brand,
        description: p.description,
        categoryId,
        unit: p.unit,
        hasSerial: p.hasSerial,
        minStock: p.minStock,
        warrantyMonths: p.warrantyMonths,
        purchasePrice: p.purchasePrice,
      },
      create: {
        sku: p.sku,
        name: p.name,
        brand: p.brand,
        description: p.description,
        categoryId,
        unit: p.unit,
        hasSerial: p.hasSerial,
        minStock: p.minStock,
        warrantyMonths: p.warrantyMonths,
        purchasePrice: p.purchasePrice,
        status: "AKTIF",
      },
    });
  }
  console.log(`Seed OK: ${sampleProducts.length} Produk Master (Serialized & Bulk)`);

  // Pastikan kolom baru Pengadaan & Non-Master Barang tersedia di DB
  const alterSqls = [
    "ALTER TABLE `PurchaseRequest` ADD COLUMN `procurementSource` VARCHAR(64) NULL DEFAULT 'SUPPLIER'",
    "ALTER TABLE `PurchaseRequest` ADD COLUMN `paymentMethod` VARCHAR(64) NULL DEFAULT 'UTANG'",
    "ALTER TABLE `PurchaseRequestItem` MODIFY COLUMN `productId` INT NULL",
    "ALTER TABLE `PurchaseRequestItem` ADD COLUMN `customName` VARCHAR(191) NULL",
    "ALTER TABLE `PurchaseRequestItem` ADD COLUMN `customUnit` VARCHAR(64) NULL",
    "ALTER TABLE `SupplierPOItem` MODIFY COLUMN `productId` INT NULL",
    "ALTER TABLE `SupplierPOItem` ADD COLUMN `customName` VARCHAR(191) NULL",
    "ALTER TABLE `SupplierPOItem` ADD COLUMN `customUnit` VARCHAR(64) NULL",
  ];
  for (const sql of alterSqls) {
    await prisma.$executeRawUnsafe(sql).catch(() => {});
  }

  // ─── Bagan Akun Standar (Chart of Accounts / COA dengan Hierarki Parent) ───
  const defaultCoaList: Array<{
    code: string;
    name: string;
    category: string;
    normalBalance: string;
    type?: string;
    parentCode?: string | null;
    isPostable?: boolean;
    isCash?: boolean;
    isSystem?: boolean;
  }> = [
    { code: "1000", name: "Kas & Bank (Header)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "1000.01", name: "Kas Kecil", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: true, isSystem: true, parentCode: "1000" },
    { code: "1000.02", name: "Bank Mandiri PT GMP", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: true, isSystem: true, parentCode: "1000" },
    { code: "1100", name: "Piutang (Header)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "1100.02", name: "Uang Muka Pembelian", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "110302", name: "Account Receivable (Piutang Usaha)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "110303", name: "Piutang Retensi Proyek", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1105", name: "Uang Muka PPh / Pajak Dibayar Dimuka", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1105.01", name: "Uang Muka PPh 23 (Dipotong Customer)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1105.02", name: "Uang Muka PPh 25 (Angsuran Bulanan)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1107", name: "Uang Muka Karyawan (Petty Cash)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1106", name: "Piutang Kelebihan Bayar Pajak", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1108", name: "Piutang Karyawan (Pinjaman / Kasbon)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1100" },
    { code: "1200", name: "Persediaan barang dagang", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: null },
    { code: "1300", name: "Perlengkapan", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: false, parentCode: null },
    { code: "1400", name: "Biaya Dibayar di Muka (Header)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "1401", name: "Biaya Dibayar di Muka (Prepaid Expense)", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1400" },
    { code: "1500", name: "ASET TETAP (Header)", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "1501", name: "Tanah", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1502", name: "Bangunan & Gedung", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1503", name: "Kendaraan Operasional", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1504", name: "Peralatan Kantor & Elektronik", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1505", name: "Mesin & Peralatan Proyek", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1506", name: "Perangkat IT & Komputer", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1507", name: "Furniture & Fixture", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1510", name: "Aset Tidak Berwujud", category: "Aset Tidak Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1500" },
    { code: "1590", name: "AKUMULASI PENYUSUTAN (Header)", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "1591", name: "Akum. Penyusutan Gedung", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },
    { code: "1592", name: "Akum. Penyusutan Kendaraan", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },
    { code: "1593", name: "Akum. Penyusutan Peralatan Kantor", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },
    { code: "1594", name: "Akum. Penyusutan Mesin & Alat", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },
    { code: "1595", name: "Akum. Penyusutan Perangkat IT", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },
    { code: "1596", name: "Akum. Penyusutan Furniture", category: "Aset Tidak Lancar", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "1590" },
    { code: "1600", name: "Ppn masukan", category: "Aset Lancar", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: null },
    { code: "2000", name: "Hutang (Header)", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "2100", name: "Ppn Keluaran", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "210102", name: "Account Payable (Hutang Usaha)", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "210202", name: "Advance Sales (Uang Muka Penjualan)", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2103", name: "Hutang Biaya & Reimbursement Operasional", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2104", name: "Hutang PPh Potong / Pungut", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2105", name: "Hutang PPh Pasal 21 (Karyawan)", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2106", name: "Hutang PPh Pasal 23 (Jasa / Vendor)", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2107", name: "Hutang BPJS Karyawan", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2108", name: "Goods Received Not Invoiced (GRNI)", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "2109", name: "Hutang Pajak Penghasilan (PPh 29)", category: "Kewajiban Jangka Pendek", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "2000" },
    { code: "3000", name: "Modal (Header)", category: "Ekuitas", normalBalance: "KREDIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "310001", name: "OPENING BALANCE EQUITY", category: "Ekuitas", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "3000" },
    { code: "3101", name: "Modal Disetor", category: "Ekuitas", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "3000" },
    { code: "3102", name: "Laba Ditahan", category: "Ekuitas", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "3000" },
    { code: "3200.02", name: "Dividend", category: "Ekuitas", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "3000" },
    { code: "4000", name: "Pendapatan (Header)", category: "Pendapatan", normalBalance: "KREDIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "4000.01", name: "Penjualan Barang Dagang", category: "Pendapatan", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "4000" },
    { code: "4000.02", name: "Pendapatan Jasa & Instalasi", category: "Pendapatan", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "4000" },
    { code: "4000.03", name: "Pendapatan Software & Lisensi", category: "Pendapatan", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "4000" },
    { code: "4000.04", name: "Retur Penjualan", category: "Pendapatan", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "4000" },
    { code: "4000.05", name: "Potongan Penjualan", category: "Pendapatan", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "4000" },
    { code: "5000", name: "Beban Pokok Penjualan (HPP - Header)", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "5101", name: "HPP Project", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5102", name: "HPP Retail", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5103", name: "HPP Biaya Langsung Project", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5104", name: "Selisih Inventaris (Stock Opname Loss)", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5105", name: "Kerusakan Barang (Inventory Damage)", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "5106", name: "Selisih Harga Pembelian (PPV)", category: "Beban Pokok (HPP)", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "5000" },
    { code: "6000", name: "EXPENSE (Header)", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: null },
    { code: "6100", name: "Biaya pemasaran", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: false, parentCode: "6000" },
    { code: "6101", name: "Beban Penyusutan Aset Tetap", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6102", name: "Amortization Expense", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6103", name: "Kerugian Pelepasan Aset Tetap", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: null },
    { code: "6111", name: "Biaya Iklan & Promosi", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6100" },
    { code: "6112", name: "Biaya Komisi Pemasaran", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6100" },
    { code: "6113", name: "Biaya Entertain Pemasaran", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6100" },
    { code: "6120", name: "Beban Cloud Hosting & VPS", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6121", name: "Beban Domain & DNS", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6122", name: "Beban Lisensi & Software SaaS", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6123", name: "Beban Email & Kolaborasi Bisnis", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6124", name: "Beban Internet & Konektivitas", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6125", name: "Beban Sertifikat SSL & Keamanan", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6126", name: "Beban Cloud Storage & Backup", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6127", name: "Beban API & Platform Usage", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6200", name: "Biaya Umum & Administrasi", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: "6000" },
    { code: "6201", name: "Gaji & Tunjangan", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: false, isCash: false, isSystem: true, parentCode: "6200" },
    { code: "6201.01", name: "Biaya Gaji Karyawan", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6201" },
    { code: "6201.02", name: "Biaya Transport Karyawan", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6201" },
    { code: "6201.03", name: "Biaya Catering & Makan Karyawan", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6201" },
    { code: "6201.04", name: "Biaya THR", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6201" },
    { code: "6201.05", name: "Beban BPJS Ketenagakerjaan & Kesehatan (Perusahaan)", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6201" },
    { code: "6202", name: "Beban Operasional Lainnya", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: false, parentCode: "6200" },
    { code: "6202.01", name: "Biaya Listrik", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6202" },
    { code: "6202.02", name: "Biaya PAM", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6202" },
    { code: "6202.03", name: "Biaya Telekomunikasi", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6202" },
    { code: "6202.04", name: "Biaya Pajak", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6202" },
    { code: "6202.05", name: "Biaya Retribusi & Sumbangan", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6202" },
    { code: "6202.06", name: "Biaya ATK", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6202" },
    { code: "6202.07", name: "Biaya Umum & Adm Lainnya", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6202" },
    { code: "6202.08", name: "Beban Reimburse", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6202" },
    { code: "6203", name: "Repair & Maintenance Expense", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6200" },
    { code: "6203.01", name: "Pemeliharaan Gedung", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6203" },
    { code: "6203.02", name: "Pemeliharaan Kendaraan", category: "Beban Operasional", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "6203" },
    { code: "7100", name: "Pendapatan Lain-lain", category: "Pendapatan Diluar Usaha", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: false, parentCode: null },
    { code: "7100.01", name: "Pendapatan Bunga Deposito", category: "Pendapatan Diluar Usaha", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "7100" },
    { code: "7100.02", name: "Penjualan Inventory / Perlengkapan", category: "Pendapatan Diluar Usaha", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "7100" },
    { code: "7100.03", name: "Pendapatan Lain-lain", category: "Pendapatan Diluar Usaha", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: "7100" },
    { code: "7102", name: "Keuntungan Pelepasan Aset Tetap", category: "Pendapatan Diluar Usaha", normalBalance: "KREDIT", isPostable: true, isCash: false, isSystem: true, parentCode: null },
    { code: "7200", name: "Beban Lain-lain", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: false, parentCode: null },
    { code: "7200.01", name: "Biaya Adm Bank", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "7200" },
    { code: "7200.02", name: "Beban Lain-lain", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: "7200" },
    { code: "7201", name: "Beban Pajak Penghasilan Badan", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: null },
    { code: "7202", name: "Selisih Pembulatan", category: "Beban Diluar Usaha", normalBalance: "DEBIT", isPostable: true, isCash: false, isSystem: true, parentCode: null },
  ];

  for (const c of defaultCoaList) {
    await (prisma as any).coaAccount.upsert({
      where: { code: c.code },
      update: {
        name: c.name,
        category: c.category,
        normalBalance: c.normalBalance,
        parentCode: c.parentCode ?? null,
        isPostable: c.isPostable,
        isCash: c.isCash,
        isSystem: c.isSystem,
      },
      create: {
        ...c,
        status: "AKTIF",
      },
    });
  }
  console.log(`Seed OK: ${defaultCoaList.length} Bagan Akun (COA) standar`);

  // ─── Default Account Mapping ───
  const defaultMappings: Record<string, string> = {
    CASH_DEFAULT: "1000.02",
    AR: "110302",
    AR_RETENTION: "110303",
    AP: "210102",
    GRNI: "2108",
    INVENTORY: "1200",
    VAT_OUT: "2100",
    VAT_IN: "1600",
    REVENUE_PRODUCT: "4000.01",
    REVENUE_SERVICE: "4000.02",
    SALES_RETURN: "4000.04",
    SALES_DISCOUNT: "4000.05",
    COGS_PROJECT: "5101",
    COGS_RETAIL: "5102",
    PROJECT_DIRECT_COST: "5103",
    CUSTOMER_DP: "210202",
    SUPPLIER_DP: "1100.02",
    STOCK_OPNAME_DIFF: "5104",
    STOCK_DAMAGE: "5105",
    PURCHASE_PRICE_VARIANCE: "5106",
    EXPENSE_PAYABLE: "2103",
    EMPLOYEE_ADVANCE: "1107",
    EXPENSE_DEFAULT: "6202",
    WAGES_EXPENSE: "6201.01",
    BPJS_EXPENSE: "6201.05",
    PPH21_PAYABLE: "2105",
    BPJS_PAYABLE: "2107",
    EMPLOYEE_RECEIVABLE: "1108",
    PREPAID_PPH23: "1105.01",
    PREPAID_PPH25: "1105.02",
    TAX_REFUND_RECEIVABLE: "1106",
    PPH23_PAYABLE: "2106",
    PPH29_PAYABLE: "2109",
    CIT_EXPENSE: "7201",
    RETAINED_EARNINGS: "3102",
    ROUNDING: "7202",
    BANK_ADMIN_FEE: "7200.01",
    SUB_PREPAID: "1401",
    SUB_EXPENSE_DEFAULT: "6122",
  };
  for (const [key, accountCode] of Object.entries(defaultMappings)) {
    await (prisma as any).accountMapping.upsert({
      where: { key },
      update: { accountCode },
      create: { key, accountCode },
    });
  }
  console.log(`Seed OK: ${Object.keys(defaultMappings).length} Account Mappings`);

  // ─── Subscription Management: kategori & master provider awal ───
  const defaultSubCategories = [
    { code: "DOM", name: "Domain & DNS", subcategory: "Domain, DNS Hosting", defaultBillingCycle: "ANNUAL", expenseAccountCode: "6121" },
    { code: "SEC", name: "Security", subcategory: "SSL, Security Service", defaultBillingCycle: "ANNUAL", expenseAccountCode: "6125" },
    { code: "VPS", name: "Cloud Infrastructure", subcategory: "VPS, Cloud Server", defaultBillingCycle: "MONTHLY", expenseAccountCode: "6120" },
    { code: "STO", name: "Cloud Storage", subcategory: "Object Storage, Backup", defaultBillingCycle: "MONTHLY", expenseAccountCode: "6126" },
    { code: "EML", name: "Email & Collaboration", subcategory: "Email Hosting, Workspace", defaultBillingCycle: "MONTHLY", expenseAccountCode: "6123" },
    { code: "SFT", name: "Software License", subcategory: "IDE, Design Software", defaultBillingCycle: "ANNUAL", expenseAccountCode: "6122" },
    { code: "SAS", name: "SaaS", subcategory: "CRM, ERP, Productivity", defaultBillingCycle: "MONTHLY", expenseAccountCode: "6122" },
    { code: "API", name: "API Services", subcategory: "Maps API, AI API", defaultBillingCycle: "MONTHLY", expenseAccountCode: "6127" },
    { code: "NET", name: "Connectivity", subcategory: "Internet, VPN", defaultBillingCycle: "MONTHLY", expenseAccountCode: "6124" },
    { code: "MON", name: "Monitoring", subcategory: "Uptime Monitoring, Log Monitoring", defaultBillingCycle: "MONTHLY", expenseAccountCode: "6120" },
  ];
  for (const cat of defaultSubCategories) {
    await (prisma as any).subCategory.upsert({
      where: { code: cat.code },
      update: { subcategory: cat.subcategory, expenseAccountCode: cat.expenseAccountCode, prepaidAccountCode: "1401" },
      create: { ...cat, prepaidAccountCode: "1401", isActive: true },
    });
  }

  const defaultSubProviders = [
    { code: "PRV-001", name: "Amazon Web Services (AWS)", website: "https://aws.amazon.com" },
    { code: "PRV-002", name: "Google Cloud Platform", website: "https://cloud.google.com" },
    { code: "PRV-003", name: "Microsoft Azure", website: "https://azure.microsoft.com" },
    { code: "PRV-004", name: "Google Workspace", website: "https://workspace.google.com" },
    { code: "PRV-005", name: "Niagahoster", website: "https://www.niagahoster.co.id" },
    { code: "PRV-006", name: "DomaiNesia", website: "https://www.domainesia.com" },
    { code: "PRV-007", name: "Midtrans", website: "https://midtrans.com" },
    { code: "PRV-008", name: "Adobe Creative Cloud", website: "https://www.adobe.com" },
    { code: "PRV-009", name: "JetBrains", website: "https://www.jetbrains.com" },
    { code: "PRV-010", name: "Cloudflare", website: "https://www.cloudflare.com" },
    { code: "PRV-011", name: "OpenAI / Anthropic API", website: "https://openai.com" },
    { code: "PRV-012", name: "GitHub / GitLab", website: "https://github.com" },
  ];
  for (const prov of defaultSubProviders) {
    await (prisma as any).subProvider.upsert({
      where: { code: prov.code },
      update: {},
      create: { ...prov, isSeeded: true },
    });
  }
  console.log(`Seed OK: ${defaultSubCategories.length} kategori & ${defaultSubProviders.length} provider subscription`);

  // ── Hak akses peran bawaan (matriks standar). Peran kustom yang sudah ada di DB dipertahankan. ──
  const rolesRow = await prisma.systemSetting.findUnique({ where: { key: "rbac.roles" } });
  let existingRoles: Array<{ code: string }> = [];
  try {
    existingRoles = rolesRow?.value ? JSON.parse(rolesRow.value) : [];
  } catch {
    existingRoles = [];
  }
  const customRoles = (Array.isArray(existingRoles) ? existingRoles : []).filter((r) => r?.code && !STANDARD_ROLES[r.code]);
  const systemRoles = Object.entries(STANDARD_ROLES).map(([code, r]) => ({
    code,
    name: r.name,
    description: r.description,
    isSystem: true,
    permissions: { ...r.permissions },
  }));
  const rolesValue = JSON.stringify([...systemRoles, ...customRoles]);
  await prisma.systemSetting.upsert({
    where: { key: "rbac.roles" },
    update: { value: rolesValue },
    create: { key: "rbac.roles", value: rolesValue, description: "Matriks Peran & Hak Akses (RBAC)" },
  });
  await prisma.systemSetting.upsert({
    where: { key: "rbac.matrixVersion" },
    update: { value: String(ROLE_MATRIX_VERSION) },
    create: { key: "rbac.matrixVersion", value: String(ROLE_MATRIX_VERSION), description: "Versi matriks hak akses standar yang sudah diterapkan" },
  });
  console.log(`Seed OK: hak akses ${systemRoles.length} peran bawaan (matriks v${ROLE_MATRIX_VERSION}), ${customRoles.length} peran kustom dipertahankan`);

  await prisma.$disconnect();
}

main().catch(async (e) => {
  console.error(e);
  process.exit(1);
});

