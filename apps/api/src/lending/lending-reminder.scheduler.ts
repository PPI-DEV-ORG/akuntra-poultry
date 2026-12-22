import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { WhatsappService } from "../whatsapp/whatsapp.service.js";
import { toWibDateIso } from "../common/utils/wib.js";
import { daysUntilDueWib } from "./lending.rules.js";

/**
 * Scheduler harian (WIB UTC+7) untuk:
 * 1. Mengubah status ON_LOAN / PARTIALLY_RETURNED yang melewati dueDate menjadi OVERDUE.
 * 2. Mengirim pengingat otomatis H-3, H-1 (configurable via `lending.reminder_days`), dan eskalasi harian saat OVERDUE.
 */
@Injectable()
export class LendingReminderScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LendingReminderScheduler.name);
  private timer?: ReturnType<typeof setInterval>;
  private lastRunDateIso = "";

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    @Optional() private readonly whatsapp?: WhatsappService,
  ) {}

  onModuleInit() {
    // Cek setiap 15 menit; eksekusi penuh sekali per hari pada >= 08:00 WIB
    this.timer = setInterval(() => void this.tick(), 15 * 60 * 1000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    const now = new Date();
    const wibMs = now.getTime() + 7 * 60 * 60 * 1000;
    const wibHour = new Date(wibMs).getUTCHours();
    const todayIso = toWibDateIso(now);

    if (wibHour < 8 || this.lastRunDateIso === todayIso) return;
    this.lastRunDateIso = todayIso;

    try {
      await this.runDailyCheck(todayIso);
    } catch (e) {
      this.logger.warn(`Gagal menjalankan pengecekan jatuh tempo peminjaman: ${(e as Error).message}`);
    }
  }

  async runDailyCheck(todayIso: string = toWibDateIso()): Promise<{ markedOverdue: number; reminded: number }> {
    const todayDate = new Date(`${todayIso}T00:00:00.000Z`);

    // 1. Auto-update status ke OVERDUE
    const toOverdue = await this.prisma.main.lendingTransaction.findMany({
      where: {
        status: { in: ["ON_LOAN", "PARTIALLY_RETURNED"] },
        dueDate: { lt: todayDate },
      },
      select: { id: true, status: true, loanNumber: true },
    });

    for (const loan of toOverdue) {
      await this.prisma.main.$transaction(async (tx) => {
        await tx.lendingTransaction.update({
          where: { id: loan.id },
          data: { status: "OVERDUE" },
        });
        await tx.lendingAuditLog.create({
          data: {
            transactionId: loan.id,
            action: "AUTO_OVERDUE",
            oldValue: { status: loan.status },
            newValue: { status: "OVERDUE" },
            note: `Status otomatis berubah menjadi Terlambat per ${todayIso} WIB`,
          },
        });
      });
    }

    // 2. Pengingat H-3, H-1, dan eskalasi harian OVERDUE
    let reminderDays = [3, 1];
    try {
      const cfg = await this.settings.getValue("lending.reminder_days");
      const parsed = cfg
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n >= 0);
      if (parsed.length > 0) reminderDays = parsed;
    } catch {
      /* gunakan default H-3 & H-1 */
    }

    const activeLoans = await this.prisma.main.lendingTransaction.findMany({
      where: { status: { in: ["ON_LOAN", "PARTIALLY_RETURNED", "OVERDUE"] } },
      include: { borrowerUser: { select: { id: true, phone: true } } },
    });

    let reminded = 0;
    for (const loan of activeLoans) {
      const diff = daysUntilDueWib(loan.dueDate, todayIso);
      const shouldRemind = diff < 0 || reminderDays.includes(diff);
      if (!shouldRemind) continue;

      const lastRemIso = loan.lastReminderAt ? toWibDateIso(loan.lastReminderAt) : "";
      if (lastRemIso === todayIso) continue;

      const dueIso = toWibDateIso(loan.dueDate);
      const text =
        diff < 0
          ? `[TERLAMBAT ${Math.abs(diff)} HARI] Peminjaman ${loan.loanNumber} (${loan.borrowerName}) melewati jatuh tempo ${dueIso}. Mohon segera diproses pengembalian.`
          : `[PENGINGAT H-${diff}] Peminjaman ${loan.loanNumber} (${loan.borrowerName}) akan jatuh tempo pada ${dueIso}.`;

      await this.prisma.main.lendingTransaction.update({
        where: { id: loan.id },
        data: { lastReminderAt: new Date() },
      });

      const userIds = Array.from(new Set([loan.createdById, ...(loan.borrowerUserId ? [loan.borrowerUserId] : [])]));
      await this.notifications
        .notify({
          userIds,
          roles: diff < 0 ? ["GUDANG", "FINANCE", "PROCUREMENT"] : undefined,
          kind: "STOK",
          text,
          href: "/lending",
        })
        .catch(() => {});

      const phone = loan.picContact || loan.borrowerUser?.phone;
      if (phone && this.whatsapp) {
        await this.whatsapp.sendMessage(phone, text).catch(() => {});
      }
      reminded++;
    }

    return { markedOverdue: toOverdue.length, reminded };
  }
}
