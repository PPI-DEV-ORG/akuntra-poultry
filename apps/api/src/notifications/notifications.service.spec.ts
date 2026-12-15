import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NotificationsService } from "./notifications.service.js";

describe("NotificationsService (Expo Push)", () => {
  let service: NotificationsService;
  let prisma: any;
  let gateway: any;

  beforeEach(() => {
    prisma = {
      main: {
        userPushToken: {
          upsert: vi.fn().mockResolvedValue({ id: 1 }),
          deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
          findMany: vi.fn().mockResolvedValue([]),
        },
        notification: {
          create: vi.fn().mockResolvedValue({ id: 42 }),
        },
        $transaction: vi.fn(async (ops: any[]) => Promise.all(ops)),
      },
    };
    gateway = {
      push: vi.fn(),
      dataChange: vi.fn(),
    };
    service = new NotificationsService(prisma, gateway);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("registers and unregisters Expo push tokens cleanly", async () => {
    await service.registerPushToken(5, "ExponentPushToken[abc123]", "android", "Pixel 8");
    expect(prisma.main.userPushToken.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { token: "ExponentPushToken[abc123]" },
      }),
    );

    await service.unregisterPushToken(5, "ExponentPushToken[abc123]");
    expect(prisma.main.userPushToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: 5, token: "ExponentPushToken[abc123]" },
    });
  });

  it("prunes DeviceNotRegistered tokens returned by Expo Push API", async () => {
    prisma.main.userPushToken.findMany.mockResolvedValue([
      { token: "ExponentPushToken[dead-token]" },
    ]);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [{ status: "error", details: { error: "DeviceNotRegistered" } }],
      }),
    } as any);

    await service.notify({
      userIds: [5],
      text: "Dokumen butuh persetujuan",
      href: "/approvals",
    });

    // Tunggu fire-and-forget sendExpoPush selesai
    await new Promise((r) => setTimeout(r, 20));

    expect(fetchMock).toHaveBeenCalledWith(
      "https://exp.host/--/api/v2/push/send",
      expect.objectContaining({ method: "POST" }),
    );
    const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body ?? "[]"));
    expect(sentBody[0]).toEqual(
      expect.objectContaining({
        priority: "high",
        channelId: "akuntra-realtime",
      }),
    );
    expect(prisma.main.userPushToken.deleteMany).toHaveBeenCalledWith({
      where: { token: { in: ["ExponentPushToken[dead-token]"] } },
    });
  });

  it("tetap aman dan tidak melempar error saat user belum punya push token atau Expo Push API error", async () => {
    prisma.main.userPushToken.findMany.mockResolvedValueOnce([]);
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const count = await service.notify({
      userIds: [7],
      text: "Notif untuk APK lama tanpa FCM",
      href: "/dashboard",
    });
    await new Promise((r) => setTimeout(r, 15));
    expect(count).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();

    prisma.main.userPushToken.findMany.mockResolvedValueOnce([
      { token: "ExponentPushToken[token-ok]" },
    ]);
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 } as any);
    await expect(
      service.notify({
        userIds: [7],
        text: "Notif saat Expo Push API 503",
        href: "/dashboard",
      }),
    ).resolves.toBe(1);
    await new Promise((r) => setTimeout(r, 15));
  });
});
