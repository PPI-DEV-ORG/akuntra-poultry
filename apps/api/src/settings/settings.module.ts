import { Global, Module } from "@nestjs/common";
import { SettingsService } from "./settings.service.js";
import { DocumentTemplatesService } from "./document-templates.service.js";
import { SettingsController } from "./settings.controller.js";

@Global()
@Module({
  providers: [SettingsService, DocumentTemplatesService],
  controllers: [SettingsController],
  exports: [SettingsService, DocumentTemplatesService],
})
export class SettingsModule {}
