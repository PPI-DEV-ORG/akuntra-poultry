import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { PostingService } from "../accounting/posting.service.js";
import { MappingService } from "../accounting/mapping.service.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { round } from "../accounting/accounting.types.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import {
  addCalendarDaysIso,
  calcBatchAmortizationParams,
  calcCyclePhaseAndAgeWeeks,
  calcDepletionRebalance,
  calcMovingAvgInbound,
  calcRemainingProductiveDays,
  normalizePoultryUnitSettings,
  parseBusinessDate,
  round2,
  round4,
  todayWibIso,
  toIsoDate,
} from "./poultry.calc.js";
import { POULTRY_MAPPING_KEYS, PoultryPostingRules } from "./poultry-posting.rules.js";
import { stripPoultryPrices } from "./poultry-privacy.util.js";
import type {
  CloseLpBatchAfkirDto,
  CreateLpBatchDto,
  CreateLpCoopDto,
  UpdateLpCoopDto,
  CreateLpDepletionEventDto,
  CreateLpStrainDto,
  ManualAmortizeLpBatchDto,
  UpdateFlockNumberSettingsDto,
  UpdateLpBatchScheduleDto,
  UpdateLpStrainDto,
} from "./dto.js";

const DEFAULT_FLOCK_SETTINGS = { prefix: "FLOCK-", digits: 4, nextNumber: 1 };

@Injectable()
export class PoultryBatchesService implements OnModuleInit, OnModuleDestroy {
  private amortTimer: ReturnType<typeof setInterval> | null = null;
  private lastAutoAmortDate = "";

  constructor(
    private readonly prisma: PrismaService,
    private readonly postingService: PostingService,
    private readonly mappingService: MappingService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit() {
    // Cek berkala setiap 30 menit; jalankan auto-amortisasi harian bila WIB >= 23:55 atau catch-up hari sebelumnya
    this.amortTimer = setInterval(() => {
      void this.checkAndRunDailyAutoAmortization().catch(() => {});
    }, 30 * 60 * 1000);
  }

  onModuleDestroy() {
    if (this.amortTimer) {
      clearInterval(this.amortTimer);
      this.amortTimer = null;
    }
  }

  private async checkAndRunDailyAutoAmortization() {
    const now = new Date();
    const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
    const todayIso = wib.toISOString().slice(0, 10);
    const hh = wib.getUTCHours();
    const mm = wib.getUTCMinutes();
    if ((hh > 23 || (hh === 23 && mm >= 55)) && this.lastAutoAmortDate !== todayIso) {
      await this.runAutoAmortization(todayIso);
      this.lastAutoAmortDate = todayIso;
    }
  }

  async listStrains() {
    return this.prisma.main.lpStrain.findMany({
      include: { _count: { select: { batches: true } } },
      orderBy: [{ status: "asc" }, { name: "asc" }],
    });
  }

  async createStrain(dto: CreateLpStrainDto, user: RequestUser) {
    const code = dto.code.trim().toUpperCase();
    const dup = await this.prisma.main.lpStrain.findUnique({ where: { code } });
    if (dup) throw new ConflictException(`Kode strain "${code}" sudah terdaftar.`);
    const created = await this.prisma.main.lpStrain.create({
      data: {
        code,
        name: dto.name.trim(),
        standardHdpPct: dto.standardHdpPct ?? null,
        standardFeedGrPerBird: dto.standardFeedGrPerBird ?? null,
        notes: dto.notes?.trim() || null,
      },
    });
    await this.auditService.log({
      actor: user,
      action: "CREATE",
      entityType: "lp-strain",
      entityId: created.id,
      detail: `Tambah strain ayam ${created.code} (${created.name})`,
    });
    return created;
  }

  async updateStrain(id: number, dto: UpdateLpStrainDto, user: RequestUser) {
    const existing = await this.prisma.main.lpStrain.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException(`Strain #${id} tidak ditemukan.`);
    const nextCode = dto.code?.trim().toUpperCase();
    if (nextCode && nextCode !== existing.code) {
      const dup = await this.prisma.main.lpStrain.findUnique({ where: { code: nextCode } });
      if (dup) throw new ConflictException(`Kode strain "${nextCode}" sudah digunakan.`);
    }
    const updated = await this.prisma.main.lpStrain.update({
      where: { id },
      data: {
        ...(nextCode ? { code: nextCode } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.standardHdpPct !== undefined ? { standardHdpPct: dto.standardHdpPct } : {}),
        ...(dto.standardFeedGrPerBird !== undefined ? { standardFeedGrPerBird: dto.standardFeedGrPerBird } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
      },
    });
    await this.auditService.log({
      actor: user,
      action: "UPDATE",
      entityType: "lp-strain",
      entityId: updated.id,
      detail: `Ubah strain ayam ${updated.code} (${updated.name})`,
    });
    return updated;
  }

  async deleteStrain(id: number, user: RequestUser) {
    const existing = await this.prisma.main.lpStrain.findUnique({
      where: { id },
      include: { _count: { select: { batches: true } } },
    });
    if (!existing) throw new NotFoundException(`Strain #${id} tidak ditemukan.`);
    if (existing._count.batches > 0) {
      throw new BadRequestException("Strain sudah digunakan pada batch; nonaktifkan saja.");
    }
    await this.prisma.main.lpStrain.delete({ where: { id } });
    await this.auditService.log({
      actor: user,
      action: "DELETE",
      entityType: "lp-strain",
      entityId: id,
      detail: `Hapus strain ayam ${existing.code}`,
    });
    return { ok: true };
  }

  async getFlockNumberSettings() {
    const row = await this.prisma.main.systemSetting?.findUnique({
      where: { key: "poultry.flockNumberSettings" },
    });
    if (!row?.value) return { ...DEFAULT_FLOCK_SETTINGS };
    try {
      const parsed = JSON.parse(row.value);
      return {
        prefix: typeof parsed.prefix === "string" && parsed.prefix.trim() ? parsed.prefix.trim().toUpperCase() : "FLOCK-",
        digits: Math.max(1, Math.min(8, Number(parsed.digits) || 4)),
        nextNumber: Math.max(1, Number(parsed.nextNumber) || 1),
      };
    } catch {
      return { ...DEFAULT_FLOCK_SETTINGS };
    }
  }

  async updateFlockNumberSettings(dto: UpdateFlockNumberSettingsDto, user: RequestUser) {
    const cur = await this.getFlockNumberSettings();
    const next = {
      prefix: dto.prefix?.trim() ? dto.prefix.trim().toUpperCase() : cur.prefix,
      digits: dto.digits ? Math.max(1, Math.min(8, dto.digits)) : cur.digits,
      nextNumber: dto.nextNumber ? Math.max(1, dto.nextNumber) : cur.nextNumber,
    };
    await this.prisma.main.systemSetting.upsert({
      where: { key: "poultry.flockNumberSettings" },
      create: { key: "poultry.flockNumberSettings", value: JSON.stringify(next), updatedById: user.id },
      update: { value: JSON.stringify(next), updatedById: user.id },
    });
    await this.auditService.log({
      actor: user,
      action: "UPDATE",
      entityType: "poultry-flock-number-settings",
      entityId: 0,
      detail: `Ubah format nomor flock: ${next.prefix}${String(next.nextNumber).padStart(next.digits, "0")}`,
    });
    return next;
  }

  async suggestBatchCode() {
    const cfg = await this.getFlockNumberSettings();
    let seq = cfg.nextNumber;
    for (let i = 0; i < 100; i += 1) {
      const candidate = `${cfg.prefix}${String(seq).padStart(cfg.digits, "0")}`;
      const exists = await this.prisma.main.lpBatch.findUnique({ where: { batchCode: candidate } });
      if (!exists) return { batchCode: candidate, nextNumber: seq };
      seq += 1;
    }
    return { batchCode: `${cfg.prefix}${Date.now()}`, nextNumber: seq };
  }

  async listCoops() {
    return this.prisma.main.lpCoop.findMany({
      include: {
        warehouse: { select: { id: true, name: true, city: true } },
        _count: { select: { batches: true } },
      },
      orderBy: [{ status: "asc" }, { code: "asc" }],
    });
  }

  async createCoop(dto: CreateLpCoopDto, user: RequestUser) {
    const code = dto.code.trim().toUpperCase();
    const existing = await this.prisma.main.lpCoop.findUnique({ where: { code } });
    if (existing) {
      throw new ConflictException(`Kode kandang "${code}" sudah digunakan.`);
    }
    const coop = await this.prisma.main.lpCoop.create({
      data: {
        code,
        name: dto.name.trim(),
        capacityBirds: dto.capacityBirds ?? 5000,
        warehouseId: dto.warehouseId ?? null,
        notes: dto.notes?.trim() || null,
      },
      include: { warehouse: { select: { id: true, name: true } } },
    });
    await this.auditService.log({
      actor: user,
      action: "CREATE",
      entityType: "lp-coop",
      entityId: coop.id,
      detail: `Tambah kandang ${coop.code} (${coop.name})`,
    });
    return coop;
  }

  async updateCoop(id: number, dto: UpdateLpCoopDto, user: RequestUser) {
    const existing = await this.prisma.main.lpCoop.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException(`Kandang #${id} tidak ditemukan.`);
    const nextCode = dto.code?.trim().toUpperCase();
    if (nextCode && nextCode !== existing.code) {
      const dup = await this.prisma.main.lpCoop.findUnique({ where: { code: nextCode } });
      if (dup) throw new ConflictException(`Kode kandang "${nextCode}" sudah digunakan.`);
    }
    const updated = await this.prisma.main.lpCoop.update({
      where: { id },
      data: {
        ...(nextCode ? { code: nextCode } : {}),
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.capacityBirds !== undefined ? { capacityBirds: dto.capacityBirds } : {}),
        ...(dto.warehouseId !== undefined ? { warehouseId: dto.warehouseId } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
      },
      include: { warehouse: { select: { id: true, name: true } } },
    });
    await this.auditService.log({
      actor: user,
      action: "UPDATE",
      entityType: "lp-coop",
      entityId: updated.id,
      detail: `Ubah kandang ${updated.code} (${updated.name})`,
    });
    return updated;
  }

  async deleteCoop(id: number, user: RequestUser) {
    const existing = await this.prisma.main.lpCoop.findUnique({
      where: { id },
      include: { _count: { select: { batches: true } } },
    });
    if (!existing) throw new NotFoundException(`Kandang #${id} tidak ditemukan.`);
    if (existing._count.batches > 0) {
      throw new BadRequestException("Kandang sudah memiliki riwayat batch; nonaktifkan saja.");
    }
    await this.prisma.main.lpCoop.delete({ where: { id } });
    await this.auditService.log({
      actor: user,
      action: "DELETE",
      entityType: "lp-coop",
      entityId: id,
      detail: `Hapus kandang ${existing.code}`,
    });
    return { ok: true };
  }

  async listBatches(user: RequestUser) {
    const rows = await this.prisma.main.lpBatch.findMany({
      include: {
        coop: { select: { id: true, code: true, name: true } },
        strain: { select: { id: true, code: true, name: true } },
        warehouse: { select: { id: true, name: true } },
        feedProduct: { select: { id: true, sku: true, name: true, unit: true, weightPerUnitKg: true } },
        supplier: { select: { id: true, name: true } },
        disposal: true,
        _count: { select: { dailyLogs: true, sortings: true, depletionEvents: true } },
      },
      orderBy: [{ status: "asc" }, { intakeDate: "desc" }, { id: "desc" }],
    });

    const today = todayWibIso();
    const enriched = rows.map((b) => {
      const { ageWeeks, cyclePhase } = calcCyclePhaseAndAgeWeeks({
        intakeDateIso: toIsoDate(b.intakeDate),
        targetDateIso: today,
        weekIntake: b.weekIntake,
        weekAdaptStart: b.weekAdaptStart,
        weekAdaptEnd: b.weekAdaptEnd,
        weekPeakStart: b.weekPeakStart,
        weekPeakEnd: b.weekPeakEnd,
      });
      const netOriginalCost = round2(Number(b.totalPulletCost) - Number(b.writtenOffAssetCost));
      const netAccumAmort = round2(Number(b.accumulatedAmort) - Number(b.writtenOffAccumAmort));
      const remainingBookValue = round2(Math.max(0, netOriginalCost - netAccumAmort));
      return {
        ...b,
        currentAgeWeeks: ageWeeks,
        currentCyclePhase: cyclePhase,
        netOriginalCost,
        netAccumAmort,
        remainingBookValue,
      };
    });

    return stripPoultryPrices(enriched, user.role, "poultryBatches");
  }

  async getBatch(id: number, user: RequestUser) {
    const batch = await this.prisma.main.lpBatch.findUnique({
      where: { id },
      include: {
        coop: { select: { id: true, code: true, name: true } },
        strain: { select: { id: true, code: true, name: true } },
        warehouse: { select: { id: true, name: true } },
        feedProduct: { select: { id: true, sku: true, name: true, unit: true, weightPerUnitKg: true } },
        supplier: { select: { id: true, name: true } },
        scheduleHistories: { orderBy: { createdAt: "desc" } },
        depletionEvents: {
          orderBy: { eventDate: "desc" },
          include: {
            customer: { select: { id: true, name: true } },
            invoiceOut: { select: { id: true, number: true, status: true, total: true } },
          },
        },
        disposal: {
          include: {
            customer: { select: { id: true, name: true } },
            invoiceOut: { select: { id: true, number: true, status: true, total: true } },
          },
        },
      },
    });
    if (!batch) {
      throw new NotFoundException(`Batch poultry #${id} tidak ditemukan.`);
    }

    const { ageWeeks, cyclePhase } = calcCyclePhaseAndAgeWeeks({
      intakeDateIso: toIsoDate(batch.intakeDate),
      targetDateIso: todayWibIso(),
      weekIntake: batch.weekIntake,
      weekAdaptStart: batch.weekAdaptStart,
      weekAdaptEnd: batch.weekAdaptEnd,
      weekPeakStart: batch.weekPeakStart,
      weekPeakEnd: batch.weekPeakEnd,
    });
    const netOriginalCost = round2(Number(batch.totalPulletCost) - Number(batch.writtenOffAssetCost));
    const netAccumAmort = round2(Number(batch.accumulatedAmort) - Number(batch.writtenOffAccumAmort));
    const remainingBookValue = round2(Math.max(0, netOriginalCost - netAccumAmort));

    return stripPoultryPrices(
      {
        ...batch,
        currentAgeWeeks: ageWeeks,
        currentCyclePhase: cyclePhase,
        netOriginalCost,
        netAccumAmort,
        remainingBookValue,
      },
      user.role,
      "poultryBatches",
    );
  }

  /**
   * Tahap 1: Setup Batch Pullet Masuk (W13) + Posting EVT-01 + Saldo Awal Pakan (opsional)
   */
  async createBatch(dto: CreateLpBatchDto, user: RequestUser) {
    const suggested = !dto.batchCode?.trim() ? await this.suggestBatchCode() : null;
    const batchCode = (dto.batchCode?.trim() || suggested?.batchCode || `FLOCK-${Date.now()}`).toUpperCase();
    const weekIntake = dto.weekIntake ?? 13;
    const weekAdaptStart = dto.weekAdaptStart ?? 17;
    const weekAdaptEnd = dto.weekAdaptEnd ?? 23;
    const weekPeakStart = dto.weekPeakStart ?? 24;
    const weekPeakEnd = dto.weekPeakEnd ?? 110;

    let resolvedStrainName = dto.strainType?.trim() || null;
    if (dto.strainId) {
      const strainRow = await this.prisma.main.lpStrain.findUnique({ where: { id: dto.strainId } });
      if (!strainRow) throw new NotFoundException(`Strain #${dto.strainId} tidak ditemukan.`);
      resolvedStrainName = strainRow.name;
    }

    if (weekAdaptStart > weekAdaptEnd) {
      throw new BadRequestException("Minggu awal adaptasi tidak boleh lebih besar dari minggu akhir adaptasi.");
    }
    if (weekPeakStart > weekPeakEnd) {
      throw new BadRequestException("Minggu awal puncak tidak boleh lebih besar dari minggu akhir puncak.");
    }
    if (weekAdaptEnd >= weekPeakStart) {
      throw new BadRequestException("Minggu akhir adaptasi harus sebelum minggu awal puncak/amortisasi.");
    }
    if (dto.estSalvageBirds > dto.initPopulation) {
      throw new BadRequestException("Estimasi jumlah ekor afkir tidak boleh melebihi populasi awal.");
    }

    const existing = await this.prisma.main.lpBatch.findUnique({ where: { batchCode } });
    if (existing) {
      throw new ConflictException(`Kode batch "${batchCode}" sudah terdaftar.`);
    }

    const wh = await this.prisma.main.warehouse.findUnique({ where: { id: dto.warehouseId } });
    if (!wh) {
      throw new NotFoundException(`Gudang #${dto.warehouseId} tidak ditemukan.`);
    }

    const params = calcBatchAmortizationParams({
      initPopulation: dto.initPopulation,
      pulletUnitCost: dto.pulletUnitCost,
      estSalvageBirds: dto.estSalvageBirds,
      estSalvagePrice: dto.estSalvagePrice,
      estSalvageValueOverride: dto.estSalvageValueOverride,
      weekPeakStart,
      weekPeakEnd,
    });

    const effectiveDailyAmort =
      dto.dailyAmortAmountOverride && dto.dailyAmortAmountOverride > 0
        ? round2(dto.dailyAmortAmountOverride)
        : params.dailyAmortAmount;

    const intakeDate = parseBusinessDate(dto.intakeDate);
    const acquisitionMode = dto.acquisitionMode ?? "PAYABLE";
    const accMap = await this.mappingService.getAll();

    const result = await this.prisma.main.$transaction(async (tx) => {
      const batch = await tx.lpBatch.create({
        data: {
          batchCode,
          strainId: dto.strainId ?? null,
          strainType: resolvedStrainName,
          coopName: dto.coopName.trim(),
          coopId: dto.coopId ?? null,
          warehouseId: dto.warehouseId,
          feedProductId: dto.feedProductId ?? null,
          supplierId: dto.supplierId ?? null,
          intakeDate,
          initPopulation: dto.initPopulation,
          livePopulation: dto.initPopulation,
          pulletUnitCost: dto.pulletUnitCost,
          totalPulletCost: params.totalPulletCost,
          estSalvageBirds: dto.estSalvageBirds,
          estSalvagePrice: dto.estSalvagePrice,
          estSalvageValue: params.estSalvageValue,
          depreciableBase: params.depreciableBase,
          weekIntake,
          weekAdaptStart,
          weekAdaptEnd,
          weekPeakStart,
          weekPeakEnd,
          productiveDays: params.productiveDays,
          dailyAmortAmount: effectiveDailyAmort,
          accumulatedAmort: 0,
          writtenOffAssetCost: 0,
          writtenOffAccumAmort: 0,
          acquisitionMode,
          acquisitionAccountCode: dto.acquisitionAccountCode?.trim() || null,
          status: "ACTIVE",
          notes: dto.notes?.trim() || null,
          createdById: user.id,
        },
      });

      const evt01Lines = PoultryPostingRules.buildPulletIntakeLines(
        {
          batchCode,
          totalPulletCost: params.totalPulletCost,
          acquisitionMode,
          acquisitionAccountCode: dto.acquisitionAccountCode,
          supplierId: dto.supplierId,
        },
        accMap,
      );

      let journalId: number | null = null;
      if (evt01Lines.length >= 2) {
        const journal = await this.postingService.post(
          {
            date: intakeDate,
            source: "POULTRY_BATCH_INTAKE",
            sourceType: "LpBatch",
            sourceId: batch.id,
            event: "evt-01",
            refNo: batchCode,
            memo: `Setup Batch Pullet ${batchCode} (${dto.initPopulation} ekor)`,
            createdById: user.id,
            lines: evt01Lines,
          },
          tx,
        );
        journalId = journal?.id ?? null;
        if (journalId) {
          await tx.lpBatch.update({
            where: { id: batch.id },
            data: { intakeJournalEntryId: journalId },
          });
        }
      }

      // Catat InvoiceIn untuk pembelian ayam (PAYABLE / CASH) agar muncul di daftar tagihan/pembayaran Keuangan
      if ((acquisitionMode === "PAYABLE" || acquisitionMode === "CASH") && params.totalPulletCost > 0) {
        let resolvedSupplierId = dto.supplierId ?? null;
        if (!resolvedSupplierId) {
          const fallbackSup =
            (await tx.supplier.findFirst({
              where: { status: "AKTIF" },
              orderBy: { id: "asc" },
            })) ??
            (await tx.supplier.findFirst({ orderBy: { id: "asc" } }));
          if (fallbackSup) {
            resolvedSupplierId = fallbackSup.id;
          } else {
            const directSup = await tx.supplier.create({
              data: {
                name: "Pembelian Langsung / Non-Vendor",
                status: "AKTIF",
                notes: "Vendor default otomatis untuk pembelian pullet / tagihan langsung",
              },
            });
            resolvedSupplierId = directSup.id;
          }
        }
        const dueDate = parseBusinessDate(addCalendarDaysIso(dto.intakeDate, 30));
        const pulletLabel = `Ayam Pullet Layer${resolvedStrainName ? ` (${resolvedStrainName})` : ""} — ${batchCode}`;
        await tx.invoiceIn.create({
          data: {
            number: `INV-LP-${batchCode}`,
            supplierId: resolvedSupplierId,
            amount: params.totalPulletCost,
            ppn: 0,
            total: params.totalPulletCost,
            paidAmount: acquisitionMode === "CASH" ? params.totalPulletCost : 0,
            dueDate,
            date: intakeDate,
            status: acquisitionMode === "CASH" ? "PAID" : "UNPAID",
            category: "POULTRY_PULLET",
            debitAccount: accMap[POULTRY_MAPPING_KEYS.BIO_ASSET] ?? "1510",
            items: [
              {
                productId: null,
                item: pulletLabel,
                name: pulletLabel,
                qty: dto.initPopulation,
                unit: "ekor",
                price: dto.pulletUnitCost,
                subtotal: params.totalPulletCost,
                total: params.totalPulletCost,
              },
            ],
            notes: `Pembelian Pullet Batch ${batchCode} (${dto.initPopulation} ekor) — ${acquisitionMode === "CASH" ? "Lunas Tunai/Transfer" : "Hutang Supplier"}`,
          },
        });
      }

      // Saldo awal pakan opsional saat setup batch
      if (dto.feedProductId && (dto.openingFeedKg ?? 0) > 0) {
        const openKg = round4(dto.openingFeedKg ?? 0);
        const openCostPerKg = round4(dto.openingFeedCostPerKg ?? 0);
        const openTotal = round2(openKg * openCostPerKg);
        const curBal = await tx.lpFeedBalance.findUnique({
          where: {
            warehouseId_productId: { warehouseId: dto.warehouseId, productId: dto.feedProductId },
          },
        });
        const nextAvg = calcMovingAvgInbound({
          currentQtyKg: Number(curBal?.qtyKg ?? 0),
          currentTotalValue: Number(curBal?.totalValue ?? 0),
          inboundQtyKg: openKg,
          inboundTotalValue: openTotal,
        });
        await tx.lpFeedBalance.upsert({
          where: {
            warehouseId_productId: { warehouseId: dto.warehouseId, productId: dto.feedProductId },
          },
          create: {
            warehouseId: dto.warehouseId,
            productId: dto.feedProductId,
            qtyKg: nextAvg.newQtyKg,
            movingAvgCostPerKg: nextAvg.newAvgCostPerKg,
            totalValue: nextAvg.newTotalValue,
          },
          update: {
            qtyKg: nextAvg.newQtyKg,
            movingAvgCostPerKg: nextAvg.newAvgCostPerKg,
            totalValue: nextAvg.newTotalValue,
          },
        });
        await tx.lpFeedMovement.create({
          data: {
            warehouseId: dto.warehouseId,
            productId: dto.feedProductId,
            movementDate: intakeDate,
            type: "OPENING_IN",
            qtyKg: openKg,
            unitCostPerKg: openCostPerKg,
            totalValue: openTotal,
            refType: "LpBatch",
            refId: batch.id,
            notes: `Saldo awal pakan batch ${batchCode}`,
            createdById: user.id,
          },
        });
      }

      return { ...batch, intakeJournalEntryId: journalId };
    });

    await this.auditService.log({
      actor: user,
      action: "CREATE",
      entityType: "lp-batch",
      entityId: result.id,
      detail: `Setup Batch ${batchCode} (${dto.initPopulation} ekor, amortisasi Rp ${params.dailyAmortAmount}/hr)`,
    });

    return stripPoultryPrices(result, user.role, "poultryBatches");
  }

  /** Ubah jadwal rentang minggu Adaptasi & Puncak secara dinamis + hitung ulang sisa amortisasi harian */
  async updateSchedule(id: number, dto: UpdateLpBatchScheduleDto, user: RequestUser) {
    const batch = await this.prisma.main.lpBatch.findUnique({ where: { id } });
    if (!batch) {
      throw new NotFoundException(`Batch poultry #${id} tidak ditemukan.`);
    }
    if (batch.status === "CLOSED") {
      throw new BadRequestException("Batch sudah ditutup (CLOSED) dan jadwalnya tidak dapat diubah.");
    }
    if (dto.weekAdaptStart > dto.weekAdaptEnd || dto.weekPeakStart > dto.weekPeakEnd) {
      throw new BadRequestException("Rentang minggu adaptasi atau puncak tidak valid.");
    }
    if (dto.weekAdaptEnd >= dto.weekPeakStart) {
      throw new BadRequestException("Minggu akhir adaptasi harus sebelum minggu awal puncak.");
    }

    const productiveDays = Math.max(1, dto.weekPeakEnd - dto.weekPeakStart + 1) * 7;
    const remainingDays = calcRemainingProductiveDays({
      intakeDateIso: toIsoDate(batch.intakeDate),
      asOfDateIso: todayWibIso(),
      weekIntake: batch.weekIntake,
      weekPeakStart: dto.weekPeakStart,
      weekPeakEnd: dto.weekPeakEnd,
    });
    const netAccumAmort = round2(Number(batch.accumulatedAmort) - Number(batch.writtenOffAccumAmort));
    const remainingDepreciable = Math.max(0, round2(Number(batch.depreciableBase) - netAccumAmort));
    const newDailyAmort = round2(remainingDepreciable / remainingDays);

    const updated = await this.prisma.main.$transaction(async (tx) => {
      await tx.lpBatchScheduleHistory.create({
        data: {
          batchId: batch.id,
          oldWeekAdaptStart: batch.weekAdaptStart,
          oldWeekAdaptEnd: batch.weekAdaptEnd,
          oldWeekPeakStart: batch.weekPeakStart,
          oldWeekPeakEnd: batch.weekPeakEnd,
          newWeekAdaptStart: dto.weekAdaptStart,
          newWeekAdaptEnd: dto.weekAdaptEnd,
          newWeekPeakStart: dto.weekPeakStart,
          newWeekPeakEnd: dto.weekPeakEnd,
          oldDailyAmortAmount: batch.dailyAmortAmount,
          newDailyAmortAmount: newDailyAmort,
          reason: dto.reason?.trim() || null,
          changedById: user.id,
        },
      });

      return tx.lpBatch.update({
        where: { id: batch.id },
        data: {
          weekAdaptStart: dto.weekAdaptStart,
          weekAdaptEnd: dto.weekAdaptEnd,
          weekPeakStart: dto.weekPeakStart,
          weekPeakEnd: dto.weekPeakEnd,
          productiveDays,
          dailyAmortAmount: newDailyAmort,
        },
      });
    });

    await this.auditService.log({
      actor: user,
      action: "UPDATE_SCHEDULE",
      entityType: "lp-batch",
      entityId: batch.id,
      detail: `Ubah jadwal ${batch.batchCode}: Puncak W${dto.weekPeakStart}-W${dto.weekPeakEnd}, amortisasi baru Rp ${newDailyAmort}/hr`,
    });

    return stripPoultryPrices(updated, user.role, "poultryBatches");
  }

  /**
   * Addendum #6 (EVT-06): Write-Off Mortalitas Abnormal (Wabah) atau Afkir Parsial Sebelum W110.
   * Mengurangi proporsional 1510 & 1511, menghitung ulang nilai sisa & amortisasi harian sisa periode.
   */
  async recordDepletionEvent(batchId: number, dto: CreateLpDepletionEventDto, user: RequestUser) {
    const batch = await this.prisma.main.lpBatch.findUnique({ where: { id: batchId } });
    if (!batch) {
      throw new NotFoundException(`Batch poultry #${batchId} tidak ditemukan.`);
    }
    if (batch.status === "CLOSED") {
      throw new BadRequestException("Batch sudah berstatus CLOSED.");
    }
    if (dto.affectedBirds > batch.livePopulation) {
      throw new BadRequestException(
        `Jumlah ayam terdampak (${dto.affectedBirds} ekor) melebihi populasi hidup saat ini (${batch.livePopulation} ekor).`,
      );
    }
    if (dto.eventType === "PARTIAL_CULL_SALE" && (dto.salePricePerBird == null || dto.salePricePerBird < 0)) {
      throw new BadRequestException("Harga jual per ekor wajib diisi untuk Afkir Parsial.");
    }

    const eventDate = parseBusinessDate(dto.eventDate);
    const remainingProductiveDays = calcRemainingProductiveDays({
      intakeDateIso: toIsoDate(batch.intakeDate),
      asOfDateIso: dto.eventDate,
      weekIntake: batch.weekIntake,
      weekPeakStart: batch.weekPeakStart,
      weekPeakEnd: batch.weekPeakEnd,
    });

    const calc = calcDepletionRebalance({
      totalPulletCost: Number(batch.totalPulletCost),
      writtenOffAssetCost: Number(batch.writtenOffAssetCost),
      accumulatedAmort: Number(batch.accumulatedAmort),
      writtenOffAccumAmort: Number(batch.writtenOffAccumAmort),
      estSalvageValue: Number(batch.estSalvageValue),
      livePopulationBefore: batch.livePopulation,
      affectedBirds: dto.affectedBirds,
      remainingProductiveDays,
      salePricePerBird: dto.eventType === "PARTIAL_CULL_SALE" ? dto.salePricePerBird : null,
    });

    const accMap = await this.mappingService.getAll();
    const livePopAfter = Math.max(0, batch.livePopulation - dto.affectedBirds);

    const created = await this.prisma.main.$transaction(async (tx) => {
      let invoiceOutId: number | null = null;
      const settlementMode = dto.eventType === "PARTIAL_CULL_SALE" ? (dto.settlementMode ?? "CASH") : null;

      if (
        dto.eventType === "PARTIAL_CULL_SALE" &&
        settlementMode === "RECEIVABLE" &&
        calc.revenueAmount > 0
      ) {
        const dueDate = parseBusinessDate(addCalendarDaysIso(dto.eventDate, dto.paymentTermDays ?? 7));
        const invNumber = `INV-AFKP-${batch.batchCode}-${Date.now().toString().slice(-5)}`;
        const inv = await tx.invoiceOut.create({
          data: {
            number: invNumber,
            customerId: dto.customerId ?? null,
            description: `Penjualan Afkir Parsial ${batch.batchCode} (${dto.affectedBirds} ekor)`,
            type: "PELUNASAN",
            amount: calc.revenueAmount,
            ppn: 0,
            total: calc.revenueAmount,
            paidAmount: 0,
            date: eventDate,
            dueDate,
            status: "SENT",
          },
        });
        invoiceOutId = inv.id;
      }

      const eventRow = await tx.lpBatchDepletionEvent.create({
        data: {
          batchId: batch.id,
          eventDate,
          eventType: dto.eventType,
          affectedBirds: dto.affectedBirds,
          livePopBefore: batch.livePopulation,
          livePopAfter,
          reason: dto.reason.trim(),
          grossAssetReduction: calc.grossAssetReduction,
          accumAmortReduction: calc.accumAmortReduction,
          bookValueWrittenOff: calc.bookValueWrittenOff,
          salePricePerBird: dto.eventType === "PARTIAL_CULL_SALE" ? (dto.salePricePerBird ?? 0) : null,
          revenueAmount: dto.eventType === "PARTIAL_CULL_SALE" ? calc.revenueAmount : null,
          gainLossAmount: calc.gainLossAmount,
          oldEstSalvageValue: batch.estSalvageValue,
          newEstSalvageValue: calc.newEstSalvageValue,
          oldDailyAmort: batch.dailyAmortAmount,
          newDailyAmort: calc.newDailyAmort,
          settlementMode,
          cashAccountCode: dto.cashAccountCode?.trim() || null,
          customerId: dto.customerId ?? null,
          buyerName: dto.buyerName?.trim() || null,
          invoiceOutId,
          createdById: user.id,
        },
      });

      const evt06Lines = PoultryPostingRules.buildDepletionEventLines(
        {
          batchCode: batch.batchCode,
          eventType: dto.eventType,
          affectedBirds: dto.affectedBirds,
          grossAssetReduction: calc.grossAssetReduction,
          accumAmortReduction: calc.accumAmortReduction,
          revenueAmount: calc.revenueAmount,
          settlementMode: settlementMode ?? undefined,
          cashAccountCode: dto.cashAccountCode,
          customerId: dto.customerId,
        },
        accMap,
      );

      let journalId: number | null = null;
      if (evt06Lines.length >= 2) {
        const journal = await this.postingService.post(
          {
            date: eventDate,
            source:
              dto.eventType === "ABNORMAL_MORTALITY"
                ? "POULTRY_ABNORMAL_MORTALITY"
                : "POULTRY_PARTIAL_CULL",
            sourceType: "LpBatchDepletionEvent",
            sourceId: eventRow.id,
            event: "evt-06",
            refNo: `${batch.batchCode}/DEP-${eventRow.id}`,
            memo: `${dto.eventType === "ABNORMAL_MORTALITY" ? "Write-Off Wabah" : "Afkir Parsial"} ${batch.batchCode} (${dto.affectedBirds} ekor)`,
            createdById: user.id,
            lines: evt06Lines,
          },
          tx,
        );
        journalId = journal?.id ?? null;
        if (journalId) {
          await tx.lpBatchDepletionEvent.update({
            where: { id: eventRow.id },
            data: { journalEntryId: journalId },
          });
        }
      }

      await tx.lpBatch.update({
        where: { id: batch.id },
        data: {
          livePopulation: livePopAfter,
          writtenOffAssetCost: round2(Number(batch.writtenOffAssetCost) + calc.grossAssetReduction),
          writtenOffAccumAmort: round2(Number(batch.writtenOffAccumAmort) + calc.accumAmortReduction),
          estSalvageValue: calc.newEstSalvageValue,
          depreciableBase: calc.newDepreciableBase,
          dailyAmortAmount: calc.newDailyAmort,
        },
      });

      return { ...eventRow, journalEntryId: journalId };
    });

    await this.auditService.log({
      actor: user,
      action: dto.eventType,
      entityType: "lp-batch",
      entityId: batch.id,
      detail: `${dto.eventType} ${batch.batchCode}: ${dto.affectedBirds} ekor, amortisasi baru Rp ${calc.newDailyAmort}/hr`,
    });

    void this.notifications
      .notify({
        roles: ["BOS", "FINANCE"],
        kind: "LAINNYA",
        title:
          dto.eventType === "ABNORMAL_MORTALITY"
            ? "Write-Off Mortalitas Abnormal"
            : "Afkir Parsial Dicatat",
        text: `Batch ${batch.batchCode}: ${dto.affectedBirds} ekor (${dto.reason}). Amortisasi harian baru Rp ${calc.newDailyAmort.toLocaleString("id-ID")}/hr.`,
        href: "/poultry",
      })
      .catch(() => {});

    return created;
  }

  /**
   * Tahap 5: Penutupan Siklus Afkir Final (W110) + Posting EVT-05.
   * Menggunakan netOriginalCost & netAccumAmort agar saldo 1510 & 1511 batch tepat Rp 0.
   */
  async closeAfkir(batchId: number, dto: CloseLpBatchAfkirDto, user: RequestUser) {
    const batch = await this.prisma.main.lpBatch.findUnique({
      where: { id: batchId },
      include: { disposal: true },
    });
    if (!batch) {
      throw new NotFoundException(`Batch poultry #${batchId} tidak ditemukan.`);
    }
    if (batch.status === "CLOSED" || batch.disposal) {
      throw new ConflictException(`Batch ${batch.batchCode} sudah ditutup (Afkir telah dieksekusi).`);
    }

    const disposalDate = parseBusinessDate(dto.disposalDate);
    const { ageWeeks } = calcCyclePhaseAndAgeWeeks({
      intakeDateIso: toIsoDate(batch.intakeDate),
      targetDateIso: dto.disposalDate,
      weekIntake: batch.weekIntake,
      weekAdaptStart: batch.weekAdaptStart,
      weekAdaptEnd: batch.weekAdaptEnd,
      weekPeakStart: batch.weekPeakStart,
      weekPeakEnd: batch.weekPeakEnd,
    });

    const netOriginalCost = round(Number(batch.totalPulletCost) - Number(batch.writtenOffAssetCost));
    const netAccumAmort = round(Number(batch.accumulatedAmort) - Number(batch.writtenOffAccumAmort));
    const remainingBookValue = round(netOriginalCost - netAccumAmort);
    const totalDisposalRevenue = round(dto.actualBirdsSold * dto.actualPricePerBird);
    const gainLossAmount = round(totalDisposalRevenue - remainingBookValue);
    const settlementMode = dto.settlementMode ?? "CASH";
    const accMap = await this.mappingService.getAll();

    const result = await this.prisma.main.$transaction(async (tx) => {
      let invoiceOutId: number | null = null;
      if (settlementMode === "RECEIVABLE" && totalDisposalRevenue > 0) {
        const dueDate = parseBusinessDate(addCalendarDaysIso(dto.disposalDate, dto.paymentTermDays ?? 7));
        const invNumber = `INV-AFKIR-${batch.batchCode}`;
        const inv = await tx.invoiceOut.create({
          data: {
            number: invNumber,
            customerId: dto.customerId ?? null,
            description: `Penjualan Ayam Afkir Final ${batch.batchCode} (${dto.actualBirdsSold} ekor @ Rp ${dto.actualPricePerBird})`,
            type: "PELUNASAN",
            amount: totalDisposalRevenue,
            ppn: 0,
            total: totalDisposalRevenue,
            paidAmount: 0,
            date: disposalDate,
            dueDate,
            status: "SENT",
          },
        });
        invoiceOutId = inv.id;
      }

      const disposal = await tx.lpBatchDisposal.create({
        data: {
          batchId: batch.id,
          disposalDate,
          disposalWeek: ageWeeks,
          customerId: dto.customerId ?? null,
          buyerName: dto.buyerName.trim(),
          actualBirdsSold: dto.actualBirdsSold,
          actualPricePerBird: dto.actualPricePerBird,
          totalDisposalRevenue,
          originalAssetCost: netOriginalCost,
          totalAccumulatedAmort: netAccumAmort,
          remainingBookValue,
          gainLossAmount,
          settlementMode,
          cashAccountCode: dto.cashAccountCode?.trim() || null,
          invoiceOutId,
          notes: dto.notes?.trim() || null,
          createdById: user.id,
        },
      });

      const evt05Lines = PoultryPostingRules.buildAfkirDisposalLines(
        {
          batchCode: batch.batchCode,
          netOriginalCost,
          netAccumAmort,
          totalDisposalRevenue,
          settlementMode,
          cashAccountCode: dto.cashAccountCode,
          customerId: dto.customerId,
        },
        accMap,
      );

      let journalId: number | null = null;
      if (evt05Lines.length >= 2) {
        const journal = await this.postingService.post(
          {
            date: disposalDate,
            source: "POULTRY_AFKIR_DISPOSAL",
            sourceType: "LpBatchDisposal",
            sourceId: disposal.id,
            event: "evt-05",
            refNo: `AFKIR-${batch.batchCode}`,
            memo: `Penutupan Siklus Afkir ${batch.batchCode} (${dto.actualBirdsSold} ekor, W${ageWeeks})`,
            createdById: user.id,
            lines: evt05Lines,
          },
          tx,
        );
        journalId = journal?.id ?? null;
        if (journalId) {
          await tx.lpBatchDisposal.update({
            where: { id: disposal.id },
            data: { journalEntryId: journalId },
          });
        }
      }

      await tx.lpBatch.update({
        where: { id: batch.id },
        data: {
          status: "CLOSED",
          livePopulation: 0,
          closedAt: new Date(),
        },
      });

      return { ...disposal, journalEntryId: journalId };
    });

    await this.auditService.log({
      actor: user,
      action: "CLOSE_AFKIR",
      entityType: "lp-batch",
      entityId: batch.id,
      detail: `Tutup siklus Afkir ${batch.batchCode}: ${dto.actualBirdsSold} ekor, hasil Rp ${totalDisposalRevenue}, L/R Rp ${gainLossAmount}`,
    });

    return result;
  }

  async recordManualAmortization(
    batchId: number,
    dto: ManualAmortizeLpBatchDto,
    user: RequestUser,
  ) {
    const batch = await this.prisma.main.lpBatch.findUnique({ where: { id: batchId } });
    if (!batch) {
      throw new NotFoundException(`Batch poultry #${batchId} tidak ditemukan.`);
    }
    if (batch.status === "CLOSED") {
      throw new BadRequestException(
        `Batch ${batch.batchCode} sudah ditutup (CLOSED) dan tidak dapat diamortisasi lagi.`,
      );
    }

    const netAccumAmort = round2(
      Number(batch.accumulatedAmort) - Number(batch.writtenOffAccumAmort),
    );
    const maxDepreciable = round2(
      Math.max(0, Number(batch.depreciableBase) - Number(batch.writtenOffAssetCost)),
    );
    const remainingDepreciable = round2(Math.max(0, maxDepreciable - netAccumAmort));
    if (remainingDepreciable <= 0) {
      throw new BadRequestException(
        `Nilai penyusutan batch ${batch.batchCode} sudah habis diamortisasi (Rp 0 tersisa).`,
      );
    }

    const requested =
      dto.amount && dto.amount > 0 ? round2(dto.amount) : round2(Number(batch.dailyAmortAmount));
    if (requested <= 0) {
      throw new BadRequestException("Nominal amortisasi harus lebih dari Rp 0.");
    }
    const appliedAmount = round2(Math.min(requested, remainingDepreciable));
    const amortDate = parseBusinessDate(dto.amortDate);
    const accMap = await this.mappingService.getAll();
    const wipAmortAcc = accMap[POULTRY_MAPPING_KEYS.WIP_AMORT] ?? "5202";
    const accumAmortAcc = accMap[POULTRY_MAPPING_KEYS.BIO_ACCUM_AMORT] ?? "1511";

    const result = await this.prisma.main.$transaction(async (tx) => {
      const nextAccum = round2(Number(batch.accumulatedAmort) + appliedAmount);
      const updatedBatch = await tx.lpBatch.update({
        where: { id: batch.id },
        data: { accumulatedAmort: nextAccum },
      });

      const journal = await this.postingService.post(
        {
          date: amortDate,
          source: "POULTRY_MANUAL_AMORT",
          sourceType: "LpBatch",
          sourceId: batch.id,
          event: "evt-02-manual",
          refNo: `${batch.batchCode}/AMORT/${dto.amortDate}`,
          memo:
            dto.notes?.trim() ||
            `Amortisasi manual ayam ${batch.batchCode} (${dto.amortDate})`,
          createdById: user.id,
          lines: [
            {
              accountCode: wipAmortAcc,
              debit: round(appliedAmount),
              credit: 0,
              memo: `Beban penyusutan ayam ${batch.batchCode}`,
            },
            {
              accountCode: accumAmortAcc,
              debit: 0,
              credit: round(appliedAmount),
              memo: `Akum. amortisasi ayam ${batch.batchCode}`,
            },
          ],
        },
        tx,
      );

      if (tx.lpBatchAmortizationLog) {
        await tx.lpBatchAmortizationLog.upsert({
          where: { batchId_amortDate: { batchId: batch.id, amortDate } },
          create: {
            batchId: batch.id,
            amortDate,
            amount: appliedAmount,
            source: "MANUAL",
            journalEntryId: journal?.id ?? null,
            createdById: user.id,
          },
          update: {
            amount: { increment: appliedAmount },
            journalEntryId: journal?.id ?? null,
          },
        });
      }

      return {
        batchId: updatedBatch.id,
        appliedAmount,
        accumulatedAmort: nextAccum,
        remainingDepreciable: round2(Math.max(0, maxDepreciable - (netAccumAmort + appliedAmount))),
        journalEntryId: journal?.id ?? null,
      };
    });

    await this.auditService.log({
      actor: user,
      action: "MANUAL_AMORTIZATION",
      entityType: "lp-batch",
      entityId: batch.id,
      detail: `Catat amortisasi manual ${batch.batchCode} (${dto.amortDate}): Rp ${appliedAmount}`,
    });

    return result;
  }

  /**
   * Auto-amortisasi harian (dipanggil scheduler WIB 23:55 atau manual trigger idempoten).
   * Hanya berjalan untuk batch ACTIVE dengan umur >= weekPeakStart dan belum memiliki log amortisasi pada tanggal tersebut.
   */
  async runAutoAmortization(targetDateIso?: string, actor?: RequestUser) {
    const dateIso = targetDateIso || todayWibIso();
    const amortDate = parseBusinessDate(dateIso);
    const activeBatches = await this.prisma.main.lpBatch.findMany({
      where: { status: "ACTIVE" },
    });
    const accMap = await this.mappingService.getAll();
    const wipAmortAcc = accMap[POULTRY_MAPPING_KEYS.WIP_AMORT] ?? "5202";
    const accumAmortAcc = accMap[POULTRY_MAPPING_KEYS.BIO_ACCUM_AMORT] ?? "1511";

    const processed: Array<{ batchCode: string; appliedAmount: number }> = [];
    for (const batch of activeBatches) {
      const { ageWeeks } = calcCyclePhaseAndAgeWeeks({
        intakeDateIso: toIsoDate(batch.intakeDate),
        targetDateIso: dateIso,
        weekIntake: batch.weekIntake,
        weekAdaptStart: batch.weekAdaptStart,
        weekAdaptEnd: batch.weekAdaptEnd,
        weekPeakStart: batch.weekPeakStart,
        weekPeakEnd: batch.weekPeakEnd,
      });
      if (ageWeeks < batch.weekPeakStart || ageWeeks > batch.weekPeakEnd) continue;

      const existingLog = await this.prisma.main.lpBatchAmortizationLog.findUnique({
        where: { batchId_amortDate: { batchId: batch.id, amortDate } },
      });
      if (existingLog) continue;

      const netAccumAmort = round2(
        Number(batch.accumulatedAmort) - Number(batch.writtenOffAccumAmort),
      );
      const maxDepreciable = round2(
        Math.max(0, Number(batch.depreciableBase) - Number(batch.writtenOffAssetCost)),
      );
      const remaining = round2(Math.max(0, maxDepreciable - netAccumAmort));
      const appliedAmount = round2(Math.min(Number(batch.dailyAmortAmount), remaining));
      if (appliedAmount <= 0) continue;

      await this.prisma.main.$transaction(async (tx) => {
        const nextAccum = round2(Number(batch.accumulatedAmort) + appliedAmount);
        await tx.lpBatch.update({
          where: { id: batch.id },
          data: { accumulatedAmort: nextAccum },
        });
        const journal = await this.postingService.post(
          {
            date: amortDate,
            source: "POULTRY_AUTO_AMORT",
            sourceType: "LpBatch",
            sourceId: batch.id,
            event: "evt-02-auto",
            refNo: `${batch.batchCode}/AUTO-AMORT/${dateIso}`,
            memo: `Auto-amortisasi harian ${batch.batchCode} (${dateIso}, W${ageWeeks})`,
            createdById: actor?.id ?? batch.createdById ?? null,
            lines: [
              {
                accountCode: wipAmortAcc,
                debit: round(appliedAmount),
                credit: 0,
                memo: `Beban penyusutan harian ayam ${batch.batchCode}`,
              },
              {
                accountCode: accumAmortAcc,
                debit: 0,
                credit: round(appliedAmount),
                memo: `Akum. amortisasi harian ayam ${batch.batchCode}`,
              },
            ],
          },
          tx,
        );
        await tx.lpBatchAmortizationLog.create({
          data: {
            batchId: batch.id,
            amortDate,
            amount: appliedAmount,
            source: "AUTO_CRON",
            journalEntryId: journal?.id ?? null,
            createdById: actor?.id ?? null,
          },
        });
      });
      processed.push({ batchCode: batch.batchCode, appliedAmount });
    }

    return { date: dateIso, count: processed.length, processed };
  }

  async getUnitSettings() {
    const row = await this.prisma.main.systemSetting?.findUnique({
      where: { key: "poultry.unitSettings" },
    });
    if (!row?.value) return normalizePoultryUnitSettings();
    try {
      return normalizePoultryUnitSettings(JSON.parse(row.value));
    } catch {
      return normalizePoultryUnitSettings();
    }
  }

  async updateUnitSettings(
    body: { eggsPerTray?: number; traysPerIkat?: number; kgPerIkat?: number },
    user: RequestUser,
  ) {
    const next = normalizePoultryUnitSettings(body);
    await this.prisma.main.systemSetting.upsert({
      where: { key: "poultry.unitSettings" },
      create: {
        key: "poultry.unitSettings",
        value: JSON.stringify({
          eggsPerTray: next.eggsPerTray,
          traysPerIkat: next.traysPerIkat,
          kgPerIkat: next.kgPerIkat,
        }),
        updatedById: user.id,
      },
      update: {
        value: JSON.stringify({
          eggsPerTray: next.eggsPerTray,
          traysPerIkat: next.traysPerIkat,
          kgPerIkat: next.kgPerIkat,
        }),
        updatedById: user.id,
      },
    });
    await this.auditService.log({
      actor: user,
      action: "UPDATE",
      entityType: "poultry-unit-settings",
      entityId: 0,
      detail: `Ubah standar satuan telur: ${next.eggsPerTray} butir/tray, ${next.traysPerIkat} tray/ikat, ${next.kgPerIkat} Kg/ikat`,
    });
    return next;
  }
}
