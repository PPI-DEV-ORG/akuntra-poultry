import { describe, expect, it, vi } from "vitest";
import { DocumentationService } from "./documentation.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";

// 1x1 PNG transparan valid untuk verifikasi embedding gambar di pdfmake
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

const ACTOR: RequestUser = {
  id: 1,
  email: "pm@akuntra.test",
  name: "PM Test",
  role: "PM",
};

describe("DocumentationService.renderPdf (survey)", () => {
  it("menghasilkan PDF valid dengan Deskripsi Kebutuhan di atas dan grid gambar + keterangan", async () => {
    const prisma = {
      main: {
        documentationPhoto: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 1,
              entityType: "survey",
              entityId: 42,
              fileId: 101,
              caption: "Panel listrik lantai 2",
              file: { id: 101, originalName: "panel.png", mimeType: "image/png", path: "p1", size: TINY_PNG.length },
            },
            {
              id: 2,
              entityType: "survey",
              entityId: 42,
              fileId: 102,
              caption: "Jalur kabel plafon",
              file: { id: 102, originalName: "plafon.png", mimeType: "image/png", path: "p2", size: TINY_PNG.length },
            },
            {
              id: 3,
              entityType: "survey",
              entityId: 42,
              fileId: 103,
              caption: "Akses tangga gudang",
              file: { id: 103, originalName: "akses.png", mimeType: "image/png", path: "p3", size: TINY_PNG.length },
            },
          ]),
        },
        survey: {
          findUnique: vi.fn().mockResolvedValue({
            id: 42,
            location: "Gudang Bekasi",
            need: "Pemasangan 8 titik CCTV outdoor & penarikan kabel UTP 200m",
            notes: "Plafon gypsum tinggi 4m, jarak ke panel listrik sekitar 15m, butuh tangga lipat.",
            scheduleAt: new Date("2026-12-16T03:00:00Z"),
            status: "SELESAI",
            cost: 150000,
            lead: { name: "PT Contoh", need: "Kebutuhan lead fallback", customer: { name: "PT Contoh", city: "Bekasi" } },
            requester: { name: "Sales A" },
            members: [{ user: { name: "Teknisi B", role: "TEKNISI" } }],
          }),
        },
      },
    };
    const upload = {
      read: vi.fn().mockResolvedValue({ buffer: TINY_PNG }),
    };
    const audit = { log: vi.fn() };
    const settings = {
      getCompanyProfile: vi.fn().mockResolvedValue({ name: "PT Ghina Multiprima", address: "Jakarta", phone: "021-123" }),
    };

    const service = new DocumentationService(
      prisma as never,
      upload as never,
      audit as never,
      settings as never,
    );

    const { buffer, filename } = await service.renderPdf("survey", 42, ACTOR);
    expect(filename).toBe("dokumentasi-survey-survey-42-pt-contoh.pdf");
    expect(buffer.subarray(0, 5).toString("utf8")).toBe("%PDF-");
    expect(buffer.length).toBeGreaterThan(1000);
    expect(upload.read).toHaveBeenCalledTimes(3);
  });

  it("updateCaption memperbarui keterangan foto tanpa upload ulang dan mencatat audit", async () => {
    const prisma = {
      main: {
        documentationPhoto: {
          findUnique: vi.fn().mockResolvedValue({
            id: 9,
            entityType: "survey",
            entityId: 42,
            fileId: 101,
            caption: "Caption lama",
            file: { id: 101, originalName: "foto.jpg", mimeType: "image/jpeg", size: 1200, uploadedById: 1 },
          }),
          update: vi.fn().mockResolvedValue({
            id: 9,
            entityType: "survey",
            entityId: 42,
            fileId: 101,
            caption: "Caption baru yang rapi",
            createdAt: new Date(),
            file: { id: 101, originalName: "foto.jpg", mimeType: "image/jpeg", size: 1200 },
          }),
        },
      },
    };
    const audit = { log: vi.fn().mockResolvedValue(undefined) };
    const service = new DocumentationService(prisma as never, {} as never, audit as never, {} as never);

    const res = await service.updateCaption(9, "  Caption baru yang rapi  ", ACTOR);
    expect(prisma.main.documentationPhoto.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 9 },
        data: { caption: "Caption baru yang rapi" },
      }),
    );
    expect(res.caption).toBe("Caption baru yang rapi");
    expect(audit.log).toHaveBeenCalledTimes(1);
  });
});
