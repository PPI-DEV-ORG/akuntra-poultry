import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query } from "@nestjs/common";
import { RequestsService } from "./requests.service.js";
import { RequestDto, RequestListQuery, RequestStatusDto, UpdateRequestPaymentDto } from "./dto.js";
import { Require } from "../common/decorators/require-permission.decorator.js";
import { CurrentUser, type RequestUser } from "../common/decorators/current-user.decorator.js";
import { stripPricesForModule } from "../common/utils/price-privacy.js";

@Controller("requests")
export class RequestsController {
  constructor(private readonly service: RequestsService) {}

  @Get()
  @Require("requests", "L")
  async list(@Query() q: RequestListQuery, @CurrentUser() user: RequestUser) {
    return stripPricesForModule(await this.service.list(q, user), user?.role, "purchase-requests");
  }

  @Get("suggest-number")
  @Require("requests", "L")
  suggestNumber() {
    return this.service.suggestNumber();
  }

  @Get(":id")
  @Require("requests", "L")
  async get(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return stripPricesForModule(await this.service.get(id, user), user?.role, "purchase-requests");
  }

  @Get(":id/check-stock")
  @Require("requests", "U")
  checkStock(@Param("id", ParseIntPipe) id: number) {
    return this.service.checkStock(id);
  }

  @Post()
  @Require("requests", "C")
  create(@Body() dto: RequestDto, @CurrentUser() user: RequestUser) {
    return this.service.create(dto, user);
  }

  @Patch(":id")
  @Require("requests", "U")
  update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: RequestDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.update(id, dto, user);
  }

  @Post(":id/status")
  @Require("requests", "U")
  setStatus(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: RequestStatusDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.setStatus(id, dto, user);
  }

  @Patch(":id/payment")
  @Require("requests", "V")
  async updatePayment(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: UpdateRequestPaymentDto,
    @CurrentUser() user: RequestUser,
  ) {
    return stripPricesForModule(
      await this.service.updatePayment(id, dto, user),
      user?.role,
      "purchase-requests",
    );
  }

  @Delete(":id")
  @Require("requests", "U")
  remove(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.service.remove(id, user);
  }
}
