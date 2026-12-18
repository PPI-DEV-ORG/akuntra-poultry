import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { UploadService } from "../upload/upload.service.js";
import { DocumentationService } from "../documentation/documentation.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { AuditService } from "../audit/audit.service.js";
import { DocumentNumberService } from "../document-number/document-number.service.js";
import { WhatsappReportService } from "./whatsapp-report.service.js";
import { ExpensesService } from "../finance/expenses.service.js";
import { pettyCashFreeWallet } from "../finance/petty-cash-wallet.js";
import { can } from "../rbac/permissions.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";

export type ReportKind = "survey" | "project" | "delivery-note";
export type FlowKind = "expense" | "survey";
export type ExpenseFundingSource = "PERUSAHAAN" | "TALANGAN_PRIBADI" | "PETTY_CASH";
export type ExpenseEditField = "funding" | "category" | "amount" | "description" | "target" | "receipt";
export type SurveyEditField = "target" | "location" | "description" | "photos";

export type SessionState =
  | "IDLE"
  | "WAITING_MENU"
  // Wizard Pengeluaran
  | "EXPENSE_FUNDING"
  | "EXPENSE_CATEGORY"
  | "EXPENSE_AMOUNT"
  | "EXPENSE_DESC"
  | "EXPENSE_TARGET"
  | "EXPENSE_RECEIPT"
  | "CONFIRMING_EXPENSE"
  // Wizard Survey
  | "WAITING_TARGET" // Menunggu pilihan nomor atau nama Lead/Survey
  | "SURVEY_NEW_NAME" // Menunggu nama Lead/Customer untuk survey baru
  | "WAITING_LOCATION" // Menunggu lokasi jika buat data Survey baru
  | "WAITING_DESCRIPTION" // Menunggu hasil survey
  | "WAITING_PHOTOS" // Menunggu foto dokumentasi survey
  | "CONFIRMING_SURVEY";

export type ExpenseTargetOption = {
  type: "project" | "survey";
  id: number;
  label: string;
};

export type ExpenseDraft = {
  fundingSource?: ExpenseFundingSource;
  categoryId?: number;
  categoryName?: string;
  amount?: number;
  description?: string;
  targetType?: "general" | "project" | "survey";
  targetId?: number;
  targetLabel?: string;
  receiptFileId?: number;
  skipReceipt?: boolean;
  pettyCashBalance: number;
  categoryOptions: Array<{ id: number; name: string }>;
  targetOptions: ExpenseTargetOption[];
};

export type MatchedEntity = {
  type: ReportKind;
  id: number; // ID survey, project, atau deliveryNote (0 jika belum ada survey tapi sudah ada leadId)
  leadId?: number;
  projectId?: number;
  title: string;
  customerName?: string;
  location?: string;
  need?: string;
  isNewSurveyForLead?: boolean;
  isBrandNewLeadAndSurvey?: boolean;
  newTargetName?: string;
  isExactMatch?: boolean;
};

export type SessionPhoto = {
  fileId: number;
  buffer: Buffer;
  mimeType: string;
  caption?: string;
  originalName: string;
  receivedAt: number;
};

export type TechnicianSession = {
  user: RequestUser;
  state: SessionState;
  flow?: FlowKind;
  editingField?: ExpenseEditField | SurveyEditField;
  expense?: ExpenseDraft;
  reportKind?: ReportKind;
  matchedEntity?: MatchedEntity;
  potentialMatches?: MatchedEntity[];
  photos: SessionPhoto[];
  photosSkipped?: boolean;
  pendingCaptions: string[];
  activitiesList: string[];
  description?: string;
  location?: string;
  pendingTargetName?: string;
  lastActive: number;
  lastPhotoAt: number;
  replyFn?: (msg: string) => Promise<void>;
  sendPdfFn?: (buffer: Buffer, fileName: string, caption?: string) => Promise<void>;
};

const STOPWORDS = new Set([
  "laporan",
  "hasil",
  "survey",
  "survei",
  "instalasi",
  "pemasangan",
  "pasang",
  "proyek",
  "project",
  "surat",
  "jalan",
  "sj",
  "pengiriman",
  "kirim",
  "antar",
  "barang",
  "untuk",
  "pada",
  "ke",
  "di",
  "dari",
  "dan",
  "yang",
  "dengan",
  "foto",
  "pt",
  "cv",
  "tbk",
  "ud",
  "pak",
  "bu",
  "bapak",
  "ibu",
]);

@Injectable()
export class WhatsappConversationService {
  private readonly logger = new Logger(WhatsappConversationService.name);
  private sessions = new Map<string, TechnicianSession>();
  private photoTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly upload: UploadService,
    private readonly documentation: DocumentationService,
    private readonly reportService: WhatsappReportService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
    private readonly docnum: DocumentNumberService,
    private readonly expenses: ExpensesService,
  ) {}

  async handleIncomingMessage(params: {
    senderJid: string;
    senderPhoneJid?: string;
    senderName: string;
    text: string;
    mediaBuffer: Buffer | null;
    mimeType: string | null;
    isImage: boolean;
    reply: (msg: string) => Promise<void>;
    sendPdf: (buffer: Buffer, fileName: string, caption?: string) => Promise<void>;
  }) {
    const rawPhone = (params.senderPhoneJid || params.senderJid).split("@")[0]?.split(":")[0] || "";
    const cleanPhone = this.normalizePhone(rawPhone);

    const user = await this.findOrResolveUser(cleanPhone, params.senderName);
    if (!user) {
      await params.reply(
        `Halo ${params.senderName}! Belum ada akun aktif pada sistem Akuntra ERP. Silakan hubungi Admin.`,
      );
      return;
    }

    let session = this.sessions.get(params.senderJid);
    const now = Date.now();

    // Reset session jika tidak aktif lebih dari 2 jam
    if (session && now - session.lastActive > 2 * 60 * 60 * 1000) {
      this.clearPhotoTimer(params.senderJid);
      this.sessions.delete(params.senderJid);
      session = undefined;
    }

    if (!session) {
      session = {
        user: {
          id: user.id,
          role: user.role,
          name: user.name,
          email: user.email,
        },
        state: "IDLE",
        photos: [],
        pendingCaptions: [],
        activitiesList: [],
        lastActive: now,
        lastPhotoAt: 0,
        replyFn: params.reply,
        sendPdfFn: params.sendPdf,
      };
      this.sessions.set(params.senderJid, session);
    } else {
      session.lastActive = now;
      session.replyFn = params.reply;
      session.sendPdfFn = params.sendPdf;
    }

    // ─── 1. Jika Pesan Berisi Gambar / Foto Baru ───
    if (params.isImage && params.mediaBuffer) {
      // Pastikan HANYA mengambil foto dari pengiriman yang baru saja dikirim:
      // Jika sebelumnya state masih IDLE dan foto terakhir sudah lewat > 10 menit, bersihkan foto lama
      if (
        session.state === "IDLE" &&
        session.photos.length > 0 &&
        now - session.lastPhotoAt > 10 * 60 * 1000
      ) {
        session.photos = [];
        session.pendingCaptions = [];
        session.activitiesList = [];
      }

      const ext = params.mimeType === "image/png" ? "png" : "jpg";
      const fileName = `wa-doc-${now}-${session.photos.length + 1}.${ext}`;
      const savedFile = await this.upload.saveNamed(
        params.mediaBuffer,
        "foto",
        fileName,
        session.user,
      );

      const rawCaption = params.text.trim();
      // Jika caption panjang (berisi kalimat laporan lengkap), jangan duplikasi seluruh kalimat panjang di bawah tiap foto jika merupakan deskripsi utama
      const shortCaption =
        rawCaption && rawCaption.length <= 75 && !this.looksLikeFullReportCommand(rawCaption)
          ? rawCaption
          : undefined;

      session.photos.push({
        fileId: savedFile.id,
        buffer: params.mediaBuffer,
        mimeType: params.mimeType || "image/jpeg",
        caption: shortCaption,
        originalName: fileName,
        receivedAt: now,
      });
      session.lastPhotoAt = now;

      if (rawCaption) {
        session.pendingCaptions.push(rawCaption);
      }

      // Gunakan debounce 1.8 detik agar pengiriman album (misal 4 foto sekaligus) terkumpul semua dulu
      this.schedulePhotoBatchProcessing(params.senderJid);
      return;
    }

    // ─── 2. Jika Pesan Teks Biasa ───
    // Jika user langsung mengirim teks tepat setelah mengirim album foto, batalkan timer tunggu album & proses sekaligus
    if (this.photoTimers.has(params.senderJid)) {
      this.clearPhotoTimer(params.senderJid);
    }

    const trimmed = params.text.trim();
    if (!trimmed) return;

    await this.processTextInput(params.senderJid, session, trimmed);
  }

  private clearPhotoTimer(senderJid: string) {
    const t = this.photoTimers.get(senderJid);
    if (t) {
      clearTimeout(t);
      this.photoTimers.delete(senderJid);
    }
  }

  private schedulePhotoBatchProcessing(senderJid: string) {
    this.clearPhotoTimer(senderJid);
    const timer = setTimeout(() => {
      this.photoTimers.delete(senderJid);
      const session = this.sessions.get(senderJid);
      if (!session) return;
      void this.onPhotoBatchReady(senderJid, session);
    }, 1800);
    this.photoTimers.set(senderJid, timer);
  }

  private async onPhotoBatchReady(senderJid: string, session: TechnicianSession) {
    try {
      const combinedCaptions = session.pendingCaptions.join("\n").trim();
      session.pendingCaptions = [];

      // 1. Jika sedang di tahap unggah foto nota pengeluaran
      if (session.flow === "expense" && session.expense) {
        const latestPhoto = session.photos[session.photos.length - 1];
        if (latestPhoto) {
          session.expense.receiptFileId = latestPhoto.fileId;
          session.expense.skipReceipt = false;
        }
        if (session.state === "EXPENSE_RECEIPT" || session.state === "CONFIRMING_EXPENSE") {
          session.editingField = undefined;
          await this.showExpenseConfirmation(session);
          return;
        }
        await session.replyFn?.("📸 Foto nota tersimpan di sesi ini. Silakan lanjut menjawab pertanyaan di atas.");
        return;
      }

      // 2. Jika sedang di tahap tunggu foto survey atau edit foto saat konfirmasi survey
      if (
        session.flow === "survey" &&
        (session.state === "WAITING_PHOTOS" || session.state === "CONFIRMING_SURVEY")
      ) {
        session.photosSkipped = false;
        session.editingField = undefined;
        await this.showSurveyConfirmation(session);
        return;
      }

      // 3. Jika sedang berada di tengah alur survey (mis. belum selesai isi deskripsi)
      if (session.flow === "survey") {
        await session.replyFn?.(
          `📸 *${session.photos.length} foto dokumentasi diterima!* Silakan lanjut menjawab pertanyaan di atas.`,
        );
        return;
      }

      // 4. State IDLE / WAITING_MENU: tanya dulu foto ini untuk Pengeluaran atau Survey
      await this.promptMainMenu(session, {
        photoCount: session.photos.length,
        captionHint: combinedCaptions || undefined,
      });
    } catch (err: any) {
      this.logger.error(`Error onPhotoBatchReady: ${err?.message}`, err?.stack);
    }
  }

  private async processTextInput(senderJid: string, session: TechnicianSession, rawText: string) {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();

    // ─── Perintah Batal / Reset ───
    if (["batal", "reset", "cancel", "/reset", "/batal"].includes(lower)) {
      this.clearPhotoTimer(senderJid);
      this.sessions.delete(senderJid);
      await session.replyFn?.(
        "🔄 Sesi dibatalkan. Ketik *MENU* atau kirim pesan apa saja untuk memulai lagi.",
      );
      return;
    }

    // ─── Perintah Menu / Bantuan (kembali ke pilihan awal) ───
    if (["menu", "bantuan", "help", "/help", "/menu"].includes(lower)) {
      this.resetFlowState(session);
      await this.promptMainMenu(session);
      return;
    }

    // ─── State: IDLE atau WAITING_MENU ───
    if (session.state === "IDLE" || session.state === "WAITING_MENU") {
      const choice = this.parseMainMenuChoice(lower);
      if (choice === "expense") {
        await this.startExpenseFlow(session);
        return;
      }
      if (choice === "survey") {
        await this.startSurveyFlow(session);
        return;
      }
      await this.promptMainMenu(session);
      return;
    }

    // ─── Alur Catat Pengeluaran ───
    if (session.flow === "expense") {
      await this.handleExpenseInput(senderJid, session, trimmed);
      return;
    }

    // ─── Alur Laporan Survey ───
    if (session.flow === "survey") {
      await this.handleSurveyInput(senderJid, session, trimmed);
      return;
    }

    await this.promptMainMenu(session);
  }

  private resetFlowState(session: TechnicianSession) {
    session.state = "WAITING_MENU";
    session.flow = undefined;
    session.editingField = undefined;
    session.expense = undefined;
    session.reportKind = undefined;
    session.matchedEntity = undefined;
    session.potentialMatches = undefined;
    session.description = undefined;
    session.location = undefined;
    session.pendingTargetName = undefined;
    session.photosSkipped = false;
    session.activitiesList = [];
  }

  private parseMainMenuChoice(lower: string): FlowKind | null {
    if (
      lower === "1" ||
      /^(catat\s+)?(pengeluaran|biaya|expense|reimburse|nota|bon|struk)$/.test(lower)
    ) {
      return "expense";
    }
    if (
      lower === "2" ||
      /^(laporan\s+|catat\s+)?(survey|survei)$/.test(lower)
    ) {
      return "survey";
    }
    return null;
  }

  private async promptMainMenu(
    session: TechnicianSession,
    opts?: { photoCount?: number; captionHint?: string },
  ) {
    session.state = "WAITING_MENU";
    const canExpense = can(session.user.role, "expenses", "C");
    const canSurvey = can(session.user.role, "surveys", "U") || can(session.user.role, "surveys", "C");

    if (!canExpense && !canSurvey) {
      await session.replyFn?.(
        `Halo *${session.user.name}*! Peran Anda (${session.user.role}) belum memiliki akses pencatatan Pengeluaran atau Survey melalui Bot WA.`,
      );
      return;
    }

    const lines: string[] = [];
    if (canExpense) lines.push("1️⃣ *Catat Pengeluaran*");
    if (canSurvey) lines.push("2️⃣ *Laporan Survey*");

    const header = opts?.photoCount
      ? `📸 *${opts.photoCount} foto diterima!*\nFoto ini mau dicatat untuk apa?`
      : `🤖 *Bot WhatsApp Akuntra ERP*\nHalo *${session.user.name}*, mau catat apa hari ini?`;

    await session.replyFn?.(
      `${header}\n\n${lines.join("\n")}\n\nBalas dengan angka *1* atau *2*.\n_(Ketik *BATAL* kapan saja untuk membatalkan)_`,
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // WIZARD 1: CATAT PENGELUARAN
  // ═══════════════════════════════════════════════════════════════════════════

  private async startExpenseFlow(session: TechnicianSession) {
    if (!can(session.user.role, "expenses", "C")) {
      await session.replyFn?.(
        `⛔ Peran Anda (${session.user.role}) tidak memiliki izin untuk mencatat pengeluaran.`,
      );
      return;
    }

    const [categories, pettyBalance, targetOptions] = await Promise.all([
      this.prisma.main.expenseCategory.findMany({
        select: { id: true, name: true },
        orderBy: { name: "asc" },
        take: 20,
      }),
      pettyCashFreeWallet(this.prisma.main, session.user.id).then((w) => w.freeAvailable).catch(() => 0),
      this.getExpenseTargetOptions(session.user.id),
    ]);

    const existingPhoto = session.photos[session.photos.length - 1];
    session.flow = "expense";
    session.editingField = undefined;
    session.expense = {
      pettyCashBalance: pettyBalance,
      categoryOptions: categories,
      targetOptions,
      receiptFileId: existingPhoto?.fileId,
    };

    await this.askExpenseFunding(session);
  }

  private async getExpenseTargetOptions(userId: number): Promise<ExpenseTargetOption[]> {
    const out: ExpenseTargetOption[] = [];
    const [myProjects, mySurveys] = await Promise.all([
      this.prisma.main.project.findMany({
        where: {
          status: { in: ["BERJALAN", "DITUNDA"] },
          OR: [{ picId: userId }, { members: { some: { userId } } }],
        },
        select: { id: true, name: true },
        orderBy: { id: "desc" },
        take: 4,
      }),
      this.prisma.main.survey.findMany({
        where: {
          status: { in: ["DIMINTA", "DIJADWALKAN", "BERJALAN"] },
          OR: [{ requestedById: userId }, { members: { some: { userId } } }],
        },
        include: { lead: { select: { name: true } } },
        orderBy: { id: "desc" },
        take: 4,
      }),
    ]);

    for (const p of myProjects) {
      out.push({ type: "project", id: p.id, label: `[Proyek] ${p.name}` });
    }
    for (const s of mySurveys) {
      out.push({ type: "survey", id: s.id, label: `[Survey #${s.id}] ${s.lead.name}` });
    }

    if (out.length < 6) {
      const moreProjects = await this.prisma.main.project.findMany({
        where: {
          status: { in: ["BERJALAN", "DITUNDA"] },
          id: { notIn: myProjects.map((p) => p.id) },
        },
        select: { id: true, name: true },
        orderBy: { id: "desc" },
        take: Math.max(0, 6 - out.length),
      });
      for (const p of moreProjects) {
        out.push({ type: "project", id: p.id, label: `[Proyek] ${p.name}` });
      }
    }

    if (out.length < 8) {
      const moreSurveys = await this.prisma.main.survey.findMany({
        where: {
          status: { in: ["DIMINTA", "DIJADWALKAN", "BERJALAN"] },
          id: { notIn: mySurveys.map((s) => s.id) },
        },
        include: { lead: { select: { name: true } } },
        orderBy: { id: "desc" },
        take: Math.max(0, 8 - out.length),
      });
      for (const s of moreSurveys) {
        out.push({ type: "survey", id: s.id, label: `[Survey #${s.id}] ${s.lead.name}` });
      }
    }

    return out.slice(0, 8);
  }

  private fundingLabel(src?: ExpenseFundingSource): string {
    if (src === "TALANGAN_PRIBADI") return "Talangan Pribadi (Reimburse)";
    if (src === "PETTY_CASH") return "Saldo Petty Cash";
    return "Dana Perusahaan";
  }

  private async askExpenseFunding(session: TechnicianSession) {
    const exp = session.expense!;
    session.state = "EXPENSE_FUNDING";
    const pettyInfo =
      exp.pettyCashBalance > 0
        ? `Saldo: Rp${exp.pettyCashBalance.toLocaleString("id-ID")}`
        : "Saldo Rp0";
    await session.replyFn?.(
      `💸 *Catat Pengeluaran — Pilih Sumber Dana*\n\n` +
        `1. Dana Perusahaan\n` +
        `2. Talangan Pribadi (Reimburse)\n` +
        `3. Saldo Petty Cash (${pettyInfo})\n\n` +
        `Balas dengan angka *1*, *2*, atau *3*:`,
    );
  }

  private async askExpenseCategory(session: TechnicianSession) {
    const exp = session.expense!;
    if (exp.categoryOptions.length === 0) {
      // Tidak ada kategori terdaftar di DB -> lanjut ke langkah berikutnya
      await this.advanceExpenseStep(session);
      return;
    }
    session.state = "EXPENSE_CATEGORY";
    const list = exp.categoryOptions.map((c, i) => `${i + 1}. ${c.name}`).join("\n");
    await session.replyFn?.(
      `🏷️ *Pilih Kategori Pengeluaran*\n\n${list}\n\nBalas dengan *nomor* atau *nama kategori*:`,
    );
  }

  private async askExpenseAmount(session: TechnicianSession) {
    session.state = "EXPENSE_AMOUNT";
    await session.replyFn?.(
      `💰 *Berapa nominal pengeluarannya?*\nContoh: *50000*, *50.000*, atau *50rb*`,
    );
  }

  private async askExpenseDesc(session: TechnicianSession) {
    session.state = "EXPENSE_DESC";
    await session.replyFn?.(
      `📝 *Untuk apa pengeluaran ini?*\nContoh: *Bensin motor survey ke Bekasi* atau *Makan siang tim lapangan*`,
    );
  }

  private async askExpenseTarget(session: TechnicianSession) {
    const exp = session.expense!;
    session.state = "EXPENSE_TARGET";
    const list = exp.targetOptions.map((t, i) => `${i + 1}. ${t.label}`).join("\n");
    await session.replyFn?.(
      `📌 *Terkait Proyek atau Survey mana?*\n\n` +
        `0. Operasional Umum (tanpa proyek/survey)\n` +
        (list ? `${list}\n` : "") +
        `\nBalas dengan angka *0${exp.targetOptions.length ? `-${exp.targetOptions.length}` : ""}*:`,
    );
  }

  private async askExpenseReceipt(session: TechnicianSession) {
    const exp = session.expense!;
    session.state = "EXPENSE_RECEIPT";
    if (exp.fundingSource === "PETTY_CASH") {
      await session.replyFn?.(
        `📸 *Kirim foto nota / struk* (wajib untuk Saldo Petty Cash).`,
      );
    } else {
      await session.replyFn?.(
        `📸 *Kirim foto nota / struk* sekarang, atau ketik *SKIP* jika tanpa foto.`,
      );
    }
  }

  private async advanceExpenseStep(session: TechnicianSession) {
    const exp = session.expense!;
    if (session.editingField) {
      session.editingField = undefined;
      await this.showExpenseConfirmation(session);
      return;
    }
    if (!exp.fundingSource) {
      await this.askExpenseFunding(session);
      return;
    }
    if (exp.categoryOptions.length > 0 && !exp.categoryId) {
      await this.askExpenseCategory(session);
      return;
    }
    if (!exp.amount || exp.amount <= 0) {
      await this.askExpenseAmount(session);
      return;
    }
    if (!exp.description) {
      await this.askExpenseDesc(session);
      return;
    }
    if (!exp.targetType) {
      await this.askExpenseTarget(session);
      return;
    }
    if (!exp.receiptFileId && (!exp.skipReceipt || exp.fundingSource === "PETTY_CASH")) {
      await this.askExpenseReceipt(session);
      return;
    }
    await this.showExpenseConfirmation(session);
  }

  private async showExpenseConfirmation(session: TechnicianSession) {
    const exp = session.expense!;
    session.state = "CONFIRMING_EXPENSE";
    const fotoLabel = exp.receiptFileId ? "Terlampir (1 foto)" : "Tanpa foto";
    await session.replyFn?.(
      `📋 *Konfirmasi Catat Pengeluaran*\n\n` +
        `1. Sumber Dana: *${this.fundingLabel(exp.fundingSource)}*\n` +
        `2. Kategori: *${exp.categoryName || "-"}*\n` +
        `3. Nominal: *Rp${Number(exp.amount || 0).toLocaleString("id-ID")}*\n` +
        `4. Untuk Apa: *${exp.description || "-"}*\n` +
        `5. Proyek / Survey: *${exp.targetLabel || "Operasional Umum"}*\n` +
        `6. Foto Nota: *${fotoLabel}*\n\n` +
        `Apakah data sudah benar?\n` +
        `• Balas *YA* untuk simpan\n` +
        `• Balas *UBAH <nomor>* untuk edit (contoh: *UBAH 3* atau *UBAH 4*)\n` +
        `• Balas *BATAL* untuk membatalkan`,
    );
  }

  private static readonly MAX_EXPENSE_AMOUNT = 1_000_000_000_000;

  private parseNominalRupiah(input: string): number {
    const cleaned = input.toLowerCase().replace(/rp\.?/g, "").replace(/\s+/g, "").trim();
    if (!cleaned) return 0;

    // Format shorthand: 50rb / 50k / 1,5jt / 1.5jt
    const unitMatch = cleaned.match(/^(\d+(?:[.,]\d+)?)(rb|ribu|k|jt|juta)$/);
    if (unitMatch) {
      const base = Number(unitMatch[1]!.replace(",", "."));
      const mult = ["jt", "juta"].includes(unitMatch[2]!) ? 1_000_000 : 1_000;
      const val = Number.isFinite(base) ? Math.round(base * mult) : 0;
      return val > 0 && val <= WhatsappConversationService.MAX_EXPENSE_AMOUNT ? val : 0;
    }

    // Tolak teks acak yang mencampur angka terpisah (mis. nomor rekening + tanggal)
    if (!/^[\d.,]+$/.test(cleaned)) return 0;

    // Buang akhiran sen ",00" / ".00" agar "50.000,00" tidak dibaca 5.000.000
    const withoutCents = cleaned.replace(/[.,]\d{2}$/, (m, offset, str) => {
      // Hanya perlakukan sebagai sen bila ada pemisah desimal yang jelas (koma, atau titik setelah >=1 digit tanpa 3 digit setelahnya)
      if (m.startsWith(",")) return "";
      const before = str.slice(0, offset);
      return !before.includes(".") ? "" : m;
    });
    const digitsOnly = withoutCents.replace(/[^\d]/g, "");
    if (!digitsOnly || digitsOnly.length > 13) return 0;
    const val = Number(digitsOnly);
    if (!Number.isSafeInteger(val) || val <= 0 || val > WhatsappConversationService.MAX_EXPENSE_AMOUNT) {
      return 0;
    }
    return val;
  }

  private todayWibIso(): string {
    return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  }

  private async handleExpenseInput(senderJid: string, session: TechnicianSession, trimmed: string) {
    const exp = session.expense;
    if (!exp) {
      await this.promptMainMenu(session);
      return;
    }
    const lower = trimmed.toLowerCase();

    if (session.state === "EXPENSE_FUNDING") {
      let chosen: ExpenseFundingSource | null = null;
      if (lower === "1" || lower.includes("perusahaan") || lower.includes("kantor")) {
        chosen = "PERUSAHAAN";
      } else if (lower === "2" || lower.includes("talangan") || lower.includes("pribadi") || lower.includes("reimburse")) {
        chosen = "TALANGAN_PRIBADI";
      } else if (lower === "3" || lower.includes("petty")) {
        if (exp.pettyCashBalance <= 0) {
          await session.replyFn?.(
            `⚠️ Saldo Petty Cash Anda saat ini *Rp0*. Pilih *1* (Dana Perusahaan) atau *2* (Talangan Pribadi).`,
          );
          return;
        }
        chosen = "PETTY_CASH";
      }
      if (!chosen) {
        await session.replyFn?.("Balas dengan angka *1*, *2*, atau *3* untuk memilih sumber dana.");
        return;
      }
      if (chosen === "PETTY_CASH" && exp.amount && exp.amount > exp.pettyCashBalance) {
        await session.replyFn?.(
          `⚠️ Saldo Petty Cash Anda hanya *Rp${exp.pettyCashBalance.toLocaleString("id-ID")}*, kurang dari nominal Rp${exp.amount.toLocaleString("id-ID")}. Pilih sumber dana lain atau ubah nominalnya.`,
        );
        return;
      }
      exp.fundingSource = chosen;
      if (chosen === "PETTY_CASH" && !exp.receiptFileId) {
        exp.skipReceipt = false;
      }
      await this.advanceExpenseStep(session);
      return;
    }

    if (session.state === "EXPENSE_CATEGORY") {
      let picked: { id: number; name: string } | undefined;
      if (/^\d{1,2}$/.test(trimmed)) {
        const idx = Number(trimmed) - 1;
        if (idx >= 0 && idx < exp.categoryOptions.length) {
          picked = exp.categoryOptions[idx];
        }
      } else {
        picked = exp.categoryOptions.find((c) => c.name.toLowerCase().includes(lower));
      }
      if (!picked) {
        await session.replyFn?.(
          `Kategori tidak ditemukan. Balas dengan nomor *1-${exp.categoryOptions.length}* sesuai daftar.`,
        );
        return;
      }
      exp.categoryId = picked.id;
      exp.categoryName = picked.name;
      await this.advanceExpenseStep(session);
      return;
    }

    if (session.state === "EXPENSE_AMOUNT") {
      const amount = this.parseNominalRupiah(trimmed);
      if (amount <= 0) {
        await session.replyFn?.(
          "⚠️ Nominal tidak valid atau terlalu besar. Masukkan angka wajar saja tanpa teks tambahan (contoh: *50000*, *50.000*, atau *50rb*).",
        );
        return;
      }
      if (exp.fundingSource === "PETTY_CASH" && amount > exp.pettyCashBalance) {
        await session.replyFn?.(
          `⚠️ Nominal *Rp${amount.toLocaleString("id-ID")}* melebihi sisa saldo Petty Cash Anda (*Rp${exp.pettyCashBalance.toLocaleString("id-ID")}*). Masukkan nominal lain atau ketik *BATAL* untuk ganti sumber dana.`,
        );
        return;
      }
      exp.amount = amount;
      await this.advanceExpenseStep(session);
      return;
    }

    if (session.state === "EXPENSE_DESC") {
      exp.description = trimmed;
      await this.advanceExpenseStep(session);
      return;
    }

    if (session.state === "EXPENSE_TARGET") {
      if (trimmed === "0" || ["umum", "operasional", "skip", "tidak ada", "-"].includes(lower)) {
        exp.targetType = "general";
        exp.targetId = undefined;
        exp.targetLabel = "Operasional Umum";
        await this.advanceExpenseStep(session);
        return;
      }
      if (/^\d{1,2}$/.test(trimmed)) {
        const idx = Number(trimmed) - 1;
        const picked = exp.targetOptions[idx];
        if (picked) {
          exp.targetType = picked.type;
          exp.targetId = picked.id;
          exp.targetLabel = picked.label;
          await this.advanceExpenseStep(session);
          return;
        }
      }
      await session.replyFn?.(
        `Balas dengan angka *0* (Operasional Umum)${exp.targetOptions.length ? ` atau *1-${exp.targetOptions.length}*` : ""}.`,
      );
      return;
    }

    if (session.state === "EXPENSE_RECEIPT") {
      if (["skip", "lanjut", "tanpa foto", "hapus", "hapus foto", "tidak"].includes(lower)) {
        if (exp.fundingSource === "PETTY_CASH") {
          await session.replyFn?.("⚠️ Foto nota/struk *wajib* dikirim untuk Saldo Petty Cash.");
          return;
        }
        exp.receiptFileId = undefined;
        exp.skipReceipt = true;
        await this.advanceExpenseStep(session);
        return;
      }
      await session.replyFn?.(
        exp.fundingSource === "PETTY_CASH"
          ? "📸 Silakan kirim *foto nota/struk* langsung di chat ini."
          : "📸 Silakan kirim *foto nota/struk* langsung di chat ini, atau ketik *SKIP* jika tanpa foto.",
      );
      return;
    }

    if (session.state === "CONFIRMING_EXPENSE") {
      if (["ya", "iya", "ok", "oke", "simpan", "benar", "setuju", "lanjut"].includes(lower)) {
        await this.finalizeExpense(senderJid, session);
        return;
      }
      const editField = this.parseExpenseEditField(lower);
      if (editField) {
        session.editingField = editField;
        if (editField === "funding") await this.askExpenseFunding(session);
        else if (editField === "category") await this.askExpenseCategory(session);
        else if (editField === "amount") await this.askExpenseAmount(session);
        else if (editField === "description") await this.askExpenseDesc(session);
        else if (editField === "target") await this.askExpenseTarget(session);
        else if (editField === "receipt") await this.askExpenseReceipt(session);
        return;
      }
      await session.replyFn?.(
        `Balas *YA* untuk simpan, *UBAH <1-6>* untuk edit bagian yang salah, atau *BATAL* untuk membatalkan.`,
      );
    }
  }

  private parseExpenseEditField(lower: string): ExpenseEditField | null {
    const clean = lower.replace(/^(ubah|edit|ganti|revisi)\s+/i, "").trim();
    const hasEditPrefix = /^(ubah|edit|ganti|revisi)\b/i.test(lower);
    if (!hasEditPrefix && !/^[1-6]$/.test(clean)) return null;
    if (clean === "1" || clean.includes("dana") || clean.includes("sumber")) return "funding";
    if (clean === "2" || clean.includes("kategori")) return "category";
    if (clean === "3" || clean.includes("nominal") || clean.includes("jumlah") || clean.includes("harga")) return "amount";
    if (clean === "4" || clean.includes("untuk") || clean.includes("keterangan") || clean.includes("alasan") || clean.includes("deskripsi")) return "description";
    if (clean === "5" || clean.includes("proyek") || clean.includes("project") || clean.includes("survey")) return "target";
    if (clean === "6" || clean.includes("foto") || clean.includes("nota") || clean.includes("struk")) return "receipt";
    return null;
  }

  private async finalizeExpense(senderJid: string, session: TechnicianSession) {
    const exp = session.expense;
    if (!exp || !exp.amount || !exp.fundingSource) return;

    try {
      const created = await this.expenses.create(
        {
          date: this.todayWibIso(),
          categoryId: exp.categoryId,
          amount: exp.amount,
          description: (exp.description || "Pengeluaran operasional").slice(0, 191),
          fundingSource: exp.fundingSource,
          projectId: exp.targetType === "project" ? exp.targetId : undefined,
          surveyId: exp.targetType === "survey" ? exp.targetId : undefined,
          receiptFileId: exp.receiptFileId,
          receiptFileIds: exp.receiptFileId ? String(exp.receiptFileId) : undefined,
        },
        session.user,
      );

      await session.replyFn?.(
        `✅ *Pengeluaran berhasil dicatat!*\n\n` +
          `• ID: #${created.id}\n` +
          `• Sumber Dana: ${this.fundingLabel(exp.fundingSource)}\n` +
          `• Kategori: ${exp.categoryName || "-"}\n` +
          `• Nominal: Rp${Number(exp.amount).toLocaleString("id-ID")}\n` +
          `• Untuk Apa: ${exp.description || "-"}\n` +
          `• Proyek / Survey: ${exp.targetLabel || "Operasional Umum"}\n` +
          `• Status: Dilaporkan (menunggu verifikasi Finance)\n\n` +
          `Ketik *MENU* untuk mencatat data lainnya.`,
      );
      this.clearPhotoTimer(senderJid);
      this.sessions.delete(senderJid);
    } catch (err: any) {
      this.logger.error(`Error finalizeExpense: ${err?.message}`, err?.stack);
      await session.replyFn?.(
        `❌ Gagal menyimpan pengeluaran: ${err?.message || "Terjadi kesalahan sistem"}. Anda bisa ketik *UBAH <nomor>* untuk memperbaiki atau *BATAL*.`,
      );
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // WIZARD 2: LAPORAN SURVEY
  // ═══════════════════════════════════════════════════════════════════════════

  private async startSurveyFlow(session: TechnicianSession) {
    if (!can(session.user.role, "surveys", "U") && !can(session.user.role, "surveys", "C")) {
      await session.replyFn?.(
        `⛔ Peran Anda (${session.user.role}) tidak memiliki izin untuk mencatat laporan survey.`,
      );
      return;
    }

    session.flow = "survey";
    session.reportKind = "survey";
    session.editingField = undefined;
    await this.askSurveyTarget(session);
  }

  private async askSurveyTarget(session: TechnicianSession) {
    const suggestions = await this.getQuickSuggestions(session.user.id, "survey");
    session.potentialMatches = suggestions;
    session.state = "WAITING_TARGET";

    const listStr = suggestions.map((m, i) => `${i + 1}. ${m.title}`).join("\n");
    await session.replyFn?.(
      `📋 *Laporan Survey — Pilih Survey*\n\n` +
        (listStr ? `${listStr}\n` : "") +
        `0. Buat Laporan Survey Baru\n\n` +
        `Balas dengan *nomor pilihan (0${suggestions.length ? `-${suggestions.length}` : ""})* atau ketik nama pelanggan/lead:`,
    );
  }

  private async askSurveyLocation(session: TechnicianSession) {
    const entity = session.matchedEntity;
    session.state = "WAITING_LOCATION";
    await session.replyFn?.(
      `📍 *Di mana lokasi / alamat survey${entity ? ` (${entity.title})` : ""}?*\nContoh: *Gedung Telkom Lt. 3, Jl. Gatot Subroto Jakarta*`,
    );
  }

  private async askSurveyDescription(session: TechnicianSession) {
    const entity = session.matchedEntity;
    session.state = "WAITING_DESCRIPTION";
    await session.replyFn?.(
      `📝 *Tulis hasil / catatan teknis survey${entity ? ` untuk ${entity.title}` : ""}:*\nContoh: *Plafon gypsum tinggi 4m, jarak ke panel listrik ±15m, butuh tangga lipat*`,
    );
  }

  private async askSurveyPhotos(session: TechnicianSession) {
    session.state = "WAITING_PHOTOS";
    const info =
      session.photos.length > 0
        ? `Saat ini sudah ada *${session.photos.length} foto* tersimpan.\nKirim foto tambahan, ketik *HAPUS FOTO* untuk mengosongkan, atau ketik *LANJUT*.`
        : `📸 *Kirim foto dokumentasi lokasi* (bisa 1 atau beberapa foto sekaligus), atau ketik *SKIP* jika tanpa foto.`;
    await session.replyFn?.(info);
  }

  private async showSurveyConfirmation(session: TechnicianSession) {
    const entity = session.matchedEntity;
    if (!entity) return;
    session.state = "CONFIRMING_SURVEY";
    const loc = session.location || entity.location || "-";
    await session.replyFn?.(
      `📋 *Konfirmasi Laporan Survey*\n\n` +
        `1. Target Survey: *${entity.title}*\n` +
        `2. Lokasi: *${loc}*\n` +
        `3. Hasil Survey: *${session.description || "-"}*\n` +
        `4. Foto Dokumentasi: *${session.photos.length} foto*\n\n` +
        `Apakah data sudah benar?\n` +
        `• Balas *YA* untuk simpan & buat PDF\n` +
        `• Balas *UBAH <nomor>* untuk edit (contoh: *UBAH 3* untuk ubah hasil survey)\n` +
        `• Balas *BATAL* untuk membatalkan`,
    );
  }

  private parseSurveyEditField(lower: string): SurveyEditField | null {
    const clean = lower.replace(/^(ubah|edit|ganti|revisi)\s+/i, "").trim();
    const hasEditPrefix = /^(ubah|edit|ganti|revisi)\b/i.test(lower);
    if (!hasEditPrefix && !/^[1-4]$/.test(clean)) return null;
    if (clean === "1" || clean.includes("target") || clean.includes("survey") || clean.includes("lead")) return "target";
    if (clean === "2" || clean.includes("lokasi") || clean.includes("alamat")) return "location";
    if (clean === "3" || clean.includes("hasil") || clean.includes("catatan") || clean.includes("deskripsi") || clean.includes("keterangan")) return "description";
    if (clean === "4" || clean.includes("foto") || clean.includes("gambar")) return "photos";
    return null;
  }

  private async handleSurveyInput(senderJid: string, session: TechnicianSession, trimmed: string) {
    const lower = trimmed.toLowerCase();

    if (session.state === "WAITING_TARGET") {
      if (/^\d{1,2}$/.test(trimmed)) {
        const num = Number(trimmed);
        if (num === 0) {
          session.potentialMatches = undefined;
          session.state = "SURVEY_NEW_NAME";
          await session.replyFn?.(
            `📝 Ketik *nama Pelanggan / Lead* untuk survey baru ini (contoh: *PT Telkom Jakarta*):`,
          );
          return;
        }
        const idx = num - 1;
        const chosen = session.potentialMatches?.[idx];
        if (chosen) {
          session.matchedEntity = chosen;
          session.reportKind = "survey";
          session.potentialMatches = undefined;
          if (chosen.location && chosen.location !== "-") {
            session.location = chosen.location;
          }
          await this.checkCompletenessAndFinalize(senderJid, session);
          return;
        }
      }

      // Cari berdasarkan teks nama lead/pelanggan
      const matchRes = await this.smartFindEntities(trimmed, trimmed, "survey");
      if (matchRes.matches.length === 1 && matchRes.matches[0]!.isExactMatch) {
        session.matchedEntity = matchRes.matches[0]!;
        session.potentialMatches = undefined;
        if (session.matchedEntity.location && session.matchedEntity.location !== "-") {
          session.location = session.matchedEntity.location;
        }
        await this.checkCompletenessAndFinalize(senderJid, session);
        return;
      }
      if (matchRes.matches.length > 0) {
        session.potentialMatches = matchRes.matches.slice(0, 6);
        const listStr = session.potentialMatches.map((m, i) => `${i + 1}. ${m.title}`).join("\n");
        await session.replyFn?.(
          `🔍 Ditemukan survey yang cocok dengan *"${trimmed}"*:\n\n${listStr}\n0. Buat Laporan Survey Baru\n\nBalas dengan *nomor pilihan*:`,
        );
        return;
      }

      // Tidak ditemukan -> jadikan target survey baru
      session.matchedEntity = {
        type: "survey",
        id: 0,
        title: `Survey — ${trimmed}`,
        customerName: trimmed,
        newTargetName: trimmed,
        isBrandNewLeadAndSurvey: true,
      };
      session.potentialMatches = undefined;
      await this.checkCompletenessAndFinalize(senderJid, session);
      return;
    }

    if (session.state === "SURVEY_NEW_NAME") {
      session.matchedEntity = {
        type: "survey",
        id: 0,
        title: `Survey — ${trimmed}`,
        customerName: trimmed,
        newTargetName: trimmed,
        isBrandNewLeadAndSurvey: true,
      };
      session.location = undefined;
      await this.checkCompletenessAndFinalize(senderJid, session);
      return;
    }

    if (session.state === "WAITING_LOCATION" && session.matchedEntity) {
      session.location = trimmed;
      session.matchedEntity.location = trimmed;
      await this.checkCompletenessAndFinalize(senderJid, session);
      return;
    }

    if (session.state === "WAITING_DESCRIPTION" && session.matchedEntity) {
      session.description = trimmed;
      session.activitiesList = trimmed
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      await this.checkCompletenessAndFinalize(senderJid, session);
      return;
    }

    if (session.state === "WAITING_PHOTOS") {
      if (["hapus foto", "hapus", "kosongkan"].includes(lower)) {
        session.photos = [];
        session.photosSkipped = true;
        session.editingField = undefined;
        await this.showSurveyConfirmation(session);
        return;
      }
      if (["skip", "lanjut", "tanpa foto", "selesai", "buat pdf", "cetak"].includes(lower)) {
        session.photosSkipped = true;
        session.editingField = undefined;
        await this.showSurveyConfirmation(session);
        return;
      }
      await session.replyFn?.(
        `📸 Kirim *foto dokumentasi* langsung di chat ini, atau ketik *SKIP* / *LANJUT* untuk melanjutkan ke konfirmasi.`,
      );
      return;
    }

    if (session.state === "CONFIRMING_SURVEY") {
      if (["ya", "iya", "ok", "oke", "simpan", "benar", "setuju", "lanjut"].includes(lower)) {
        await this.finalizeAndSendReport(senderJid, session);
        return;
      }
      const editField = this.parseSurveyEditField(lower);
      if (editField) {
        session.editingField = editField;
        if (editField === "target") await this.askSurveyTarget(session);
        else if (editField === "location") await this.askSurveyLocation(session);
        else if (editField === "description") await this.askSurveyDescription(session);
        else if (editField === "photos") await this.askSurveyPhotos(session);
        return;
      }
      await session.replyFn?.(
        `Balas *YA* untuk simpan & buat PDF, *UBAH <1-4>* untuk edit bagian yang salah, atau *BATAL* untuk membatalkan.`,
      );
    }
  }

  /**
   * Cek kelengkapan data Survey lalu arahkan ke langkah berikutnya atau ke ringkasan konfirmasi.
   */
  private async checkCompletenessAndFinalize(_senderJid: string, session: TechnicianSession) {
    const entity = session.matchedEntity;
    if (!entity) return;

    if (session.editingField) {
      // Jika user mengganti target ke survey baru yang belum punya lokasi, tetap tanya lokasi dulu
      if (session.editingField === "target" && entity.id === 0 && !(session.location || entity.location)) {
        await this.askSurveyLocation(session);
        return;
      }
      session.editingField = undefined;
      await this.showSurveyConfirmation(session);
      return;
    }

    // 1. Jika harus buat Survey baru (entity.id === 0), pastikan lokasi sudah diisi
    if (entity.type === "survey" && entity.id === 0) {
      const effectiveLocation = session.location || entity.location;
      if (!effectiveLocation || effectiveLocation === "-") {
        await this.askSurveyLocation(session);
        return;
      }
      entity.location = effectiveLocation;
    }

    // 2. Pastikan hasil survey sudah diisi
    if (!session.description || !session.description.trim()) {
      await this.askSurveyDescription(session);
      return;
    }

    // 3. Jika belum ada foto dan belum di-skip, tawarkan kirim foto dulu
    if (session.photos.length === 0 && !session.photosSkipped) {
      await this.askSurveyPhotos(session);
      return;
    }

    // 4. Tampilkan ringkasan konfirmasi sebelum menyimpan & membuat PDF
    await this.showSurveyConfirmation(session);
  }

  private async finalizeAndSendReport(senderJid: string, session: TechnicianSession) {
    const entity = session.matchedEntity;
    if (!entity) return;

    const currentPhotos = [...session.photos];
    const resultNotes = session.description?.trim() || "Pekerjaan telah dilaksanakan dengan baik.";
    const activities =
      session.activitiesList.length > 0 ? [...session.activitiesList] : [resultNotes];

    await session.replyFn?.(
      `⏳ Memproses laporan *${entity.title}* (${currentPhotos.length} foto) dan menyusun PDF resmi...`,
    );

    try {
      let finalEntityId = entity.id;
      let finalTitle = entity.title;
      let finalLocation = session.location || entity.location || "-";
      let finalCustomerName = entity.customerName;
      let finalNeed = entity.need;

      // ─── A. PROSES DATA SURVEY (UPDATE SURVEY TERBARU ATAU BUAT BARU) ───
      if (entity.type === "survey") {
        if (entity.id > 0) {
          // Survey sudah ada di database -> langsung update data survey dengan hasil laporan teknisi
          const existingSurvey = await this.prisma.main.survey.findUnique({
            where: { id: entity.id },
            include: {
              lead: { include: { customer: true } },
              members: true,
            },
          });

          if (existingSurvey) {
            const combinedNotes = existingSurvey.notes
              ? `${existingSurvey.notes}\n\n[Laporan WA ${new Date().toLocaleDateString("id-ID")} - ${session.user.name}]:\n${resultNotes}`
              : `[Laporan WA ${new Date().toLocaleDateString("id-ID")} - ${session.user.name}]:\n${resultNotes}`;

            const updatedSurvey = await this.prisma.main.survey.update({
              where: { id: existingSurvey.id },
              data: {
                status: "SELESAI",
                notes: combinedNotes,
                ...(session.location && (!existingSurvey.location || existingSurvey.location === "-")
                  ? { location: session.location.slice(0, 191) }
                  : {}),
              },
              include: {
                lead: { include: { customer: true } },
              },
            });

            // Pastikan teknisi tercatat di SurveyMember
            await this.prisma.main.surveyMember
              .upsert({
                where: {
                  surveyId_userId: { surveyId: existingSurvey.id, userId: session.user.id },
                },
                create: { surveyId: existingSurvey.id, userId: session.user.id },
                update: {},
              })
              .catch(() => {});

            finalEntityId = updatedSurvey.id;
            finalTitle = `Survey #${updatedSurvey.id} — ${updatedSurvey.lead.name}`;
            finalLocation = updatedSurvey.location;
            finalCustomerName = updatedSurvey.lead.customer?.name || updatedSurvey.lead.name;
            finalNeed = updatedSurvey.need || updatedSurvey.lead.need || undefined;
          }
        } else {
          // Belum ada Survey -> cek apakah Lead sudah ada atau buat Lead baru dulu
          let leadId = entity.leadId;
          let leadName = (entity.newTargetName || entity.customerName || "Lead Survey Lapangan").slice(0, 191);

          if (!leadId) {
            let customerId: number | null = null;
            // Hanya tautkan ke customer jika bukan request entitas baru dan nama persis sama
            if (!entity.isBrandNewLeadAndSurvey && leadName && leadName.length >= 3) {
              const existingCustomer = await this.prisma.main.customer.findFirst({
                where: {
                  OR: [
                    { name: { equals: leadName } },
                    { company: { equals: leadName } },
                  ],
                },
              });
              if (existingCustomer) customerId = existingCustomer.id;
            }

            const newLead = await this.prisma.main.lead.create({
              data: {
                name: leadName,
                customerId,
                need: resultNotes,
                owner_id: session.user.id,
                stage: "QUALIFICATION",
                needsSurvey: true,
              },
            });
            leadId = newLead.id;
            this.notifications.dataChange("leads", "create", newLead.id);
          } else {
            const leadRow = await this.prisma.main.lead.findUnique({
              where: { id: leadId },
              include: { customer: true },
            });
            if (leadRow) {
              leadName = leadRow.name;
              finalCustomerName = leadRow.customer?.name || leadRow.name;
              finalNeed = leadRow.need || undefined;
              if (!finalLocation || finalLocation === "-") {
                finalLocation = leadRow.customer?.address || leadRow.customer?.city || "-";
              }
            }
          }

          const createdSurvey = await this.prisma.main.survey.create({
            data: {
              leadId,
              location: (finalLocation || "-").slice(0, 191),
              need: finalNeed || resultNotes,
              notes: `[Laporan WA ${new Date().toLocaleDateString("id-ID")} - ${session.user.name}]:\n${resultNotes}`,
              scheduleAt: new Date(),
              status: "SELESAI",
              cost: 0,
              requestedById: session.user.id,
              members: {
                create: [{ userId: session.user.id }],
              },
            },
            include: {
              lead: { include: { customer: true } },
            },
          });

          finalEntityId = createdSurvey.id;
          finalTitle = `Survey #${createdSurvey.id} — ${createdSurvey.lead.name}`;
          finalLocation = createdSurvey.location;
          finalCustomerName = createdSurvey.lead.customer?.name || createdSurvey.lead.name;
          finalNeed = createdSurvey.need || undefined;
        }
      }

      // ─── B. PROSES DATA INSTALASI / PROJECT ───
      else if (entity.type === "project") {
        const proj = await this.prisma.main.project.findUnique({
          where: { id: entity.id },
          include: { customer: true },
        });
        if (proj) {
          const isBastOrDone = /\b(selesai\s*100|bast|serah\s*terima|tuntas)\b/i.test(resultNotes);
          const nextNotes = proj.notes
            ? `${proj.notes}\n\n[Laporan Instalasi WA ${new Date().toLocaleDateString("id-ID")} - ${session.user.name}]:\n${resultNotes}`
            : `[Laporan Instalasi WA ${new Date().toLocaleDateString("id-ID")} - ${session.user.name}]:\n${resultNotes}`;

          await this.prisma.main.project.update({
            where: { id: proj.id },
            data: {
              notes: nextNotes,
              ...(isBastOrDone ? { status: "SELESAI", progress: 100, completedAt: new Date() } : {}),
            },
          });
          await this.prisma.main.projectMember
            .upsert({
              where: { projectId_userId: { projectId: proj.id, userId: session.user.id } },
              create: { projectId: proj.id, userId: session.user.id },
              update: {},
            })
            .catch(() => {});

          finalEntityId = proj.id;
          finalTitle = `Project #${proj.id} — ${proj.name}`;
          finalCustomerName = proj.customer?.name || undefined;
          finalLocation = proj.customer?.address || proj.customer?.city || session.location || "-";
        }
      }

      // ─── C. PROSES DATA SURAT JALAN (DELIVERY NOTE) ───
      else if (entity.type === "delivery-note") {
        if (entity.id > 0) {
          const dn = await this.prisma.main.deliveryNote.findUnique({
            where: { id: entity.id },
            include: { locations: { include: { project: true } } },
          });
          if (dn) {
            finalEntityId = dn.id;
            finalTitle = `Surat Jalan ${dn.number}`;
            finalLocation = dn.locations.map((l) => l.destination).join(", ") || session.location || "-";
          }
        } else {
          // Buat Surat Jalan baru jika belum ada
          const number = await this.docnum.next("suratJalan");
          const createdDn = await this.prisma.main.deliveryNote.create({
            data: {
              number,
              creatorId: session.user.id,
              withGoods: true,
              date: new Date(),
              status: "DITERIMA",
              receiveById: session.user.id,
              receivedAt: new Date(),
              reportText: resultNotes,
              reportAt: new Date(),
              scanFileId: currentPhotos[0]?.fileId ?? null,
              locations: {
                create: [
                  {
                    destination: finalLocation !== "-" ? finalLocation : (entity.newTargetName || "Lokasi Customer"),
                    reason: resultNotes,
                    projectId: entity.projectId ?? null,
                  },
                ],
              },
            },
          });
          finalEntityId = createdDn.id;
          finalTitle = `Surat Jalan ${createdDn.number}`;
        }
      }

      const enrichedEntity: MatchedEntity = {
        ...entity,
        id: finalEntityId,
        title: finalTitle,
        customerName: finalCustomerName,
        location: finalLocation !== "-" ? finalLocation : undefined,
        need: finalNeed,
      };

      // ─── D. RENDER FILE PDF LAPORAN RESMI (HANYA FOTO DARI BATCH INI) ───
      const { buffer, fileName } = await this.reportService.generatePdfReport({
        entity: enrichedEntity,
        user: session.user,
        activities,
        resultNotes,
        photos: currentPhotos.map((p) => ({
          buffer: p.buffer,
          caption: p.caption,
          mimeType: p.mimeType,
        })),
      });

      const savedPdf = await this.upload.saveNamed(
        buffer,
        "dokumen",
        fileName,
        session.user,
      );

      // ─── E. ATTACH FOTO & FILE PDF KE DATA SURVEY / PROJECT / SURAT JALAN DI ERP ───
      if (finalEntityId > 0) {
        // 1. Lampirkan foto ke DocumentationService & tautkan refType/refId
        for (const photo of currentPhotos) {
          await this.documentation
            .attach(
              enrichedEntity.type,
              finalEntityId,
              photo.fileId,
              photo.caption,
              { ...session.user, role: "SUPER_ADMIN" }, // Pastikan teknisi/user dapat melampirkan foto ke modul terkait
            )
            .catch(() => {});

          const photoRefType =
            enrichedEntity.type === "survey"
              ? "survey"
              : enrichedEntity.type === "project"
                ? "project"
                : "delivery-note";
          await this.prisma.main.file
            .update({
              where: { id: photo.fileId },
              data: { refType: photoRefType, refId: String(finalEntityId), kind: "FOTO" },
            })
            .catch(() => {});
        }

        // 2. Tautkan File PDF Laporan ke entitas terkait agar muncul di halaman Detail aplikasi Akuntra
        if (enrichedEntity.type === "survey") {
          await this.prisma.main.file
            .update({
              where: { id: savedPdf.id },
              data: { refType: "survey", refId: String(finalEntityId), kind: "DOKUMEN" },
            })
            .catch(() => {});

          await this.notifications
            .notify({
              roles: ["SALES", "PM", "BOS"],
              kind: "LEAD",
              title: "Laporan Survey Selesai (via WA)",
              text: `${session.user.name} mengirim laporan survey ${finalTitle}`,
              href: `/surveys/${finalEntityId}`,
            })
            .catch(() => {});
          this.notifications.dataChange("surveys", "update", finalEntityId);
        } else if (enrichedEntity.type === "project") {
          await this.prisma.main.file
            .update({
              where: { id: savedPdf.id },
              data: { refType: "project", refId: String(finalEntityId), kind: "DOKUMEN" },
            })
            .catch(() => {});

          const projRow = await this.prisma.main.project.findUnique({ where: { id: finalEntityId } });
          if (projRow) {
            await this.prisma.main.project
              .update({
                where: { id: finalEntityId },
                data: {
                  doFileId: savedPdf.id,
                  ...(!projRow.bahpFileId ? { bahpFileId: savedPdf.id } : {}),
                },
              })
              .catch(() => {});
          }

          await this.notifications
            .notify({
              roles: ["PM", "BOS", "SALES"],
              kind: "TUGAS",
              title: "Laporan Instalasi Project (via WA)",
              text: `${session.user.name} mengirim laporan instalasi ${finalTitle}`,
              href: `/projects/${finalEntityId}`,
            })
            .catch(() => {});
          this.notifications.dataChange("projects", "update", finalEntityId);
        } else if (enrichedEntity.type === "delivery-note") {
          await this.prisma.main.file
            .update({
              where: { id: savedPdf.id },
              data: { refType: "delivery-note-report", refId: String(finalEntityId), kind: "DOKUMEN" },
            })
            .catch(() => {});

          await this.prisma.main.deliveryNote
            .update({
              where: { id: finalEntityId },
              data: {
                reportText: resultNotes,
                reportFileId: savedPdf.id,
                reportAt: new Date(),
                status: "DITERIMA",
                receiveById: session.user.id,
                receivedAt: new Date(),
                ...(currentPhotos[0]?.fileId ? { scanFileId: currentPhotos[0].fileId } : {}),
              },
            })
            .catch(() => {});

          await this.notifications
            .notify({
              roles: ["GUDANG", "PM", "FINANCE", "BOS"],
              kind: "SURAT",
              title: "Laporan Surat Jalan Selesai (via WA)",
              text: `${session.user.name} mengirim laporan ${finalTitle}`,
              href: `/delivery-notes/${finalEntityId}`,
            })
            .catch(() => {});
          this.notifications.dataChange("delivery-notes", "update", finalEntityId);
        }

        await this.audit
          .log({
            actor: session.user,
            action: `LAPORAN_WA_${enrichedEntity.type.toUpperCase()}`,
            entityType: enrichedEntity.type,
            entityId: finalEntityId,
            detail: `${finalTitle} — ${currentPhotos.length} foto, PDF: ${fileName}`,
          })
          .catch(() => {});
      }

      // ─── F. KIRIM FILE PDF LAPORAN KE WHATSAPP USER ───
      await session.sendPdfFn?.(
        buffer,
        fileName,
        `✅ *Laporan Resmi Berhasil Dibuat!*\n\n` +
          `• *Dokumen:* ${finalTitle}\n` +
          (finalLocation && finalLocation !== "-" ? `• *Lokasi:* ${finalLocation}\n` : "") +
          `• *Foto Terlampir:* ${currentPhotos.length} foto\n` +
          `• *Petugas:* ${session.user.name}\n` +
          `• *Hasil:* ${resultNotes}\n\n` +
          `File PDF & foto dokumentasi telah otomatis tersimpan dan terlampir pada data *${this.kindLabel(enrichedEntity.type)}* di aplikasi Akuntra ERP.`,
      );

      // Bersihkan sesi agar pengiriman berikutnya tidak mencampur foto lama
      this.clearPhotoTimer(senderJid);
      this.sessions.delete(senderJid);
    } catch (err: any) {
      this.logger.error(`Gagal memfinalisasi laporan WA: ${err?.message}`, err?.stack);
      await session.replyFn?.(
        `⚠️ Terjadi kendala saat membuat laporan PDF: ${err?.message || "Kesalahan sistem"}. Silakan coba balas ulang atau ketik *BATAL* untuk mengulang.`,
      );
    }
  }

  private kindLabel(kind: ReportKind): string {
    if (kind === "survey") return "Survey";
    if (kind === "project") return "Instalasi Project";
    return "Surat Jalan";
  }

  private looksLikeFullReportCommand(text: string): boolean {
    return /\b(laporan|survey|survei|instalasi|pemasangan|surat\s*jalan|sj)\b/i.test(text) || text.includes(",");
  }

  /**
   * Memecah kalimat teknisi seperti:
   * "[4 foto] Laporan Survey CCTV PT Telkom , Tempat Pemasang Bagaus, kemungkina perlu kabel yang lebih panjang"
   * menjadi:
   * - kind: "survey"
   * - targetQuery: "CCTV PT Telkom"
   * - description: "Tempat Pemasang Bagaus, kemungkina perlu kabel yang lebih panjang"
   */
  private parseNaturalReportMessage(raw: string): {
    kind?: ReportKind;
    targetQuery: string;
    description?: string;
    location?: string;
  } {
    let text = raw.replace(/^\[\d+\s*foto\]\s*/i, "").trim();

    let kind: ReportKind | undefined;
    if (/\b(surat\s*jalan|sj|pengiriman|antar\s*barang|kirim\s*barang|serah\s*terima\s*barang)\b/i.test(text)) {
      kind = "delivery-note";
    } else if (/\b(survey|survei|cek\s*lokasi)\b/i.test(text)) {
      kind = "survey";
    } else if (/\b(instalasi|pemasangan|pasang|project|proyek|progress|bast)\b/i.test(text)) {
      kind = "project";
    }

    // Ekstrak lokasi eksplisit bila ditulis "lokasi: ..."
    let location: string | undefined;
    const locMatch = text.match(/\b(?:lokasi|alamat|tempat)\s*[:=]\s*([^,\n;]+)/i);
    if (locMatch?.[1]) {
      location = locMatch[1].trim();
    }

    // Hapus awalan "Laporan Hasil Survey untuk ..." agar menyisakan "[Target] , [Deskripsi]"
    const stripped = text
      .replace(
        /^(?:laporan\s+)?(?:hasil\s+)?(?:dokumentasi\s+)?(?:survey|survei|cek\s+lokasi|instalasi|pemasangan|project|proyek|surat\s+jalan|sj|pengiriman)\s*(?:untuk|ke|pada|di|lead|leads|project|proyek)?\s*[:\-]?\s*/i,
        "",
      )
      .trim();

    // Cek pemisah antara Nama Target (Lead/Project) dan Hasil/Deskripsi (koma, titik dua, baris baru, atau strip)
    const sepMatch = stripped.match(/^([^,\n;:]+?)(?:\s*[,;:\n]\s*|\s+-\s+)([\s\S]+)$/);
    if (sepMatch) {
      const targetCandidate = sepMatch[1]!.trim();
      const descCandidate = sepMatch[2]!.trim();
      return {
        kind,
        targetQuery: targetCandidate,
        description: descCandidate || undefined,
        location,
      };
    }

    return {
      kind,
      targetQuery: stripped || text,
      description: undefined,
      location,
    };
  }

  /**
   * Mencari kecocokan di database untuk Survey/Lead, Project, dan Surat Jalan.
   * Mendukung pencarian kata kunci / token (misal "CCTV PT Telkom" cocok dengan Lead "CCTV Telkomsel" atau "PT Telkom").
   * Untuk Survey: mengecek apakah Lead sudah punya Survey terbaru (jika sudah ada -> pakai Survey itu; jika belum -> tandai untuk buat Survey baru dari Lead tersebut).
   */
  private async smartFindEntities(
    targetQuery: string,
    fullMessage: string,
    preferredKind?: ReportKind,
  ): Promise<{ matches: MatchedEntity[]; extractedDescription?: string }> {
    const cleanQuery = targetQuery.trim();
    const qLower = cleanQuery.toLowerCase();
    const tokens = cleanQuery
      .toLowerCase()
      .replace(/[^a-z0-9\s]/gi, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 2 && !STOPWORDS.has(w));

    const idMatch =
      cleanQuery.match(/(?:#|id[:\s]*|survey[:\s]*#?|project[:\s]*#?|proyek[:\s]*#?|sj[:\s]*#?|dn[:\s]*#?|lead[:\s]*#?)\s*(\d+)/i) ||
      cleanQuery.match(/^#?(\d+)$/);
    const explicitId = idMatch ? Number(idMatch[1]) : null;

    const scoreText = (haystack: string): number => {
      if (!haystack) return 0;
      const h = haystack.toLowerCase();
      let score = 0;
      if (qLower.length >= 3 && h === qLower) score += 300;
      else if (qLower.length >= 3 && h.includes(qLower)) score += 100;
      else if (qLower.length >= 3 && qLower.includes(h) && h.length >= 4) score += 80;
      for (const tok of tokens) {
        if (h.includes(tok)) {
          score += tok.length >= 4 ? 30 : 15;
        } else if (tok.length >= 5) {
          // Prefix match (contoh: "telkom" <-> "telkomsel")
          const prefix = tok.slice(0, 5);
          if (h.includes(prefix)) score += 20;
        }
      }
      return score;
    };

    const scored: Array<{ entity: MatchedEntity; score: number; matchedName: string }> = [];

    // ─── 0. Cek Eksplisit Berdasarkan ID (Prioritas Tertinggi) ───
    if (explicitId) {
      if (!preferredKind || preferredKind === "survey") {
        const surveyById = await this.prisma.main.survey.findUnique({
          where: { id: explicitId },
          include: { lead: { include: { customer: true } } },
        });
        if (surveyById) {
          scored.push({
            score: 1000,
            matchedName: surveyById.lead.name,
            entity: {
              type: "survey",
              id: surveyById.id,
              leadId: surveyById.leadId,
              title: `Survey #${surveyById.id} — ${surveyById.lead.name} (${surveyById.lead.customer?.name || surveyById.location})`,
              customerName: surveyById.lead.customer?.name || surveyById.lead.name,
              location: surveyById.location,
              need: surveyById.need || surveyById.lead.need || undefined,
              isExactMatch: true,
            },
          });
        }
      }

      if (!preferredKind || preferredKind === "project") {
        const projById = await this.prisma.main.project.findUnique({
          where: { id: explicitId },
          include: { customer: true },
        });
        if (projById) {
          scored.push({
            score: 1000,
            matchedName: projById.name,
            entity: {
              type: "project",
              id: projById.id,
              projectId: projById.id,
              title: `Project #${projById.id} — ${projById.name} (${projById.customer?.name ?? "-"})`,
              customerName: projById.customer?.name || undefined,
              location: projById.customer?.address || projById.customer?.city || undefined,
              isExactMatch: true,
            },
          });
        }
      }

      if (!preferredKind || preferredKind === "delivery-note") {
        const dnById = await this.prisma.main.deliveryNote.findUnique({
          where: { id: explicitId },
          include: { locations: { include: { project: { include: { customer: true } } } } },
        });
        if (dnById) {
          const firstLoc = dnById.locations[0];
          scored.push({
            score: 1000,
            matchedName: dnById.number,
            entity: {
              type: "delivery-note",
              id: dnById.id,
              projectId: firstLoc?.projectId ?? undefined,
              title: `Surat Jalan ${dnById.number} — ${firstLoc?.destination || "-"}`,
              customerName: firstLoc?.project?.customer?.name || firstLoc?.destination,
              location: firstLoc?.destination,
              isExactMatch: true,
            },
          });
        }
      }
    }

    // ─── 1. Cari di Leads & Surveys (Jika preferredKind === "survey" atau belum ditentukan) ───
    if (!preferredKind || preferredKind === "survey") {
      const leads = await this.prisma.main.lead.findMany({
        include: {
          customer: true,
          surveys: {
            orderBy: { id: "desc" },
            take: 1,
          },
        },
        orderBy: { id: "desc" },
        take: 100,
      });

      const seenSurveyIds = new Set<number>();

      for (const lead of leads) {
        const latestSurvey = lead.surveys[0];
        if (latestSurvey) seenSurveyIds.add(latestSurvey.id);

        const combinedLabel = `${lead.name} ${lead.customer?.name || ""} ${lead.customer?.company || ""} ${latestSurvey?.location || ""}`;
        const sc = Math.max(
          scoreText(lead.name),
          scoreText(lead.customer?.name || ""),
          scoreText(combinedLabel),
        );

        const isExactLeadName =
          lead.name.toLowerCase() === qLower ||
          !!(lead.customer?.name && lead.customer.name.toLowerCase() === qLower);

        if (sc >= 20 || isExactLeadName) {
          const finalScore = isExactLeadName ? 500 : sc;
          if (latestSurvey) {
            scored.push({
              score: finalScore + 10,
              matchedName: lead.name,
              entity: {
                type: "survey",
                id: latestSurvey.id,
                leadId: lead.id,
                title: `Survey #${latestSurvey.id} — ${lead.name} (${lead.customer?.name || latestSurvey.location})`,
                customerName: lead.customer?.name || lead.name,
                location: latestSurvey.location,
                need: latestSurvey.need || lead.need || undefined,
                isExactMatch: isExactLeadName,
              },
            });
          } else {
            const isSurveyStage =
              lead.stage === "PROSPECTING" || lead.stage === "QUALIFICATION" || lead.needsSurvey;
            const customerLoc = lead.customer?.address || lead.customer?.city || undefined;
            scored.push({
              score: isExactLeadName ? 480 : (isSurveyStage ? sc + 5 : sc - 5),
              matchedName: lead.name,
              entity: {
                type: "survey",
                id: 0,
                leadId: lead.id,
                title: `Survey Baru — Lead: ${lead.name}${lead.customer?.name ? ` (${lead.customer.name})` : ""}`,
                customerName: lead.customer?.name || lead.name,
                location: customerLoc,
                need: lead.need || undefined,
                isNewSurveyForLead: true,
                isExactMatch: isExactLeadName,
              },
            });
          }
        }
      }

      // Cek juga Survey yang mungkin cocok dari kolom location/need secara langsung
      const standaloneSurveys = await this.prisma.main.survey.findMany({
        include: {
          lead: { include: { customer: true } },
        },
        orderBy: { id: "desc" },
        take: 50,
      });
      for (const s of standaloneSurveys) {
        if (seenSurveyIds.has(s.id)) continue;
        const sc = scoreText(`${s.lead.name} ${s.lead.customer?.name || ""} ${s.location} ${s.need || ""}`);
        if (sc >= 20) {
          scored.push({
            score: sc + 10,
            matchedName: s.lead.name,
            entity: {
              type: "survey",
              id: s.id,
              leadId: s.leadId,
              title: `Survey #${s.id} — ${s.lead.name} (${s.lead.customer?.name || s.location})`,
              customerName: s.lead.customer?.name || s.lead.name,
              location: s.location,
              need: s.need || undefined,
            },
          });
        }
      }
    }

    // ─── 2. Cari di Projects (Jika preferredKind === "project" atau belum ditentukan) ───
    if (!preferredKind || preferredKind === "project") {
      const projects = await this.prisma.main.project.findMany({
        include: {
          customer: true,
          quotation: { include: { lead: true } },
        },
        orderBy: { id: "desc" },
        take: 80,
      });
      for (const p of projects) {
        const sc = Math.max(
          scoreText(p.name),
          scoreText(p.customer?.name || ""),
          scoreText(p.quotation?.lead?.name || ""),
        );
        const isExactProjName =
          p.name.toLowerCase() === qLower ||
          (p.customer?.name && p.customer.name.toLowerCase() === qLower);

        if (sc >= 20 || isExactProjName) {
          scored.push({
            score: isExactProjName ? 500 : (preferredKind === "project" ? sc + 15 : sc),
            matchedName: p.name,
            entity: {
              type: "project",
              id: p.id,
              projectId: p.id,
              title: `Project #${p.id} — ${p.name} (${p.customer?.name ?? "-"})`,
              customerName: p.customer?.name || undefined,
              location: p.customer?.address || p.customer?.city || undefined,
              isExactMatch: Boolean(isExactProjName),
            },
          });
        }
      }
    }

    // ─── 3. Cari di Surat Jalan / DeliveryNote (Jika preferredKind === "delivery-note" atau belum ditentukan) ───
    if (!preferredKind || preferredKind === "delivery-note") {
      const dns = await this.prisma.main.deliveryNote.findMany({
        include: {
          locations: { include: { project: { include: { customer: true } } } },
        },
        orderBy: { id: "desc" },
        take: 60,
      });
      for (const d of dns) {
        const destStr = d.locations
          .map((l) => `${l.destination} ${l.project?.name || ""} ${l.project?.customer?.name || ""}`)
          .join(" ");
        const sc = Math.max(scoreText(d.number), scoreText(destStr));
        const isExactDn =
          d.number &&
          (d.number.toLowerCase() === qLower ||
            (d.number.length >= 6 && cleanQuery.toUpperCase().includes(d.number.toUpperCase())));

        if (sc >= 20 || isExactDn) {
          const firstLoc = d.locations[0];
          scored.push({
            score: isExactDn ? 1000 : (preferredKind === "delivery-note" ? sc + 15 : sc),
            matchedName: firstLoc?.destination || d.number,
            entity: {
              type: "delivery-note",
              id: d.id,
              projectId: firstLoc?.projectId ?? undefined,
              title: `Surat Jalan ${d.number} — ${firstLoc?.destination || "-"}`,
              customerName: firstLoc?.project?.customer?.name || firstLoc?.destination,
              location: firstLoc?.destination,
              isExactMatch: Boolean(isExactDn),
            },
          });
        }
      }
    }

    scored.sort((a, b) => b.score - a.score);

    // Jika skor tertinggi adalah EXACT match (ID tepat / No Dokumen tepat / Nama persis):
    if (scored.length > 0 && scored[0]!.entity.isExactMatch) {
      const best = scored[0]!;
      return {
        matches: [best.entity],
        extractedDescription: this.extractTrailingDescription(fullMessage, best.matchedName),
      };
    }

    // Jika tidak ada exact match, ambil kandidat yang memiliki skor relevan
    const topScore = scored[0]?.score ?? 0;
    const filtered = scored
      .filter((x) => x.score >= Math.max(30, topScore - 20))
      .map((x) => x.entity);

    return {
      matches: filtered,
      extractedDescription:
        scored[0] ? this.extractTrailingDescription(fullMessage, scored[0].matchedName) : undefined,
    };
  }

  /** Jika user menulis kalimat tanpa koma ("Laporan Survey CCTV Telkomsel tempat pemasangan bagus"), ambil teks setelah nama entitas. */
  private extractTrailingDescription(fullMessage: string, entityName: string): string | undefined {
    if (!entityName) return undefined;
    const idx = fullMessage.toLowerCase().indexOf(entityName.toLowerCase());
    if (idx < 0) return undefined;
    const after = fullMessage
      .slice(idx + entityName.length)
      .replace(/^[\s,;:\-]+/, "")
      .trim();
    return after.length >= 4 ? after : undefined;
  }

  /** Ambil daftar pekerjaan aktif terbaru (Survey/Lead/Project/Surat Jalan) untuk memudahkan user memilih lewat nomor. */
  private async getQuickSuggestions(userId: number, kind?: ReportKind): Promise<MatchedEntity[]> {
    const out: MatchedEntity[] = [];

    if (!kind || kind === "survey") {
      // Prioritaskan survey yang ditugaskan ke teknisi ini
      const mySurveys = await this.prisma.main.survey.findMany({
        where: {
          members: { some: { userId } },
          status: { in: ["DIMINTA", "DIJADWALKAN", "BERJALAN", "SELESAI"] },
        },
        include: { lead: { include: { customer: true } } },
        orderBy: { id: "desc" },
        take: 4,
      });
      for (const s of mySurveys) {
        out.push({
          type: "survey",
          id: s.id,
          leadId: s.leadId,
          title: `Survey #${s.id} — ${s.lead.name} (${s.lead.customer?.name || s.location})`,
          customerName: s.lead.customer?.name || s.lead.name,
          location: s.location,
          need: s.need || undefined,
        });
      }

      if (out.length < 4) {
        const otherSurveys = await this.prisma.main.survey.findMany({
          where: {
            id: { notIn: out.map((o) => o.id) },
            status: { in: ["DIMINTA", "DIJADWALKAN", "BERJALAN"] },
          },
          include: { lead: { include: { customer: true } } },
          orderBy: { id: "desc" },
          take: 4 - out.length,
        });
        for (const s of otherSurveys) {
          out.push({
            type: "survey",
            id: s.id,
            leadId: s.leadId,
            title: `Survey #${s.id} — ${s.lead.name} (${s.lead.customer?.name || s.location})`,
            customerName: s.lead.customer?.name || s.lead.name,
            location: s.location,
            need: s.need || undefined,
          });
        }
      }

      if (out.length < 4) {
        const leadsWithoutSurvey = await this.prisma.main.lead.findMany({
          where: {
            surveys: { none: {} },
            stage: { in: ["PROSPECTING", "QUALIFICATION"] },
          },
          include: { customer: true },
          orderBy: { id: "desc" },
          take: 4 - out.length,
        });
        for (const l of leadsWithoutSurvey) {
          out.push({
            type: "survey",
            id: 0,
            leadId: l.id,
            title: `Survey Baru — Lead: ${l.name}`,
            customerName: l.customer?.name || l.name,
            location: l.customer?.address || l.customer?.city || undefined,
            need: l.need || undefined,
            isNewSurveyForLead: true,
          });
        }
      }
    }

    if (!kind || kind === "project") {
      const myProjects = await this.prisma.main.project.findMany({
        where: {
          members: { some: { userId } },
          status: { in: ["BERJALAN", "DITUNDA"] },
        },
        include: { customer: true },
        orderBy: { id: "desc" },
        take: 3,
      });
      for (const p of myProjects) {
        out.push({
          type: "project",
          id: p.id,
          projectId: p.id,
          title: `Project #${p.id} — ${p.name} (${p.customer?.name ?? "-"})`,
          customerName: p.customer?.name || undefined,
          location: p.customer?.address || p.customer?.city || undefined,
        });
      }

      if (out.length < 3) {
        const otherProjects = await this.prisma.main.project.findMany({
          where: {
            id: { notIn: out.filter((o) => o.type === "project").map((o) => o.id) },
            status: { in: ["BERJALAN", "DITUNDA"] },
          },
          include: { customer: true },
          orderBy: { id: "desc" },
          take: 3 - out.length,
        });
        for (const p of otherProjects) {
          out.push({
            type: "project",
            id: p.id,
            projectId: p.id,
            title: `Project #${p.id} — ${p.name} (${p.customer?.name ?? "-"})`,
            customerName: p.customer?.name || undefined,
            location: p.customer?.address || p.customer?.city || undefined,
          });
        }
      }
    }

    if (!kind || kind === "delivery-note") {
      const dns = await this.prisma.main.deliveryNote.findMany({
        where: { status: { in: ["PENDING", "DIKIRIM"] } },
        include: { locations: true },
        orderBy: { id: "desc" },
        take: 2,
      });
      for (const d of dns) {
        out.push({
          type: "delivery-note",
          id: d.id,
          title: `Surat Jalan ${d.number} — ${d.locations[0]?.destination ?? "-"}`,
          location: d.locations[0]?.destination,
        });
      }
    }

    return out.slice(0, 6);
  }

  private normalizePhone(phone: string): string {
    let p = phone.replace(/\D/g, "");
    if (p.startsWith("0")) {
      p = "62" + p.slice(1);
    } else if (p.startsWith("8")) {
      p = "62" + p;
    }
    return p;
  }

  private async findOrResolveUser(cleanPhone: string, senderName: string) {
    const users = await this.prisma.main.user.findMany({
      where: { status: "AKTIF" },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
      },
      orderBy: { id: "asc" },
    });

    if (cleanPhone) {
      const byPhone = users.find((u) => {
        if (!u.phone) return false;
        const up = this.normalizePhone(u.phone);
        return up.length >= 8 && (up === cleanPhone || up.endsWith(cleanPhone) || cleanPhone.endsWith(up));
      });
      if (byPhone) return byPhone;
    }

    if (senderName) {
      const lowerName = senderName.trim().toLowerCase();
      const byName = users.find(
        (u) =>
          u.name.toLowerCase() === lowerName ||
          u.name.toLowerCase().includes(lowerName) ||
          lowerName.includes(u.name.toLowerCase()),
      );
      if (byName) return byName;
    }

    // Fallback ke user TEKNISI / SE / PM / SUPER_ADMIN aktif agar bot selalu bisa dipakai teknisi di lapangan
    return (
      users.find((u) => u.role === "TEKNISI") ||
      users.find((u) => u.role === "SE") ||
      users.find((u) => u.role === "PM") ||
      users[0] ||
      null
    );
  }
}
