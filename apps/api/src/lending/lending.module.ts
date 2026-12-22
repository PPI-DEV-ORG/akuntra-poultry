import { Module } from "@nestjs/common";
import { LendingController } from "./lending.controller.js";
import { LendingService } from "./lending.service.js";
import { LendingReminderScheduler } from "./lending-reminder.scheduler.js";
import { ApprovalsModule } from "../approvals/approvals.module.js";
import { NotificationsModule } from "../notifications/notifications.module.js";
import { AuditModule } from "../audit/audit.module.js";
import { DocumentNumberModule } from "../document-number/document-number.module.js";
import { LetterheadModule } from "../common/letterhead/letterhead.module.js";
import { WhatsappModule } from "../whatsapp/whatsapp.module.js";

@Module({
  imports: [
    ApprovalsModule,
    NotificationsModule,
    AuditModule,
    DocumentNumberModule,
    LetterheadModule,
    WhatsappModule,
  ],
  controllers: [LendingController],
  providers: [LendingService, LendingReminderScheduler],
  exports: [LendingService],
})
export class LendingModule {}
