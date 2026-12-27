import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { dirname, join, normalize, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { inflateRawSync } from "node:zlib";
import ExcelJS from "exceljs";
import { PrismaService } from "../prisma/prisma.service.js";
import { SettingsService } from "../settings/settings.service.js";
import { validateUpload } from "../common/utils/upload.js";
import { FileProviderService } from "../file-management/provider.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import { can } from "../rbac/permissions.js";

export type UploadKind = "foto" | "dokumen" | "video";

const CONTENT_TYPE: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
  doc: "application/msword",
  zip: "application/zip",
  md: "text/markdown",
  markdown: "text/markdown",
  txt: "text/plain",
  mp4: "video/mp4",
  mkv: "video/x-matroska",
};

export function resolveUploadFolder(
  categoryOrRefType?: string,
  originalName?: string,
  ext?: string,
  kind?: string,
): string {
  const c = (categoryOrRefType || "").toLowerCase().trim();
  const name = (originalName || "").toLowerCase().trim();

  // 1. Kategori eksplisit & refType
  if (c === "absensi" || c.includes("absen") || c.includes("attendance")) return "absensi";
  if (c === "foto-profil" || c.includes("profil") || c.includes("avatar") || c.includes("profile")) return "foto-profil";
  if (c === "foto-struk" || c.includes("struk") || c.includes("expense") || c.includes("reimburse") || c.includes("nota") || c.includes("biaya")) return "foto-struk";
  if (c === "penawaran" || c.includes("penawaran") || c.includes("quotation")) return "penawaran";
  if (c === "opname" || c.includes("opname")) return "opname";
  if (c === "surat-jalan" || c.includes("surat-jalan") || c.includes("delivery-note") || c.includes("delivery")) return "surat-jalan";
  if (c === "laporan-kerusakan" || c.includes("kerusakan") || c.includes("damage")) return "laporan-kerusakan";
  if (c === "request-barang" || c.includes("request") || c.includes("permintaan") || c.includes("purchase-request")) return "request-barang";
  if (c === "po-supplier" || c.includes("po-supplier") || c.includes("supplier-po")) return "po-supplier";
  if (c === "penerimaan" || c.includes("penerimaan") || c.includes("receiving")) return "penerimaan";
  if (c === "survey" || c.includes("survey")) return "survey";
  if (c.includes("proyek") || c.includes("project") || c.includes("dokumentasi")) return "dokumentasi-proyek";
  if (c.includes("invoice") || c.includes("tagihan")) return "invoice";
  if (c.includes("whatsapp")) return "whatsapp";

  // 2. Deteksi dari nama file asli
  if (name.includes("profil") || name.includes("avatar")) return "foto-profil";
  if (name.includes("nota") || name.includes("struk") || name.includes("kwitansi") || name.includes("reimburse")) return "foto-struk";
  if (name.includes("penawaran") || name.includes("quotation")) return "penawaran";
  if (name.includes("opname")) return "opname";
  if (name.includes("surat_jalan") || name.includes("surat-jalan") || name.startsWith("sj")) return "surat-jalan";
  if (name.includes("rusak") || name.includes("damage")) return "laporan-kerusakan";
  if (name.includes("request") || name.includes("boq")) return "request-barang";
  if (name.includes("po-s") || name.includes("supplier")) return "po-supplier";
  if (name.includes("surat") || name.includes("do-")) return "penerimaan";

  // 3. Fallback berdasarkan jenis file
  if (["png", "jpg", "jpeg", "webp"].includes(ext ?? "") || kind === "foto") return "foto-dokumen";
  if (["mp4", "mkv"].includes(ext ?? "") || kind === "video") return "video";
  return "dokumen";
}

@Injectable()
export class UploadService {
  private readonly root: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    config: ConfigService,
    @Optional() private readonly providerService?: FileProviderService,
  ) {
    const raw = config.get<string>("UPLOAD_DIR") ?? "./uploads";
    if (raw.startsWith("/app") && !existsSync("/app")) {
      const fallback = existsSync(resolve(process.cwd(), "uploads"))
        ? resolve(process.cwd(), "uploads")
        : resolve(process.cwd(), "apps/api/uploads");
      this.root = fallback;
    } else {
      this.root = resolve(raw);
    }
  }

  private async store(
    buffer: Buffer,
    kind: UploadKind,
    originalName: string | undefined,
    user: RequestUser,
    refType?: string,
    refId?: string,
  ) {
    const max = await this.settings.getNumber(`upload.maksimal.${kind}`);
    let ext = validateUpload(buffer, kind, max, originalName);
    if (originalName) {
      const lower = originalName.toLowerCase();
      if (lower.endsWith(".xlsx")) ext = "xlsx";
      else if (lower.endsWith(".xls")) ext = "xls";
      else if (lower.endsWith(".csv")) ext = "csv";
      else if (lower.endsWith(".md") || lower.endsWith(".markdown")) ext = "md";
      else if (lower.endsWith(".txt")) ext = "txt";
    }

    const folder = resolveUploadFolder(refType, originalName, ext, kind);
    const safeName = originalName
      ? originalName.replace(/[^\w.\- ()]/g, "_").slice(0, 120)
      : `upload.${ext}`;
    const rel = `${folder}/${Date.now()}-${randomUUID().slice(0, 8)}__${safeName}`;
    let abs = join(this.root, rel);

    try {
      await mkdir(dirname(abs), { recursive: true });
    } catch {
      const localRoot = resolve(process.cwd().includes("apps/api") ? "./uploads" : "./apps/api/uploads");
      abs = join(localRoot, rel);
      await mkdir(dirname(abs), { recursive: true });
    }
    const checksum = createHash("sha256").update(buffer).digest("hex");
    const mime = CONTENT_TYPE[ext] ?? "application/octet-stream";
    const fileKind = ["png", "jpg", "webp"].includes(ext) ? "FOTO" : kind === "video" ? "VIDEO" : "DOKUMEN";

    // 1. Dapatkan provider default jika providerService aktif
    let defProvider: { id: number; adapter: any } | null = null;
    if (this.providerService) {
      try {
        defProvider = await this.providerService.getDefaultProvider();
      } catch {}
    }

    // 2. Simpan binary: jika provider eksternal, upload ke adapter; jika lokal atau tanpa provider, simpan ke disk
    let storageKey = rel;
    let externalFileId: string | null = null;

    if (defProvider && defProvider.adapter?.code !== "local") {
      storageKey = rel;
      try {
        const upRes = await defProvider.adapter.upload(storageKey, buffer, { mimeType: mime });
        externalFileId = upRes.externalFileId ?? null;
      } catch (err) {
        // Fallback simpan lokal jika upload eksternal gagal
        storageKey = rel;
        await writeFile(abs, buffer);
      }
    } else {
      await writeFile(abs, buffer);
    }

    const fileCode = `FILE-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}-${randomUUID().slice(0, 6).toUpperCase()}`;

    // 3. Simpan entitas File
    const row = await this.prisma.main.file.create({
      data: {
        path: storageKey,
        originalName: safeName,
        displayName: safeName,
        mimeType: mime,
        size: buffer.length,
        kind: fileKind,
        refType: refType ?? null,
        refId: refId ?? null,
        uploadedById: user.id,
        extension: ext,
        checksumSha256: checksum,
        fileCode,
        status: "AVAILABLE",
      },
    });

    // 4. Buat FileVersion dan FileStorageLocation
    try {
      const v = await this.prisma.main.fileVersion.create({
        data: {
          fileId: row.id,
          versionNumber: 1,
          fileName: safeName,
          fileSize: buffer.length,
          mimeType: mime,
          checksumSha256: checksum,
          createdById: user.id,
          status: "CURRENT",
        },
      });

      if (defProvider) {
        await this.prisma.main.fileStorageLocation.create({
          data: {
            fileId: row.id,
            versionId: v.id,
            providerId: defProvider.id,
            storageKey,
            externalFileId,
            isPrimary: true,
            replicaStatus: "PRIMARY",
            verificationStatus: "VERIFIED",
          },
        });
      }

      await this.prisma.main.file.update({
        where: { id: row.id },
        data: { currentVersionId: v.id },
      });
    } catch {}

    return {
      id: row.id,
      url: `/api/files/${row.id}`,
      originalName: row.originalName,
      size: row.size,
      mimeType: row.mimeType,
      ext,
      createdAt: row.createdAt,
    };
  }

  /** Simpan file hasil upload (nama asli dipertahankan). */
  saveNamed(
    buffer: Buffer,
    kind: UploadKind,
    originalName: string | undefined,
    user: RequestUser,
    refType?: string,
    refId?: string,
  ) {
    return this.store(buffer, kind, originalName, user, refType, refId);
  }

  /** Simpan buffer dokumen langsung (misal Excel penawaran otomatis/upload). */
  async saveBufferDirect(
    buffer: Buffer,
    originalName: string,
    ext: keyof typeof CONTENT_TYPE,
    userId?: number,
    refType?: string,
    refId?: string,
  ) {
    const folder = resolveUploadFolder(refType, originalName, ext, "dokumen");
    const safeName = originalName.replace(/[^\w.\- ()]/g, "_").slice(0, 120);
    const rel = `${folder}/${Date.now()}-${randomUUID().slice(0, 8)}__${safeName}`;
    let abs = join(this.root, rel);

    try {
      await mkdir(dirname(abs), { recursive: true });
    } catch {
      const localRoot = resolve(process.cwd().includes("apps/api") ? "./uploads" : "./apps/api/uploads");
      abs = join(localRoot, rel);
      await mkdir(dirname(abs), { recursive: true });
    }
    await writeFile(abs, buffer);

    const row = await this.prisma.main.file.create({
      data: {
        path: rel,
        originalName: safeName,
        mimeType: CONTENT_TYPE[ext] ?? "application/octet-stream",
        size: buffer.length,
        kind: "DOKUMEN",
        refType: refType ?? null,
        refId: refId ?? null,
        uploadedById: userId ?? null,
      },
    });

    return {
      id: row.id,
      url: `/api/files/${row.id}`,
      originalName: row.originalName,
      size: row.size,
      mimeType: row.mimeType,
      ext,
      createdAt: row.createdAt,
    };
  }

  async read(id: number) {
    const row = await this.prisma.main.file.findUnique({
      where: { id },
      include: {
        locations: { include: { provider: true } },
      },
    });
    if (!row) throw new NotFoundException("File tidak ditemukan");

    // 1. Coba baca dari provider lokasi primer jika provider eksternal
    const primaryLoc = row.locations.find((l) => l.isPrimary) ?? row.locations[0];
    if (primaryLoc && this.providerService && primaryLoc.provider?.type !== "LOCAL") {
      try {
        const adapter = await this.providerService.getAdapter(primaryLoc.providerId);
        const buf = await adapter.download(primaryLoc.storageKey);
        return {
          buffer: buf,
          contentType: row.mimeType,
          name: row.originalName,
          size: buf.length,
        };
      } catch (adapterErr) {
        // Fallback otomatis baca salinan lokal jika NAS offline/gagal
      }
    }

    // 2. Baca dari penyimpanan lokal (fallback aman pasca-migrasi atau default lokal)
    const localLoc = row.locations.find(
      (l) => l.provider?.type === "LOCAL" || l.replicaStatus === "PENDING_CLEANUP",
    );
    const filePath = localLoc?.storageKey || row.path;
    const safeRoot = resolve(this.root);
    let abs = resolve(safeRoot, filePath);
    if (!abs.startsWith(safeRoot)) {
      throw new ForbiddenException("Path berkas tidak valid.");
    }
    try {
      await stat(abs);
    } catch {
      const altRoot = resolve(process.cwd().includes("apps/api") ? "./uploads" : "./apps/api/uploads");
      const alt = resolve(altRoot, filePath);
      if (alt.startsWith(altRoot) && existsSync(alt)) {
        abs = alt;
      } else {
        throw new NotFoundException("Berkas tidak ada di penyimpanan");
      }
    }

    return {
      buffer: await readFile(abs),
      contentType: row.mimeType,
      name: row.originalName,
      size: row.size,
    };
  }

  /**
   * Verifikasi hak akses baca file berdasarkan kepemilikan, role, refType/folder, dan modul terkait.
   * Mencegah IDOR enumerasi ID berurutan pada /api/files/:id.
   */
  async assertCanRead(id: number, user: RequestUser): Promise<void> {
    const row = await this.prisma.main.file.findUnique({
      where: { id },
      select: { id: true, uploadedById: true, refType: true, path: true },
    });
    if (!row) throw new NotFoundException("File tidak ditemukan");

    const role = user.role;
    if (
      role === "SUPER_ADMIN" ||
      role === "ADMIN" ||
      role === "BOS" ||
      role === "AUDITOR" ||
      row.uploadedById === user.id ||
      can(role, "fileManagement", "L")
    ) {
      return;
    }

    const folder = (row.path.split("/")[0] || "").toLowerCase();
    const ref = `${row.refType ?? ""} ${folder}`.toLowerCase();

    // Foto profil dan logo kop dokumen perusahaan dapat dilihat oleh semua pengguna yang login
    if (
      ref.includes("foto-profil") ||
      ref.includes("profil") ||
      ref.includes("avatar") ||
      ref.includes("-logo") ||
      ref.includes("kop-logo")
    ) {
      return;
    }

    const moduleRules: Array<{ match: (s: string) => boolean; modules: string[]; action?: "L" | "U" }> = [
      // Absensi & payroll milik sendiri sudah lolos lewat uploadedById === user.id;
      // melihat milik orang lain butuh hak kelola (U) di HR / Payroll, bukan sekadar L.
      { match: (s) => s.includes("absen") || s.includes("attendance"), modules: ["hr"], action: "U" },
      { match: (s) => s.includes("payroll") || s.includes("gaji") || s.includes("slip"), modules: ["payroll", "hr"], action: "U" },
      { match: (s) => s.includes("foto-struk") || s.includes("expense") || s.includes("reimburse") || s.includes("nota-biaya") || s.includes("biaya") || s.includes("cash-advance") || s.includes("petty-cash") || s.includes("uang-jalan"), modules: ["expenses", "financeOut", "accounting"] },
      { match: (s) => s.includes("bukti-bayar-supplier"), modules: ["supplierBills", "procurement", "invoices", "accounting"] },
      { match: (s) => s.includes("invoice") || s.includes("tagihan") || s.includes("faktur") || s.includes("payment") || s.includes("bukti-bayar") || s.includes("po-client") || s.includes("clientpo") || s.includes("clientso") || s.includes("nota-so") || s.includes("nota"), modules: ["invoices", "poClient", "quotations", "accounting"] },
      { match: (s) => s.includes("penawaran") || s.includes("quotation") || s.includes("lead"), modules: ["quotations", "leads"] },
      { match: (s) => s.includes("survey"), modules: ["surveys", "leads"] },
      { match: (s) => s.includes("poc"), modules: ["pocReports", "projects", "leads", "surveys"] },
      { match: (s) => s.includes("visit") || s.includes("kunjungan"), modules: ["visitReports", "projects", "leads", "surveys"] },
      { match: (s) => s.includes("opname") || s.includes("stock"), modules: ["opname", "stock"] },
      { match: (s) => s.includes("surat-jalan") || s.includes("delivery"), modules: ["delivery", "shipments"] },
      { match: (s) => s.includes("kerusakan") || s.includes("damage") || s.includes("return") || s.includes("retur"), modules: ["damageReports", "receiving", "delivery", "stock"] },
      { match: (s) => s.includes("request-barang") || s.includes("purchase-request") || s.includes("request"), modules: ["requests", "procurement"] },
      { match: (s) => s.includes("po-supplier") || s.includes("supplier"), modules: ["procurement", "supplierBills"] },
      { match: (s) => s.includes("penerimaan") || s.includes("receiving"), modules: ["receiving", "procurement"] },
      { match: (s) => s.includes("proyek") || s.includes("project") || s.includes("task") || s.includes("tugas") || s.includes("issue") || s.includes("dokumentasi") || s.includes("bast") || s.includes("bahp"), modules: ["projects", "tasks", "maintenance", "maintenanceReports"] },
      { match: (s) => s.includes("contract") || s.includes("kontrak"), modules: ["contracts"] },
      { match: (s) => s.includes("subscription") || s.includes("langganan"), modules: ["subscriptions"] },
      { match: (s) => s.includes("maintenance"), modules: ["maintenance", "maintenanceReports"] },
      { match: (s) => s.includes("asset") || s.includes("aset"), modules: ["fixedAssets"] },
      { match: (s) => s.includes("whatsapp"), modules: ["leads", "projects", "quotations"] },
    ];

    for (const rule of moduleRules) {
      if (rule.match(ref)) {
        const act = rule.action ?? "L";
        if (rule.modules.some((m) => can(role, m, act))) return;
        throw new ForbiddenException("Anda tidak memiliki izin untuk mengakses berkas ini.");
      }
    }

    // Fallback untuk file lama tanpa refType/folder spesifik: cek relasi dokumen sensitif
    const [inv, pay, exp, spo, pr, docPhoto, taskDoc] = await Promise.all([
      this.prisma.main.invoiceOut.findFirst({
        where: { OR: [{ fileId: id }, { paidFileId: id }, { latestFileId: id }] },
        select: { id: true },
      }),
      this.prisma.main.payment.findFirst({ where: { fileId: id }, select: { id: true } }),
      this.prisma.main.expense.findFirst({
        where: { OR: [{ receiptFileId: id }, { paidFileId: id }] },
        select: { id: true },
      }),
      this.prisma.main.supplierPO.findFirst({
        where: { OR: [{ fileId: id }, { doFileId: id }, { soFileId: id }] },
        select: { id: true },
      }),
      this.prisma.main.purchaseRequest.findFirst({
        where: { OR: [{ evidenceFileId: id }, { doFileId: id }, { paymentProofFileId: id }] },
        select: { id: true },
      }),
      this.prisma.main.documentationPhoto.findFirst({ where: { fileId: id }, select: { id: true } }),
      this.prisma.main.task.findFirst({
        where: { OR: [{ bastFileId: id }, { bahpFileId: id }, { doFileId: id }] },
        select: { id: true, assigneeId: true, project: { select: { picId: true } } },
      }),
    ]);

    if (inv || pay) {
      if (can(role, "invoices", "L") || can(role, "accounting", "L")) return;
      throw new ForbiddenException("Anda tidak memiliki izin untuk mengakses berkas keuangan ini.");
    }
    if (exp) {
      if (can(role, "expenses", "L") || can(role, "financeOut", "L") || can(role, "accounting", "L")) return;
      throw new ForbiddenException("Anda tidak memiliki izin untuk mengakses berkas pengeluaran ini.");
    }
    if (spo) {
      if (can(role, "procurement", "L") || can(role, "supplierBills", "L")) return;
      throw new ForbiddenException("Anda tidak memiliki izin untuk mengakses berkas pembelian ini.");
    }
    if (pr) {
      if (can(role, "requests", "L") || can(role, "procurement", "L")) return;
      throw new ForbiddenException("Anda tidak memiliki izin untuk mengakses berkas permintaan ini.");
    }
    if (docPhoto) {
      if (can(role, "projects", "L") || can(role, "tasks", "L") || can(role, "surveys", "L") || can(role, "leads", "L") || can(role, "maintenance", "L")) {
        return;
      }
      throw new ForbiddenException("Anda tidak memiliki izin untuk mengakses foto dokumentasi ini.");
    }
    if (taskDoc) {
      if (
        can(role, "projects", "L") ||
        can(role, "tasks", "L") ||
        taskDoc.assigneeId === user.id ||
        taskDoc.project?.picId === user.id
      ) {
        return;
      }
      throw new ForbiddenException("Anda tidak memiliki izin untuk mengakses bukti tugas ini.");
    }

    throw new ForbiddenException("Anda tidak memiliki izin untuk mengakses berkas ini.");
  }

  async meta(id: number) {
    const row = await this.prisma.main.file.findUnique({
      where: { id },
      select: {
        id: true,
        originalName: true,
        mimeType: true,
        size: true,
        kind: true,
        refType: true,
        refId: true,
        createdAt: true,
      },
    });
    if (!row) throw new NotFoundException("File tidak ditemukan");
    return { ...row, url: `/api/files/${row.id}` };
  }

  async isFileReferenced(id: number): Promise<boolean> {
    if (!id || typeof id !== "number" || isNaN(id)) return false;

    const idStr = String(id);
    const checks = await Promise.all([
      // 1. Dokumentasi Foto
      this.prisma.main.documentationPhoto.findFirst({ where: { fileId: id }, select: { id: true } }),
      // 2. Faktur Penjualan (InvoiceOut)
      this.prisma.main.invoiceOut.findFirst({
        where: { OR: [{ fileId: id }, { paidFileId: id }, { latestFileId: id }] },
        select: { id: true },
      }),
      // 3. Pembayaran Faktur (Payment)
      this.prisma.main.payment.findFirst({ where: { fileId: id }, select: { id: true } }),
      // 4. Pengeluaran / Biaya (Expense)
      this.prisma.main.expense.findFirst({
        where: {
          OR: [
            { receiptFileId: id },
            { paidFileId: id },
            { receiptFileIds: { contains: idStr } },
          ],
        },
        select: { id: true },
      }),
      // 5. Permintaan Barang (PurchaseRequest)
      this.prisma.main.purchaseRequest.findFirst({
        where: { OR: [{ evidenceFileId: id }, { doFileId: id }, { paymentProofFileId: id }] },
        select: { id: true },
      }),
      // 6. PO Pemasok (SupplierPO)
      this.prisma.main.supplierPO.findFirst({
        where: { OR: [{ fileId: id }, { doFileId: id }, { soFileId: id }] },
        select: { id: true },
      }),
      // 7. Surat Jalan (DeliveryNote)
      this.prisma.main.deliveryNote.findFirst({
        where: { OR: [{ scanFileId: id }, { reportFileId: id }] },
        select: { id: true },
      }),
      // 8. Proyek (Project)
      this.prisma.main.project.findFirst({
        where: {
          OR: [
            { prdFileId: id },
            { bahpFileId: id },
            { bastFileId: id },
            { doFileId: id },
            { boqFileId: id },
          ],
        },
        select: { id: true },
      }),
      // 9. Tugas Proyek (Task)
      this.prisma.main.task.findFirst({
        where: { OR: [{ bahpFileId: id }, { bastFileId: id }, { doFileId: id }] },
        select: { id: true },
      }),
      // 10. PO Klien (ClientPO)
      this.prisma.main.clientPO.findFirst({
        where: { OR: [{ fileId: id }, { soFileId: id }, { doFileId: id }, { paymentProofFileId: id }] },
        select: { id: true },
      }),
      // 11. Faktur Masuk (InvoiceIn)
      this.prisma.main.invoiceIn.findFirst({
        where: { OR: [{ fileId: id }, { transferFileId: id }] },
        select: { id: true },
      }),
      // 12. Penawaran & Versi Penawaran (Quotation & QuotationVersion)
      this.prisma.main.quotation.findFirst({
        where: { latestFileId: id },
        select: { id: true },
      }),
      this.prisma.main.quotationVersion.findFirst({
        where: { fileId: id },
        select: { id: true },
      }),
      // 13. Penerimaan Barang (Receiving)
      this.prisma.main.receiving.findFirst({
        where: { OR: [{ receiptFileId: id }, { photoFileId: id }] },
        select: { id: true },
      }),
      // 14. Laporan Kendala & Kerusakan (IssueReport & DamageReport)
      this.prisma.main.issueReport.findFirst({ where: { fileId: id }, select: { id: true } }),
      this.prisma.main.damageReport.findFirst({ where: { fileId: id }, select: { id: true } }),
      // 15. POC & Visit Reports
      this.prisma.main.pocReport.findFirst({
        where: { OR: [{ logoFileId: id }, { documentFileId: id }] },
        select: { id: true },
      }),
      this.prisma.main.visitReport.findFirst({
        where: { OR: [{ logoFileId: id }, { documentFileId: id }] },
        select: { id: true },
      }),
      // 16. Pengaturan Profil Perusahaan (SystemSetting)
      this.prisma.main.systemSetting.findFirst({
        where: {
          key: { in: ["company.profile", "company.logo"] },
          value: { contains: idStr },
        },
        select: { key: true },
      }),
      // 17. Foto Absensi (Attendance)
      (this.prisma.main as any).attendance.findFirst({
        where: { OR: [{ checkInPhotoFileId: id }, { checkOutPhotoFileId: id }] },
        select: { id: true },
      }),
    ]);

    return checks.some((c) => Boolean(c));
  }

  async getOwnerId(id: number): Promise<number | null | undefined> {
    const row = await this.prisma.main.file.findUnique({
      where: { id },
      select: { uploadedById: true },
    });
    if (!row) return undefined;
    return row.uploadedById;
  }

  async safeRemove(id: number) {
    if (!id || typeof id !== "number" || isNaN(id)) return { ok: false, reason: "invalid_id" };
    const row = await this.prisma.main.file.findUnique({ where: { id } });
    if (!row) return { ok: true, reason: "already_deleted" };

    const inUse = await this.isFileReferenced(id);
    if (inUse) {
      return { ok: false, reason: "in_use", message: "File masih digunakan oleh dokumen lain" };
    }

    return this.remove(id);
  }

  async spreadsheetPreview(id: number) {
    const file = await this.read(id);
    const buf = file.buffer;
    const lowerName = (file.name || "").toLowerCase();
    const ct = (file.contentType || "").toLowerCase();

    const isZip = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
    const isOle2 = buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
    const isCsv = lowerName.endsWith(".csv") || ct.includes("csv");

    if (isOle2) {
      throw new BadRequestException(
        "Format Excel lama (.xls) belum mendukung pratinjau langsung. Silakan unduh untuk membuka di Excel.",
      );
    }

    const workbook = new ExcelJS.Workbook();
    try {
      if (isZip || lowerName.endsWith(".xlsx")) {
        await workbook.xlsx.load(buf as unknown as ExcelJS.Buffer);
      } else if (isCsv) {
        await workbook.csv.read(Readable.from([buf]));
      } else {
        throw new BadRequestException("Format berkas tidak dikenali sebagai spreadsheet (.xlsx / .csv).");
      }
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException("Gagal membaca isi berkas spreadsheet. Silakan unduh untuk membukanya.");
    }

    const formatCell = (val: unknown): string => {
      if (val === null || val === undefined) return "";
      if (val instanceof Date) {
        const wib = new Date(val.getTime() + 7 * 60 * 60 * 1000);
        const iso = wib.toISOString();
        return iso.slice(11, 19) === "00:00:00" ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
      }
      if (typeof val === "object") {
        const obj = val as Record<string, unknown>;
        if ("result" in obj && obj.result !== undefined) return formatCell(obj.result);
        if (Array.isArray(obj.richText)) {
          return obj.richText.map((r) => String((r as { text?: unknown })?.text ?? "")).join("");
        }
        if ("text" in obj && obj.text !== undefined) return String(obj.text);
        if ("error" in obj && obj.error !== undefined) return String(obj.error);
        return "";
      }
      return String(val);
    };

    const MAX_SHEETS = 12;
    const MAX_ROWS = 500;
    const MAX_COLS = 50;

    const sheets = workbook.worksheets.slice(0, MAX_SHEETS).map((ws) => {
      const totalRows = ws.rowCount || 0;
      const totalCols = Math.min(ws.columnCount || 0, MAX_COLS);
      const limitRows = Math.min(totalRows, MAX_ROWS);
      const rawRows: string[][] = [];
      let maxNonEmptyCol = 0;

      for (let r = 1; r <= limitRows; r++) {
        const row = ws.getRow(r);
        const cells: string[] = [];
        for (let c = 1; c <= Math.max(totalCols, 1); c++) {
          const text = formatCell(row.getCell(c).value);
          cells.push(text);
          if (text.trim() !== "" && c > maxNonEmptyCol) {
            maxNonEmptyCol = c;
          }
        }
        rawRows.push(cells);
      }

      // Potong baris kosong di bagian akhir & kolom kosong di sisi kanan
      while (rawRows.length > 0 && rawRows[rawRows.length - 1]!.every((v) => v.trim() === "")) {
        rawRows.pop();
      }
      const colCount = Math.max(maxNonEmptyCol, 1);
      const rows = rawRows.map((cells) => cells.slice(0, colCount));

      return {
        name: ws.name || "Sheet1",
        rows,
        totalRows,
        totalCols: colCount,
        truncated: totalRows > MAX_ROWS || (ws.columnCount || 0) > MAX_COLS,
      };
    });

    return {
      fileName: file.name,
      sheets,
    };
  }

  async docxPreview(id: number) {
    const file = await this.read(id);
    const buf = file.buffer;

    const isOle2 = buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
    if (isOle2) {
      throw new BadRequestException(
        "Format Word lama (.doc) belum mendukung pratinjau langsung. Silakan unduh atau simpan ulang sebagai .docx.",
      );
    }

    const isZip = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
    if (!isZip) {
      throw new BadRequestException("Berkas bukan dokumen Word (.docx) yang valid.");
    }

    // Baca entry word/document.xml lewat ZIP Central Directory (mendukung data descriptor dari Word/Google Docs)
    const extractZipEntry = (zip: Buffer, targetName: string): Buffer | null => {
      let eocdOffset = -1;
      const minOffset = Math.max(0, zip.length - 65557);
      for (let i = zip.length - 22; i >= minOffset; i--) {
        if (zip.readUInt32LE(i) === 0x06054b50) {
          eocdOffset = i;
          break;
        }
      }
      if (eocdOffset < 0) return null;

      const cdSize = zip.readUInt32LE(eocdOffset + 12);
      const cdOffset = zip.readUInt32LE(eocdOffset + 16);
      let pos = cdOffset;
      const cdEnd = cdOffset + cdSize;

      while (pos + 46 <= zip.length && pos < cdEnd) {
        if (zip.readUInt32LE(pos) !== 0x02014b50) break;
        const compression = zip.readUInt16LE(pos + 10);
        const compSize = zip.readUInt32LE(pos + 20);
        const nameLen = zip.readUInt16LE(pos + 28);
        const extraLen = zip.readUInt16LE(pos + 30);
        const commentLen = zip.readUInt16LE(pos + 32);
        const localHeaderOffset = zip.readUInt32LE(pos + 42);
        const entryName = zip.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");

        if (entryName === targetName) {
          if (localHeaderOffset + 30 > zip.length || zip.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
            return null;
          }
          const lhNameLen = zip.readUInt16LE(localHeaderOffset + 26);
          const lhExtraLen = zip.readUInt16LE(localHeaderOffset + 28);
          const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
          const compressed = zip.subarray(dataStart, dataStart + compSize);
          if (compression === 0) return compressed;
          if (compression === 8) return inflateRawSync(compressed);
          return null;
        }

        pos += 46 + nameLen + extraLen + commentLen;
      }
      return null;
    };

    let xml = "";
    try {
      const xmlBuf = extractZipEntry(buf, "word/document.xml");
      if (!xmlBuf) {
        throw new BadRequestException("Isi dokumen Word (.docx) tidak ditemukan.");
      }
      xml = xmlBuf.toString("utf8");
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException("Gagal membaca isi dokumen Word (.docx). Silakan unduh untuk membukanya.");
    }

    const decodeXml = (s: string): string =>
      s
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
        .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));

    const extractParagraphText = (pXml: string): string => {
      const normalized = pXml
        .replace(/<w:tab\b[^>]*\/>/g, "    ")
        .replace(/<w:br\b[^>]*\/>/g, "\n")
        .replace(/<w:cr\b[^>]*\/>/g, "\n");
      const parts: string[] = [];
      const textRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
      let m: RegExpExecArray | null;
      while ((m = textRe.exec(normalized)) !== null) {
        parts.push(decodeXml(m[1] ?? ""));
      }
      return parts.join("").trim();
    };

    const bodyMatch = /<w:body\b[^>]*>([\s\S]*?)<\/w:body>/.exec(xml);
    const bodyXml = bodyMatch?.[1] ?? xml;

    type DocxBlock =
      | { type: "heading"; text: string }
      | { type: "paragraph"; text: string }
      | { type: "table"; rows: string[][] };

    const blocks: DocxBlock[] = [];
    const MAX_BLOCKS = 400;
    let truncated = false;

    // Iterasi blok level teratas (<w:tbl> dan <w:p> di luar tabel) secara berurutan
    const tokenRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
    let match: RegExpExecArray | null;
    while ((match = tokenRe.exec(bodyXml)) !== null) {
      if (blocks.length >= MAX_BLOCKS) {
        truncated = true;
        break;
      }
      const chunk = match[0];
      if (chunk.startsWith("<w:tbl")) {
        const rows: string[][] = [];
        const trRe = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
        let trM: RegExpExecArray | null;
        while ((trM = trRe.exec(chunk)) !== null && rows.length < 200) {
          const cells: string[] = [];
          const tcRe = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
          let tcM: RegExpExecArray | null;
          while ((tcM = tcRe.exec(trM[1] ?? "")) !== null && cells.length < 30) {
            const pTexts: string[] = [];
            const pRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
            let pM: RegExpExecArray | null;
            while ((pM = pRe.exec(tcM[1] ?? "")) !== null) {
              const t = extractParagraphText(pM[0]);
              if (t) pTexts.push(t);
            }
            cells.push(pTexts.join("\n"));
          }
          if (cells.length > 0) rows.push(cells);
        }
        if (rows.length > 0) {
          blocks.push({ type: "table", rows });
        }
      } else {
        const text = extractParagraphText(chunk);
        if (text) {
          const isHeading = /<w:pStyle\b[^>]*w:val="(?:Heading|Title|Subtitle)/i.test(chunk);
          blocks.push({ type: isHeading ? "heading" : "paragraph", text });
        }
      }
    }

    return {
      fileName: file.name,
      blocks,
      truncated,
    };
  }

  async remove(id: number) {
    const row = await this.prisma.main.file.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("File tidak ditemukan");
    try {
      const abs = normalize(join(this.root, row.path));
      if (existsSync(abs)) await unlink(abs);
    } catch {}
    await this.prisma.main.file.delete({ where: { id } });
    return { ok: true };
  }
}
