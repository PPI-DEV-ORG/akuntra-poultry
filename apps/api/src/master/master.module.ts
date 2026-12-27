import { Module } from "@nestjs/common";
import { CustomersService } from "./customers.service.js";
import { CustomersController } from "./customers.controller.js";
import { SuppliersService } from "./suppliers.service.js";
import { SuppliersController } from "./suppliers.controller.js";
import { ProductsService } from "./products.service.js";
import { ProductsController } from "./products.controller.js";
import { ProductBundlesService } from "./product-bundles.service.js";
import { ProductBundlesController } from "./product-bundles.controller.js";
import { CategoriesService, WarehousesService } from "./categories-warehouses.service.js";
import { ProductCategoriesController, WarehousesController } from "./categories-warehouses.controller.js";
import { LookupsService } from "./lookups.service.js";
import {
  CoaAccountsController,
  CostCentersController,
  DealTypesController,
  ExpenseCategoriesController,
  LeadSourcesController,
  LostReasonsController,
  ManualJournalsController,
  VisitActivityTypesController,
} from "./lookups.controller.js";

@Module({
  providers: [
    CustomersService,
    SuppliersService,
    ProductsService,
    ProductBundlesService,
    CategoriesService,
    WarehousesService,
    LookupsService,
  ],
  controllers: [
    CustomersController,
    SuppliersController,
    ProductsController,
    ProductBundlesController,
    ProductCategoriesController,
    WarehousesController,
    LeadSourcesController,
    LostReasonsController,
    DealTypesController,
    ExpenseCategoriesController,
    CostCentersController,
    VisitActivityTypesController,
    CoaAccountsController,
    ManualJournalsController,
  ],
  exports: [ProductsService, ProductBundlesService, SuppliersService, CustomersService, LookupsService],
})
export class MasterModule {}
