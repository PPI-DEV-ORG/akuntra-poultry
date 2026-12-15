import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { NotificationsGateway } from "./notifications.gateway.js";
import type { NotifKind } from "../generated/prisma/client.js";
import { can, type Action } from "../rbac/permissions.js";

export type NotifyInput = {
  userIds?: number[];
  roles?: string[];
  kind?: NotifKind;
  title?: string;
  text: string;
  href: string;
};

const KIND_TITLE: Record<string, string> = {
  APPROVAL: "Persetujuan Dokumen",
  STOK: "Update Stok & Gudang",
  PENGIRIMAN: "Update Pengiriman",
  LEAD: "Prospek & Penawaran",
  TUGAS: "Tugas & Project",
  SURAT: "Surat Jalan & Dokumen",
  LAINNYA: "Notifikasi Akuntra ERP",
};

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: NotificationsGateway,
  ) {}

  async notify(input: NotifyInput): Promise<number> {
    const users = new Set<number>();

    if (input.userIds?.length) {
      for (const id of input.userIds) users.add(id);
    }
    if (input.roles?.length) {
      const targetRoles = Array.from(
        new Set<string>([...input.roles, "SUPER_ADMIN", "ADMIN"]),
      );
      const rows = await this.prisma.main.user.findMany({
        where: { status: "AKTIF", role: { in: targetRoles } },
        select: { id: true },
      });
      for (const r of rows) users.add(r.id);
    }
    if (!users.size) return 0;

    const kind = input.kind ?? ("LAINNYA" as NotifKind);
    const title = input.title ?? KIND_TITLE[kind] ?? "Notifikasi Akuntra ERP";
    const createdAt = new Date().toISOString();

    const rows = await this.prisma.main.$transaction(
      [...users].map((userId) =>
        this.prisma.main.notification.create({
          data: { userId, kind, text: input.text, href: input.href },
          select: { id: true },
        }),
      ),
    );

    let i = 0;
    for (const userId of users) {
      const id = rows[i++]?.id;
      if (id == null) continue;
      this.gateway.push(userId, {
        id,
        kind,
        title,
        text: input.text,
        href: input.href,
        createdAt,
      });
    }
    this.logger.debug(`notifikasi dikirim ke ${users.size} pengguna`);
    void this.sendExpoPush([...users], { title, body: input.text, href: input.href, kind });
    return users.size;
  }

  /**
   * Kirim notifikasi ke seluruh pengguna AKTIF yang memiliki izin RBAC (module, action),
   * termasuk custom role (tanpa hardcode nama peran).
   */
  async notifyByPermission(input: {
    module: string;
    action: Action;
    kind?: NotifKind;
    title?: string;
    text: string;
    href: string;
  }): Promise<number> {
    const activeUsers = await this.prisma.main.user.findMany({
      where: { status: "AKTIF" },
      select: { id: true, role: true },
    });
    const userIds = activeUsers
      .filter((u) => can(String(u.role), input.module, input.action))
      .map((u) => u.id);
    if (!userIds.length) return 0;
    return this.notify({
      userIds,
      kind: input.kind,
      title: input.title,
      text: input.text,
      href: input.href,
    });
  }

  async registerPushToken(userId: number, token: string, platform?: string, deviceName?: string) {
    const clean = token.trim();
    const normPlatform = (platform || "android").toLowerCase().slice(0, 32);
    await this.prisma.main.userPushToken.upsert({
      where: { token: clean },
      create: {
        userId,
        token: clean,
        platform: normPlatform,
        deviceName: deviceName?.trim().slice(0, 120) || null,
      },
      update: {
        userId,
        platform: normPlatform,
        deviceName: deviceName?.trim().slice(0, 120) || null,
      },
    });
    return { ok: true };
  }

  async unregisterPushToken(userId: number, token: string) {
    await this.prisma.main.userPushToken.deleteMany({
      where: { userId, token: token.trim() },
    });
    return { ok: true };
  }

  private async sendExpoPush(
    userIds: number[],
    payload: { title: string; body: string; href: string; kind: string },
  ): Promise<void> {
    if (!userIds.length) return;
    try {
      const tokens = await this.prisma.main.userPushToken.findMany({
        where: { userId: { in: userIds } },
        select: { token: true },
      });
      const expoTokens = tokens
        .map((t) => t.token)
        .filter((t) => t.startsWith("ExponentPushToken[") || t.startsWith("ExpoPushToken["));
      if (!expoTokens.length) return;

      const messages = expoTokens.map((to) => ({
        to,
        sound: "default",
        priority: "high" as const,
        channelId: "akuntra-realtime",
        title: payload.title,
        body: payload.body,
        data: { href: payload.href, kind: payload.kind },
      }));

      // Kirim dalam batch maksimal 100 sesuai batas Expo Push API
      for (let idx = 0; idx < messages.length; idx += 100) {
        const chunk = messages.slice(idx, idx + 100);
        const res = await fetch("https://exp.host/--/api/v2/push/send", {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Accept-Encoding": "gzip, deflate",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(chunk),
        });
        if (!res.ok) {
          this.logger.warn(`Expo Push API mengembalikan HTTP ${res.status}`);
          continue;
        }
        const json = (await res.json()) as {
          data?: Array<{ status?: string; message?: string; details?: { error?: string } }>;
        };
        const invalidTokens: string[] = [];
        json.data?.forEach((ticket, i) => {
          if (ticket?.status !== "error") return;
          const errCode = ticket?.details?.error;
          if (errCode === "DeviceNotRegistered") {
            const bad = chunk[i]?.to;
            if (bad) invalidTokens.push(bad);
          } else {
            this.logger.warn(
              `Expo Push ticket error (${errCode || "unknown"}): ${ticket?.message || "tanpa detail"}`,
            );
          }
        });
        if (invalidTokens.length) {
          await this.prisma.main.userPushToken
            .deleteMany({ where: { token: { in: invalidTokens } } })
            .catch(() => {});
        }
      }
    } catch (err) {
      this.logger.warn(`Gagal kirim Expo Push Notification: ${(err as Error)?.message ?? err}`);
    }
  }

  /**
   * Broadcast perubahan data realtime ke semua client.
   * Dipanggil dari service setelah create/update/status/delete agar tabel di FE ikut ter-update.
   */
  dataChange(module: string, action: "create" | "update" | "status" | "delete", id?: number | string): void {
    this.gateway.dataChange(module, action, id);
  }

  async list(userId: number, opts: { page: number; limit: number; unread?: boolean }) {
    const where = { userId, ...(opts.unread ? { read: false } : {}) };
    const [items, total, unread] = await Promise.all([
      this.prisma.main.notification.findMany({
        where,
        orderBy: { id: "desc" },
        skip: (opts.page - 1) * opts.limit,
        take: opts.limit,
      }),
      this.prisma.main.notification.count({ where }),
      this.prisma.main.notification.count({ where: { userId, read: false } }),
    ]);
    return { items, total, unread, page: opts.page, limit: opts.limit };
  }

  async unreadCount(userId: number) {
    return { unread: await this.prisma.main.notification.count({ where: { userId, read: false } }) };
  }

  async markRead(userId: number, ids?: number[]) {
    if (ids?.length) {
      await this.prisma.main.notification.updateMany({
        where: { userId, id: { in: ids } },
        data: { read: true },
      });
    } else {
      await this.prisma.main.notification.updateMany({ where: { userId }, data: { read: true } });
    }
    return this.unreadCount(userId);
  }
}
