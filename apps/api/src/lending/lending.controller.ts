import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { Require } from "../common/decorators/require-permission.decorator.js";
import { CurrentUser, type RequestUser } from "../common/decorators/current-user.decorator.js";
import { LendingService } from "./lending.service.js";
import {
  CreateLendingDto,
  DecideExtensionDto,
  DecideLendingDto,
  HandoverLendingDto,
  LendingListQueryDto,
  RecordReturnDto,
  RequestExtensionDto,
  UpdateLendingDto,
} from "./dto.js";

@Controller("lending")
export class LendingController {
  constructor(private readonly service: LendingService) {}

  @Get()
  @Require("lending", "L")
  list(@Query() q: LendingListQueryDto, @CurrentUser() user: RequestUser) {
    return this.service.list(q, user);
  }

  @Get("dashboard")
  @Require("lending", "L")
  dashboard(@CurrentUser() user: RequestUser) {
    return this.service.getDashboardSummary(user);
  }

  @Get("export/pdf")
  @Require("lending", "E")
  async exportPdf(
    @Query() q: LendingListQueryDto,
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    const out = await this.service.exportReport("pdf", q, user);
    res.setHeader("Content-Type", out.mimeType);
    res.setHeader("Content-Length", out.buffer.length);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(out.filename)}"`);
    res.end(out.buffer);
  }

  @Get("export/excel")
  @Require("lending", "E")
  async exportExcel(
    @Query() q: LendingListQueryDto,
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    const out = await this.service.exportReport("excel", q, user);
    res.setHeader("Content-Type", out.mimeType);
    res.setHeader("Content-Length", out.buffer.length);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(out.filename)}"`);
    res.end(out.buffer);
  }

  @Get(":id")
  @Require("lending", "L")
  findOne(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.service.findOne(id, user);
  }

  @Get(":id/pdf")
  @Require("lending", "L")
  async receiptPdf(
    @Param("id", ParseIntPipe) id: number,
    @CurrentUser() user: RequestUser,
    @Res() res: Response,
  ) {
    const out = await this.service.generateReceiptPdf(id, user);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Length", out.buffer.length);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(out.filename)}"`);
    res.end(out.buffer);
  }

  @Post()
  @Require("lending", "C")
  create(@Body() dto: CreateLendingDto, @CurrentUser() user: RequestUser) {
    return this.service.create(dto, user);
  }

  @Put(":id")
  @Require("lending", "C")
  update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateLendingDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.update(id, dto, user);
  }

  @Delete(":id")
  @Require("lending", "C")
  remove(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.service.remove(id, user);
  }

  @Post(":id/submit")
  @Require("lending", "C")
  submit(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.service.submit(id, user);
  }

  @Post(":id/approve")
  @Require("lending", "V")
  approve(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.service.approve(id, user);
  }

  @Post(":id/reject")
  @Require("lending", "V")
  reject(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: DecideLendingDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.reject(id, dto, user);
  }

  @Post(":id/handover")
  @Require("lending", "U")
  handover(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: HandoverLendingDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.handover(id, dto, user);
  }

  @Post(":id/returns")
  @Require("lending", "U")
  recordReturn(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: RecordReturnDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.recordReturn(id, dto, user);
  }

  @Post(":id/extensions")
  @Require("lending", "C")
  requestExtension(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: RequestExtensionDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.requestExtension(id, dto, user);
  }

  @Post(":id/extensions/:extId/decide")
  @Require("lending", "V")
  decideExtension(
    @Param("id", ParseIntPipe) id: number,
    @Param("extId", ParseIntPipe) extId: number,
    @Body() dto: DecideExtensionDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.decideExtension(id, extId, dto, user);
  }

  @Post(":id/attachments")
  @Require("lending", "C")
  addAttachment(
    @Param("id", ParseIntPipe) id: number,
    @Body() body: { fileId: number; category?: "handover" | "supporting" },
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.addAttachment(id, body, user);
  }

  @Post(":id/remind")
  @Require("lending", "U")
  remind(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.service.sendManualReminder(id, user);
  }
}
