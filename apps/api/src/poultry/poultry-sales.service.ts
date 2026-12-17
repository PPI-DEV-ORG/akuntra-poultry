import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { PostingService } from "../accounting/posting.service.js";
import { MappingService } from "../accounting/mapping.service.js";
import { AuditService } from "../audit/audit.service.js";
import { round } from "../accounting/accounting.types.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import {
  addCalendarDaysIso,
  diffCalendarDays,
  normalizePoultryUnitSettings,
  parseBusinessDate,
  round2,
  round4,
  todayWibIso,
  toIsoDate,
  validatePoAndSjRules,
} from "./poultry.calc.js";
import { PoultryPostingRules } from "./poultry-posting.rules.js";
import { stripPoultryPrices } from "./poultry-privacy.util.js";
import type { CreateLpDeliveryNoteDto, CreateLpSalesOrderDto } from "./dto.js";

@Injectable()
export class PoultrySalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly postingService: PostingService,
    private readonly mappingService: MappingService,
    private readonly auditService: AuditService,
  ) {}

  async listSalesOrders(
    query: { status?: string; customerId?: number },
    user: RequestUser,
  ) {
    const rows = await this.prisma.main.lpSalesOrder.findMany({
      where: {
        ...(query.status ? { status: query.status as never } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
      },
      include: {
        customer: { select: { id: true, name: true, company: true, phone: true } },
        deliveryNotes: {
          orderBy: { sjDate: "desc" },
          include: {
            invoiceOut: { select: { id: true, number: true, status: true, paidAmount: true, total: true } },
          },
        },
      },
      orderBy: [{ poDate: "desc" }, { id: "desc" }],
      take: 100,
    });

    const today = todayWibIso();
    const enriched = rows.map((po) => {
      const remainingGradeAIkat = round4(
        Math.max(0, Number(po.contractedGradeAIkat) - Number(po.deliveredGradeAIkat)),
      );
      const remainingGradeBIkat = round4(
        Math.max(0, Number(po.contractedGradeBIkat) - Number(po.deliveredGradeBIkat)),
      );
      const maxPickupIso = toIsoDate(po.maxPickupDate);
      const daysLeft = diffCalendarDays(today, maxPickupIso);
      const isExpired = daysLeft < 0 && (po.status === "OPEN" || po.status === "PARTIAL");
      return {
        ...po,
        remainingGradeAIkat,
        remainingGradeBIkat,
        daysLeft,
        isExpired,
      };
    });

    return stripPoultryPrices(enriched, user.role, "poultrySales");
  }

  /** Tahap 4A: Buat 1 Nota Induk PO B2B (Multi-Customer & Multi-Grade A/B, Window 10 Hr, Tempo <= 7 Hr) */
  async createSalesOrder(dto: CreateLpSalesOrderDto, user: RequestUser) {
    if (dto.paymentTermDays < 0 || dto.paymentTermDays > 7) {
      throw new BadRequestException("Tempo pembayaran PO tidak boleh melebihi 7 hari (0 s/d 7 hari).");
    }

    const gradeAIkat = round4(dto.contractedGradeAIkat ?? 0);
    const gradeBIkat = round4(dto.contractedGradeBIkat ?? 0);
    if (gradeAIkat <= 0 && gradeBIkat <= 0) {
      throw new BadRequestException("Minimal salah satu kuota Grade A atau Grade B harus lebih dari 0 Ikat.");
    }
    if (gradeAIkat > 0 && (dto.priceGradeAPerKg ?? 0) <= 0) {
      throw new BadRequestException("Harga kontrak per Kg untuk Grade A wajib diisi.");
    }
    if (gradeBIkat > 0 && (dto.priceGradeBPerKg ?? 0) <= 0) {
      throw new BadRequestException("Harga kontrak per Kg untuk Grade B wajib diisi.");
    }

    const customer = await this.prisma.main.customer.findUnique({ where: { id: dto.customerId } });
    if (!customer) {
      throw new NotFoundException(`Pelanggan #${dto.customerId} tidak ditemukan.`);
    }

    const pickupWindowDays = dto.pickupWindowDays ?? 10;
    const maxPickupIso = addCalendarDaysIso(dto.poDate, pickupWindowDays);
    const poNumber =
      dto.poNumber?.trim().toUpperCase() ||
      `PO-LP-${dto.poDate.replace(/-/g, "").slice(0, 6)}-${String(Date.now()).slice(-4)}`;

    const dup = await this.prisma.main.lpSalesOrder.findUnique({ where: { poNumber } });
    if (dup) {
      throw new ConflictException(`Nomor PO "${poNumber}" sudah terdaftar.`);
    }

    const poDateObj = parseBusinessDate(dto.poDate);
    const maxPickupDateObj = parseBusinessDate(maxPickupIso);
    const priceA = round2(dto.priceGradeAPerKg ?? 0);
    const priceB = round2(dto.priceGradeBPerKg ?? 0);
    const totalContractAmount = round2(gradeAIkat * 15 * priceA + gradeBIkat * 15 * priceB);

    const created = await this.prisma.main.$transaction(async (tx) => {
      let clientPoId: number | null = null;
      if (tx.clientPO) {
        const eggProds = tx.product
          ? await tx.product.findMany({
              where: {
                OR: [
                  { poultryItemType: { in: ["EGG_A", "EGG_B"] } },
                  { sku: { in: ["TELUR-GRADE-A", "TELUR-GRADE-B"] } },
                ],
              },
              select: { id: true, sku: true, name: true, poultryItemType: true },
            })
          : [];
        const prodA = eggProds.find((p) => p.poultryItemType === "EGG_A" || p.sku === "TELUR-GRADE-A");
        const prodB = eggProds.find((p) => p.poultryItemType === "EGG_B" || p.sku === "TELUR-GRADE-B");
        const soItems: Array<{
          productId: number | null;
          name: string;
          qty: number;
          unit: string;
          price: number;
          subtotal: number;
        }> = [];
        if (gradeAIkat > 0) {
          soItems.push({
            productId: prodA?.id ?? null,
            name: prodA?.name ?? "Telur Ayam Layer Grade A (15 Kg/Ikat)",
            qty: gradeAIkat,
            unit: "ikat",
            price: round2(15 * priceA),
            subtotal: round2(gradeAIkat * 15 * priceA),
          });
        }
        if (gradeBIkat > 0) {
          soItems.push({
            productId: prodB?.id ?? null,
            name: prodB?.name ?? "Telur Ayam Layer Grade B (15 Kg/Ikat)",
            qty: gradeBIkat,
            unit: "ikat",
            price: round2(15 * priceB),
            subtotal: round2(gradeBIkat * 15 * priceB),
          });
        }
        const coreSo = await tx.clientPO.create({
          data: {
            number: poNumber,
            soNumber: poNumber.replace(/^PO-LP-/, "SO-LP-"),
            poClientNumber: poNumber,
            docMode: "BOTH",
            customerId: dto.customerId,
            date: poDateObj,
            amount: totalContractAmount,
            ppn: 0,
            tipePpn: "NON_PPN",
            settlementType: "TEMPO",
            paymentStatus: "PENDING",
            items: soItems,
            notes: dto.notes?.trim() || `Pesanan Telur Layer Poultry (${poNumber})`,
          },
        });
        clientPoId = coreSo.id;
      }

      return tx.lpSalesOrder.create({
        data: {
          poNumber,
          customerId: dto.customerId,
          poDate: poDateObj,
          pickupWindowDays,
          maxPickupDate: maxPickupDateObj,
          contractedGradeAIkat: gradeAIkat,
          deliveredGradeAIkat: 0,
          priceGradeAPerKg: priceA,
          contractedGradeBIkat: gradeBIkat,
          deliveredGradeBIkat: 0,
          priceGradeBPerKg: priceB,
          paymentTermDays: dto.paymentTermDays,
          status: "OPEN",
          clientPoId,
          notes: dto.notes?.trim() || null,
          createdById: user.id,
        },
        include: {
          customer: { select: { id: true, name: true, company: true } },
        },
      });
    });

    await this.auditService.log({
      actor: user,
      action: "CREATE",
      entityType: "lp-sales-order",
      entityId: created.id,
      detail: `Buat Nota Induk ${poNumber} (${customer.name}, Grade A: ${gradeAIkat} Ikat, Grade B: ${gradeBIkat} Ikat, tempo ${dto.paymentTermDays} hr)`,
    });

    return stripPoultryPrices(created, user.role, "poultrySales");
  }

  async listDeliveryNotes(
    query: { salesOrderId?: number; warehouseId?: number; arStatus?: string },
    user: RequestUser,
  ) {
    const rows = await this.prisma.main.lpDeliveryNote.findMany({
      where: {
        ...(query.salesOrderId ? { salesOrderId: query.salesOrderId } : {}),
        ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
        ...(query.arStatus ? { arStatus: query.arStatus } : {}),
      },
      include: {
        salesOrder: {
          select: {
            id: true,
            poNumber: true,
            paymentTermDays: true,
            customer: { select: { id: true, name: true, company: true } },
          },
        },
        warehouse: { select: { id: true, name: true } },
        invoiceOut: {
          select: { id: true, number: true, status: true, total: true, paidAmount: true, dueDate: true },
        },
      },
      orderBy: [{ sjDate: "desc" }, { id: "desc" }],
      take: 200,
    });

    return stripPoultryPrices(rows, user.role, "poultrySales");
  }

  /**
   * Tahap 4B: Penerbitan Surat Jalan Parsial B2B.
   * Dalam 1 $transaction:
   * - Validasi window <= 10 hari (UAT-02), kuota PO, dan stok gudang (UAT-04)
   * - Potong stok telur LpEggInventoryBalance + catat LpEggStockMovement
   * - Auto-create InvoiceOut (PPN = 0% telur segar, dueDate = sjDate + paymentTermDays [UAT-03]) tanpa double-post
   * - Posting EVT-04 (AR/Revenue + COGS/Inventory) lewat PostingService
   */
  async createDeliveryNote(dto: CreateLpDeliveryNoteDto, user: RequestUser) {
    const po = await this.prisma.main.lpSalesOrder.findUnique({
      where: { id: dto.salesOrderId },
      include: { customer: true },
    });
    if (!po) {
      throw new NotFoundException(`Nota Induk PO #${dto.salesOrderId} tidak ditemukan.`);
    }
    if (po.status === "CANCELLED" || po.status === "COMPLETED") {
      throw new BadRequestException(
        `PO ${po.poNumber} berstatus ${po.status} dan tidak dapat menerima Surat Jalan baru.`,
      );
    }

    let defaultKgPerIkat = 15;
    if (!dto.kgPerIkat || dto.kgPerIkat <= 0) {
      const unitSettingRow = await this.prisma.main.systemSetting?.findUnique({
        where: { key: "poultry.unitSettings" },
      });
      if (unitSettingRow?.value) {
        try {
          defaultKgPerIkat = normalizePoultryUnitSettings(JSON.parse(unitSettingRow.value)).kgPerIkat;
        } catch {
          defaultKgPerIkat = 15;
        }
      }
    }
    const kgPerIkat = dto.kgPerIkat && dto.kgPerIkat > 0 ? dto.kgPerIkat : defaultKgPerIkat;

    // Normalisasi baris grade (mendukung 1 grade lama maupun multi-grade Grade A + B sekaligus)
    const rawGrades =
      dto.items && dto.items.length > 0
        ? dto.items.filter((i) => Number(i.qtyIkat) > 0)
        : dto.gradeType && (dto.qtyIkat ?? 0) > 0
          ? [{ gradeType: dto.gradeType, qtyIkat: Number(dto.qtyIkat) }]
          : [];
    const gradeMap = new Map<"GRADE_A" | "GRADE_B", number>();
    for (const g of rawGrades) {
      gradeMap.set(g.gradeType, round4((gradeMap.get(g.gradeType) ?? 0) + Number(g.qtyIkat)));
    }
    const gradeLines = Array.from(gradeMap.entries()).map(([gradeType, qtyIkat]) => ({
      gradeType,
      qtyIkat,
    }));
    const extraLines = (dto.extraItems ?? []).filter((e) => Number(e.qty) > 0);

    if (gradeLines.length === 0 && extraLines.length === 0) {
      throw new BadRequestException("Minimal satu item telur dengan jumlah > 0 wajib diisi.");
    }

    for (const gl of gradeLines) {
      const isA = gl.gradeType === "GRADE_A";
      const contracted = isA ? Number(po.contractedGradeAIkat) : Number(po.contractedGradeBIkat);
      if (contracted <= 0) {
        throw new BadRequestException(`SO ${po.poNumber} tidak memiliki kontrak untuk ${gl.gradeType}.`);
      }
    }

    const accMap = await this.mappingService.getAll();
    const sjDate = parseBusinessDate(dto.sjDate);
    const sjNumber =
      dto.sjNumber?.trim().toUpperCase() ||
      `SJ-LP-${dto.sjDate.replace(/-/g, "").slice(0, 6)}-${String(Date.now()).slice(-4)}`;

    const dupSj = await this.prisma.main.lpDeliveryNote.findUnique({ where: { sjNumber } });
    if (dupSj) {
      throw new ConflictException(`Nomor Surat Jalan "${sjNumber}" sudah terdaftar.`);
    }

    const result = await this.prisma.main.$transaction(async (tx) => {
      const preparedGrades: Array<{
        gradeType: "GRADE_A" | "GRADE_B";
        qtyIkat: number;
        qtyKg: number;
        unitPriceKg: number;
        totalInvoiceAmount: number;
        unitCogsKg: number;
        cogsAmount: number;
        grossProfit: number;
        dueDate: Date;
        syncedEggProdId: number | null;
      }> = [];

      for (const gl of gradeLines) {
        const isA = gl.gradeType === "GRADE_A";
        const contractedIkat = isA ? Number(po.contractedGradeAIkat) : Number(po.contractedGradeBIkat);
        const deliveredIkat = isA ? Number(po.deliveredGradeAIkat) : Number(po.deliveredGradeBIkat);
        const remainingPoGradeIkat = round4(Math.max(0, contractedIkat - deliveredIkat));
        const unitPriceKg = isA ? Number(po.priceGradeAPerKg) : Number(po.priceGradeBPerKg);

        const eggBal = await tx.lpEggInventoryBalance.findUnique({
          where: {
            warehouseId_gradeType: { warehouseId: dto.warehouseId, gradeType: gl.gradeType },
          },
        });
        const availKg = round4(Number(eggBal?.qtyKg ?? 0));

        const validation = validatePoAndSjRules({
          poDateIso: toIsoDate(po.poDate),
          pickupWindowDays: po.pickupWindowDays,
          paymentTermDays: po.paymentTermDays,
          sjDateIso: dto.sjDate,
          qtyIkat: gl.qtyIkat,
          kgPerIkat,
          remainingPoGradeIkat,
          availableStockKg: availKg,
        });
        if (!validation.valid) {
          throw new BadRequestException(validation.message);
        }

        const qtyIkat = round4(gl.qtyIkat);
        const qtyKg = validation.qtyKg;
        const dueDate = parseBusinessDate(validation.dueDateIso);
        const unitCogsKg = round4(Number(eggBal?.movingAvgHppPerKg ?? 0));
        const isFullDepletion = Math.abs(availKg - qtyKg) <= 0.001;
        const cogsAmount = isFullDepletion
          ? round(Number(eggBal?.totalValue ?? 0))
          : round(qtyKg * unitCogsKg);
        const totalInvoiceAmount = round(qtyKg * unitPriceKg);
        const grossProfit = round(totalInvoiceAmount - cogsAmount);

        const newEggKg = round4(Math.max(0, availKg - qtyKg));
        const newEggIkat = round4(Math.max(0, Number(eggBal?.qtyIkat ?? 0) - qtyIkat));
        const newEggVal = round2(Math.max(0, Number(eggBal?.totalValue ?? 0) - cogsAmount));

        await tx.lpEggInventoryBalance.update({
          where: { id: eggBal!.id },
          data: {
            qtyKg: newEggKg,
            qtyIkat: newEggIkat,
            totalValue: newEggVal,
            ...(newEggKg <= 0 ? { movingAvgHppPerKg: 0 } : {}),
          },
        });

        let syncedEggProdId: number | null = null;
        if (tx.product) {
          const pType = gl.gradeType === "GRADE_A" ? "EGG_A" : "EGG_B";
          const skuFallback = gl.gradeType === "GRADE_A" ? "TELUR-GRADE-A" : "TELUR-GRADE-B";
          const eggProd = await tx.product.findFirst({
            where: { OR: [{ poultryItemType: pType }, { sku: skuFallback }] },
            select: { id: true },
          });
          syncedEggProdId = eggProd?.id ?? null;
          if (syncedEggProdId && tx.stockBalance) {
            await tx.stockBalance.upsert({
              where: { productId_warehouseId: { productId: syncedEggProdId, warehouseId: dto.warehouseId } },
              create: { productId: syncedEggProdId, warehouseId: dto.warehouseId, qty: Math.max(0, Math.round(newEggIkat)) },
              update: { qty: Math.max(0, Math.round(newEggIkat)) },
            });
          }
        }

        preparedGrades.push({
          gradeType: gl.gradeType,
          qtyIkat,
          qtyKg,
          unitPriceKg,
          totalInvoiceAmount,
          unitCogsKg,
          cogsAmount,
          grossProfit,
          dueDate,
          syncedEggProdId,
        });
      }

      // Proses produk telur tambahan dari Master Barang (mis. Telur Omega)
      const preparedExtras: Array<{
        productId: number;
        name: string;
        unit: string;
        qty: number;
        pricePerUnit: number;
        subtotal: number;
      }> = [];
      for (const ex of extraLines) {
        if (!tx.product) continue;
        const prod = await tx.product.findUnique({
          where: { id: ex.productId },
          select: { id: true, name: true, unit: true },
        });
        if (!prod) {
          throw new NotFoundException(`Produk #${ex.productId} tidak ditemukan.`);
        }
        if (tx.stockBalance) {
          const sb = await tx.stockBalance.findUnique({
            where: { productId_warehouseId: { productId: prod.id, warehouseId: dto.warehouseId } },
          });
          const nextQty = Math.max(0, Number(sb?.qty ?? 0) - Math.round(ex.qty));
          if (sb) {
            await tx.stockBalance.update({ where: { id: sb.id }, data: { qty: nextQty } });
          }
        }
        const subtotal = round(ex.qty * ex.pricePerUnit);
        preparedExtras.push({
          productId: prod.id,
          name: prod.name,
          unit: prod.unit || "ikat",
          qty: ex.qty,
          pricePerUnit: ex.pricePerUnit,
          subtotal,
        });
      }

      const dueDate =
        preparedGrades[0]?.dueDate ??
        parseBusinessDate(addCalendarDaysIso(dto.sjDate, po.paymentTermDays));
      const grandInvoiceTotal = round(
        preparedGrades.reduce((s, g) => s + g.totalInvoiceAmount, 0) +
          preparedExtras.reduce((s, e) => s + e.subtotal, 0),
      );
      const summaryLabel = [
        ...preparedGrades.map(
          (g) => `${g.gradeType === "GRADE_A" ? "Grade A" : "Grade B"} (${g.qtyIkat} Ikat / ${g.qtyKg} Kg)`,
        ),
        ...preparedExtras.map((e) => `${e.name} (${e.qty} ${e.unit})`),
      ].join(", ");

      // 2. Auto-create 1 InvoiceOut gabungan (PPN = 0%)
      const invNumber = `INV-${sjNumber}`;
      const invoiceOut = await tx.invoiceOut.create({
        data: {
          number: invNumber,
          customerId: po.customerId,
          ...(po.clientPoId ? { clientPoId: po.clientPoId } : {}),
          description: `Pengiriman Telur ${summaryLabel} — ${sjNumber} (SO ${po.poNumber})`,
          type: "PELUNASAN",
          amount: grandInvoiceTotal,
          ppn: 0,
          total: grandInvoiceTotal,
          paidAmount: 0,
          date: sjDate,
          dueDate,
          status: "SENT",
          items: [
            ...preparedGrades.map((g) => ({
              name: `Telur Layer ${g.gradeType === "GRADE_A" ? "Grade A" : "Grade B"} (${g.qtyIkat} Ikat)`,
              qty: g.qtyKg,
              unit: "Kg",
              price: g.unitPriceKg,
              subtotal: g.totalInvoiceAmount,
            })),
            ...preparedExtras.map((e) => ({
              name: e.name,
              qty: e.qty,
              unit: e.unit,
              price: e.pricePerUnit,
              subtotal: e.subtotal,
            })),
          ],
        },
      });

      // 2b. Sinkronkan ke 1 DeliveryNote umum Akuntra
      let coreDnId: number | null = null;
      if (tx.deliveryNote) {
        const dnItemsCreate = [
          ...preparedGrades
            .filter((g) => g.syncedEggProdId !== null)
            .map((g) => ({
              productId: g.syncedEggProdId!,
              qty: Math.max(1, Math.round(g.qtyIkat)),
              note: `${g.gradeType === "GRADE_A" ? "Grade A" : "Grade B"} (${g.qtyIkat} Ikat / ${g.qtyKg} Kg)`,
            })),
          ...preparedExtras.map((e) => ({
            productId: e.productId,
            qty: Math.max(1, Math.round(e.qty)),
            note: `${e.name} (${e.qty} ${e.unit})`,
          })),
        ];
        const coreDn = await tx.deliveryNote.create({
          data: {
            number: sjNumber,
            creatorId: user.id,
            withGoods: true,
            date: sjDate,
            status: "DIKIRIM",
            clientPoId: po.clientPoId ?? null,
            invoiceId: invoiceOut.id,
            warehouseId: dto.warehouseId,
            warehouseStaffId: user.id,
            recipientName: po.customer.name,
            locations: {
              create: [
                {
                  destination: po.customer.name,
                  reason: `Pengiriman Telur ${po.poNumber} (${sjNumber})`,
                },
              ],
            },
            ...(dnItemsCreate.length > 0 ? { items: { create: dnItemsCreate } } : {}),
          },
        });
        coreDnId = coreDn.id;
      }

      // 3. Simpan LpDeliveryNote per grade + Movement + Posting EVT-04
      let primaryDn: any = null;
      let primaryJournalId: number | null = null;
      const isMulti = preparedGrades.length > 1;

      for (const g of preparedGrades) {
        const lineSjNumber = isMulti
          ? `${sjNumber}-${g.gradeType === "GRADE_A" ? "A" : "B"}`
          : sjNumber;
        const dn = await tx.lpDeliveryNote.create({
          data: {
            sjNumber: lineSjNumber,
            salesOrderId: po.id,
            warehouseId: dto.warehouseId,
            sjDate,
            dueDate: g.dueDate,
            gradeType: g.gradeType,
            qtyIkat: g.qtyIkat,
            qtyKg: g.qtyKg,
            unitPriceKg: g.unitPriceKg,
            totalInvoiceAmount: g.totalInvoiceAmount,
            unitCogsKg: g.unitCogsKg,
            cogsAmount: g.cogsAmount,
            grossProfit: g.grossProfit,
            arStatus: "UNPAID",
            invoiceOutId: invoiceOut.id,
            deliveryNoteId: coreDnId,
            notes: dto.notes?.trim() || null,
            createdById: user.id,
          },
        });

        await tx.lpEggStockMovement.create({
          data: {
            warehouseId: dto.warehouseId,
            gradeType: g.gradeType,
            movementDate: sjDate,
            type: "DELIVERY_OUT",
            qtyKg: -g.qtyKg,
            qtyIkat: -g.qtyIkat,
            unitHppPerKg: g.unitCogsKg,
            totalValue: -g.cogsAmount,
            refType: "LpDeliveryNote",
            refId: dn.id,
            notes: `SJ Parsial ${lineSjNumber} (PO ${po.poNumber})`,
            createdById: user.id,
          },
        });

        const evt04Lines = PoultryPostingRules.buildEggDeliveryLines(
          {
            sjNumber: lineSjNumber,
            poNumber: po.poNumber,
            customerId: po.customerId,
            gradeType: g.gradeType,
            totalInvoiceAmount: g.totalInvoiceAmount,
            cogsAmount: g.cogsAmount,
          },
          accMap,
        );

        let journalId: number | null = null;
        if (evt04Lines.length >= 2) {
          const journal = await this.postingService.post(
            {
              date: sjDate,
              source: "POULTRY_EGG_DELIVERY",
              sourceType: "LpDeliveryNote",
              sourceId: dn.id,
              event: "evt-04",
              refNo: lineSjNumber,
              memo: `SJ Telur ${lineSjNumber} — ${po.customer.name} (${g.qtyIkat} Ikat / ${g.qtyKg} Kg)`,
              createdById: user.id,
              lines: evt04Lines,
            },
            tx,
          );
          journalId = journal?.id ?? null;
          if (journalId) {
            await tx.lpDeliveryNote.update({
              where: { id: dn.id },
              data: { journalEntryId: journalId },
            });
          }
        }

        if (!primaryDn) {
          primaryDn = { ...dn, journalEntryId: journalId };
          primaryJournalId = journalId;
        }
      }

      // 4. Update progres realisasi SO
      const sentA = preparedGrades.find((g) => g.gradeType === "GRADE_A")?.qtyIkat ?? 0;
      const sentB = preparedGrades.find((g) => g.gradeType === "GRADE_B")?.qtyIkat ?? 0;
      const nextDeliveredA = round4(Number(po.deliveredGradeAIkat) + sentA);
      const nextDeliveredB = round4(Number(po.deliveredGradeBIkat) + sentB);
      const isDoneA = nextDeliveredA >= Number(po.contractedGradeAIkat) - 0.0001;
      const isDoneB = nextDeliveredB >= Number(po.contractedGradeBIkat) - 0.0001;
      const nextStatus = isDoneA && isDoneB ? "COMPLETED" : "PARTIAL";

      await tx.lpSalesOrder.update({
        where: { id: po.id },
        data: {
          deliveredGradeAIkat: nextDeliveredA,
          deliveredGradeBIkat: nextDeliveredB,
          status: nextStatus,
        },
      });

      return {
        ...(primaryDn ?? { id: coreDnId ?? invoiceOut.id, sjNumber, dueDate }),
        journalEntryId: primaryJournalId,
        invoiceOut: {
          id: invoiceOut.id,
          number: invoiceOut.number,
          status: invoiceOut.status,
          total: invoiceOut.total,
          dueDate: invoiceOut.dueDate,
        },
      };
    });

    await this.auditService.log({
      actor: user,
      action: "CREATE",
      entityType: "lp-delivery-note",
      entityId: result.id,
      detail: `Terbit SJ ${sjNumber} (SO ${po.poNumber}, tempo s/d ${toIsoDate(result.dueDate)})`,
    });

    return stripPoultryPrices(result, user.role, "poultrySales");
  }
}
