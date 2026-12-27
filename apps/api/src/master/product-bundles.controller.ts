import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query } from "@nestjs/common";
import { ProductBundlesService } from "./product-bundles.service.js";
import { ListQuery, ProductBundleDto } from "./dto.js";
import { Require } from "../common/decorators/require-permission.decorator.js";
import { CurrentUser, type RequestUser } from "../common/decorators/current-user.decorator.js";

@Controller("product-bundles")
export class ProductBundlesController {
  constructor(private readonly service: ProductBundlesService) {}

  @Get()
  @Require("products", "L")
  list(@Query() q: ListQuery, @CurrentUser() user: RequestUser) {
    return this.service.list(q, user);
  }

  @Get("options")
  @Require("products", "L")
  options(@CurrentUser() user: RequestUser) {
    return this.service.options(user);
  }

  @Get(":id")
  @Require("products", "L")
  get(@Param("id", ParseIntPipe) id: number, @CurrentUser() user: RequestUser) {
    return this.service.get(id, user);
  }

  @Post()
  @Require("products", "C")
  create(@Body() dto: ProductBundleDto, @CurrentUser() user: RequestUser) {
    return this.service.create(dto, user);
  }

  @Patch(":id")
  @Require("products", "U")
  update(
    @Param("id", ParseIntPipe) id: number,
    @Body() dto: ProductBundleDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.service.update(id, dto, user);
  }

  @Delete(":id")
  @Require("products", "U")
  remove(@Param("id", ParseIntPipe) id: number) {
    return this.service.remove(id);
  }
}
