import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, StreamableFile } from "@nestjs/common";
import { MovementsService } from "./movements.service.js";
import { SerialsService } from "./serials.service.js";
import { OpnameService } from "./opname.service.js";
import { ReservationsService } from "./reservations.service.js";
import { DamagesService } from "./damages.service.js";
import { StockPdfService } from "./stock-pdf.builder.js";
import {
  AddNonSerialStockDto,
  BulkDeleteSerialDto,
  CheckSerialDuplicatesDto,
  CreateSerialBatchDto,
  DamageCreateDto,
  DamageListQuery,
  DamageReplaceDto,
  DamageStatusDto,
  MovementListQuery,
  OpnameCreateDto,
  OpnameSubmitDto,
  ReservationCreateDto,
  ReservationListQuery,
  ReplaceSerialDto,
  SerialListQuery,
  SerialStatusDto,
  StockExportPdfQuery,
  SummaryQuery,
  TransferBatchDto,
  TransferDto,
  UpdateSerialDto,
  ValuateMovementDto,
} from "./dto.js";
import type { OpnameListQuery } from "./opname.service.js";
import { Require } from "../common/decorators/require-permission.decorator.js";
import { CurrentUser, type RequestUser } from "../common/decorators/current-user.decorator.js";
import { IsIn, IsInt, IsOptional } from "class-validator";
import { Type } from "class-transformer";
import { PageQuery } from "../common/dto/page-query.js";

class OpnameQuery extends PageQuery {
  @IsOptional() @IsIn(["DRAFT", "MENUNGGU_PERSETUJUAN", "DISETUJUI", "DITOLAK"])
  status?: "DRAFT" | "MENUNGGU_PERSETUJUAN" | "DISETUJUI" | "DITOLAK";

  @IsOptional() @Type(() => Number) @IsInt()
  warehouseId?: number;
}

@Controller("movements")
export class MovementsController {
  constructor(private readonly service: MovementsService) {}

  @Get()
  @Require("stock", "L")
  list(@Query() q: MovementListQuery) {
    return this.service.list(q);
  }

  @Post("transfer")
  @Require("stock", "C")
  transfer(@Body() dto: TransferDto, @CurrentUser() user: RequestUser) {
    return this.service.transfer(dto, user);
  }

  @Post("transfer-batch")
  @Require("stock", "C")
  transferBatch(@Body() dto: TransferBatchDto, @CurrentUser() user: RequestUser) {
    return this.service.transferBatch(dto, user);
  }

  @Post("stock-in")
  @Require("stock", "C")
  addNonSerialStock(@Body() dto: AddNonSerialStockDto, @CurrentUser() user: RequestUser) {
    return this.service.addNonSerialStock(dto, user);
  }

  @Get("pending-valuation")
  @Require("accounting", "L")
  pendingValuation() {
    return this.service.listPendingValuation();
  }

  @Post(":id/valuate")
  @Require("accounting", "C")
  valuate(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ValuateMovementDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.valuate(id, dto, user);
  }
}

@Controller("stock")
export class StockController {
  constructor(
    private readonly service: MovementsService,
    private readonly pdfService: StockPdfService,
  ) {}

  @Get("summary")
  @Require("stock", "L")
  summary(@Query() q: SummaryQuery) {
    return this.service.summary(q);
  }

  @Get("export-pdf")
  @Require("stock", "L")
  async exportPdf(
    @Query() q: StockExportPdfQuery,
    @CurrentUser() user: RequestUser,
  ): Promise<StreamableFile> {
    const { buffer, filename } = await this.pdfService.generateReportPdf(q, user);
    return new StreamableFile(buffer, {
      type: "application/pdf",
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @Get("export-excel")
  @Require("stock", "L")
  async exportExcel(
    @Query() q: StockExportPdfQuery,
    @CurrentUser() user: RequestUser,
  ): Promise<StreamableFile> {
    const { buffer, filename } = await this.pdfService.generateReportExcel(q, user);
    return new StreamableFile(buffer, {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      disposition: `attachment; filename="${filename}"`,
    });
  }
}

@Controller("serials")
export class SerialsController {
  constructor(private readonly service: SerialsService) {}

  @Get()
  @Require("stock", "L")
  list(@Query() q: SerialListQuery) {
    return this.service.list(q);
  }

  @Post("batch")
  @Require("stock", "C")
  createBatch(@Body() dto: CreateSerialBatchDto, @CurrentUser() user: RequestUser) {
    return this.service.createBatch(dto, user);
  }

  @Post("check-duplicates")
  @Require("stock", "L")
  checkDuplicates(@Body() dto: CheckSerialDuplicatesDto) {
    return this.service.checkDuplicates(dto);
  }

  @Get(":id")
  @Require("stock", "L")
  get(@Param("id", ParseIntPipe) id: number) {
    return this.service.get(id);
  }

  @Post(":id/status")
  @Require("stock", "U")
  setStatus(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: SerialStatusDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.setStatus(id, dto, user);
  }

  @Post(":id/cancel-reservation")
  @Require("stock", "U")
  cancelReservation(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.cancelReservation(id, user);
  }

  @Post(":id/replace")
  @Require("stock", "U")
  replace(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ReplaceSerialDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.replace(id, dto, user);
  }

  @Patch(":id")
  @Require("stock", "U")
  updateSn(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateSerialDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.updateSn(id, dto, user);
  }

  @Post("bulk-delete")
  @Require("stock", "A")
  bulkRemove(
    @Body() dto: BulkDeleteSerialDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.bulkRemove(dto.ids, user);
  }

  @Delete(":id")
  @Require("stock", "A")
  remove(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.remove(id, user);
  }
}

@Controller("opnames")
export class OpnamesController {
  constructor(private readonly service: OpnameService) {}

  @Get()
  @Require("stock", "L")
  list(@Query() q: OpnameQuery) {
    return this.service.list(q as OpnameListQuery);
  }

  @Get(":id")
  @Require("stock", "L")
  get(@Param("id", ParseIntPipe) id: number) {
    return this.service.get(id);
  }

  @Post()
  @Require("stock", "C")
  create(@Body() dto: OpnameCreateDto, @CurrentUser() user: RequestUser) {
    return this.service.create(dto, user);
  }

  @Post(":id/submit")
  @Require("stock", "U")
  submit(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: OpnameSubmitDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.submit(id, dto, user);
  }
}

@Controller("reservations")
export class ReservationsController {
  constructor(private readonly service: ReservationsService) {}

  @Get()
  @Require("stock", "L")
  list(@Query() q: ReservationListQuery) {
    return this.service.list(q);
  }

  @Post()
  @Require("stock", "C")
  create(@Body() dto: ReservationCreateDto, @CurrentUser() user: RequestUser) {
    return this.service.create(dto, user);
  }

  @Post(":id/release")
  @Require("stock", "U")
  release(@Param("id", ParseIntPipe) id: number) {
    return this.service.release(id);
  }
}

@Controller("damages")
export class DamagesController {
  constructor(private readonly service: DamagesService) {}

  @Get()
  @Require("stock", "L")
  list(@Query() q: DamageListQuery) {
    return this.service.list(q);
  }

  @Get(":id")
  @Require("stock", "L")
  get(@Param("id", ParseIntPipe) id: number) {
    return this.service.get(id);
  }

  @Post()
  @Require("stock", "C")
  create(@Body() dto: DamageCreateDto, @CurrentUser() user: RequestUser) {
    return this.service.create(dto, user);
  }

  @Patch(":id")
  @Require("stock", "U")
  update(@Param("id", ParseIntPipe) id: number, @Body() dto: DamageCreateDto) {
    return this.service.update(id, dto);
  }

  @Post(":id/status")
  @Require("stock", "U")
  setStatus(@Param("id", ParseIntPipe) id: number, @Body() dto: DamageStatusDto) {
    return this.service.setStatus(id, dto.status);
  }

  @Post(":id/replace")
  @Require("stock", "U")
  replace(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: DamageReplaceDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.receiveReplacement(id, dto, user);
  }

  @Delete(":id")
  @Require("stock", "U")
  remove(@Param("id", ParseIntPipe) id: number) {
    return this.service.remove(id);
  }
}
