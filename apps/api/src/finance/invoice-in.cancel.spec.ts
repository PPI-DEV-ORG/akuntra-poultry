import { describe, expect, it, vi } from "vitest";
import { InvoiceInService } from "./invoice-in.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";

describe("InvoiceInService.setStatus BATAL", () => {
  it("membalik jurnal Payment dan InvoiceIn dalam satu transaksi saat membatalkan invoice yang sudah lunas", async () => {
    const reverseAllForSource = vi.fn().mockResolvedValue([]);
    const deletePayment = vi.fn().mockResolvedValue({});
    const updateInvoiceIn = vi.fn().mockResolvedValue({
      id: 42,
      number: "INV/SUB-2026-001/2026-12",
      status: "BATAL",
      total: 350000,
      paidAmount: 0,
      dueDate: new Date("2026-12-31"),
      supplierPoId: null,
    });

    const tx = {
      payment: { delete: deletePayment },
      invoiceIn: { update: updateInvoiceIn },
    };

    const prisma = {
      main: {
        invoiceIn: {
          findUnique: vi.fn().mockResolvedValue({
            id: 42,
            number: "INV/SUB-2026-001/2026-12",
            status: "PAID",
            total: 350000,
            paidAmount: 350000,
            dueDate: new Date("2026-12-31"),
            supplierPoId: null,
            payments: [{ id: 99, amount: 350000 }],
          }),
          update: updateInvoiceIn,
        },
        $transaction: vi.fn(async (cb: (client: any) => Promise<any>) => cb(tx)),
      },
    };

    const audit = { log: vi.fn().mockResolvedValue(undefined) };
    const notifications = { dataChange: vi.fn() };
    const service = new InvoiceInService(
      prisma as any,
      audit as any,
      {} as any,
      {} as any,
      notifications as any,
      { reverseAllForSource } as any,
      {} as any,
    );

    const user: RequestUser = { id: 1, name: "Finance", email: "f@x.id", role: "FINANCE" as any };
    const res = await service.setStatus(42, "BATAL", user);

    expect(prisma.main.$transaction).toHaveBeenCalledTimes(1);
    expect(reverseAllForSource).toHaveBeenNthCalledWith(
      1,
      "Payment",
      99,
      expect.stringContaining("Pembayaran dibatalkan"),
      1,
      tx,
    );
    expect(deletePayment).toHaveBeenCalledWith({ where: { id: 99 } });
    expect(reverseAllForSource).toHaveBeenNthCalledWith(
      2,
      "InvoiceIn",
      42,
      "Invoice supplier dibatalkan",
      1,
      tx,
    );
    expect(updateInvoiceIn).toHaveBeenCalledWith({
      where: { id: 42 },
      data: { status: "BATAL", paidAmount: 0 },
    });
    expect(res.status).toBe("BATAL");
    expect(notifications.dataChange).toHaveBeenCalledWith("invoiceIn", "status", 42);
  });
});
