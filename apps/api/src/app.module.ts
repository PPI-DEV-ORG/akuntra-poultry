import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AppController } from "./app.controller.js";
import { AppService } from "./app.service.js";
import { PrismaModule } from "./prisma/prisma.module.js";
import { AuthModule } from "./auth/auth.module.js";
import { UsersModule } from "./users/users.module.js";
import { UploadModule } from "./upload/upload.module.js";
import { NotificationsModule } from "./notifications/notifications.module.js";
import { ApprovalsModule } from "./approvals/approvals.module.js";
import { AuditModule } from "./audit/audit.module.js";
import { SettingsModule } from "./settings/settings.module.js";
import { DocumentNumberModule } from "./document-number/document-number.module.js";
import { MasterModule } from "./master/master.module.js";
import { CrmModule } from "./crm/crm.module.js";
import { FinanceModule } from "./finance/finance.module.js";
import { ProjectsModule } from "./projects/projects.module.js";
import { ProcurementModule } from "./procurement/procurement.module.js";
import { StockModule } from "./stock/stock.module.js";
import { DeliveryModule } from "./delivery/delivery.module.js";
import { DashboardModule } from "./dashboard/dashboard.module.js";
import { ReportsModule } from "./reports/reports.module.js";
import { ImportsModule } from "./imports/imports.module.js";
import { DocumentationModule } from "./documentation/documentation.module.js";
import { PocModule } from "./poc/poc.module.js";
import { VisitsModule } from "./visits/visits.module.js";
import { MaintenanceModule } from "./maintenance/maintenance.module.js";
import { FixedAssetsModule } from "./fixed-assets/fixed-assets.module.js";
import { SubscriptionsModule } from "./subscriptions/subscriptions.module.js";
import { ContractsModule } from "./contracts/contracts.module.js";
import { FileManagementModule } from "./file-management/file-management.module.js";
import { DriveModule } from "./drive/drive.module.js";
import { LendingModule } from "./lending/lending.module.js";
import { CalendarModule } from "./calendar/calendar.module.js";
import { WhatsappModule } from "./whatsapp/whatsapp.module.js";
import { HrModule } from "./hr/hr.module.js";
import { AccountingModule } from "./accounting/accounting.module.js";
import { PoultryModule } from "./poultry/poultry.module.js";
import { AiAgentModule } from "./ai-agent/ai-agent.module.js";
import { LetterheadModule } from "./common/letterhead/letterhead.module.js";
import { DocumentGeneratorModule } from "./common/documents/document-generator.module.js";
import { EntitlementsModule } from "./entitlements/entitlements.module.js";
import { EntitlementsGuard } from "./entitlements/entitlements.guard.js";
import { JwtAuthGuard } from "./common/guards/jwt-auth.guard.js";
import { PermissionsGuard } from "./common/guards/permissions.guard.js";
import { TransformInterceptor } from "./common/interceptors/transform.interceptor.js";
import { AuditInterceptor } from "./common/interceptors/audit.interceptor.js";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter.js";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: false,
      envFilePath: process.env.ENV_FILE ? [process.env.ENV_FILE, ".env"] : [".env"],
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }]),
    PrismaModule,
    EntitlementsModule,
    AuditModule,
    SettingsModule,
    DocumentNumberModule,
    AuthModule,
    UsersModule,
    UploadModule,
    LetterheadModule,
    DocumentGeneratorModule,
    NotificationsModule,
    ApprovalsModule,
    MasterModule,
    CrmModule,
    FinanceModule,
    ProjectsModule,
    ProcurementModule,
    StockModule,
    DeliveryModule,
    DashboardModule,
    ReportsModule,
    ImportsModule,
    DocumentationModule,
    PocModule,
    VisitsModule,
    MaintenanceModule,
    FixedAssetsModule,
    SubscriptionsModule,
    ContractsModule,
    FileManagementModule,
    DriveModule,
    LendingModule,
    CalendarModule,
    WhatsappModule,
    HrModule,
    AccountingModule,
    PoultryModule,
    AiAgentModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: EntitlementsGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_INTERCEPTOR, useClass: TransformInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
