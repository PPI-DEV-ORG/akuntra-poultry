import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { paginate, type PageQuery } from "../common/dto/page-query.js";
import { orderBy, pageSkip } from "../common/utils/query.js";
import { CustomerContactDto, CustomerDto } from "./dto.js";
import { cleanName } from "../common/utils/names.js";

const CONTACT_ORDER = [{ isPrimary: "desc" as const }, { id: "asc" as const }];

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: PageQuery & { status?: string; type?: string }) {
    const term = q.q?.trim();
    const where: Record<string, unknown> = {};
    if (q.status) where.status = q.status as "AKTIF" | "NONAKTIF";
    if (q.type === "PERUSAHAAN" || q.type === "PERORANGAN") where.type = q.type;
    if (term) {
      where.OR = [
        { name: { contains: term } },
        { pic: { contains: term } },
        { company: { contains: term } },
        { email: { contains: term } },
        { phone: { contains: term } },
        { city: { contains: term } },
        {
          contacts: {
            some: {
              OR: [
                { name: { contains: term } },
                { phone: { contains: term } },
                { email: { contains: term } },
                { position: { contains: term } },
              ],
            },
          },
        },
      ];
    }
    const [items, total] = await Promise.all([
      this.prisma.main.customer.findMany({
        where,
        include: { contacts: { orderBy: CONTACT_ORDER } },
        orderBy: orderBy(q.sort, q.dir, ["name", "createdAt"], "createdAt"),
        ...pageSkip(q),
      }),
      this.prisma.main.customer.count({ where }),
    ]);
    return paginate(items, total, q);
  }

  options() {
    return this.prisma.main.customer.findMany({
      where: { status: "AKTIF" },
      select: {
        id: true,
        type: true,
        name: true,
        company: true,
        pic: true,
        phone: true,
        email: true,
        city: true,
        creditLimit: true,
        paymentTermDays: true,
        contacts: {
          where: { status: "AKTIF" },
          orderBy: CONTACT_ORDER,
          select: {
            id: true,
            name: true,
            position: true,
            phone: true,
            email: true,
            isPrimary: true,
          },
        },
      },
      orderBy: { name: "asc" },
    });
  }

  async get(id: number) {
    const row = await this.prisma.main.customer.findUnique({
      where: { id },
      include: {
        contacts: { orderBy: CONTACT_ORDER },
        leads: { select: { id: true, name: true, stage: true } },
      },
    });
    if (!row) throw new NotFoundException("Customer tidak ditemukan");
    return row;
  }

  async create(dto: CustomerDto) {
    const type = dto.type ?? "PERUSAHAAN";
    const name = cleanName(dto.name);
    if (!name) {
      throw new BadRequestException(
        type === "PERORANGAN" ? "Nama lengkap pelanggan wajib diisi" : "Nama perusahaan / customer wajib diisi",
      );
    }

    const rawPic = cleanName(dto.pic);
    const phone = dto.phone?.trim() || null;
    const email = dto.email?.trim() || null;
    const picPhone = dto.picPhone?.trim() || null;
    const picEmail = dto.picEmail?.trim() || null;
    const position = dto.position?.trim() || null;

    if (type === "PERUSAHAAN") {
      // Cek apakah perusahaan dengan nama yang sama sudah terdaftar
      const existing = await this.prisma.main.customer.findFirst({
        where: { name, type: "PERUSAHAAN" },
        include: { contacts: { orderBy: CONTACT_ORDER } },
      });

      if (existing) {
        if (!rawPic || rawPic === "-") {
          throw new ConflictException(
            "Perusahaan ini sudah terdaftar. Isi nama kontak PIC baru untuk menambah kontak di perusahaan tersebut.",
          );
        }
        const dupContact = existing.contacts.find(
          (c) => c.name.trim().toLowerCase() === rawPic.toLowerCase(),
        );
        if (dupContact) {
          throw new ConflictException(
            `Kontak "${rawPic}" sudah terdaftar di ${existing.name}.`,
          );
        }

        const updated = await this.prisma.main.$transaction(async (tx) => {
          const isFirstContact = existing.contacts.length === 0;
          const addedContact = await tx.customerContact.create({
            data: {
              customerId: existing.id,
              name: rawPic,
              position,
              phone: picPhone ?? phone,
              email: picEmail ?? email,
              isPrimary: isFirstContact,
              status: "AKTIF",
            },
          });

          const patchData: Record<string, unknown> = {};
          if (isFirstContact) {
            patchData.pic = rawPic;
          }
          if (!existing.phone && phone) patchData.phone = phone;
          if (!existing.email && email) patchData.email = email;
          if (!existing.city && dto.city?.trim()) patchData.city = dto.city.trim();
          if (!existing.address && dto.address?.trim()) patchData.address = dto.address.trim();

          if (Object.keys(patchData).length > 0) {
            await tx.customer.update({ where: { id: existing.id }, data: patchData });
          }

          const fresh = await tx.customer.findUniqueOrThrow({
            where: { id: existing.id },
            include: { contacts: { orderBy: CONTACT_ORDER } },
          });
          return { ...fresh, _addedContact: addedContact, _matchedExistingCompany: true };
        });

        return updated;
      }

      const picName = rawPic && rawPic !== "-" ? rawPic : "-";
      return this.prisma.main.$transaction(async (tx) => {
        const created = await tx.customer.create({
          data: {
            type: "PERUSAHAAN",
            name,
            company: dto.company?.trim() || name,
            pic: picName,
            phone,
            email,
            address: dto.address?.trim() || null,
            city: dto.city?.trim() || null,
            creditLimit: dto.creditLimit ?? null,
            paymentTermDays: dto.paymentTermDays ?? 7,
            notes: dto.notes?.trim() || null,
            status: dto.status ?? "AKTIF",
            contacts:
              picName !== "-"
                ? {
                    create: {
                      name: picName,
                      position,
                      phone: picPhone ?? phone,
                      email: picEmail ?? email,
                      isPrimary: true,
                      status: "AKTIF",
                    },
                  }
                : undefined,
          },
          include: { contacts: { orderBy: CONTACT_ORDER } },
        });
        return created;
      });
    }

    // PERORANGAN: izinkan nama sama selama nomor HP berbeda (mencegah bentrok nama umum)
    if (phone) {
      const existingPerson = await this.prisma.main.customer.findFirst({
        where: { name, type: "PERORANGAN", phone },
      });
      if (existingPerson) {
        throw new ConflictException(
          "Pelanggan perorangan dengan nama dan nomor telepon tersebut sudah terdaftar.",
        );
      }
    }

    return this.prisma.main.$transaction(async (tx) => {
      const created = await tx.customer.create({
        data: {
          type: "PERORANGAN",
          name,
          company: null,
          pic: name,
          phone,
          email,
          address: dto.address?.trim() || null,
          city: dto.city?.trim() || null,
          creditLimit: dto.creditLimit ?? null,
          paymentTermDays: dto.paymentTermDays ?? 7,
          notes: dto.notes?.trim() || null,
          status: dto.status ?? "AKTIF",
          contacts: {
            create: {
              name,
              position: position || "Perorangan",
              phone,
              email,
              isPrimary: true,
              status: "AKTIF",
            },
          },
        },
        include: { contacts: { orderBy: CONTACT_ORDER } },
      });
      return created;
    });
  }

  async update(id: number, dto: CustomerDto) {
    const existing = await this.get(id);
    const nextType = dto.type ?? existing.type;
    const nextName = dto.name !== undefined ? cleanName(dto.name) : existing.name;
    if (!nextName) throw new BadRequestException("Nama customer wajib diisi");

    if (nextType === "PERUSAHAAN" && nextName.toLowerCase() !== existing.name.toLowerCase()) {
      const dup = await this.prisma.main.customer.findFirst({
        where: { name: nextName, type: "PERUSAHAAN", id: { not: id } },
      });
      if (dup) {
        throw new ConflictException("Nama perusahaan sudah terdaftar. Pilih perusahaan yang sudah ada.");
      }
    }

    const { position: _ignoredPos, picPhone: _ignoredPicPhone, picEmail: _ignoredPicEmail, ...rest } = dto;
    const data: Record<string, unknown> = {
      ...rest,
      type: nextType,
      name: nextName,
    };
    if (nextType === "PERORANGAN") {
      data.company = null;
      if (dto.pic === undefined) data.pic = nextName;
    }

    return this.prisma.main.$transaction(async (tx) => {
      await tx.customer.update({ where: { id }, data });

      // Sinkronkan kontak utama jika pic/phone/email berubah
      const primary = existing.contacts.find((c) => c.isPrimary) ?? existing.contacts[0];
      if (primary) {
        const contactPatch: Record<string, unknown> = {};
        if (nextType === "PERORANGAN" && dto.name !== undefined) {
          contactPatch.name = nextName;
        } else if (dto.pic !== undefined && dto.pic.trim() && dto.pic.trim() !== "-") {
          contactPatch.name = cleanName(dto.pic);
        }
        if (dto.phone !== undefined) contactPatch.phone = dto.phone?.trim() || null;
        if (dto.email !== undefined) contactPatch.email = dto.email?.trim() || null;
        if (Object.keys(contactPatch).length > 0) {
          await tx.customerContact.update({ where: { id: primary.id }, data: contactPatch });
        }
      }

      return tx.customer.findUniqueOrThrow({
        where: { id },
        include: { contacts: { orderBy: CONTACT_ORDER } },
      });
    });
  }

  async listContacts(customerId: number) {
    await this.get(customerId);
    return this.prisma.main.customerContact.findMany({
      where: { customerId },
      orderBy: CONTACT_ORDER,
    });
  }

  async addContact(customerId: number, dto: CustomerContactDto) {
    const customer = await this.get(customerId);
    const name = cleanName(dto.name);
    if (!name) throw new BadRequestException("Nama kontak PIC wajib diisi");

    const dup = customer.contacts.find(
      (c) => c.name.trim().toLowerCase() === name.toLowerCase(),
    );
    if (dup) {
      throw new ConflictException(`Kontak "${name}" sudah terdaftar di ${customer.name}.`);
    }

    const makePrimary = dto.isPrimary === true || customer.contacts.length === 0;
    const phone = dto.phone?.trim() || null;
    const email = dto.email?.trim() || null;

    return this.prisma.main.$transaction(async (tx) => {
      if (makePrimary) {
        await tx.customerContact.updateMany({
          where: { customerId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      const contact = await tx.customerContact.create({
        data: {
          customerId,
          name,
          position: dto.position?.trim() || null,
          phone,
          email,
          notes: dto.notes?.trim() || null,
          isPrimary: makePrimary,
          status: dto.status ?? "AKTIF",
        },
      });

      if (makePrimary) {
        await tx.customer.update({
          where: { id: customerId },
          data: {
            pic: name,
            ...(customer.type === "PERORANGAN" && phone !== null ? { phone } : {}),
            ...(customer.type === "PERORANGAN" && email !== null ? { email } : {}),
          },
        });
      }

      return contact;
    });
  }

  async updateContact(customerId: number, contactId: number, dto: CustomerContactDto) {
    const customer = await this.get(customerId);
    const existing = customer.contacts.find((c) => c.id === contactId);
    if (!existing) throw new NotFoundException("Kontak customer tidak ditemukan");

    const nextName = dto.name !== undefined ? cleanName(dto.name) : existing.name;
    if (!nextName) throw new BadRequestException("Nama kontak PIC wajib diisi");

    const dup = customer.contacts.find(
      (c) => c.id !== contactId && c.name.trim().toLowerCase() === nextName.toLowerCase(),
    );
    if (dup) {
      throw new ConflictException(`Kontak "${nextName}" sudah terdaftar di ${customer.name}.`);
    }

    const makePrimary = dto.isPrimary === true;

    return this.prisma.main.$transaction(async (tx) => {
      if (makePrimary) {
        await tx.customerContact.updateMany({
          where: { customerId, id: { not: contactId }, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      const updated = await tx.customerContact.update({
        where: { id: contactId },
        data: {
          name: nextName,
          position: dto.position !== undefined ? dto.position?.trim() || null : existing.position,
          phone: dto.phone !== undefined ? dto.phone?.trim() || null : existing.phone,
          email: dto.email !== undefined ? dto.email?.trim() || null : existing.email,
          notes: dto.notes !== undefined ? dto.notes?.trim() || null : existing.notes,
          isPrimary: dto.isPrimary !== undefined ? dto.isPrimary : existing.isPrimary,
          status: dto.status ?? existing.status,
        },
      });

      if (updated.isPrimary) {
        await tx.customer.update({
          where: { id: customerId },
          data: {
            pic: updated.name,
            ...(customer.type === "PERORANGAN" ? { phone: updated.phone, email: updated.email } : {}),
          },
        });
      }

      return updated;
    });
  }

  async removeContact(customerId: number, contactId: number) {
    const customer = await this.get(customerId);
    const existing = customer.contacts.find((c) => c.id === contactId);
    if (!existing) throw new NotFoundException("Kontak customer tidak ditemukan");

    return this.prisma.main.$transaction(async (tx) => {
      await tx.customerContact.delete({ where: { id: contactId } });

      if (existing.isPrimary) {
        const remaining = await tx.customerContact.findFirst({
          where: { customerId },
          orderBy: { id: "asc" },
        });
        if (remaining) {
          await tx.customerContact.update({
            where: { id: remaining.id },
            data: { isPrimary: true },
          });
          await tx.customer.update({
            where: { id: customerId },
            data: {
              pic: remaining.name,
              phone: remaining.phone,
              email: remaining.email,
            },
          });
        } else {
          await tx.customer.update({
            where: { id: customerId },
            data: { pic: "-" },
          });
        }
      }

      return { id: contactId, deleted: true };
    });
  }

  async remove(id: number) {
    await this.get(id);
    const [leads, quotations, projects, clientPOs, invoices] = await Promise.all([
      this.prisma.main.lead.count({ where: { customerId: id } }),
      this.prisma.main.quotation.count({ where: { customerId: id } }),
      this.prisma.main.project.count({ where: { customerId: id } }),
      this.prisma.main.clientPO.count({ where: { customerId: id } }),
      this.prisma.main.invoiceOut.count({ where: { customerId: id } }),
    ]);
    const used = [
      { label: "lead", count: leads },
      { label: "penawaran", count: quotations },
      { label: "project", count: projects },
      { label: "PO client", count: clientPOs },
      { label: "invoice", count: invoices },
    ].filter((b) => b.count > 0);
    if (used.length) {
      throw new ConflictException(
        `Customer masih dipakai oleh ${used.map((b) => `${b.count} ${b.label}`).join(", ")}`,
      );
    }
    await this.prisma.main.customer.delete({ where: { id } });
    return { id, deleted: true };
  }
}
