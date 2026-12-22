import { describe, expect, it, vi } from "vitest";
import {
  computeResetPeriodKey,
  DocumentTemplatesService,
  formatDocumentNumberPattern,
  hasSequenceToken,
} from "./document-templates.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";

const mockUser: RequestUser = { id: 1, email: "admin@test.local", role: "SUPER_ADMIN", name: "Admin" } as RequestUser;

describe("DocumentTemplatesService", () => {
  it("memformat pola nomor dengan token {0001}, {YYYY}, {YY}, {MM}, {ROMAN_MM}", () => {
    const dt = new Date("2026-12-22T03:00:00.000Z"); // 22 Des 2026 WIB
    expect(formatDocumentNumberPattern("INV/{YYYY}/{MM}/{0001}", 7, dt)).toBe("INV/2026/12/0007");
    expect(formatDocumentNumberPattern("SJ-{YY}-{ROMAN_MM}-{001}", 12, dt)).toBe("SJ-26-XII-012");
    expect(hasSequenceToken("INV/{YYYY}/{0001}")).toBe(true);
    expect(hasSequenceToken("INV/{YYYY}/{MM}")).toBe(false);
  });

  it("menghitung period key reset sesuai aturan MONTHLY, YEARLY, NEVER", () => {
    const dt = new Date("2026-12-22T03:00:00.000Z");
    expect(computeResetPeriodKey("MONTHLY", dt)).toBe("2026-12");
    expect(computeResetPeriodKey("YEARLY", dt)).toBe("2026");
    expect(computeResetPeriodKey("NEVER", dt)).toBe("ALL");
  });

  it("menyimpan konfigurasi secara independen per jenis dokumen dan memvalidasi warna/format", async () => {
    const store = new Map<string, any>();
    const prisma = {
      main: {
        documentTemplate: {
          findMany: vi.fn(async () => Array.from(store.values())),
          findUnique: vi.fn(async ({ where }: any) => store.get(where.documentType) ?? null),
          upsert: vi.fn(async ({ where, create, update }: any) => {
            const existing = store.get(where.documentType);
            const next = existing ? { ...existing, ...update, updatedAt: new Date() } : { id: store.size + 1, ...create, updatedAt: new Date() };
            store.set(where.documentType, next);
            return next;
          }),
          deleteMany: vi.fn(async ({ where }: any) => {
            store.delete(where.documentType);
            return { count: 1 };
          }),
        },
        documentNumber: {
          findUnique: vi.fn(async () => ({ seq: 4 })),
        },
      },
    };
    const settings = {
      getCompanyProfile: vi.fn(async () => ({
        name: "PT Uji",
        address: "Jakarta",
        phone: "021-123",
        email: "info@uji.id",
        website: "",
        npwp: "",
        bankName: "BCA",
        bankAccount: "123",
        bankHolder: "PT Uji",
        signatoryName: "",
        signatoryTitle: "Direktur",
        logoFileId: "",
        stampFileId: "",
        tagline: "",
        city: "Jakarta",
        letterheadFileId: "",
        poTerms: "",
        accentColor: "#1f2a6b",
      })),
      getValue: vi.fn(async () => ""),
      set: vi.fn(async () => ({})),
    };

    const svc = new DocumentTemplatesService(prisma as any, settings as any);

    await expect(
      svc.upsert("INVOICE", { primaryColor: "bukan-hex" }, mockUser),
    ).rejects.toThrow("Warna tema harus berformat hex #RRGGBB");

    await expect(
      svc.upsert("INVOICE", { numberFormat: "INV/2026" }, mockUser),
    ).rejects.toThrow("Format penomoran wajib menyertakan token urutan");

    const updatedInv = await svc.upsert(
      "INVOICE",
      {
        title: "FAKTUR TAGIHAN",
        primaryColor: "#0f766e",
        defaultNote: "Bayar dalam 14 hari",
        numberFormat: "FAK/{YYYY}/{0001}",
        resetRule: "YEARLY",
      },
      mockUser,
    );
    expect(updatedInv.title).toBe("FAKTUR TAGIHAN");
    expect(updatedInv.primaryColor).toBe("#0f766e");
    expect(updatedInv.resetRule).toBe("YEARLY");
    expect(updatedInv.currentSequence).toBe(4);

    // Pastikan PO tidak ikut terpengaruh oleh perubahan INVOICE
    const po = await svc.getByType("PO");
    expect(po.title).toBe("PURCHASE ORDER");
    expect(po.primaryColor).toBe("#1f2a6b");
    expect(po.resetRule).toBe("MONTHLY");
  });
});
