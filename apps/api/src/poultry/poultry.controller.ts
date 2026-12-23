import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { CurrentUser, type RequestUser } from "../common/decorators/current-user.decorator.js";
import { Require } from "../common/decorators/require-permission.decorator.js";
import { RequirePackage } from "../entitlements/require-package.decorator.js";
import { PoultryBatchesService } from "./poultry-batches.service.js";
import { PoultryDailyLogsService } from "./poultry-daily-logs.service.js";
import { PoultrySortingService } from "./poultry-sorting.service.js";
import { PoultrySalesService } from "./poultry-sales.service.js";
import { PoultryAnalyticsService } from "./poultry-analytics.service.js";
import {
  CloseLpBatchAfkirDto,
  CreateLpBatchDto,
  CreateLpCoopDto,
  CreateLpDailyLogDto,
  CreateLpDeliveryNoteDto,
  CreateLpDepletionEventDto,
  CreateLpSalesOrderDto,
  CreateLpStrainDto,
  CreateLpWarehouseSortingDto,
  ManualAmortizeLpBatchDto,
  UpdateFlockNumberSettingsDto,
  UpdateLpBatchScheduleDto,
  UpdateLpCoopDto,
  UpdateLpStrainDto,
} from "./dto.js";

@Controller("poultry")
@RequirePackage("layer_poultry")
export class PoultryController {
  constructor(
    private readonly batchesService: PoultryBatchesService,
    private readonly dailyLogsService: PoultryDailyLogsService,
    private readonly sortingService: PoultrySortingService,
    private readonly salesService: PoultrySalesService,
    private readonly analyticsService: PoultryAnalyticsService,
  ) {}

  // ─── Master Kandang ───
  @Get("coops")
  @Require("poultryBatches", "L")
  listCoops() {
    return this.batchesService.listCoops();
  }

  @Post("coops")
  @Require("poultryBatches", "C")
  createCoop(@Body() dto: CreateLpCoopDto, @CurrentUser() user: RequestUser) {
    return this.batchesService.createCoop(dto, user);
  }

  @Patch("coops/:id")
  @Require("poultryBatches", "U")
  updateCoop(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateLpCoopDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.batchesService.updateCoop(id, dto, user);
  }

  @Delete("coops/:id")
  @Require("poultryBatches", "U")
  deleteCoop(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.batchesService.deleteCoop(id, user);
  }

  // ─── Master Strain Ayam & Penomoran Flock ───
  @Get("strains")
  @Require("poultryBatches", "L")
  listStrains() {
    return this.batchesService.listStrains();
  }

  @Post("strains")
  @Require("poultryBatches", "C")
  createStrain(@Body() dto: CreateLpStrainDto, @CurrentUser() user: RequestUser) {
    return this.batchesService.createStrain(dto, user);
  }

  @Patch("strains/:id")
  @Require("poultryBatches", "U")
  updateStrain(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateLpStrainDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.batchesService.updateStrain(id, dto, user);
  }

  @Delete("strains/:id")
  @Require("poultryBatches", "U")
  deleteStrain(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.batchesService.deleteStrain(id, user);
  }

  @Get("flock-number-settings")
  @Require("poultryBatches", "L")
  getFlockNumberSettings() {
    return this.batchesService.getFlockNumberSettings();
  }

  @Patch("flock-number-settings")
  @Require("poultryBatches", "U")
  updateFlockNumberSettings(
    @Body() dto: UpdateFlockNumberSettingsDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.batchesService.updateFlockNumberSettings(dto, user);
  }

  @Get("suggest-batch-code")
  @Require("poultryBatches", "L")
  suggestBatchCode() {
    return this.batchesService.suggestBatchCode();
  }

  @Post("batches/auto-amortize")
  @Require("poultryBatches", "U")
  runAutoAmortization(
    @Body() body: { date?: string },
    @CurrentUser() user: RequestUser,
  ) {
    return this.batchesService.runAutoAmortization(body?.date, user);
  }

  // ─── Tahap 1: Setup Batch Pullet, Jadwal, Deplesi (EVT-06) & Afkir (EVT-05) ───
  @Get("batches")
  @Require("poultryBatches", "L")
  listBatches(@CurrentUser() user: RequestUser) {
    return this.batchesService.listBatches(user);
  }

  @Get("batches/:id")
  @Require("poultryBatches", "L")
  getBatch(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.batchesService.getBatch(id, user);
  }

  @Post("batches")
  @Require("poultryBatches", "C")
  createBatch(@Body() dto: CreateLpBatchDto, @CurrentUser() user: RequestUser) {
    return this.batchesService.createBatch(dto, user);
  }

  @Patch("batches/:id/schedule")
  @Require("poultryBatches", "U")
  updateSchedule(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateLpBatchScheduleDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.batchesService.updateSchedule(id, dto, user);
  }

  @Post("batches/:id/depletion-events")
  @Require("poultryAnalytics", "V")
  recordDepletionEvent(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: CreateLpDepletionEventDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.batchesService.recordDepletionEvent(id, dto, user);
  }

  @Post("batches/:id/amortize")
  @Require("poultryBatches", "U")
  recordManualAmortization(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ManualAmortizeLpBatchDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.batchesService.recordManualAmortization(id, dto, user);
  }

  @Post("batches/:id/close-afkir")
  @Require("poultryAnalytics", "V")
  closeAfkir(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: CloseLpBatchAfkirDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.batchesService.closeAfkir(id, dto, user);
  }

  // ─── Tahap 2: Pencatatan Harian Kandang 2x/Hari (Offline-First) ───
  @Get("daily-logs")
  @Require("poultryDailyLogs", "L")
  listDailyLogs(
    @Query("batchId") batchId?: string,
    @Query("status") status?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @CurrentUser() user?: RequestUser,
  ) {
    return this.dailyLogsService.list(
      {
        batchId: batchId ? Number(batchId) : undefined,
        status,
        from,
        to,
      },
      user!,
    );
  }

  @Post("daily-logs")
  @Require("poultryDailyLogs", "C")
  upsertDailyLog(@Body() dto: CreateLpDailyLogDto, @CurrentUser() user: RequestUser) {
    return this.dailyLogsService.upsertDailyLog(dto, user);
  }

  // ─── Tahap 3: Sortir & Timbang Gudang (1 Ikat = 15 Kg) & Inventori ───
  @Get("warehouse-sortings")
  @Require("poultrySorting", "L")
  listSortings(
    @Query("batchId") batchId?: string,
    @Query("warehouseId") warehouseId?: string,
    @CurrentUser() user?: RequestUser,
  ) {
    return this.sortingService.list(
      {
        batchId: batchId ? Number(batchId) : undefined,
        warehouseId: warehouseId ? Number(warehouseId) : undefined,
      },
      user!,
    );
  }

  @Post("warehouse-sortings")
  @Require("poultrySorting", "C")
  confirmSorting(@Body() dto: CreateLpWarehouseSortingDto, @CurrentUser() user: RequestUser) {
    return this.sortingService.confirmSorting(dto, user);
  }

  @Get("inventory")
  @Require("poultryBatches", "L")
  getInventory(
    @Query("warehouseId") warehouseId?: string,
    @CurrentUser() user?: RequestUser,
  ) {
    return this.sortingService.getInventory(
      warehouseId ? Number(warehouseId) : undefined,
      user!,
    );
  }

  // ─── Tahap 4: Penjualan B2B (Nota Induk PO & SJ Parsial) ───
  @Get("sales-orders")
  @Require("poultrySales", "L")
  listSalesOrders(
    @Query("status") status?: string,
    @Query("customerId") customerId?: string,
    @CurrentUser() user?: RequestUser,
  ) {
    return this.salesService.listSalesOrders(
      {
        status,
        customerId: customerId ? Number(customerId) : undefined,
      },
      user!,
    );
  }

  @Post("sales-orders")
  @Require("poultrySales", "C")
  createSalesOrder(@Body() dto: CreateLpSalesOrderDto, @CurrentUser() user: RequestUser) {
    return this.salesService.createSalesOrder(dto, user);
  }

  @Get("delivery-notes")
  @Require("poultrySales", "L")
  listDeliveryNotes(
    @Query("salesOrderId") salesOrderId?: string,
    @Query("warehouseId") warehouseId?: string,
    @Query("arStatus") arStatus?: string,
    @CurrentUser() user?: RequestUser,
  ) {
    return this.salesService.listDeliveryNotes(
      {
        salesOrderId: salesOrderId ? Number(salesOrderId) : undefined,
        warehouseId: warehouseId ? Number(warehouseId) : undefined,
        arStatus,
      },
      user!,
    );
  }

  @Post("delivery-notes")
  @Require("poultrySales", "C")
  createDeliveryNote(@Body() dto: CreateLpDeliveryNoteDto, @CurrentUser() user: RequestUser) {
    return this.salesService.createDeliveryNote(dto, user);
  }

  @Get("sales/customer-receivables")
  @Require("poultrySales", "L")
  getCustomerReceivables() {
    return this.salesService.getCustomerReceivables();
  }

  @Get("sales/customer-credit/:customerId")
  @Require("poultrySales", "L")
  getCustomerCreditSummary(@Param("customerId", ParseIntPipe) customerId: number) {
    return this.salesService.getCustomerCreditSummary(customerId);
  }

  @Get("unit-settings")
  @Require("poultryBatches", "L")
  getUnitSettings() {
    return this.batchesService.getUnitSettings();
  }

  @Patch("unit-settings")
  @Require("poultryBatches", "U")
  updateUnitSettings(
    @Body() body: { eggsPerTray?: number; traysPerIkat?: number; kgPerIkat?: number },
    @CurrentUser() user: RequestUser,
  ) {
    return this.batchesService.updateUnitSettings(body, user);
  }

  // ─── Tahap 5: Analitik 1 Siklus & Gabungan Semua Flock ───
  @Get("analytics/overview")
  @Require("poultryAnalytics", "L")
  getOverviewAnalytics(
    @Query("status") status: "ACTIVE" | "ALL" | undefined,
    @CurrentUser() user: RequestUser,
  ) {
    return this.analyticsService.getOverviewAnalytics(user, status === "ALL" ? "ALL" : "ACTIVE");
  }

  @Get("batches/:id/analytics")
  @Require("poultryAnalytics", "L")
  getBatchAnalytics(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.analyticsService.getBatchAnalytics(id, user);
  }

  @Get("batches/:id/export-excel")
  @Require("poultryAnalytics", "E")
  async exportBatchExcel(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    const { buffer, fileName } = await this.analyticsService.exportBatchExcel(id, user);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(buffer);
  }

  @Get("batches/:id/export-pdf")
  @Require("poultryAnalytics", "E")
  async exportBatchPdf(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    const { buffer, fileName } = await this.analyticsService.exportBatchPdf(id, user);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.send(buffer);
  }
}
