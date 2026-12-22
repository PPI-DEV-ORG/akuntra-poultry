import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit, Optional } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { ApprovalsService } from "../approvals/approvals.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { AuditService } from "../audit/audit.service.js";
import { StockService } from "../stock/stock.service.js";
import { DocumentNumberService } from "../document-number/document-number.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { DocumentTemplatesService } from "../settings/document-templates.service.js";
import { PostingService } from "../accounting/posting.service.js";
import { MappingService } from "../accounting/mapping.service.js";
import { PostingRules } from "../accounting/posting.rules.js";
import { poItemNetUnit } from "../accounting/purchase-vat.js";
import { can } from "../rbac/permissions.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import type {
  DeliveryCreateDto,
  DeliveryListQuery,
  DeliveryReportDto,
  DeliveryStatusDto,
  GoodsDto,
} from "./dto.js";

@Injectable()
export class DeliveryService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly approvals: ApprovalsService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly stock: StockService,
    private readonly docnum: DocumentNumberService,
    private readonly settings: SettingsService,
    private readonly postingService: PostingService,
    private readonly mappingService: MappingService,
    @Optional() private readonly docTemplates?: DocumentTemplatesService,
  ) {
    this.approvals.onChange("SURAT_JALAN", (entityId, status) => this.onApproval(entityId, status));
  }

  async onModuleInit() {
    await this.prisma.main
      .$executeRawUnsafe("ALTER TABLE `DeliveryNote` MODIFY COLUMN `reportText` LONGTEXT NULL")
      .catch(() => {});
  }

  private async onApproval(entityId: number, status: "MENUNGGU" | "DISETUJUI" | "DITOLAK") {
    const row = await this.prisma.main.deliveryNote.findUnique({ where: { id: entityId } });
    if (!row || row.status !== "PENDING") return;
    if (status === "DITOLAK") {
      await this.prisma.main.deliveryNote.update({
        where: { id: entityId },
        data: { status: "DIBATALKAN" },
      });
    }
  }

  async suggestNumber() {
    return { number: await this.docnum.suggest("suratJalan") };
  }

  /**
   * Kaitan SO / invoice disimpan di kolom. Aplikasi lama masih mengirim tag "[so:id]" / "[inv:id]" di alasan:
   * tag dibaca sekali, dipakai bila kolomnya kosong, lalu dibuang dari teks.
   */
  private takeLinks(dto: DeliveryCreateDto) {
    const tagRe = /\s*\[(so|soNum|inv|invNum):[^\]]*\]/gi;
    const texts = [dto.reportText ?? "", ...(dto.locations ?? []).map((l) => l.reason ?? "")].join(" ");
    const soTag = texts.match(/\[so:(\d+)\]/i)?.[1];
    const invTag = texts.match(/\[inv:(\d+)\]/i)?.[1];
    const clientPoId =
      dto.clientPoId !== undefined
        ? dto.clientPoId
        : dto.soId !== undefined
          ? dto.soId
          : soTag
            ? Number(soTag)
            : undefined;
    const invoiceId =
      dto.invoiceId !== undefined
        ? dto.invoiceId
        : invTag
          ? Number(invTag)
          : undefined;
    const locations = dto.locations?.map((l) => ({ ...l, reason: (l.reason ?? "").replace(tagRe, "").trim() || "Pengiriman barang" }));
    const reportText = dto.reportText !== undefined ? dto.reportText.replace(tagRe, "").trim() : undefined;
    return { clientPoId, invoiceId, locations, reportText };
  }

  /**
   * Penanda tangan surat jalan: pengirim, petugas gudang & penerima.
   * Bawaan: pengirim = pembuat; petugas gudang = pembuat bila dia Gudang; penerima surat jalan project = PM project.
   */
  private async signerData(
    dto: DeliveryCreateDto,
    locations: { projectId?: number | null }[] | undefined,
    user: RequestUser,
    current?: { senderId: number | null; senderName: string | null; recipientUserId: number | null; recipientName: string | null } | null,
  ) {
    const txt = (v: unknown) => (v === undefined ? undefined : v && String(v).trim() ? String(v).trim() : null);
    const data: Record<string, unknown> = {};
    if (dto.senderId !== undefined) data.senderId = dto.senderId || null;
    if (dto.senderName !== undefined) data.senderName = txt(dto.senderName);
    if (dto.vehicleNo !== undefined) data.vehicleNo = txt(dto.vehicleNo);
    if (dto.warehouseId !== undefined) data.warehouseId = dto.warehouseId || null;
    if (dto.warehouseStaffId !== undefined) data.warehouseStaffId = dto.warehouseStaffId || null;
    if (dto.recipientUserId !== undefined) data.recipientUserId = dto.recipientUserId || null;
    if (dto.recipientName !== undefined) data.recipientName = txt(dto.recipientName);
    if (dto.recipientTitle !== undefined) data.recipientTitle = txt(dto.recipientTitle);
    if (dto.recipientPhone !== undefined) data.recipientPhone = txt(dto.recipientPhone);

    if (!current) {
      if (data.warehouseStaffId === undefined && String(user.role).toUpperCase() === "GUDANG") data.warehouseStaffId = user.id;
    }
    // Penerima bawaan: PM project tujuan
    const hasRecipient = data.recipientUserId || data.recipientName || (data.recipientUserId === undefined && data.recipientName === undefined && (current?.recipientUserId || current?.recipientName));
    const projectId = locations?.find((l) => l.projectId)?.projectId;
    if (!hasRecipient && projectId) {
      const pj = await this.prisma.main.project.findUnique({ where: { id: projectId }, select: { pic: { select: { id: true, name: true, phone: true } } } });
      if (pj?.pic) {
        data.recipientUserId = pj.pic.id;
        data.recipientName = pj.pic.name;
        if (!data.recipientTitle) data.recipientTitle = "Project Manager";
        if (!data.recipientPhone && pj.pic.phone) data.recipientPhone = pj.pic.phone;
      }
    }
    if (data.recipientUserId && !data.recipientName) {
      const u = await this.prisma.main.user.findUnique({ where: { id: Number(data.recipientUserId) }, select: { name: true, phone: true } });
      if (u) {
        data.recipientName = u.name;
        if (!data.recipientPhone && u.phone) data.recipientPhone = u.phone;
      }
    }
    return data;
  }

  async create(dto: DeliveryCreateDto, user: RequestUser) {
    const links = this.takeLinks(dto);
    if (!links.clientPoId) {
      throw new BadRequestException("Sales Order (SO) wajib dipilih saat membuat surat jalan");
    }
    dto = { ...dto, locations: links.locations ?? dto.locations, reportText: links.reportText ?? dto.reportText };
    const locations = dto.locations?.length ? dto.locations : [{ destination: "-", reason: "Dinas luar" }];
    const withGoods = dto.withGoods === true || dto.withGoods === "true";
    const date = dto.date ? new Date(dto.date) : new Date();

    let number = dto.number?.trim();
    if (number) {
      const dup = await this.prisma.main.deliveryNote.findUnique({ where: { number } });
      if (dup) {
        const isAutoPattern = /^SJN\/\d{4}\/\d{2}\/\d+$/i.test(number);
        if (isAutoPattern) {
          number = await this.docnum.next("suratJalan", date);
        } else {
          throw new ConflictException(`Nomor ${number} sudah dipakai`);
        }
      }
    } else {
      number = await this.docnum.next("suratJalan", date);
    }

    const scanFileId = dto.scanFileId ?? dto.fileId;
    const signers = await this.signerData(dto, locations, user, null);
    const createData = {
      ...signers,
      number,
      creatorId: user.id,
      withGoods,
      date,
      // Surat jalan baru selalu dimulai dari PENDING sampai disetujui Finance/Bos
      status: "PENDING" as const,
      clientPoId: links.clientPoId ?? null,
      invoiceId: links.invoiceId ?? null,
      reportText: dto.reportText,
      reportFileId: dto.reportFileId,
      scanFileId,
      locations: {
        create: locations.map((l) => ({
          destination: l.destination || "-",
          reason: l.reason || "Dinas luar",
          projectId: l.projectId ?? null,
        })),
      },
      items: dto.items?.length
        ? {
            create: dto.items.map((i) => ({
              productId: i.productId,
              warehouseId: i.warehouseId ?? null,
              qty: i.qty ?? 1,
              serials: i.serials ?? null,
              note: i.note ?? null,
            })),
          }
        : undefined,
    };
    const includeSelect = {
      creator: { select: { name: true, role: true } },
      clientPo: { select: { id: true, number: true, soNumber: true } },
      invoice: { select: { id: true, number: true } },
      locations: { include: { project: { select: { name: true } } } },
      items: {
        include: {
          product: { select: { id: true, name: true, sku: true, unit: true, hasSerial: true, brand: true } },
          warehouse: { select: { id: true, name: true } },
        },
      },
    };

    const templateSnapshot = this.docTemplates
      ? ((await this.docTemplates.buildSnapshot("SURAT_JALAN").catch(() => null)) as never)
      : undefined;

    // reportText sudah LONGTEXT di skema; tidak ada lagi ALTER TABLE saat runtime.
    const row = await this.prisma.main.deliveryNote.create({
      data: {
        ...createData,
        ...(templateSnapshot ? { templateSnapshot } : {}),
      },
      include: includeSelect,
    });

    if (scanFileId) {
      await this.prisma.main.file.update({
        where: { id: scanFileId },
        data: { refType: "delivery-note", refId: String(row.id) },
      }).catch(() => {});
    }

    await this.approvals.request({
      kind: "SURAT_JALAN",
      entityId: row.id,
      title: `Surat jalan ${number}`,
      amount: 0,
      requestedBy: user,
      href: `/delivery-notes/${row.id}`,
    });

    // PM project / penerima internal diberi tahu ada barang menuju lokasinya
    const recipientUserId = (signers.recipientUserId as number | null | undefined) ?? null;
    if (recipientUserId && recipientUserId !== user.id) {
      await this.notifications
        .notify({
          userIds: [recipientUserId],
          kind: "SURAT",
          text: `Surat jalan ${number} menuju ${locations[0].destination} — Anda penerima barangnya di lokasi`,
          href: `/delivery-notes/${row.id}`,
        })
        .catch(() => {});
    }

    if (withGoods) {
      await this.notifications.notify({
        roles: ["GUDANG"],
        kind: "SURAT",
        text: `Surat jalan ${number} — barang siap discan untuk ${locations[0].destination}`,
        href: `/delivery-notes/${row.id}`,
      });
    }
    this.notifications.dataChange("delivery-notes", "create", row.id);
    return row;
  }

  async update(id: number, dto: DeliveryCreateDto, user: RequestUser) {
    const row = await this.prisma.main.deliveryNote.findUnique({
      where: { id },
      include: { locations: true, items: true },
    });
    if (!row) throw new NotFoundException("Surat jalan tidak ditemukan");
    if (row.status === "DIBATALKAN") {
      throw new BadRequestException("Surat jalan yang sudah dibatalkan tidak dapat diubah");
    }

    const links = this.takeLinks(dto);
    dto = { ...dto, locations: links.locations ?? dto.locations, reportText: links.reportText ?? dto.reportText };

    const isStockLocked = row.status === "DIKIRIM" || row.status === "DITERIMA";
    const nextWithGoods =
      dto.withGoods !== undefined ? dto.withGoods === true || dto.withGoods === "true" : undefined;

    if (isStockLocked) {
      if (nextWithGoods !== undefined && nextWithGoods !== row.withGoods) {
        throw new BadRequestException(
          "Status membawa barang tidak dapat diubah setelah surat jalan berstatus Dikirim/Diterima. Batalkan surat jalan terlebih dahulu jika ingin mengubah barang.",
        );
      }
      if (dto.items !== undefined) {
        const norm = (list: { productId: number; qty: number; serials?: string | null }[]) =>
          list.map((i) => ({
            productId: Number(i.productId),
            qty: Number(i.qty ?? 1),
            serials: (i.serials ?? "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
              .sort()
              .join(","),
          }));
        const curNorm = norm(row.items);
        const nextNorm = norm(dto.items);
        const sameItems =
          curNorm.length === nextNorm.length &&
          curNorm.every(
            (c, idx) =>
              c.productId === nextNorm[idx].productId &&
              c.qty === nextNorm[idx].qty &&
              c.serials === nextNorm[idx].serials,
          );
        if (!sameItems) {
          throw new BadRequestException(
            "Daftar barang dan SN tidak dapat diubah setelah surat jalan berstatus Dikirim/Diterima. Batalkan surat jalan terlebih dahulu jika ingin mengubah barang.",
          );
        }
      }
    }

    if (dto.status === "DIKIRIM" && row.status !== "DIKIRIM" && row.status !== "DITERIMA") {
      await this.assertApproved(id);
    }

    if (dto.status === "DITERIMA") {
      const hasProof = dto.scanFileId ?? dto.fileId ?? row.scanFileId;
      if (!hasProof) {
        throw new BadRequestException("Bukti tanda terima / scan surat jalan bertanda tangan wajib dilampirkan sebelum status dapat diubah menjadi Diterima");
      }
    }

    if (dto.status === "DIBATALKAN") {
      await this.postingService.reverse("DeliveryNote", id, "shipped", dto.reason || "Surat jalan dibatalkan", user.id).catch(() => {});
    }

    const shouldUpdateItems = !isStockLocked && (dto.items !== undefined || nextWithGoods === false);
    const itemsToCreate = nextWithGoods === false ? [] : (dto.items ?? []);

    const signers = await this.signerData(dto, dto.locations ?? row.locations, user, row);
    const updated = await this.prisma.main.deliveryNote.update({
      where: { id },
      data: {
        ...signers,
        ...(dto.date ? { date: new Date(dto.date) } : {}),
        ...(nextWithGoods !== undefined && !isStockLocked ? { withGoods: nextWithGoods } : {}),
        ...(dto.status ? { status: dto.status } : {}),
        ...(links.clientPoId !== undefined ? { clientPoId: links.clientPoId } : {}),
        ...(links.invoiceId !== undefined ? { invoiceId: links.invoiceId } : {}),
        ...(dto.reportText !== undefined ? { reportText: dto.reportText, reportAt: new Date() } : {}),
        ...(dto.reportFileId !== undefined ? { reportFileId: dto.reportFileId } : {}),
        ...(dto.scanFileId !== undefined || dto.fileId !== undefined ? { scanFileId: dto.scanFileId ?? dto.fileId } : {}),
        ...(dto.locations?.length
          ? {
              locations: {
                deleteMany: {},
                create: dto.locations.map((l) => ({
                  destination: l.destination || "-",
                  reason: l.reason || "Dinas luar",
                  projectId: l.projectId ?? null,
                })),
              },
            }
          : {}),
        ...(shouldUpdateItems
          ? {
              items: {
                deleteMany: {},
                ...(itemsToCreate.length
                  ? {
                      create: itemsToCreate.map((i) => ({
                        productId: i.productId,
                        warehouseId: i.warehouseId ?? null,
                        qty: i.qty ?? 1,
                        serials: i.serials ?? null,
                        note: i.note ?? null,
                      })),
                    }
                  : {}),
              },
            }
          : {}),
      },
      include: {
        creator: { select: { name: true, role: true } },
        clientPo: { select: { id: true, number: true, soNumber: true } },
        invoice: { select: { id: true, number: true } },
        locations: { include: { project: { select: { name: true } } } },
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true, unit: true, hasSerial: true, brand: true } },
            warehouse: { select: { id: true, name: true } },
          },
        },
      },
    });

    const effectiveStatus = dto.status || row.status;
    if (!isStockLocked && ["DIKIRIM", "DITERIMA"].includes(effectiveStatus) && dto.items?.length) {
      const firstLoc = updated.locations?.[0] || row.locations?.[0];
      await this.syncSerialsOnUpdate(id, row.number, effectiveStatus, firstLoc, dto.items, user);
    }

    if (dto.scanFileId || dto.fileId) {
      const fid = dto.scanFileId ?? dto.fileId;
      const fileRow = await this.prisma.main.file.findUnique({ where: { id: Number(fid) } }).catch(() => null);
      const isImg = fileRow?.mimeType?.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif)$/i.test(fileRow?.originalName || "");
      await this.prisma.main.file.update({
        where: { id: Number(fid) },
        data: { refType: "delivery-note", refId: String(id), kind: isImg ? "FOTO" : "DOKUMEN" },
      }).catch(() => {});
    }
    if (dto.reportFileId) {
      const fileRow = await this.prisma.main.file.findUnique({ where: { id: Number(dto.reportFileId) } }).catch(() => null);
      const isImg = fileRow?.mimeType?.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif)$/i.test(fileRow?.originalName || "");
      await this.prisma.main.file.update({
        where: { id: Number(dto.reportFileId) },
        data: { refType: "delivery-note-report", refId: String(id), kind: isImg ? "FOTO" : "DOKUMEN" },
      }).catch(() => {});
    }

    this.notifications.dataChange("delivery-notes", "update", updated.id);
    if (effectiveStatus && ["DIKIRIM", "DITERIMA"].includes(effectiveStatus)) {
      await this.postDeliveryJournalIfEligible(id, user.id);
    }
    return this.get(id);
  }

  private async syncSerialsOnUpdate(
    id: number,
    dnNumber: string,
    dnStatus: string,
    firstLocation: any,
    items: any[],
    user: RequestUser,
  ) {
    const rawSerials = (items ?? [])
      .flatMap((it) => (it.serials ? String(it.serials).split(",") : []))
      .map((s) => s.trim())
      .filter(Boolean);
    const uniqueSerials = Array.from(new Set(rawSerials));
    if (uniqueSerials.length === 0) return;

    const units = await this.prisma.main.serialUnit.findMany({
      where: { sn: { in: uniqueSerials } },
    });

    const isDelivered = dnStatus === "DITERIMA";
    const targetStatus = isDelivered && firstLocation?.projectId ? "TERPASANG" : "DIKIRIM";

    for (const u of units) {
      const existingMovement = await this.prisma.main.stockMovement.findFirst({
        where: { deliveryNoteId: id, serialUnitId: u.id },
      });

      if (!existingMovement) {
        const unlinkedMovement = await this.prisma.main.stockMovement.findFirst({
          where: { deliveryNoteId: id, productId: u.productId, serialUnitId: null },
        });

        if (unlinkedMovement) {
          if (Number(unlinkedMovement.qty) > 1) {
            await this.prisma.main.stockMovement.update({
              where: { id: unlinkedMovement.id },
              data: { qty: Number(unlinkedMovement.qty) - 1 },
            });
            await this.prisma.main.stockMovement.create({
              data: {
                date: unlinkedMovement.date,
                type: "OUT",
                category: unlinkedMovement.category,
                productId: u.productId,
                fromWarehouseId: unlinkedMovement.fromWarehouseId,
                qty: 1,
                serialUnitId: u.id,
                deliveryNoteId: id,
                projectId: firstLocation?.projectId ?? unlinkedMovement.projectId ?? null,
                reason: unlinkedMovement.reason,
                createdById: user.id,
              },
            });
          } else {
            await this.prisma.main.stockMovement.update({
              where: { id: unlinkedMovement.id },
              data: { serialUnitId: u.id },
            });
          }
        } else {
          await this.stock.applyMovement({
            date: new Date(),
            type: "OUT",
            category: "KELUAR_SURAT_JALAN",
            productId: u.productId,
            fromWarehouseId: u.warehouseId ?? undefined,
            qty: 1,
            serialUnitId: u.id,
            deliveryNoteId: id,
            projectId: firstLocation?.projectId ?? null,
            reason: firstLocation ? `${firstLocation.destination} — ${firstLocation.reason}` : null,
            createdById: user.id,
          }).catch(() => {});
        }
      }

      if (u.status !== targetStatus) {
        await this.prisma.main.serialUnit.update({
          where: { id: u.id },
          data: {
            status: targetStatus,
            warehouseId: null,
            ...(isDelivered && firstLocation?.projectId ? { projectId: firstLocation.projectId } : {}),
          },
        });
        await this.prisma.main.stockReservation.updateMany({
          where: { serialUnitId: u.id, releasedAt: null },
          data: { releasedAt: new Date() },
        });
        await this.prisma.main.serialUnitHistory.create({
          data: {
            serialUnitId: u.id,
            status: targetStatus,
            projectId: isDelivered ? firstLocation?.projectId : null,
            note: isDelivered
              ? `Diterima dan terpasang di lokasi ${firstLocation?.destination ?? "-"} (surat jalan ${dnNumber})`
              : `Keluar dengan surat jalan ${dnNumber} (input SN)`,
            changedById: user.id,
          },
        });
      }
    }
  }

  async list(q: DeliveryListQuery) {
    const where = {
      ...(q.status ? { status: q.status as never } : {}),
      ...(q.withGoods !== undefined ? { withGoods: q.withGoods === "true" } : {}),
      ...(q.creatorId ? { creatorId: q.creatorId } : {}),
      ...(q.from || q.to
        ? { date: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } }
        : {}),
      ...(q.q ? { number: { contains: q.q } } : {}),
    };
    const [total, rows] = await Promise.all([
      this.prisma.main.deliveryNote.count({ where }),
      this.prisma.main.deliveryNote.findMany({
        where,
        include: {
          creator: { select: { name: true, role: true } },
          sender: { select: { id: true, name: true, role: true, phone: true } },
          warehouseStaff: { select: { id: true, name: true, role: true } },
          warehouse: { select: { id: true, name: true } },
          recipientUser: { select: { id: true, name: true, role: true, phone: true } },
        clientPo: { select: { id: true, number: true, soNumber: true } },
          invoice: { select: { id: true, number: true } },
          locations: { include: { project: { select: { name: true } } } },
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true, unit: true, hasSerial: true, brand: true } },
              warehouse: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: [{ date: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
    ]);
    const items = await Promise.all(
      rows.map(async (r) => ({ ...r, approval: await this.approvals.getFor("SURAT_JALAN", r.id) })),
    );
    return { items, total, page: q.page, limit: q.limit };
  }

  async get(id: number) {
    const row = await this.prisma.main.deliveryNote.findUnique({
      where: { id },
      include: {
        creator: { select: { id: true, name: true, role: true } },
        sender: { select: { id: true, name: true, role: true, phone: true } },
        warehouseStaff: { select: { id: true, name: true, role: true } },
        warehouse: { select: { id: true, name: true } },
        recipientUser: { select: { id: true, name: true, role: true, phone: true } },
        clientPo: { select: { id: true, number: true, soNumber: true } },
        invoice: { select: { id: true, number: true } },
        locations: { include: { project: { select: { id: true, name: true } } } },
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true, unit: true, hasSerial: true, brand: true } },
            warehouse: { select: { id: true, name: true } },
          },
        },
        movements: {
          include: {
            serialUnit: { select: { sn: true, status: true } },
            product: { select: { name: true, sku: true, unit: true } },
            fromWarehouse: { select: { name: true } },
          },
        },
        expenses: { select: { id: true, amount: true, description: true, status: true } },
      },
    });
    if (!row) throw new NotFoundException("Surat jalan tidak ditemukan");
    const [scanFile, reportFile, approval] = await Promise.all([
      row.scanFileId
        ? this.prisma.main.file.findUnique({
            where: { id: row.scanFileId },
            select: { id: true, originalName: true, mimeType: true, size: true, kind: true },
          }).catch(() => null)
        : null,
      row.reportFileId
        ? this.prisma.main.file.findUnique({
            where: { id: row.reportFileId },
            select: { id: true, originalName: true, mimeType: true, size: true, kind: true },
          }).catch(() => null)
        : null,
      this.approvals.getFor("SURAT_JALAN", id),
    ]);
    return { ...row, scanFile, reportFile, approval };
  }

  private async assertApproved(id: number) {
    const approval = await this.approvals.getFor("SURAT_JALAN", id);
    if (approval && approval.status === "DITOLAK") {
      throw new BadRequestException("Surat jalan ditolak Finance/Bos");
    }
    if (approval && approval.status !== "DISETUJUI") {
      throw new BadRequestException("Surat jalan belum disetujui Finance/Bos. Tunggu persetujuan sebelum mengirim barang.");
    }
  }

  /** Siapkan dan keluarkan barang (Serial Number & Barang Curah) untuk Surat Jalan. */
  async prepareGoods(id: number, dto: GoodsDto, user: RequestUser) {
    const row = await this.prisma.main.deliveryNote.findUnique({
      where: { id },
      include: {
        locations: true,
        items: { include: { product: true } },
        clientPo: { select: { projectId: true } },
        invoice: { select: { projectId: true } },
      },
    });
    if (!row) throw new NotFoundException("Surat jalan tidak ditemukan");

    const firstLocation = row.locations[0];
    // Project dari lokasi surat jalan; jika kosong, ikuti project SO / Invoice yang dikirim.
    const effectiveProjectId =
      firstLocation?.projectId ?? row.clientPo?.projectId ?? row.invoice?.projectId ?? null;
    // Guard Stok Negatif (Poin 4 & 5 E7): Verifikasi saldo stok fisik total & per gudang sebelum Surat Jalan dikirim
    const itemsToCheck = dto.items?.length ? dto.items : row.items;
    const requestedByProduct = new Map<number, number>();
    const requestedByProductWarehouse = new Map<string, { productId: number; warehouseId: number; qty: number }>();
    for (const it of itemsToCheck) {
      if (!it.productId) continue;
      const q = Number(it.qty || 0);
      requestedByProduct.set(it.productId, (requestedByProduct.get(it.productId) ?? 0) + q);
      const targetWhId = it.warehouseId ?? row.warehouseId ?? null;
      const hasDeclaredSn = Boolean(it.serials && String(it.serials).trim().length > 0);
      if (targetWhId && !hasDeclaredSn) {
        const key = `${it.productId}:${targetWhId}`;
        const prev = requestedByProductWarehouse.get(key);
        requestedByProductWarehouse.set(key, {
          productId: it.productId,
          warehouseId: targetWhId,
          qty: (prev?.qty ?? 0) + q,
        });
      }
    }
    for (const [productId, totalReq] of requestedByProduct.entries()) {
      const totalAvail = await this.prisma.main.stockBalance.aggregate({
        where: { productId },
        _sum: { qty: true },
      });
      const currentStock = totalAvail._sum.qty || 0;
      if (currentStock < totalReq) {
        const prod = await this.prisma.main.product.findUnique({ where: { id: productId } });
        throw new BadRequestException(
          `Stok tidak mencukupi untuk "${prod?.name || productId}". Tersedia: ${currentStock}, Dikirim: ${totalReq}. Pengiriman Surat Jalan ditolak untuk mencegah stok minus.`,
        );
      }
    }
    for (const req of requestedByProductWarehouse.values()) {
      const whBal = await this.prisma.main.stockBalance.findFirst({
        where: { productId: req.productId, warehouseId: req.warehouseId },
      });
      const whStock = whBal?.qty ?? 0;
      if (whStock < req.qty) {
        const [prod, wh] = await Promise.all([
          this.prisma.main.product.findUnique({ where: { id: req.productId } }),
          this.prisma.main.warehouse.findUnique({ where: { id: req.warehouseId } }),
        ]);
        throw new BadRequestException(
          `Stok "${prod?.name || req.productId}" di ${wh?.name || `Gudang #${req.warehouseId}`} tidak mencukupi. Tersedia: ${whStock}, Dikirim: ${req.qty}. Pilih gudang lain atau lakukan transfer stok terlebih dahulu.`,
        );
      }
    }

    const defaultWarehouse =
      (await this.prisma.main.warehouse.findFirst({ where: { status: "AKTIF" } })) ??
      (await this.prisma.main.warehouse.findFirst());

    const alreadyDispatched = await this.prisma.main.stockMovement.count({
      where: { deliveryNoteId: id, type: "OUT" },
    });
    if (alreadyDispatched > 0) {
      await this.prisma.main.deliveryNote.update({
        where: { id },
        data: { status: "DIKIRIM" },
      });
      await this.postDeliveryJournalIfEligible(id, user.id);
      return this.get(id);
    }

    let dispatchedCount = 0;

    // 1. Proses Serial Number jika ada (gabungkan dto.serials & SN yang tersimpan di item surat jalan)
    const itemSerials = (row.items ?? [])
      .flatMap((it) => (it.serials ? it.serials.split(",") : []))
      .map((s) => s.trim())
      .filter(Boolean);
    const serialList = Array.from(
      new Set([
        ...(dto.serials ?? []).map((s) => s.trim()).filter(Boolean),
        ...itemSerials,
      ]),
    );
    const dispatchedSerialProductQty = new Map<number, number>();
    if (serialList.length > 0) {
      const units = await this.prisma.main.serialUnit.findMany({ where: { sn: { in: serialList } } });
      for (const u of units) {
        if ((u.status === "DI_GUDANG" || u.status === "RESERVED") && u.warehouseId) {
          await this.stock.applyMovement({
            date: row.date,
            type: "OUT",
            category: "KELUAR_SURAT_JALAN",
            productId: u.productId,
            fromWarehouseId: u.warehouseId,
            qty: 1,
            serialUnitId: u.id,
            deliveryNoteId: row.id,
            projectId: effectiveProjectId,
            reason: firstLocation ? `${firstLocation.destination} — ${firstLocation.reason}` : null,
            createdById: user.id,
          });
          await this.prisma.main.serialUnit.update({
            where: { id: u.id },
            data: { status: "DIKIRIM", warehouseId: null },
          });
          await this.prisma.main.stockReservation.updateMany({
            where: { serialUnitId: u.id, releasedAt: null },
            data: { releasedAt: new Date() },
          });
          await this.prisma.main.serialUnitHistory.create({
            data: {
              serialUnitId: u.id,
              status: "DIKIRIM",
              warehouseId: u.warehouseId,
              note: `Keluar dengan surat jalan ${row.number}`,
              changedById: user.id,
            },
          });
          dispatchedCount++;
          dispatchedSerialProductQty.set(u.productId, (dispatchedSerialProductQty.get(u.productId) ?? 0) + 1);
        }
      }
    }

    // 2. Proses Barang Curah & Sisa Barang Serial yang belum ter-scan SN spesifik
    const itemsToProcess = dto.items?.length ? dto.items : row.items;
    for (const item of itemsToProcess) {
      if (!item.productId) continue;
      const product = await this.prisma.main.product.findUnique({ where: { id: item.productId } });
      if (!product) continue;
      const alreadyForProd = dispatchedSerialProductQty.get(item.productId) ?? 0;
      const remainingQty = Math.max(0, Number(item.qty || 0) - alreadyForProd);
      if (remainingQty <= 0) continue;

      if (product.hasSerial) {
        const itemHasDeclaredSerials = Boolean(item.serials && String(item.serials).trim().length > 0);
        if (itemHasDeclaredSerials) {
          const autoUnits = await this.prisma.main.serialUnit.findMany({
            where: {
              productId: item.productId,
              status: { in: ["DI_GUDANG", "RESERVED"] },
              warehouseId: { not: null },
            },
            take: remainingQty,
          });
          for (const u of autoUnits) {
            if (!u.warehouseId) continue;
            await this.stock.applyMovement({
              date: row.date,
              type: "OUT",
              category: "KELUAR_SURAT_JALAN",
              productId: u.productId,
              fromWarehouseId: u.warehouseId,
              qty: 1,
              serialUnitId: u.id,
              deliveryNoteId: row.id,
              projectId: effectiveProjectId,
              reason: firstLocation ? `${firstLocation.destination} — ${firstLocation.reason}` : null,
              createdById: user.id,
            });
            await this.prisma.main.serialUnit.update({
              where: { id: u.id },
              data: { status: "DIKIRIM", warehouseId: null },
            });
            await this.prisma.main.stockReservation.updateMany({
              where: { serialUnitId: u.id, releasedAt: null },
              data: { releasedAt: new Date() },
            });
            await this.prisma.main.serialUnitHistory.create({
              data: {
                serialUnitId: u.id,
                status: "DIKIRIM",
                warehouseId: u.warehouseId,
                note: `Keluar dengan surat jalan ${row.number}`,
                changedById: user.id,
              },
            });
            dispatchedCount++;
          }
          const stillRemaining = remainingQty - autoUnits.length;
          if (stillRemaining <= 0) continue;
        }

        const balance =
          (await this.prisma.main.stockBalance.findFirst({
            where: { productId: item.productId, qty: { gte: remainingQty } },
          })) ??
          (await this.prisma.main.stockBalance.findFirst({
            where: { productId: item.productId, qty: { gt: 0 } },
          }));
        const warehouseId = balance?.warehouseId ?? defaultWarehouse?.id;
        if (warehouseId) {
          await this.stock.applyMovement({
            date: row.date,
            type: "OUT",
            category: "KELUAR_SURAT_JALAN",
            productId: item.productId,
            fromWarehouseId: warehouseId,
            qty: remainingQty,
            deliveryNoteId: row.id,
            projectId: effectiveProjectId,
            reason: firstLocation ? `${firstLocation.destination} — ${firstLocation.reason} (Barang SN belum scan)` : null,
            createdById: user.id,
          }).catch(() => {});
          dispatchedCount += remainingQty;
        }
        continue;
      }

      const explicitWarehouseId = item.warehouseId ?? row.warehouseId ?? null;
      let warehouseId = explicitWarehouseId ?? undefined;
      if (!warehouseId) {
        const balance =
          (await this.prisma.main.stockBalance.findFirst({
            where: { productId: item.productId, qty: { gte: remainingQty } },
          })) ??
          (await this.prisma.main.stockBalance.findFirst({
            where: { productId: item.productId, qty: { gt: 0 } },
          }));
        warehouseId = balance?.warehouseId ?? defaultWarehouse?.id;
      }
      if (warehouseId) {
        await this.stock.applyMovement({
          date: row.date,
          type: "OUT",
          category: "KELUAR_SURAT_JALAN",
          productId: item.productId,
          fromWarehouseId: warehouseId,
          qty: remainingQty,
          deliveryNoteId: row.id,
          projectId: effectiveProjectId,
          reason: firstLocation ? `${firstLocation.destination} — ${firstLocation.reason} (Barang curah)` : null,
          createdById: user.id,
        }).catch(() => {});
        dispatchedCount += remainingQty;
      }
    }

    // Petugas gudang yang mengeluarkan barang & gudang asal (untuk tanda tangan surat jalan)
    const firstOut = await this.prisma.main.stockMovement.findFirst({
      where: { deliveryNoteId: id, fromWarehouseId: { not: null } },
      select: { fromWarehouseId: true },
      orderBy: { id: "asc" },
    });
    const current = await this.prisma.main.deliveryNote.findUnique({ where: { id }, select: { warehouseStaffId: true, warehouseId: true } });
    await this.prisma.main.deliveryNote.update({
      where: { id },
      data: {
        status: "DIKIRIM",
        ...(current?.warehouseStaffId ? {} : { warehouseStaffId: user.id }),
        ...(current?.warehouseId || !firstOut?.fromWarehouseId ? {} : { warehouseId: firstOut.fromWarehouseId }),
      },
    });

    // Posting Akuntansi E7: Pengiriman Barang Surat Jalan -> Dr HPP Cr Persediaan (1200)
    await this.postDeliveryJournalIfEligible(id, user.id);

    await this.notifications.notify({
      userIds: [row.creatorId],
      kind: "SURAT",
      text: `${dispatchedCount} unit/item barang siap & diberangkatkan dengan surat jalan ${row.number}`,
      href: `/delivery-notes/${row.id}`,
    });
    await this.audit.log({
      actor: user,
      action: "SCAN_BARANG_SURAT_JALAN",
      entityType: "deliveryNote",
      entityId: row.id,
      detail: `${row.number}: ${dispatchedCount} barang diberangkatkan`,
    });
    return this.get(id);
  }

  async setStatus(id: number, dto: DeliveryStatusDto, user: RequestUser) {
    const row = await this.prisma.main.deliveryNote.findUnique({
      where: { id },
      include: { locations: true, items: true },
    });
    if (!row) throw new NotFoundException("Surat jalan tidak ditemukan");

    if (dto.scanFileId) {
      await this.prisma.main.deliveryNote.update({
        where: { id },
        data: { scanFileId: dto.scanFileId },
      });
      row.scanFileId = dto.scanFileId;
    }

    if (dto.status === "DITERIMA") {
      const hasProof = row.scanFileId || dto.scanFileId;
      if (!hasProof) {
        throw new BadRequestException("Bukti tanda terima / scan surat jalan bertanda tangan wajib dilampirkan sebelum status dapat diubah menjadi Diterima");
      }
    }

    if (dto.status === "DIKIRIM" && row.status !== "DIKIRIM" && row.status !== "DITERIMA") {
      await this.assertApproved(id);
    }

    if (dto.status === "DIKIRIM" && (row.withGoods || (row.items && row.items.length > 0))) {
      await this.prepareGoods(id, {}, user).catch(() => {});
    }

    if (dto.status === "DITERIMA") {
      const firstLocation = row.locations[0];
      if (firstLocation?.projectId) {
        const movements = await this.prisma.main.stockMovement.findMany({
          where: { deliveryNoteId: id, serialUnitId: { not: null } },
        });
        for (const m of movements) {
          if (m.serialUnitId) {
            await this.prisma.main.serialUnit.update({
              where: { id: m.serialUnitId },
              data: { status: "TERPASANG", projectId: firstLocation.projectId },
            });
            await this.prisma.main.serialUnitHistory.create({
              data: {
                serialUnitId: m.serialUnitId,
                status: "TERPASANG",
                projectId: firstLocation.projectId,
                note: `Diterima dan terpasang di lokasi proyek ${firstLocation.destination}`,
                changedById: user.id,
              },
            });
          }
        }
      }
    }

    if (dto.status === "DIBATALKAN") {
      await this.postingService.reverse("DeliveryNote", id, "shipped", dto.reason || "Surat jalan dibatalkan", user.id).catch(() => {});
    }

    const updated = await this.prisma.main.deliveryNote.update({
      where: { id },
      data: {
        status: dto.status,
        ...(dto.status === "DITERIMA" ? { receiveById: user.id, receivedAt: new Date() } : {}),
      },
      include: { creator: { select: { name: true } } },
    });
    if (["DIKIRIM", "DITERIMA"].includes(dto.status)) {
      await this.postDeliveryJournalIfEligible(id, user.id);
    }
    await this.audit.log({
      actor: user,
      action: "UBAH_STATUS_SURAT_JALAN",
      entityType: "deliveryNote",
      entityId: id,
      detail: `${row.number}: ${row.status} → ${dto.status}${dto.reason ? ` — ${dto.reason}` : ""}`,
    });
    if (row.creatorId !== user.id) {
      await this.notifications.notify({
        userIds: [row.creatorId],
        kind: "SURAT",
        text: `Surat jalan ${row.number}: ${row.status} → ${dto.status}${dto.reason ? ` (${dto.reason})` : ""}`,
        href: `/delivery-notes/${id}`,
      });
    }
    if (dto.status === "DITERIMA") {
      await this.notifications.notify({
        roles: ["GUDANG", "PM"],
        kind: "SURAT",
        text: `Surat jalan ${row.number} telah diterima di lokasi tujuan`,
        href: `/delivery-notes/${id}`,
      });
    }
    this.notifications.dataChange("delivery-notes", "status", updated.id);
    return updated;
  }

  /** Pembuat (atau Gudang/Admin) membatalkan surat jalan sendiri. */
  async cancel(id: number, reason: string, user: RequestUser) {
    const row = await this.prisma.main.deliveryNote.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Surat jalan tidak ditemukan");
    return this.setStatus(id, { status: "DIBATALKAN", reason: reason || "Dibatalkan" }, user);
  }

  async remove(id: number, user: RequestUser) {
    const row = await this.prisma.main.deliveryNote.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Surat jalan tidak ditemukan");
    await this.prisma.main.$transaction(async (tx) => {
      await tx.approval.deleteMany({ where: { kind: "SURAT_JALAN", entityId: id } });
      await tx.deliveryNoteLocation.deleteMany({ where: { deliveryNoteId: id } });
      await tx.deliveryNoteItem.deleteMany({ where: { deliveryNoteId: id } });
      await tx.deliveryNote.delete({ where: { id } });
    });
    await this.audit.log({
      actor: user,
      action: "HAPUS_SURAT_JALAN",
      entityType: "deliveryNote",
      entityId: id,
      detail: `${row.number} dihapus`,
    });
    this.notifications.dataChange("delivery-notes", "delete", id);
    return { id, deleted: true };
  }

  /** Laporan hasil setelah selesai (pembuat wajib mengisi). */
  async report(id: number, dto: DeliveryReportDto, user: RequestUser) {
    const row = await this.prisma.main.deliveryNote.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Surat jalan tidak ditemukan");
    const allowed =
      row.creatorId === user.id ||
      user.role === "SUPER_ADMIN" ||
      user.role === "ADMIN" ||
      can(user.role, "delivery", "U");
    if (!allowed) throw new ForbiddenException("Hanya pembuat, Gudang, atau Admin yang dapat mengisi laporan");

    const updated = await this.prisma.main.deliveryNote.update({
      where: { id },
      data: { reportText: dto.reportText, reportFileId: dto.reportFileId ?? null, reportAt: new Date() },
    });
    await this.audit.log({
      actor: user,
      action: "LAPORAN_SURAT_JALAN",
      entityType: "deliveryNote",
      entityId: id,
      detail: `${row.number} — laporan hasil diisi`,
    });
    await this.notifications.notify({
      roles: ["FINANCE", "BOS"],
      kind: "SURAT",
      text: `Laporan hasil surat jalan ${row.number} oleh ${user.name}`,
      href: `/delivery-notes/${id}`,
    });
    this.notifications.dataChange("delivery-notes", "update", updated.id);
    return updated;
  }

  private companyProfile = async (): Promise<{ name: string; address: string; phone: string }> => {
    try {
      const profile: any = await this.settings.getCompanyProfile();
      return {
        name: profile?.name || (await this.settings.getValue("nama.perusahaan").catch(() => "")) || "Akuntra",
        address: profile?.address || "",
        phone: profile?.phone || "",
      };
    } catch {
      return { name: "Akuntra", address: "", phone: "" };
    }
  };

  /** Data cetak surat jalan: identitas, tujuan, barang (+SN), dan 3 penanda tangan (gudang, pengirim, penerima). */
  async toPdf(id: number) {
    const row: any = await this.get(id);
    const company = await this.companyProfile();
    const fmt = (d: Date | null) => (d ? new Date(d).toLocaleDateString("id-ID", { day: "2-digit", month: "long", year: "numeric" }) : "-");
    const loc = row.locations?.[0];
    const project = row.locations?.find((l: any) => l.project)?.project?.name ?? null;

    // Barang diringkas per produk (qty dijumlah, SN digabung dipisah koma)
    const grouped = new Map<string, { name: string; sku: string; unit: string; qty: number; sns: string[] }>();
    for (const it of row.items ?? []) {
      const key = it.productId ? `p${it.productId}` : `n${it.note ?? it.id}`;
      const g = grouped.get(key) ?? {
        name: it.product?.name ?? it.note ?? "Barang",
        sku: it.product?.sku ?? "-",
        unit: it.product?.unit ?? "unit",
        qty: 0,
        sns: [] as string[],
      };
      g.qty += Number(it.qty) || 1;
      if (it.serials) {
        for (const sn of String(it.serials).split(",").map((s) => s.trim()).filter(Boolean)) {
          if (!g.sns.includes(sn)) g.sns.push(sn);
        }
      }
      grouped.set(key, g);
    }
    const goods: string[][] = Array.from(grouped.values()).map((g, i) => [
      String(i + 1),
      g.name,
      g.sku,
      String(g.qty),
      g.unit,
      g.sns.join(", "),
    ]);

    const senderName = row.sender?.name ?? row.senderName ?? "";
    const ojol = /gosend|gojek|grab|maxim|lalamove|spx|shopee/i.test(String(row.senderName ?? ""));
    return {
      company,
      number: row.number,
      date: fmt(new Date(row.date)),
      status: row.status,
      destination: loc?.destination ?? "-",
      reason: loc?.reason ?? "-",
      extraLocations: (row.locations ?? []).slice(1).map((l: any) => `${l.destination} — ${l.reason}`),
      project,
      reference: [row.clientPo ? `SO ${row.clientPo.soNumber || row.clientPo.number}` : null, row.invoice ? `Invoice ${row.invoice.number}` : null].filter(Boolean).join(" · ") || "-",
      withGoods: row.withGoods,
      goods,
      warehouse: row.warehouse?.name ?? null,
      warehouseStaff: row.warehouseStaff?.name ?? "",
      sender: senderName,
      senderTitle: row.sender ? "Pengirim" : row.senderName ? (ojol ? "Kurir online" : "Ekspedisi") : "Pengirim",
      vehicleLabel: row.senderName && !row.sender && !ojol ? "No. resi / plat" : "Plat kendaraan",
      vehicleNo: row.vehicleNo ?? null,
      recipient: row.recipientName ?? row.recipientUser?.name ?? "",
      recipientTitle: row.recipientTitle ?? (row.recipientUser ? "Project Manager" : ""),
      recipientPhone: row.recipientPhone ?? row.recipientUser?.phone ?? null,
      receivedAt: row.receivedAt ? fmt(new Date(row.receivedAt)) : null,
      approval: row.approval?.status ?? "-",
    };
  }

  /**
   * Posting Jurnal Pengiriman Barang Surat Jalan (E7) -> Dr HPP Cr Persediaan (1200)
   */
  async postDeliveryJournalIfEligible(id: number, userId?: number): Promise<void> {
    try {
      const row = await this.prisma.main.deliveryNote.findUnique({
        where: { id },
        include: {
          locations: true,
          items: { include: { product: true } },
          movements: { include: { product: true } },
        },
      });
      if (!row || (row.status !== "DIKIRIM" && row.status !== "DITERIMA")) {
        return;
      }

      // 1. Kaitan dokumen SO / Invoice dari kolom relasi (bukan dari tag teks)
      // Tidak lagi menebak SO dari nama tujuan (dulu bisa nyambung ke SO customer lain yang namanya mirip).
      const invoice: any = row.invoiceId
        ? await this.prisma.main.invoiceOut.findUnique({ where: { id: row.invoiceId } }).catch(() => null)
        : null;
      const clientPo: any =
        row.clientPoId || invoice?.clientPoId
          ? await this.prisma.main.clientPO
              .findUnique({ where: { id: (row.clientPoId ?? invoice?.clientPoId)! }, include: { invoices: true } })
              .catch(() => null)
          : null;
      const firstLocation = row.locations[0];
      // Project COA: utamakan pilihan di surat jalan, lalu project SO / Invoice terkait.
      const projectId =
        firstLocation?.projectId ?? clientPo?.projectId ?? invoice?.projectId ?? null;

      // 2. Tentukan item yang dikirim & agregasi kuantitas sebenarnya
      const poItems = Array.isArray(clientPo?.items) ? (clientPo.items as any[]) : [];
      const invItems = Array.isArray(invoice?.items) ? (invoice.items as any[]) : [];

      type ItemCostGroup = {
        productId?: number;
        product?: any;
        name: string;
        qty: number;
        unitCost?: number;
      };

      const groupMap = new Map<string, ItemCostGroup>();

      // A. Kumpulkan dari row.items
      for (const it of (row.items || [])) {
        const pId = it.productId ? Number(it.productId) : undefined;
        const key = pId ? `pid:${pId}` : `note:${(it.note || "").trim().toLowerCase()}`;
        const existing = groupMap.get(key);
        const q = Number(it.qty) || 1;
        if (existing) {
          existing.qty += q;
        } else {
          groupMap.set(key, {
            productId: pId,
            product: it.product,
            name: it.note || it.product?.name || "Barang",
            qty: q,
          });
        }
      }

      // B. Kumpulkan dari row.movements (type "OUT")
      for (const m of (row.movements || [])) {
        if (m.type !== "OUT") continue;
        const pId = m.productId ? Number(m.productId) : undefined;
        const key = pId ? `pid:${pId}` : `note:${(m.reason || "").trim().toLowerCase()}`;
        const existing = groupMap.get(key);
        const q = Number(m.qty) || 1;
        if (existing) {
          if (pId) {
            const totalMoveQty = (row.movements || [])
              .filter((x: any) => x.type === "OUT" && Number(x.productId) === pId)
              .reduce((s: number, x: any) => s + (Number(x.qty) || 1), 0);
            existing.qty = Math.max(existing.qty, totalMoveQty);
          }
        } else {
          groupMap.set(key, {
            productId: pId,
            product: m.product,
            name: m.reason || m.product?.name || "Barang",
            qty: q,
            unitCost: Number(m.unitCost) > 0 ? Number(m.unitCost) : undefined,
          });
        }
      }

      // C. Jika groupMap masih kosong atau jika linked ke SO / Invoice:
      if (groupMap.size === 0) {
        const sourceGoods = (poItems.length > 0 ? poItems : invItems).filter(
          (p: any) => !/jasa|instalasi|service|pasang/i.test(p.item || p.name || p.productName || "")
        );
        for (const it of sourceGoods) {
          const pId = it.productId ? Number(it.productId) : undefined;
          const key = pId ? `pid:${pId}` : `note:${(it.item || it.name || it.productName || "").trim().toLowerCase()}`;
          const q = Number(it.qty) || 1;
          groupMap.set(key, {
            productId: pId,
            name: it.item || it.name || it.productName || "Barang",
            qty: q,
          });
        }
      } else {
        // Sinkronisasi target kuantitas dari SO / Invoice jika terdata kuantitas pengiriman penuh
        for (const itemGroup of groupMap.values()) {
          const matchedPo = poItems.find(
            (p: any) =>
              (itemGroup.productId && Number(p.productId) === itemGroup.productId) ||
              (itemGroup.name && [p.item, p.name, p.productName].some((n: string) => n && itemGroup.name.toLowerCase().includes(n.toLowerCase())))
          );
          if (matchedPo && Number(matchedPo.qty) > itemGroup.qty) {
            itemGroup.qty = Number(matchedPo.qty);
          }
          const matchedInv = invItems.find(
            (p: any) =>
              (itemGroup.productId && Number(p.productId) === itemGroup.productId) ||
              (itemGroup.name && [p.item, p.name, p.productName].some((n: string) => n && itemGroup.name.toLowerCase().includes(n.toLowerCase())))
          );
          if (matchedInv && Number(matchedInv.qty) > itemGroup.qty) {
            itemGroup.qty = Math.max(itemGroup.qty, Number(matchedInv.qty));
          }
        }
      }

      let costTotal = 0;

      for (const item of groupMap.values()) {
        const qty = Math.max(1, item.qty);
        let unitCost = 0;

        let freshProd = item.product;
        if (item.productId) {
          freshProd = await this.prisma.main.product.findUnique({
            where: { id: item.productId },
          }).catch(() => null);
        }

        const matchedPo = poItems.find(
          (p: any) =>
            (item.productId && Number(p.productId) === item.productId) ||
            (item.name && [p.item, p.name, p.productName].some((n: string) => n && item.name.toLowerCase().includes(n.toLowerCase())))
        );

        // Prioritas 1: Harga modal / beli di item SO (jika ada)
        if (matchedPo) {
          const poCost = Number(matchedPo.cost ?? matchedPo.hargaBeli ?? matchedPo.purchasePrice ?? 0);
          if (poCost > 0) unitCost = poCost;
        }

        // Prioritas 2: Harga Beli dari Master Data (Purchase Price)
        if (unitCost <= 0 && freshProd?.purchasePrice && Number(freshProd.purchasePrice) > 0) {
          unitCost = Number(freshProd.purchasePrice);
        }

        // Prioritas 3: Moving Average Cost (avgCost)
        if (unitCost <= 0 && freshProd?.avgCost && Number(freshProd.avgCost) > 0) {
          unitCost = Number(freshProd.avgCost);
        }

        // Prioritas 4: Unit cost tercatat di stock movement
        if (unitCost <= 0 && item.unitCost && item.unitCost > 0) {
          unitCost = item.unitCost;
        }

        // Prioritas 5: Riwayat Pembelian Supplier PO terakhir
        if (unitCost <= 0 && item.productId) {
          const lastPo = await this.prisma.main.supplierPOItem.findFirst({
            where: { productId: item.productId, price: { gt: 0 } },
            orderBy: { id: "desc" },
          }).catch(() => null);
          if (lastPo?.price && Number(lastPo.price) > 0) {
            unitCost = poItemNetUnit(lastPo);
          }
        }

        // Prioritas 6: Riwayat stok masuk (IN) terakhir
        if (unitCost <= 0 && item.productId) {
          const inMove = await this.prisma.main.stockMovement.findFirst({
            where: { productId: item.productId, type: "IN", unitCost: { gt: 0 } },
            orderBy: { date: "desc" },
          }).catch(() => null);
          if (inMove?.unitCost && Number(inMove.unitCost) > 0) {
            unitCost = Number(inMove.unitCost);
          }
        }

        // Prioritas 7: Estimasi 70% dari harga jual SO (Decision #4)
        if (unitCost <= 0 && matchedPo) {
          const sellPrice = Number(
            matchedPo.price ??
            matchedPo.harga ??
            (matchedPo.subtotal && matchedPo.qty ? matchedPo.subtotal / matchedPo.qty : 0)
          );
          if (sellPrice > 0) {
            unitCost = Math.round(sellPrice * 0.7);
          }
        }

        // Prioritas 8: Fallback dari invoice
        if (unitCost <= 0 && invoice?.amount) {
          const totalInv = Number(invoice.amount);
          if (totalInv > 0) {
            const count = groupMap.size || 1;
            unitCost = Math.round(((totalInv / count) * 0.7) / qty);
          }
        }

        // Prioritas 9: Fallback batas minimum
        if (unitCost <= 0) {
          unitCost = 100_000;
        }

        // Aligned-kan avgCost bila kosong
        if (item.productId && (!freshProd?.avgCost || Number(freshProd.avgCost) <= 0)) {
          await this.prisma.main.product.update({
            where: { id: item.productId },
            data: { avgCost: unitCost },
          }).catch(() => {});
        }

        costTotal += qty * unitCost;
      }

      if (costTotal <= 0) {
        if (clientPo?.amount) {
          costTotal = Math.round(Number(clientPo.amount) * 0.7);
        } else if (invoice?.amount) {
          costTotal = Math.round(Number(invoice.amount) * 0.7);
        } else {
          costTotal = 100_000;
        }
      }

      // Periksa apakah sudah ada jurnal aktif; jika nilai HPP berbeda, balik terlebih dahulu
      const existing = await this.prisma.main.journalEntry.findFirst({
        where: {
          sourceType: "DeliveryNote",
          sourceId: row.id,
          event: "shipped",
          status: "POSTED",
        },
        include: { lines: true },
        orderBy: { version: "desc" },
      });

      if (existing) {
        const exDebit = existing.lines.reduce((s: number, l: any) => s + Number(l.debit), 0);
        const exProjectId = existing.lines.find((l: any) => l.projectId != null)?.projectId ?? null;
        const projectChanged =
          (exProjectId != null ? Number(exProjectId) : null) !==
          (projectId != null ? Number(projectId) : null);
        if (Math.round(exDebit) === Math.round(costTotal) && !projectChanged) {
          return; // Sudah cocok, seimbang, dan project COA tidak berubah
        }
        await this.postingService.reverse(
          existing.id,
          projectChanged ? "Koreksi project COA Surat Jalan" : "Koreksi nilai HPP Surat Jalan",
          userId,
        );
      }

      const mappings = await this.mappingService.getAll();
      const dLines = PostingRules.buildDeliveryLines(
        {
          number: row.number,
          costTotal: Math.round(costTotal),
          isProject: !!projectId,
          projectId,
          customerId: clientPo?.customerId ?? invoice?.customerId,
        },
        mappings,
      );

      await this.postingService.post({
        sourceType: "DeliveryNote",
        sourceId: row.id,
        event: "shipped",
        source: "DELIVERY",
        date: row.date,
        memo: `HPP Pengiriman Barang SJ ${row.number}`,
        refNo: row.number,
        projectId,
        createdById: userId,
        lines: dLines,
      });
    } catch (err) {
      console.error(`Posting delivery note #${id} error:`, err);
    }
  }
}
