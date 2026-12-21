import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Query } from "@nestjs/common";
import { ClientPoService } from "./client-po.service.js";
import { ClientPoDirectSettlementDto, ClientPoDto, FinanceListQuery } from "./dto.js";
import { Require } from "../common/decorators/require-permission.decorator.js";
import { CurrentUser, type RequestUser } from "../common/decorators/current-user.decorator.js";
import { stripPricesForModule } from "../common/utils/price-privacy.js";

@Controller("client-po")
export class ClientPoController {
  constructor(private readonly service: ClientPoService) {}

  @Get()
  @Require("poClient", "L")
  async list(@Query() q: FinanceListQuery, @CurrentUser() user: RequestUser) {
    return stripPricesForModule(await this.service.list(q), user?.role, "po-client");
  }

  @Get("suggest-number")
  @Require("poClient", "L")
  suggestNumber() {
    return this.service.suggestNumber();
  }

  @Get(":id")
  @Require("poClient", "L")
  async get(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return stripPricesForModule(await this.service.get(id), user?.role, "po-client");
  }

  @Post()
  @Require("poClient", "C")
  create(@Body() dto: ClientPoDto, @CurrentUser() user: RequestUser) {
    return this.service.create(dto, user);
  }

  @Put(":id")
  @Require("poClient", "U")
  update(@Param("id", ParseIntPipe) id: number, @Body() dto: ClientPoDto, @CurrentUser() user: RequestUser) {
    return this.service.update(id, dto, user);
  }

  @Patch(":id")
  @Require("poClient", "U")
  patch(@Param("id", ParseIntPipe) id: number, @Body() dto: ClientPoDto, @CurrentUser() user: RequestUser) {
    return this.service.update(id, dto, user);
  }

  @Post(":id/direct-settlement")
  @Require("financeOut", "U")
  directSettlement(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ClientPoDirectSettlementDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.directSettlement(id, dto, user);
  }

  @Delete(":id")
  @Require("poClient", "U")
  remove(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.service.remove(id, user);
  }
}
