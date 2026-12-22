import { ConflictException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { SubscriptionsService } from "./subscriptions.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";

describe("SubscriptionsService anti-duplikasi renewal & invoice masuk", () => {
  const user: RequestUser = { id: 1, name: "Admin", email: "a@x.id", role: "SUPER_ADMIN" as any };

  it("menolak renewal kedua untuk periode yang sama agar tidak membuat Invoice Masuk & jurnal COA ganda", async () => {
    const tx = {
      subRenewalHistory: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 10, renewalCode: "REN-2026-0001" }),
      },
    };
    const prisma = {
      main: {
        $transaction: vi.fn(async (cb: (client: any) => Promise<any>) => cb(tx)),
      },
    };

    const service = new SubscriptionsService(
      prisma as any,
      {} as any,
      {} as any,
      { log: vi.fn() } as any,
      { dataChange: vi.fn() } as any,
    );

    vi.spyOn(service, "get").mockResolvedValue({
      id: 5,
      subscriptionCode: "SUB-2026-0001",
      serviceName: "Cloud VPS",
      status: "ACTIVE",
      billingCycle: "MONTHLY",
      startDate: new Date("2026-11-01"),
      expirationDate: new Date("2026-11-30"),
      cost: 350000,
      tax: 0,
      department: "IT",
      allocations: [],
    } as any);
    vi.spyOn(service as any, "generateCode").mockResolvedValue("REN-2026-0002");

    await expect(
      service.renew(
        5,
        {
          newPeriodStart: "2026-12-01",
          newPeriodEnd: "2026-12-31",
          renewalCost: 350000,
          approvalStatus: "APPROVED",
          paymentOption: "PAID_NOW",
          paymentProofUrl: "/api/upload/file/10",
          postJournal: true,
        } as any,
        user,
      ),
    ).rejects.toThrow(ConflictException);
  });

  it("menolak recordPayment duplikat dengan nomor invoice yang sama dalam 60 detik terakhir", async () => {
    const prisma = {
      main: {
        subPaymentRecord: {
          findFirst: vi.fn().mockResolvedValue({ id: 77 }),
          create: vi.fn(),
        },
      },
    };

    const service = new SubscriptionsService(
      prisma as any,
      {} as any,
      {} as any,
      { log: vi.fn() } as any,
      { dataChange: vi.fn() } as any,
    );

    vi.spyOn(service, "get").mockResolvedValue({
      id: 5,
      subscriptionCode: "SUB-2026-0001",
      serviceName: "Cloud VPS",
      billingCycle: "MONTHLY",
      startDate: new Date("2026-12-01"),
      expirationDate: new Date("2026-12-31"),
      cost: 350000,
      tax: 0,
    } as any);

    await expect(
      service.recordPayment(
        5,
        {
          amount: 350000,
          tax: 0,
          invoiceNumber: "INV-SUB-001",
          paymentDate: "2026-12-22",
          paymentProofUrl: "/api/upload/file/10",
          postJournal: true,
        } as any,
        user,
      ),
    ).rejects.toThrow(ConflictException);
    expect(prisma.main.subPaymentRecord.create).not.toHaveBeenCalled();
  });

  it("mengizinkan hapus langganan jika jurnal terkait sudah REVERSED dan status terminal", async () => {
    const deleteSub = vi.fn().mockResolvedValue({});
    const prisma = {
      main: {
        journalEntry: { count: vi.fn().mockResolvedValue(0) },
        subSubscription: { delete: deleteSub },
      },
    };
    const service = new SubscriptionsService(
      prisma as any,
      {} as any,
      {} as any,
      { log: vi.fn().mockResolvedValue(undefined) } as any,
      { dataChange: vi.fn() } as any,
    );
    vi.spyOn(service, "get").mockResolvedValue({
      id: 9,
      subscriptionCode: "SUB-2026-00003",
      status: "CANCELLED",
      expirationDate: new Date("2027-01-21"),
      paymentRecords: [{ id: 1, financeJournalId: 55 }],
      prepaidSchedules: [],
      billingSchedules: [],
    } as any);

    const res = await service.remove(9, user);
    expect(prisma.main.journalEntry.count).toHaveBeenCalledWith({
      where: { id: { in: [55] }, status: "POSTED" },
    });
    expect(deleteSub).toHaveBeenCalledWith({ where: { id: 9 } });
    expect(res).toEqual({ success: true });
  });
});
