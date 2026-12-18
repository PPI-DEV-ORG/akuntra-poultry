import { describe, expect, it, vi } from "vitest";
import { WhatsappConversationService } from "./whatsapp-conversation.service.js";

function createHarness() {
  const replies: string[] = [];
  const pdfs: Array<{ fileName: string; caption?: string }> = [];

  const prisma = {
    main: {
      user: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 10,
            name: "Budi Teknisi",
            email: "budi@akuntra.test",
            role: "TEKNISI",
            phone: "081234567890",
            status: "AKTIF",
          },
        ]),
      },
      expenseCategory: {
        findMany: vi.fn().mockResolvedValue([
          { id: 1, name: "Bensin" },
          { id: 2, name: "Makan" },
        ]),
      },
      cashAdvance: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      expense: {
        aggregate: vi.fn().mockResolvedValue({ _sum: { amount: 0 } }),
      },
      project: {
        findMany: vi.fn().mockResolvedValue([{ id: 5, name: "Instalasi CCTV Gudang Bekasi" }]),
      },
      survey: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 21,
            leadId: 7,
            location: "Jl. Sudirman No. 10",
            need: "Pasang 4 CCTV",
            lead: { name: "PT Contoh", customer: { name: "PT Contoh" } },
          },
        ]),
        findUnique: vi.fn().mockResolvedValue({
          id: 21,
          leadId: 7,
          location: "Jl. Sudirman No. 10",
          need: "Pasang 4 CCTV",
          notes: null,
          lead: { name: "PT Contoh", need: "Pasang 4 CCTV", customer: { name: "PT Contoh" } },
          members: [],
        }),
        update: vi.fn().mockResolvedValue({
          id: 21,
          leadId: 7,
          location: "Jl. Sudirman No. 10",
          need: "Pasang 4 CCTV",
          lead: { name: "PT Contoh", need: "Pasang 4 CCTV", customer: { name: "PT Contoh" } },
        }),
      },
      surveyMember: {
        upsert: vi.fn().mockResolvedValue({}),
      },
      lead: {
        findMany: vi.fn().mockResolvedValue([]),
      },
      file: {
        update: vi.fn().mockResolvedValue({}),
      },
    },
  };

  const upload = { saveNamed: vi.fn().mockResolvedValue({ id: 999 }) };
  const documentation = {
    attach: vi.fn().mockResolvedValue({}),
    renderPdf: vi.fn().mockResolvedValue({ buffer: Buffer.from("%PDF-1.4"), filename: "survey.pdf" }),
  };
  const reportService = {
    generatePdfReport: vi.fn().mockResolvedValue({
      buffer: Buffer.from("%PDF-1.4"),
      fileName: "laporan-survey.pdf",
    }),
  };
  const notifications = {
    notify: vi.fn().mockResolvedValue(undefined),
    notifyByPermission: vi.fn().mockResolvedValue(undefined),
    dataChange: vi.fn(),
  };
  const audit = { log: vi.fn().mockResolvedValue(undefined) };
  const docnum = { next: vi.fn().mockResolvedValue("DOC-1") };
  const expenses = {
    create: vi.fn().mockResolvedValue({ id: 301 }),
  };

  const service = new WhatsappConversationService(
    prisma as never,
    upload as never,
    documentation as never,
    reportService as never,
    notifications as never,
    audit as never,
    docnum as never,
    expenses as never,
  );

  async function send(text: string) {
    replies.length = 0;
    await service.handleIncomingMessage({
      senderJid: "6281234567890@s.whatsapp.net",
      senderPhoneJid: "6281234567890@s.whatsapp.net",
      senderName: "Budi",
      text,
      mediaBuffer: null,
      mimeType: null,
      isImage: false,
      reply: async (msg) => {
        replies.push(msg);
      },
      sendPdf: async (_buf, fileName, caption) => {
        pdfs.push({ fileName, caption });
      },
    });
    return replies.join("\n");
  }

  return { service, send, expenses, prisma, pdfs };
}

describe("WhatsappConversationService wizard", () => {
  it("menampilkan menu pilihan di awal, memandu catat pengeluaran, mendukung edit field sebelum simpan", async () => {
    const { send, expenses } = createHarness();

    const menuMsg = await send("halo");
    expect(menuMsg).toContain("Catat Pengeluaran");
    expect(menuMsg).toContain("Laporan Survey");

    const fundingMsg = await send("1");
    expect(fundingMsg).toContain("Pilih Sumber Dana");

    const catMsg = await send("2"); // Talangan Pribadi
    expect(catMsg).toContain("1. Bensin");

    const amtMsg = await send("1"); // Bensin
    expect(amtMsg).toContain("nominal");

    const descMsg = await send("50rb");
    expect(descMsg).toContain("Untuk apa");

    const targetMsg = await send("Bensin salah ketik");
    expect(targetMsg).toContain("Operasional Umum");
    expect(targetMsg).toContain("Instalasi CCTV Gudang Bekasi");

    const receiptMsg = await send("1"); // Proyek #5
    expect(receiptMsg).toContain("foto nota");

    const confirm1 = await send("skip");
    expect(confirm1).toContain("Konfirmasi Catat Pengeluaran");
    expect(confirm1).toContain("Rp50.000");
    expect(confirm1).toContain("Bensin salah ketik");

    // Edit field 4 (Untuk Apa)
    const editPrompt = await send("ubah 4");
    expect(editPrompt).toContain("Untuk apa");

    const confirm2 = await send("Bensin survey ke Bekasi");
    expect(confirm2).toContain("Konfirmasi Catat Pengeluaran");
    expect(confirm2).toContain("Bensin survey ke Bekasi");

    const doneMsg = await send("ya");
    expect(doneMsg).toContain("Pengeluaran berhasil dicatat");
    expect(expenses.create).toHaveBeenCalledTimes(1);
    expect(expenses.create).toHaveBeenCalledWith(
      expect.objectContaining({
        fundingSource: "TALANGAN_PRIBADI",
        categoryId: 1,
        amount: 50000,
        description: "Bensin survey ke Bekasi",
        projectId: 5,
      }),
      expect.objectContaining({ id: 10 }),
    );
  });

  it("memandu laporan survey dengan konfirmasi & edit hasil survey sebelum simpan", async () => {
    const { send, prisma, pdfs } = createHarness();

    await send("menu");
    const targetPrompt = await send("2"); // Laporan Survey
    expect(targetPrompt).toContain("Survey #21");

    const descPrompt = await send("1"); // Pilih Survey #21
    expect(descPrompt).toContain("hasil / catatan teknis survey");

    const photoPrompt = await send("Plafon rendah");
    expect(photoPrompt).toContain("foto dokumentasi");

    const confirm1 = await send("skip");
    expect(confirm1).toContain("Konfirmasi Laporan Survey");
    expect(confirm1).toContain("Plafon rendah");

    // Edit hasil survey (field 3)
    const editPrompt = await send("ubah 3");
    expect(editPrompt).toContain("hasil / catatan teknis survey");

    const confirm2 = await send("Plafon gypsum tinggi 4m, butuh tangga lipat");
    expect(confirm2).toContain("Konfirmasi Laporan Survey");
    expect(confirm2).toContain("Plafon gypsum tinggi 4m, butuh tangga lipat");

    await send("ya");
    expect(prisma.main.survey.update).toHaveBeenCalledTimes(1);
    expect(prisma.main.survey.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 21 },
        data: expect.objectContaining({
          status: "SELESAI",
          notes: expect.stringContaining("Plafon gypsum tinggi 4m, butuh tangga lipat"),
        }),
      }),
    );
    expect(pdfs.length).toBe(1);
  });

  it("menolak nominal out-of-range atau teks campur angka agar tidak crash DECIMAL(18,2)", async () => {
    const { send } = createHarness();
    await send("halo");
    await send("1"); // Catat Pengeluaran
    await send("1"); // Dana Perusahaan
    await send("1"); // Bensin

    const tooBig = await send("999999999999999999");
    expect(tooBig).toContain("Nominal tidak valid");

    const mixed = await send("50.000 tgl 18/12/2026 rek 1234567890");
    expect(mixed).toContain("Nominal tidak valid");

    const validCents = await send("Rp 50.000,00");
    expect(validCents).toContain("Untuk apa pengeluaran");
  });
});
