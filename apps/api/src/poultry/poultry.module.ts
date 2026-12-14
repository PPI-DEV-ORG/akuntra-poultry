import { Module } from "@nestjs/common";
import { WhatsappModule } from "../whatsapp/whatsapp.module.js";
import { PoultryController } from "./poultry.controller.js";
import { PoultryBatchesService } from "./poultry-batches.service.js";
import { PoultryDailyLogsService } from "./poultry-daily-logs.service.js";
import { PoultrySortingService } from "./poultry-sorting.service.js";
import { PoultrySalesService } from "./poultry-sales.service.js";
import { PoultryAnalyticsService } from "./poultry-analytics.service.js";

@Module({
  imports: [WhatsappModule],
  controllers: [PoultryController],
  providers: [
    PoultryBatchesService,
    PoultryDailyLogsService,
    PoultrySortingService,
    PoultrySalesService,
    PoultryAnalyticsService,
  ],
  exports: [
    PoultryBatchesService,
    PoultryDailyLogsService,
    PoultrySortingService,
    PoultrySalesService,
    PoultryAnalyticsService,
  ],
})
export class PoultryModule {}
