import { Body, Controller, Delete, Get, Param, Post, Put } from "@nestjs/common";
import { IsArray, IsIn, IsObject, IsOptional, IsString, Matches, MinLength } from "class-validator";
import { SettingsService, type CompanyProfile } from "./settings.service.js";
import { DocumentTemplatesService, type UpsertDocumentTemplateInput } from "./document-templates.service.js";
import { Require } from "../common/decorators/require-permission.decorator.js";
import { CurrentUser, type RequestUser } from "../common/decorators/current-user.decorator.js";

class SetValueDto {
  @IsString()
  @MinLength(1)
  value!: string;

  @IsOptional()
  @IsString()
  description?: string;
}

class UpdateCompanyDto implements Partial<CompanyProfile> {
  @IsOptional() @IsString() name?: string;
  @IsOptional() @IsString() address?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() email?: string;
  @IsOptional() @IsString() website?: string;
  @IsOptional() @IsString() npwp?: string;
  @IsOptional() @IsString() bankName?: string;
  @IsOptional() @IsString() bankAccount?: string;
  @IsOptional() @IsString() bankHolder?: string;
  @IsOptional() @IsString() signatoryName?: string;
  @IsOptional() @IsString() signatoryTitle?: string;
  @IsOptional() @IsString() logoFileId?: string;
  @IsOptional() @IsString() stampFileId?: string;
  @IsOptional() @IsString() tagline?: string;
  @IsOptional() @IsString() city?: string;
  @IsOptional() @IsString() letterheadFileId?: string;
  @IsOptional() @IsString() poTerms?: string;
  @IsOptional() @IsString() @Matches(/^$|^#[0-9a-fA-F]{6}$/, { message: "Warna tema harus berformat hex #RRGGBB" }) accentColor?: string;
}

class SaveRoleDto {
  @IsString() @MinLength(1) code!: string;
  @IsString() @MinLength(1) name!: string;
  @IsOptional() @IsString() description?: string;
  @IsObject() permissions!: Record<string, string>;
}

class ApplyStandardDto {
  @IsOptional() @IsArray() @IsString({ each: true }) codes?: string[];
}

class UpsertDocumentTemplateDto implements UpsertDocumentTemplateInput {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() subtitle?: string;
  @IsOptional() @IsString() logoFileId?: string;
  @IsOptional() @IsString() letterheadFileId?: string;
  @IsOptional() @IsString() companyName?: string;
  @IsOptional() @IsString() companyAddress?: string;
  @IsOptional() @IsString() companyPhone?: string;
  @IsOptional() @IsString() companyEmail?: string;
  @IsOptional() @IsString() companyWebsite?: string;
  @IsOptional() @IsString() companyNpwp?: string;
  @IsOptional() @IsString() defaultNote?: string;
  @IsOptional()
  @IsString()
  @Matches(/^$|^#[0-9a-fA-F]{6}$/, { message: "Warna tema harus berformat hex #RRGGBB" })
  primaryColor?: string;
  @IsOptional() @IsString() numberFormat?: string;
  @IsOptional()
  @IsIn(["MONTHLY", "YEARLY", "NEVER"], { message: "Aturan reset harus MONTHLY, YEARLY, atau NEVER" })
  resetRule?: "MONTHLY" | "YEARLY" | "NEVER";
}

@Controller("settings")
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly docTemplates: DocumentTemplatesService,
  ) {}

  @Get("company")
  getCompany() {
    return this.settings.getCompanyProfile();
  }

  @Put("company")
  @Require("settings", "U")
  updateCompany(@Body() dto: UpdateCompanyDto, @CurrentUser() user: RequestUser) {
    return this.settings.updateCompanyProfile(dto, user);
  }

  @Get("doc-formats")
  getDocFormats() {
    return this.settings.getDocFormats();
  }

  @Put("doc-formats")
  @Require("settings", "U")
  updateDocFormats(@Body() formats: Record<string, string>, @CurrentUser() user: RequestUser) {
    return this.settings.updateDocFormats(formats, user);
  }

  @Get("template-notes")
  getTemplateNotes() {
    return this.settings.getTemplateNotes();
  }

  @Put("template-notes")
  @Require("settings", "U")
  updateTemplateNotes(@Body() notes: Record<string, string>, @CurrentUser() user: RequestUser) {
    return this.settings.updateTemplateNotes(notes, user);
  }

  @Get("document-templates")
  listDocumentTemplates() {
    return this.docTemplates.listAll();
  }

  @Get("document-templates/:docType")
  getDocumentTemplate(@Param("docType") docType: string) {
    return this.docTemplates.getByType(docType);
  }

  @Put("document-templates/:docType")
  @Require("settings", "U")
  updateDocumentTemplate(
    @Param("docType") docType: string,
    @Body() dto: UpsertDocumentTemplateDto,
    @CurrentUser() user: RequestUser,
  ) {
    return this.docTemplates.upsert(docType, dto, user);
  }

  @Post("document-templates/:docType/reset")
  @Require("settings", "U")
  resetDocumentTemplate(@Param("docType") docType: string, @CurrentUser() user: RequestUser) {
    return this.docTemplates.resetToDefault(docType, user);
  }

  @Get("roles")
  getRoles() {
    return this.settings.getRoles();
  }

  @Post("roles")
  @Require("settings", "U")
  createRole(@Body() dto: SaveRoleDto, @CurrentUser() user: RequestUser) {
    return this.settings.saveRole({ ...dto, description: dto.description ?? "", isSystem: false }, user, { isNew: true });
  }

  @Put("roles/:code")
  @Require("settings", "U")
  updateRole(@Param("code") code: string, @Body() dto: SaveRoleDto, @CurrentUser() user: RequestUser) {
    return this.settings.saveRole({ ...dto, code, description: dto.description ?? "", isSystem: false }, user);
  }

  /** Terapkan matriks hak akses standar ke peran bawaan (semua, atau kode tertentu). Peran kustom tidak disentuh. */
  @Post("roles/apply-standard")
  @Require("settings", "U")
  applyStandard(@Body() dto: ApplyStandardDto, @CurrentUser() user: RequestUser) {
    return this.settings.applyStandardRoles(dto.codes, user);
  }

  @Delete("roles/:code")
  @Require("settings", "U")
  deleteRole(@Param("code") code: string, @CurrentUser() user: RequestUser) {
    return this.settings.deleteRole(code, user);
  }

  @Get()
  @Require("settings", "L")
  list() {
    return this.settings.list();
  }

  @Put(":key")
  @Require("settings", "U")
  set(@Param("key") key: string, @Body() dto: SetValueDto, @CurrentUser() user: RequestUser) {
    return this.settings.set(key, dto.value, user, dto.description);
  }
}
