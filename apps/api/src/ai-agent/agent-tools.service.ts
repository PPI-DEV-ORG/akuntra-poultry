import { Injectable, Optional } from "@nestjs/common";
import { ReportsService, type ReportQuery } from "../reports/reports.service.js";
import { DashboardService } from "../dashboard/dashboard.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { can, hasMenu, type Action } from "../rbac/permissions.js";
import { EntitlementsService } from "../entitlements/entitlements.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import type { LlmToolDefinition } from "./llm-provider.service.js";
import {
  AiActionsService,
  type AiPendingActionView,
  type CreatableEntityType,
} from "./ai-actions.service.js";

const MAX_TOOL_ROWS = 50;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface ToolExecutionContext {
  sessionId?: number;
  pageContext?: { pathname?: string; module?: string; entityId?: string };
  attachments?: Array<{ fileId: number; name: string; mimeType?: string }>;
}

export interface ToolExecutionResult {
  label: string;
  allowed: boolean;
  data: unknown;
  pendingAction?: AiPendingActionView;
}

function getWibNow(): Date {
  return new Date(Date.now() + WIB_OFFSET_MS);
}

export function getWibDateString(date = new Date()): string {
  const wib = new Date(date.getTime() + WIB_OFFSET_MS);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, "0");
  const d = String(wib.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function resolvePeriodDates(period?: string): { from?: string; to?: string } {
  if (!period) return {};
  const wib = getWibNow();
  const y = wib.getUTCFullYear();
  const m = wib.getUTCMonth();
  const d = wib.getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  const fmt = (year: number, monthIdx: number, day: number) =>
    `${year}-${pad(monthIdx + 1)}-${pad(day)}`;

  switch (period) {
    case "today": {
      const s = fmt(y, m, d);
      return { from: s, to: s };
    }
    case "this_week": {
      const dow = wib.getUTCDay(); // 0 = Minggu
      const diffToMonday = dow === 0 ? 6 : dow - 1;
      const start = new Date(Date.UTC(y, m, d - diffToMonday));
      return {
        from: fmt(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
        to: fmt(y, m, d),
      };
    }
    case "this_month": {
      return { from: fmt(y, m, 1), to: fmt(y, m, d) };
    }
    case "last_month": {
      const start = new Date(Date.UTC(y, m - 1, 1));
      const end = new Date(Date.UTC(y, m, 0));
      return {
        from: fmt(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
        to: fmt(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()),
      };
    }
    case "last_3_months": {
      const start = new Date(Date.UTC(y, m - 2, 1));
      return {
        from: fmt(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
        to: fmt(y, m, d),
      };
    }
    case "last_6_months": {
      const start = new Date(Date.UTC(y, m - 5, 1));
      return {
        from: fmt(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
        to: fmt(y, m, d),
      };
    }
    case "this_year": {
      return { from: fmt(y, 0, 1), to: fmt(y, m, d) };
    }
    case "last_year": {
      return { from: fmt(y - 1, 0, 1), to: fmt(y - 1, 11, 31) };
    }
    default: {
      // Dukung format fleksibel: YYYY-MM (bulan tertentu), YYYY-Q1..Q4 (kuartal), atau YYYY (tahun)
      const trimmed = period.trim().toUpperCase();
      const ym = trimmed.match(/^(\d{4})-(\d{2})$/);
      if (ym) {
        const yr = Number(ym[1]);
        const mo = Number(ym[2]) - 1;
        if (mo >= 0 && mo <= 11) {
          const end = new Date(Date.UTC(yr, mo + 1, 0));
          return {
            from: fmt(yr, mo, 1),
            to: fmt(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()),
          };
        }
      }
      const yq = trimmed.match(/^(\d{4})-Q([1-4])$/);
      if (yq) {
        const yr = Number(yq[1]);
        const q = Number(yq[2]);
        const startMo = (q - 1) * 3;
        const end = new Date(Date.UTC(yr, startMo + 3, 0));
        return {
          from: fmt(yr, startMo, 1),
          to: fmt(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()),
        };
      }
      const yrOnly = trimmed.match(/^(\d{4})$/);
      if (yrOnly) {
        const yr = Number(yrOnly[1]);
        return { from: fmt(yr, 0, 1), to: fmt(yr, 11, 31) };
      }
      return {};
    }
  }
}

function resolvePreviousPeriodDates(
  period?: string,
  from?: string,
  to?: string,
): { from?: string; to?: string; label: string } {
  const wib = getWibNow();
  const y = wib.getUTCFullYear();
  const m = wib.getUTCMonth();
  const d = wib.getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  const fmt = (year: number, monthIdx: number, day: number) =>
    `${year}-${pad(monthIdx + 1)}-${pad(day)}`;

  if (period === "this_month" || (!period && !from && !to)) {
    const start = new Date(Date.UTC(y, m - 1, 1));
    const end = new Date(Date.UTC(y, m, 0));
    return {
      from: fmt(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
      to: fmt(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()),
      label: "Bulan Lalu",
    };
  }
  if (period === "last_month") {
    const start = new Date(Date.UTC(y, m - 2, 1));
    const end = new Date(Date.UTC(y, m - 1, 0));
    return {
      from: fmt(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
      to: fmt(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()),
      label: "2 Bulan Lalu",
    };
  }
  if (period === "this_week") {
    const dow = wib.getUTCDay();
    const diffToMonday = dow === 0 ? 6 : dow - 1;
    const prevMon = new Date(Date.UTC(y, m, d - diffToMonday - 7));
    const prevSun = new Date(Date.UTC(y, m, d - diffToMonday - 1));
    return {
      from: fmt(prevMon.getUTCFullYear(), prevMon.getUTCMonth(), prevMon.getUTCDate()),
      to: fmt(prevSun.getUTCFullYear(), prevSun.getUTCMonth(), prevSun.getUTCDate()),
      label: "Minggu Lalu",
    };
  }
  if (period === "this_year") {
    return {
      from: fmt(y - 1, 0, 1),
      to: fmt(y - 1, 11, 31),
      label: `Tahun ${y - 1}`,
    };
  }
  if (from && to) {
    const s = new Date(`${from}T00:00:00Z`);
    const e = new Date(`${to}T00:00:00Z`);
    const spanMs = Math.max(86400000, e.getTime() - s.getTime() + 86400000);
    const prevEnd = new Date(s.getTime() - 86400000);
    const prevStart = new Date(s.getTime() - spanMs);
    return {
      from: prevStart.toISOString().slice(0, 10),
      to: prevEnd.toISOString().slice(0, 10),
      label: "Periode Sebelumnya",
    };
  }
  const start = new Date(Date.UTC(y, m - 1, 1));
  const end = new Date(Date.UTC(y, m, 0));
  return {
    from: fmt(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()),
    to: fmt(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()),
    label: "Bulan Lalu",
  };
}

const LEAD_STAGE_MAP: Record<string, string> = {
  PROSPECTING: "PROSPECTING",
  QUALIFICATION: "QUALIFICATION",
  QUALIFIED: "QUALIFICATION",
  PROPOSAL: "PROPOSAL",
  NEGOTIATION: "NEGOTIATION",
  NEGOSIASI: "NEGOTIATION",
  WON: "WON",
  MENANG: "WON",
  LOST: "LOST",
  KALAH: "LOST",
};

const PROJECT_STATUS_MAP: Record<string, string> = {
  DIRENCANAKAN: "DIRENCANAKAN",
  PLANNED: "DIRENCANAKAN",
  BERJALAN: "BERJALAN",
  RUNNING: "BERJALAN",
  ACTIVE: "BERJALAN",
  ONGOING: "BERJALAN",
  DITUNDA: "DITUNDA",
  PAUSED: "DITUNDA",
  ON_HOLD: "DITUNDA",
  TERLAMBAT: "TERLAMBAT",
  DELAYED: "TERLAMBAT",
  LATE: "TERLAMBAT",
  OVERDUE: "TERLAMBAT",
  SELESAI: "SELESAI",
  COMPLETED: "SELESAI",
  DONE: "SELESAI",
};

const APPROVAL_STATUS_MAP: Record<string, string> = {
  MENUNGGU: "MENUNGGU",
  PENDING: "MENUNGGU",
  WAITING: "MENUNGGU",
  DISETUJUI: "DISETUJUI",
  APPROVED: "DISETUJUI",
  DITOLAK: "DITOLAK",
  REJECTED: "DITOLAK",
};

const DELIVERY_STATUS_MAP: Record<string, string> = {
  PENDING: "PENDING",
  MENUNGGU: "PENDING",
  DIKIRIM: "DIKIRIM",
  SHIPPED: "DIKIRIM",
  SENT: "DIKIRIM",
  DITERIMA: "DITERIMA",
  DELIVERED: "DITERIMA",
  RECEIVED: "DITERIMA",
  DIBATALKAN: "DIBATALKAN",
  CANCELLED: "DIBATALKAN",
};

const EXPENSE_STATUS_MAP: Record<string, string> = {
  DILAPORKAN: "DILAPORKAN",
  PENDING: "DILAPORKAN",
  MENUNGGU: "DILAPORKAN",
  DISETUJUI: "DISETUJUI",
  APPROVED: "DISETUJUI",
  DITOLAK: "DITOLAK",
  REJECTED: "DITOLAK",
  DIBAYAR: "DIBAYAR",
  PAID: "DIBAYAR",
};

function normalizeEnum(raw: string | undefined, map: Record<string, string>): string | undefined {
  if (!raw) return undefined;
  const key = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  return map[key];
}

function formatTableForLlm(
  report: { title: string; columns: string[]; note?: string; rows: unknown[][] },
  limit = MAX_TOOL_ROWS,
  preserveLastRow = false,
) {
  const totalRows = report.rows.length;
  let pickedRows = report.rows;
  if (totalRows > limit) {
    if (preserveLastRow && limit > 1) {
      pickedRows = [...report.rows.slice(0, limit - 1), report.rows[totalRows - 1]!];
    } else {
      pickedRows = report.rows.slice(0, limit);
    }
  }
  const sliced = pickedRows.map((row) => {
    const obj: Record<string, unknown> = {};
    report.columns.forEach((col, i) => {
      obj[col] = row[i] ?? null;
    });
    return obj;
  });

  // Pre-agregasi jumlah per Status / Stage agar LLM tidak perlu menghitung manual
  const statusColIdx = report.columns.findIndex((c) =>
    ["status", "stage", "status kesehatan"].includes(c.toLowerCase()),
  );
  const countByStatus: Record<string, number> = {};
  if (statusColIdx >= 0) {
    for (const r of report.rows) {
      const k = String(r[statusColIdx] ?? "").trim();
      if (k) countByStatus[k] = (countByStatus[k] ?? 0) + 1;
    }
  }

  return {
    title: report.title,
    note: report.note ?? null,
    totalRows,
    shownRows: sliced.length,
    truncated: totalRows > limit,
    ...(Object.keys(countByStatus).length > 0 ? { countByStatus } : {}),
    items: sliced,
  };
}

@Injectable()
export class AgentToolsService {
  constructor(
    private readonly reports: ReportsService,
    private readonly dashboard: DashboardService,
    private readonly prisma: PrismaService,
    @Optional() private readonly actions?: AiActionsService,
    @Optional() private readonly entitlements?: EntitlementsService,
  ) {}

  private isModLicensed(mod: string): boolean {
    return !this.entitlements || this.entitlements.isModuleEnabled(mod);
  }

  private hasMenuLicensed(role: string, mod: string): boolean {
    return this.isModLicensed(mod) && hasMenu(role, mod);
  }

  private canLicensed(role: string, mod: string, action: Action): boolean {
    return this.isModLicensed(mod) && can(role, mod, action);
  }

  getAllowedTools(
    user: RequestUser,
    pageContext?: { pathname?: string; module?: string; entityId?: string },
  ): LlmToolDefinition[] {
    const tools: LlmToolDefinition[] = [];
    const role = user.role;

    if (pageContext?.module && pageContext?.entityId && this.isModLicensed(pageContext.module)) {
      tools.push({
        type: "function",
        function: {
          name: "get_current_document_detail",
          description: `Membaca detail lengkap dokumen/data yang sedang dibuka pengguna saat ini (${pageContext.module} #${pageContext.entityId}). Gunakan tool ini setiap kali pengguna bertanya tentang "dokumen ini", "proyek ini", "lead ini", "faktur ini", atau detail data yang sedang dibuka.`,
          parameters: { type: "object", properties: {}, additionalProperties: false },
        },
      });
    }

    const creatable = this.actions?.getAllowedCreatableEntities(user) ?? [];
    if (creatable.length > 0) {
      tools.push({
        type: "function",
        function: {
          name: "propose_create_record",
          description:
            "Menyiapkan DRAFT pembuatan data baru yang wajib dikonfirmasi pengguna lewat tombol Konfirmasi di UI (belum langsung tersimpan ke database). Jika pengguna melampirkan file, sertakan fileId lampiran pada field data (fileId untuk quotation/invoice/lead, receiptFileId untuk expense).",
          parameters: {
            type: "object",
            properties: {
              entityType: {
                type: "string",
                enum: creatable,
                description: "Jenis data ERP yang akan dibuat draft-nya",
              },
              data: {
                type: "object",
                description:
                  "Field data sesuai entitas — boleh isi nama relasi (projectName, customerName, leadName, supplierName, categoryName, assigneeName, attendeeNames) jika ID belum diketahui; sistem akan mencocokkannya otomatis ke database. Contoh: lead (name, customerName, contactName, need, estimatedValue), followup (leadName/leadId, date, nextDate, method, notes), quotation (leadName, customerName, total, note, fileId), invoice (customerName, projectName, total, date, dueDate, description, fileId), calendar_event (title, startDate, endDate, location, description, reminderMinutes (angka menit sebelum mulai, mis. 60 untuk 1 jam), priority, projectName, customerName, leadName, supplierName, assigneeName, attendeeNames), task (projectName/projectId, name, dueDate, description, assigneeName), customer (name, pic, phone, email, address), expense (description, amount, date, fundingSource ('PERUSAHAAN' | 'TALANGAN_PRIBADI' untuk dana pribadi/reimburse | 'PETTY_CASH'), projectName, categoryName, receiptFileId), purchase_request (costType, procurementSource, projectName, note).",
              },
            },
            required: ["entityType", "data"],
            additionalProperties: false,
          },
        },
      });
    }

    tools.push({
      type: "function",
      function: {
        name: "get_dashboard_summary",
        description:
          "Mengambil ringkasan KPI dashboard sesuai peran pengguna saat ini (prospek, proyek, persetujuan, stok, atau tugas aktif).",
        parameters: { type: "object", properties: {} },
      },
    });

    if (this.hasMenuLicensed(role, "leads")) {
      tools.push(
        {
          type: "function",
          function: {
            name: "get_leads_overview",
            description:
              "Membaca daftar dan ringkasan Leads / Prospek CRM berdasarkan stage, kata kunci, atau periode tanggal.",
            parameters: {
              type: "object",
              properties: {
                stage: {
                  type: "string",
                  enum: ["PROSPECTING", "QUALIFICATION", "PROPOSAL", "NEGOTIATION", "WON", "LOST"],
                  description:
                    "Filter stage opsional: PROSPECTING, QUALIFICATION, PROPOSAL, NEGOTIATION, WON, LOST",
                },
                q: { type: "string", description: "Kata kunci nama lead/prospek (opsional)" },
                period: {
                  type: "string",
                  enum: ["today", "this_week", "this_month", "last_month", "this_year"],
                  description: "Shortcut periode WIB (opsional)",
                },
                from: { type: "string", description: "Tanggal awal YYYY-MM-DD (opsional)" },
                to: { type: "string", description: "Tanggal akhir YYYY-MM-DD (opsional)" },
              },
            },
          },
        },
        {
          type: "function",
          function: {
            name: "get_followups_overview",
            description:
              "Membaca daftar aktivitas follow-up leads, termasuk yang jatuh tempo hari ini atau terlambat (overdue).",
            parameters: {
              type: "object",
              properties: {
                due: {
                  type: "string",
                  enum: ["overdue", "today", "all"],
                  description: "Filter jatuh tempo follow-up",
                },
                q: { type: "string", description: "Kata kunci pencarian (opsional)" },
              },
            },
          },
        },
      );
    }

    if (this.canLicensed(role, "accounting", "L") || this.canLicensed(role, "expenses", "V")) {
      const allowedTypes: string[] = [];
      if (this.canLicensed(role, "accounting", "L")) {
        allowedTypes.push(
          "income-statement",
          "balance-sheet",
          "cash-flow",
          "project-profit-loss",
          "invoices",
          "general-journal",
        );
      }
      if (this.canLicensed(role, "expenses", "V")) {
        allowedTypes.push("expenses");
      }
      tools.push({
        type: "function",
        function: {
          name: "get_financial_report",
          description:
            "Membaca laporan keuangan akurat dari Buku Besar & Akuntansi: income-statement (Laba Rugi / P&L perusahaan lengkap: Pendapatan DPP, HPP, Laba Kotor, OPEX, Laba Bersih), balance-sheet (Neraca lengkap: Aktiva, Kewajiban, Ekuitas, PPN), cash-flow (Arus Kas masuk/keluar/bersih), project-profit-loss (P&L khusus per proyek), invoices (Faktur & Piutang), general-journal (Jurnal Umum), atau expenses (Pengeluaran).",
          parameters: {
            type: "object",
            properties: {
              reportType: {
                type: "string",
                enum: allowedTypes,
                description:
                  "Gunakan income-statement untuk Laba Rugi/P&L perusahaan, balance-sheet untuk Neraca, cash-flow untuk Arus Kas, project-profit-loss untuk P&L per proyek.",
              },
              period: {
                type: "string",
                description:
                  "Periode fleksibel WIB: today, this_week, this_month, last_month, last_3_months, last_6_months, this_year, last_year, YYYY-MM (mis. 2026-10), YYYY-Q1..Q4, atau YYYY (opsional)",
              },
              from: { type: "string", description: "Tanggal awal YYYY-MM-DD (opsional)" },
              to: { type: "string", description: "Tanggal akhir YYYY-MM-DD (opsional)" },
              status: { type: "string", description: "Filter status opsional" },
              compareWithPrevious: {
                type: "boolean",
                description:
                  "Set true jika pengguna meminta perbandingan dengan periode sebelumnya (mis. bulan ini vs bulan lalu).",
              },
            },
            required: ["reportType"],
          },
        },
      });
    }

    if (this.hasMenuLicensed(role, "projects")) {
      tools.push({
        type: "function",
        function: {
          name: "get_projects_overview",
          description:
            "Membaca daftar proyek beserta progres, status (BERJALAN, SELESAI, TERLAMBAT, DITUNDA), PIC, dan status pembayaran.",
          parameters: {
            type: "object",
            properties: {
              status: {
                type: "string",
                description: "Filter status proyek opsional: BERJALAN, SELESAI, TERLAMBAT, DITUNDA",
              },
              q: { type: "string", description: "Kata kunci nama proyek (opsional)" },
              period: {
                type: "string",
                enum: ["today", "this_week", "this_month", "last_month", "this_year"],
              },
            },
          },
        },
      });
    }

    if (this.hasMenuLicensed(role, "stock")) {
      tools.push({
        type: "function",
        function: {
          name: "get_stock_overview",
          description:
            "Membaca ketersediaan stok barang per SKU & gudang, termasuk filter khusus barang yang stoknya di bawah minimum (lowStockOnly=true).",
          parameters: {
            type: "object",
            properties: {
              q: { type: "string", description: "Kata kunci nama barang atau SKU (opsional)" },
              lowStockOnly: {
                type: "boolean",
                description: "Jika true, hanya tampilkan barang yang stoknya <= stok minimum",
              },
            },
          },
        },
      });
    }

    if (this.canLicensed(role, "approvals", "V")) {
      tools.push({
        type: "function",
        function: {
          name: "get_pending_approvals",
          description: "Membaca daftar dokumen yang menunggu persetujuan (approval).",
          parameters: {
            type: "object",
            properties: {
              status: {
                type: "string",
                enum: ["MENUNGGU", "DISETUJUI", "DITOLAK"],
                description: "Filter status persetujuan (default: MENUNGGU)",
              },
            },
          },
        },
      });
    }

    if (this.canLicensed(role, "delivery-notes", "C")) {
      tools.push({
        type: "function",
        function: {
          name: "get_delivery_notes_overview",
          description: "Membaca daftar surat jalan / pengiriman barang.",
          parameters: {
            type: "object",
            properties: {
              status: { type: "string", description: "Filter status surat jalan (opsional)" },
              period: {
                type: "string",
                enum: ["today", "this_week", "this_month", "last_month", "this_year"],
              },
            },
          },
        },
      });
    }

    if (this.hasMenuLicensed(role, "contracts")) {
      tools.push({
        type: "function",
        function: {
          name: "get_contracts_overview",
          description:
            "Membaca daftar kontrak aktif, mendekati masa berakhir (expiringSoon=true), atau berdasarkan status.",
          parameters: {
            type: "object",
            properties: {
              expiringSoon: {
                type: "boolean",
                description: "Jika true, tampilkan kontrak yang berakhir dalam 60 hari ke depan",
              },
              q: { type: "string", description: "Kata kunci judul/nomor kontrak (opsional)" },
            },
          },
        },
      });
    }

    if (this.isModLicensed("attendance")) {
      tools.push({
        type: "function",
        function: {
          name: "get_attendance_summary",
          description:
            "Membaca rekap absensi/kehadiran hari ini atau periode tertentu (rekap seluruh tim bagi HR/pimpinan, atau absensi pribadi bagi karyawan).",
          parameters: {
            type: "object",
            properties: {
              period: {
                type: "string",
                enum: ["today", "this_week", "this_month"],
                description: "Periode absensi WIB (default: today)",
              },
            },
          },
        },
      });
    }

    if (this.hasMenuLicensed(role, "supplier-pos")) {
      tools.push({
        type: "function",
        function: {
          name: "get_procurement_overview",
          description:
            "Membaca daftar PO Supplier (pembelian barang ke pemasok), status persetujuan, dan status pengirimannya.",
          parameters: {
            type: "object",
            properties: {
              q: { type: "string", description: "Kata kunci nomor PO atau nama pemasok (opsional)" },
              period: {
                type: "string",
                enum: ["today", "this_week", "this_month", "last_month", "this_year"],
              },
            },
          },
        },
      });
    }

    if (this.hasMenuLicensed(role, "subscriptions")) {
      tools.push({
        type: "function",
        function: {
          name: "get_subscriptions_overview",
          description:
            "Membaca daftar langganan/layanan berkala perusahaan, status pembayaran, dan yang akan segera habis (expiringSoon=true).",
          parameters: {
            type: "object",
            properties: {
              expiringSoon: {
                type: "boolean",
                description: "Jika true, tampilkan langganan yang jatuh tempo/berakhir dalam 60 hari",
              },
              q: { type: "string", description: "Kata kunci nama layanan/provider (opsional)" },
            },
          },
        },
      });
    }

    if (this.hasMenuLicensed(role, "fixed-assets")) {
      tools.push({
        type: "function",
        function: {
          name: "get_fixed_assets_overview",
          description:
            "Membaca daftar aset tetap perusahaan, kondisi, status penugasan, dan departemennya.",
          parameters: {
            type: "object",
            properties: {
              q: { type: "string", description: "Kata kunci nama/kode aset (opsional)" },
              condition: {
                type: "string",
                description: "Filter kondisi aset opsional (mis. GOOD, DAMAGED)",
              },
            },
          },
        },
      });
    }

    if (this.canLicensed(role, "poultryBatches", "L")) {
      tools.push({
        type: "function",
        function: {
          name: "get_poultry_summary",
          description:
            "Ringkasan lengkap seluruh modul peternakan ayam layer (Layer Poultry): daftar batch aktif & selesai, strain, umur minggu, populasi hidup, mortalitas kumulatif, HDP%, FCR, gr/butir, HPP/Kg (bila berhak), stok telur Grade A/B, sisa hari stok pakan, antrean laporan kandang belum ditimbang, ringkasan PO & Surat Jalan B2B, serta Laba Rugi 1 Siklus.",
          parameters: {
            type: "object",
            properties: {
              batchCode: {
                type: "string",
                description: "Filter opsional kode batch tertentu (mis. BATCH-2025-A1)",
              },
            },
          },
        },
      });
    }

    return tools;
  }

  getSuggestedPrompts(user: RequestUser): string[] {
    const prompts: string[] = [];
    const role = user.role;

    if (this.canLicensed(role, "poultryBatches", "L")) {
      prompts.push("Bagaimana performa batch layer aktif (HDP%, FCR, HPP/Kg, dan sisa hari stok pakan)?");
    }

    if (this.hasMenuLicensed(role, "leads")) {
      prompts.push("Berapa jumlah leads yang masih dalam status Qualified?");
    }
    if (this.canLicensed(role, "accounting", "L")) {
      prompts.push("Bagaimana kondisi keuangan (Laba Rugi, Neraca & Arus Kas) bulan ini?");
    }
    if (this.hasMenuLicensed(role, "projects")) {
      prompts.push("Tampilkan proyek yang sedang berjalan beserta progresnya.");
    }
    if (this.hasMenuLicensed(role, "stock")) {
      prompts.push("Barang apa saja yang stoknya sudah di bawah minimum?");
    }
    if (this.canLicensed(role, "approvals", "V")) {
      prompts.push("Ada berapa dokumen yang sedang menunggu persetujuan?");
    }
    if (prompts.length < 4) {
      prompts.push("Bagaimana ringkasan aktivitas dan status kerja saya hari ini?");
    }
    return prompts.slice(0, 5);
  }

  async executeTool(
    name: string,
    args: Record<string, unknown>,
    user: RequestUser,
    ctx?: ToolExecutionContext,
  ): Promise<ToolExecutionResult> {
    const role = user.role;
    const str = (key: string): string | undefined => {
      const v = args[key];
      return typeof v === "string" && v.trim() ? v.trim() : undefined;
    };
    const bool = (key: string): boolean => args[key] === true || args[key] === "true";

    const periodDates = resolvePeriodDates(str("period"));
    const baseQuery: ReportQuery = {
      q: str("q"),
      status: str("status"),
      stage: str("stage"),
      from: str("from") ?? periodDates.from,
      to: str("to") ?? periodDates.to,
    };

    switch (name) {
      case "get_current_document_detail": {
        return this.executeCurrentDocumentDetail(user, ctx?.pageContext);
      }

      case "propose_create_record": {
        if (!this.actions || !ctx?.sessionId) {
          return {
            label: "Draft Pembuatan Data",
            allowed: false,
            data: { error: "Fitur draft pembuatan data sedang tidak tersedia." },
          };
        }
        const entityType = str("entityType") as CreatableEntityType | undefined;
        const payloadObj =
          args.data && typeof args.data === "object" && !Array.isArray(args.data)
            ? (args.data as Record<string, unknown>)
            : {};
        if (!entityType) {
          return {
            label: "Draft Pembuatan Data",
            allowed: false,
            data: { error: "Parameter entityType wajib diisi." },
          };
        }
        try {
          const pendingAction = await this.actions.proposeCreate(
            user,
            ctx.sessionId,
            entityType,
            payloadObj,
            ctx.attachments ?? [],
          );
          return {
            label: `Draft ${pendingAction.entityLabel}`,
            allowed: true,
            pendingAction,
            data: {
              status: "DRAFT_READY_FOR_CONFIRMATION",
              actionId: pendingAction.id,
              title: pendingAction.title,
              summary: pendingAction.summary,
              instruction:
                "Draft sudah ditampilkan sebagai kartu konfirmasi kepada pengguna. Minta pengguna memeriksa detailnya lalu menekan tombol Konfirmasi & Simpan.",
            },
          };
        } catch (err) {
          return {
            label: "Draft Pembuatan Data",
            allowed: false,
            data: { error: (err as Error)?.message || "Gagal menyiapkan draft." },
          };
        }
      }
      case "get_dashboard_summary": {
        const data = await this.dashboard.summary(user);
        return { label: "Ringkasan Dashboard", allowed: true, data };
      }

      case "get_leads_overview": {
        if (!this.hasMenuLicensed(role, "leads")) {
          return {
            label: "Laporan Prospek",
            allowed: false,
            data: { error: "Akses ditolak: peran Anda tidak memiliki akses ke modul Prospek/Leads." },
          };
        }
        const report = await this.reports.build("leads", {
          ...baseQuery,
          stage: normalizeEnum(baseQuery.stage, LEAD_STAGE_MAP),
        });
        return { label: "Laporan Prospek (Leads)", allowed: true, data: formatTableForLlm(report) };
      }

      case "get_followups_overview": {
        if (!this.hasMenuLicensed(role, "leads")) {
          return {
            label: "Aktivitas Follow-Up",
            allowed: false,
            data: { error: "Akses ditolak: peran Anda tidak memiliki akses ke modul Follow-Up." },
          };
        }
        const report = await this.reports.build("followups", {
          ...baseQuery,
          due: str("due") ?? "all",
        });
        return { label: "Aktivitas Follow-Up", allowed: true, data: formatTableForLlm(report) };
      }

      case "get_financial_report": {
        const rawType = str("reportType") ?? "income-statement";
        const isExpense = rawType === "expenses";
        const allowed = isExpense ? this.canLicensed(role, "expenses", "V") : this.canLicensed(role, "accounting", "L");
        if (!allowed) {
          return {
            label: "Laporan Keuangan",
            allowed: false,
            data: {
              error: "Akses ditolak: laporan keuangan hanya dapat diakses oleh Finance & pimpinan.",
            },
          };
        }

        // Petakan profit-loss / income-statement ke Laporan Laba Rugi Standar Akuntansi (Buku Besar)
        // agar angka P&L perusahaan selalu akurat, sementara project-profit-loss khusus P&L per proyek.
        const reportTypeMap: Record<string, string> = {
          "income-statement": "income-statement",
          "profit-loss": "income-statement",
          "project-profit-loss": "profit-loss",
          "balance-sheet": "balance-sheet",
          "cash-flow": "cash-flow",
          invoices: "invoices",
          "general-journal": "general-journal",
          expenses: "expenses",
        };
        const targetType = reportTypeMap[rawType];
        if (!targetType) {
          return {
            label: "Laporan Keuangan",
            allowed: false,
            data: { error: `Jenis laporan "${rawType}" tidak didukung.` },
          };
        }
        const report = await this.reports.build(targetType, {
          ...baseQuery,
          status:
            targetType === "expenses"
              ? normalizeEnum(baseQuery.status, EXPENSE_STATUS_MAP)
              : undefined,
        });
        const labelMap: Record<string, string> = {
          "income-statement": "Laporan Laba Rugi (Akuntansi)",
          "profit-loss": "Laporan Laba Rugi per Proyek",
          "balance-sheet": "Laporan Neraca (Balance Sheet)",
          "cash-flow": "Laporan Arus Kas (Cash Flow)",
          invoices: "Laporan Faktur & Piutang",
          "general-journal": "Jurnal Umum",
          expenses: "Laporan Pengeluaran",
        };
        const isFullStatement = targetType === "income-statement" || targetType === "balance-sheet";
        const isCashFlow = targetType === "cash-flow";
        const formattedCurrent = formatTableForLlm(
          report,
          isFullStatement ? 250 : MAX_TOOL_ROWS,
          isCashFlow,
        );

        if (bool("compareWithPrevious")) {
          const prevRange = resolvePreviousPeriodDates(str("period"), baseQuery.from, baseQuery.to);
          const prevReport = await this.reports.build(targetType, {
            ...baseQuery,
            from: prevRange.from,
            to: prevRange.to,
            status:
              targetType === "expenses"
                ? normalizeEnum(baseQuery.status, EXPENSE_STATUS_MAP)
                : undefined,
          });
          return {
            label: `${labelMap[targetType] ?? "Laporan Keuangan"} (Perbandingan)`,
            allowed: true,
            data: {
              currentPeriod: {
                from: baseQuery.from ?? null,
                to: baseQuery.to ?? null,
                ...formattedCurrent,
              },
              previousPeriod: {
                label: prevRange.label,
                from: prevRange.from ?? null,
                to: prevRange.to ?? null,
                ...formatTableForLlm(
                  prevReport,
                  isFullStatement ? 250 : MAX_TOOL_ROWS,
                  isCashFlow,
                ),
              },
            },
          };
        }

        return {
          label: labelMap[targetType] ?? "Laporan Keuangan",
          allowed: true,
          data: {
            period: { from: baseQuery.from ?? null, to: baseQuery.to ?? null },
            ...formattedCurrent,
          },
        };
      }

      case "get_projects_overview": {
        if (!this.hasMenuLicensed(role, "projects")) {
          return {
            label: "Laporan Proyek",
            allowed: false,
            data: { error: "Akses ditolak: peran Anda tidak memiliki akses ke modul Proyek." },
          };
        }
        let report = await this.reports.build("projects", {
          ...baseQuery,
          status: normalizeEnum(baseQuery.status, PROJECT_STATUS_MAP),
        });
        // Redaksi kolom Nilai untuk peran tanpa hak lihat harga proyek (sama dengan ReportsController)
        if (!this.canLicensed(role, "projects", "P")) {
          const idx = report.columns.indexOf("Nilai");
          if (idx >= 0) {
            report = {
              ...report,
              columns: report.columns.filter((_, i) => i !== idx),
              rows: report.rows.map((r) => r.filter((_, i) => i !== idx)),
            };
          }
        }
        return { label: "Laporan Proyek", allowed: true, data: formatTableForLlm(report) };
      }

      case "get_stock_overview": {
        if (!this.hasMenuLicensed(role, "stock")) {
          return {
            label: "Laporan Stok",
            allowed: false,
            data: { error: "Akses ditolak: peran Anda tidak memiliki akses ke modul Stok." },
          };
        }
        const report = await this.reports.build("stock", baseQuery);
        const lowOnly = bool("lowStockOnly");
        let filteredReport = report;
        if (lowOnly) {
          const lowIdx = report.columns.indexOf("Stok Menipis");
          if (lowIdx >= 0) {
            filteredReport = {
              ...report,
              title: "Barang dengan Stok di Bawah Minimum",
              rows: report.rows.filter((r) => {
                const val = String(r[lowIdx] ?? "").toLowerCase();
                return val === "ya" || val === "true" || val === "menipis";
              }),
            };
          }
        }
        return {
          label: lowOnly ? "Stok Di Bawah Minimum" : "Laporan Stok",
          allowed: true,
          data: formatTableForLlm(filteredReport),
        };
      }

      case "get_pending_approvals": {
        if (!this.canLicensed(role, "approvals", "V")) {
          return {
            label: "Antrean Persetujuan",
            allowed: false,
            data: { error: "Akses ditolak: peran Anda tidak memiliki akses persetujuan." },
          };
        }
        const report = await this.reports.build("approvals", {
          ...baseQuery,
          status: normalizeEnum(baseQuery.status, APPROVAL_STATUS_MAP),
        });
        return { label: "Antrean Persetujuan", allowed: true, data: formatTableForLlm(report) };
      }

      case "get_delivery_notes_overview": {
        if (!this.canLicensed(role, "delivery-notes", "C")) {
          return {
            label: "Laporan Surat Jalan",
            allowed: false,
            data: { error: "Akses ditolak: peran Anda tidak memiliki akses ke Surat Jalan." },
          };
        }
        const report = await this.reports.build("delivery-notes", {
          ...baseQuery,
          status: normalizeEnum(baseQuery.status, DELIVERY_STATUS_MAP),
        });
        return { label: "Laporan Surat Jalan", allowed: true, data: formatTableForLlm(report) };
      }

      case "get_contracts_overview": {
        if (!this.hasMenuLicensed(role, "contracts")) {
          return {
            label: "Manajemen Kontrak",
            allowed: false,
            data: { error: "Akses ditolak: peran Anda tidak memiliki akses ke modul Kontrak." },
          };
        }
        const now = new Date();
        const in60Days = new Date(now.getTime() + 60 * 86400000);
        const expiringSoon = bool("expiringSoon");
        const qText = str("q");
        const rows = await this.prisma.main.ctrContract.findMany({
          where: {
            ...(expiringSoon ? { expirationDate: { gte: now, lte: in60Days } } : {}),
            ...(qText
              ? {
                  OR: [
                    { title: { contains: qText } },
                    { contractNumber: { contains: qText } },
                    { counterpartyName: { contains: qText } },
                  ],
                }
              : {}),
          },
          select: {
            contractNumber: true,
            title: true,
            counterpartyName: true,
            status: true,
            effectiveDate: true,
            expirationDate: true,
            ...(this.canLicensed(role, "contracts", "P") ? { contractValue: true } : {}),
          },
          orderBy: { expirationDate: "asc" },
          take: MAX_TOOL_ROWS,
        });
        return {
          label: "Manajemen Kontrak",
          allowed: true,
          data: {
            totalRows: rows.length,
            items: rows.map((r) => ({
              nomor: r.contractNumber,
              judul: r.title,
              pihak: r.counterpartyName,
              status: r.status,
              mulai: r.effectiveDate ? getWibDateString(new Date(r.effectiveDate)) : null,
              berakhir: r.expirationDate ? getWibDateString(new Date(r.expirationDate)) : null,
              ...("contractValue" in r && r.contractValue != null
                ? { nilai: Number(r.contractValue) }
                : {}),
            })),
          },
        };
      }

      case "get_attendance_summary": {
        if (!this.isModLicensed("attendance")) {
          return {
            label: "Rekap Absensi",
            allowed: false,
            data: { error: "Modul HR & Payroll tidak aktif pada paket langganan Anda." },
          };
        }
        const periodKey = str("period") ?? "today";
        const range = resolvePeriodDates(periodKey);
        const canViewAll = this.canLicensed(role, "attendance", "V");
        const fromDate = range.from ? new Date(`${range.from}T00:00:00.000Z`) : undefined;
        const toDate = range.to ? new Date(`${range.to}T23:59:59.999Z`) : undefined;

        const rows = await this.prisma.main.attendance.findMany({
          where: {
            ...(canViewAll ? {} : { userId: user.id }),
            ...(fromDate || toDate
              ? {
                  date: {
                    ...(fromDate ? { gte: fromDate } : {}),
                    ...(toDate ? { lte: toDate } : {}),
                  },
                }
              : {}),
          },
          include: { user: { select: { name: true, role: true } } },
          orderBy: [{ date: "desc" }, { checkIn: "asc" }],
          take: MAX_TOOL_ROWS,
        });

        const countByStatus: Record<string, number> = {};
        for (const r of rows) {
          countByStatus[r.status] = (countByStatus[r.status] ?? 0) + 1;
        }

        return {
          label: canViewAll ? "Rekap Absensi Tim" : "Absensi Pribadi",
          allowed: true,
          data: {
            scope: canViewAll ? "SEMUA_KARYAWAN" : "PRIBADI",
            period: range,
            totalRows: rows.length,
            countByStatus,
            items: rows.map((r) => ({
              nama: r.user.name,
              role: r.user.role,
              tanggal: getWibDateString(new Date(r.date)),
              status: r.status,
              jamMasuk: r.checkIn ? new Date(r.checkIn).toISOString() : null,
              jamPulang: r.checkOut ? new Date(r.checkOut).toISOString() : null,
              lemburJam: Number(r.overtimeHours || 0),
              catatan: r.notes ?? null,
            })),
          },
        };
      }

      case "get_procurement_overview": {
        if (!this.hasMenuLicensed(role, "supplier-pos")) {
          return {
            label: "PO Supplier",
            allowed: false,
            data: { error: "Akses ditolak: peran Anda tidak memiliki akses ke PO Supplier." },
          };
        }
        const qText = str("q");
        const canSeePrice = this.canLicensed(role, "supplier-pos", "P");
        const fromDate = baseQuery.from ? new Date(`${baseQuery.from}T00:00:00.000Z`) : undefined;
        const toDate = baseQuery.to ? new Date(`${baseQuery.to}T23:59:59.999Z`) : undefined;

        const rows = await this.prisma.main.supplierPO.findMany({
          where: {
            ...(fromDate || toDate
              ? {
                  date: {
                    ...(fromDate ? { gte: fromDate } : {}),
                    ...(toDate ? { lte: toDate } : {}),
                  },
                }
              : {}),
            ...(qText
              ? {
                  OR: [
                    { number: { contains: qText } },
                    { supplier: { name: { contains: qText } } },
                  ],
                }
              : {}),
          },
          select: {
            id: true,
            number: true,
            date: true,
            eta: true,
            status: true,
            shipmentStatus: true,
            supplier: { select: { name: true } },
            project: { select: { name: true } },
            ...(canSeePrice ? { total: true } : {}),
          },
          orderBy: { date: "desc" },
          take: MAX_TOOL_ROWS,
        });

        const countByStatus: Record<string, number> = {};
        let totalValue = 0;
        for (const r of rows) {
          countByStatus[r.status] = (countByStatus[r.status] ?? 0) + 1;
          if ("total" in r && r.total != null) totalValue += Number(r.total);
        }

        return {
          label: "PO Supplier (Pengadaan)",
          allowed: true,
          data: {
            totalRows: rows.length,
            countByStatus,
            ...(canSeePrice ? { totalNilai: totalValue } : {}),
            items: rows.map((r) => ({
              nomor: r.number,
              pemasok: r.supplier.name,
              proyek: r.project?.name ?? "-",
              tanggal: getWibDateString(new Date(r.date)),
              eta: r.eta ? getWibDateString(new Date(r.eta)) : null,
              status: r.status,
              pengiriman: r.shipmentStatus,
              ...("total" in r && r.total != null ? { total: Number(r.total) } : {}),
            })),
          },
        };
      }

      case "get_subscriptions_overview": {
        if (!this.hasMenuLicensed(role, "subscriptions")) {
          return {
            label: "Manajemen Langganan",
            allowed: false,
            data: { error: "Akses ditolak: peran Anda tidak memiliki akses ke Manajemen Langganan." },
          };
        }
        const now = new Date();
        const in60Days = new Date(now.getTime() + 60 * 86400000);
        const expiringSoon = bool("expiringSoon");
        const qText = str("q");
        const canSeePrice = this.canLicensed(role, "subscriptions", "P");

        const rows = await this.prisma.main.subSubscription.findMany({
          where: {
            ...(expiringSoon
              ? {
                  OR: [
                    { expirationDate: { gte: now, lte: in60Days } },
                    { nextRenewalDate: { gte: now, lte: in60Days } },
                  ],
                }
              : {}),
            ...(qText
              ? {
                  OR: [
                    { serviceName: { contains: qText } },
                    { providerName: { contains: qText } },
                    { subscriptionCode: { contains: qText } },
                  ],
                }
              : {}),
          },
          select: {
            subscriptionCode: true,
            serviceName: true,
            providerName: true,
            billingCycle: true,
            expirationDate: true,
            nextRenewalDate: true,
            status: true,
            paymentStatus: true,
            department: true,
            ...(canSeePrice ? { cost: true, mrc: true } : {}),
          },
          orderBy: { nextRenewalDate: "asc" },
          take: MAX_TOOL_ROWS,
        });

        const countByStatus: Record<string, number> = {};
        let totalMrc = 0;
        for (const r of rows) {
          countByStatus[r.status] = (countByStatus[r.status] ?? 0) + 1;
          if ("mrc" in r && r.mrc != null) totalMrc += Number(r.mrc);
        }

        return {
          label: "Manajemen Langganan",
          allowed: true,
          data: {
            totalRows: rows.length,
            countByStatus,
            ...(canSeePrice ? { totalBiayaBulananMrc: totalMrc } : {}),
            items: rows.map((r) => ({
              kode: r.subscriptionCode,
              layanan: r.serviceName,
              provider: r.providerName ?? "-",
              siklus: r.billingCycle,
              departemen: r.department,
              status: r.status,
              pembayaran: r.paymentStatus,
              berakhir: r.expirationDate ? getWibDateString(new Date(r.expirationDate)) : null,
              perpanjanganBerikutnya: r.nextRenewalDate
                ? getWibDateString(new Date(r.nextRenewalDate))
                : null,
              ...("cost" in r && r.cost != null ? { biaya: Number(r.cost) } : {}),
              ...("mrc" in r && r.mrc != null ? { biayaBulanan: Number(r.mrc) } : {}),
            })),
          },
        };
      }

      case "get_fixed_assets_overview": {
        if (!this.hasMenuLicensed(role, "fixed-assets")) {
          return {
            label: "Aset Tetap",
            allowed: false,
            data: { error: "Akses ditolak: peran Anda tidak memiliki akses ke Aset Tetap." },
          };
        }
        const qText = str("q");
        const cond = str("condition");
        const canSeePrice = this.canLicensed(role, "fixed-assets", "P");

        const rows = await this.prisma.main.faAsset.findMany({
          where: {
            ...(cond ? { condition: cond.toUpperCase() } : {}),
            ...(qText
              ? {
                  OR: [
                    { name: { contains: qText } },
                    { assetCode: { contains: qText } },
                    { brand: { contains: qText } },
                  ],
                }
              : {}),
          },
          select: {
            assetCode: true,
            name: true,
            brand: true,
            model: true,
            department: true,
            condition: true,
            status: true,
            acquisitionDate: true,
            category: { select: { name: true } },
            assignedUser: { select: { name: true } },
            ...(canSeePrice ? { acquisitionCost: true, bookValue: true } : {}),
          },
          orderBy: { acquisitionDate: "desc" },
          take: MAX_TOOL_ROWS,
        });

        const countByCondition: Record<string, number> = {};
        let totalBookValue = 0;
        for (const r of rows) {
          countByCondition[r.condition] = (countByCondition[r.condition] ?? 0) + 1;
          if ("bookValue" in r && r.bookValue != null) totalBookValue += Number(r.bookValue);
        }

        return {
          label: "Aset Tetap",
          allowed: true,
          data: {
            totalRows: rows.length,
            countByCondition,
            ...(canSeePrice ? { totalNilaiBuku: totalBookValue } : {}),
            items: rows.map((r) => ({
              kode: r.assetCode,
              nama: r.name,
              kategori: r.category.name,
              merekModel: [r.brand, r.model].filter(Boolean).join(" ") || "-",
              departemen: r.department ?? "-",
              pemegang: r.assignedUser?.name ?? "-",
              kondisi: r.condition,
              status: r.status,
              ...("acquisitionCost" in r && r.acquisitionCost != null
                ? { nilaiPerolehan: Number(r.acquisitionCost) }
                : {}),
              ...("bookValue" in r && r.bookValue != null
                ? { nilaiBuku: Number(r.bookValue) }
                : {}),
            })),
          },
        };
      }

      case "get_poultry_summary": {
        if (!this.canLicensed(role, "poultryBatches", "L")) {
          return {
            label: "Ringkasan Peternakan Layer",
            allowed: false,
            data: { error: "Anda tidak memiliki izin mengakses modul Layer Poultry." },
          };
        }
        const filterCode = str("batchCode")?.toUpperCase();
        const canSeePrice = can(role, "poultryBatches", "P");
        const canSales = this.canLicensed(role, "poultrySales", "L");
        const canAnalyticsPrice = can(role, "poultryAnalytics", "P");
        const [batches, eggBalances, feedBalances, pendingSortCount, salesOrders, deliveryNotes] =
          await Promise.all([
            this.prisma.main.lpBatch.findMany({
              where: {
                ...(filterCode ? { batchCode: { contains: filterCode } } : {}),
              },
              include: {
                dailyLogs: { orderBy: { logDate: "desc" }, take: 30 },
                sortings: { orderBy: { sortingDate: "desc" }, take: 30 },
                depletionEvents: { orderBy: { eventDate: "desc" }, take: 10 },
                disposal: true,
              },
              orderBy: [{ status: "asc" }, { intakeDate: "desc" }],
              take: 10,
            }),
            this.prisma.main.lpEggInventoryBalance.findMany(),
            this.prisma.main.lpFeedBalance.findMany({
              include: { product: { select: { name: true, poultryItemType: true } } },
            }),
            this.prisma.main.lpDailyFarmLog.count({ where: { status: "SUBMITTED" } }),
            canSales
              ? this.prisma.main.lpSalesOrder.findMany({
                  include: { customer: { select: { name: true } } },
                  orderBy: { poDate: "desc" },
                  take: 10,
                })
              : Promise.resolve([]),
            canSales
              ? this.prisma.main.lpDeliveryNote.findMany({
                  include: {
                    salesOrder: {
                      select: { poNumber: true, customer: { select: { name: true } } },
                    },
                  },
                  orderBy: { sjDate: "desc" },
                  take: 15,
                })
              : Promise.resolve([]),
          ]);

        const totalFeedStockKg =
          Math.round(
            feedBalances
              .filter((f) => f.product?.poultryItemType !== "OVK")
              .reduce((s, f) => s + Number(f.qtyKg), 0) * 100,
          ) / 100;

        const batchSummaries = batches.map((b) => {
          const latestLog = b.dailyLogs[0];
          const latestSort = b.sortings[0];
          const avgDailyFeed =
            b.dailyLogs.length > 0
              ? b.dailyLogs.reduce((s, l) => s + Number(l.totalFeedKg), 0) / b.dailyLogs.length
              : 0;
          const daysOfFeedLeft =
            avgDailyFeed > 0 ? Math.round((totalFeedStockKg / avgDailyFeed) * 10) / 10 : null;
          const totalMortalityRecent = b.dailyLogs.reduce((s, l) => s + l.mortalityCount, 0);
          const growingCostRecent = Math.round(
            b.sortings
              .filter((x) => Number(x.totalWeightKg) <= 0)
              .reduce((s, x) => s + Number(x.totalProdCost), 0),
          );
          const mortalityLossRecent = Math.round(
            b.depletionEvents
              .filter((e) => e.eventType === "ABNORMAL_MORTALITY")
              .reduce((s, e) => s + Number(e.bookValueWrittenOff), 0),
          );
          return {
            batchCode: b.batchCode,
            status: b.status,
            strainType: b.strainType,
            coopName: b.coopName,
            ageWeeks: latestLog?.ageWeeks ?? b.weekIntake,
            cyclePhase: latestLog?.cyclePhase ?? "GROWING",
            initPopulation: b.initPopulation,
            livePopulation: b.livePopulation,
            mortalityLoggedRecent: totalMortalityRecent,
            latestLogDate: latestLog ? latestLog.logDate.toISOString().slice(0, 10) : null,
            latestGoodEggs: latestLog?.totalGoodEggs ?? 0,
            latestHdpPct: latestLog ? Number(latestLog.hdpPct) : 0,
            latestFcr: latestSort ? Number(latestSort.dailyFcr) : 0,
            latestGramPerEgg: latestSort ? Number(latestSort.avgGramPerEgg) : 0,
            daysOfFeedLeft,
            ...(canSeePrice
              ? {
                  dailyAmortAmount: Number(b.dailyAmortAmount),
                  latestHppPerKg: latestSort ? Number(latestSort.lockedHppPerKg) : 0,
                  latestHppPerIkat: latestSort ? Number(latestSort.lockedHppPerIkat) : 0,
                  growingPeriodCostRecent: growingCostRecent,
                  mortalityLossRecent,
                  finalAfkirGainLoss: b.disposal ? Number(b.disposal.gainLossAmount) : null,
                }
              : {}),
          };
        });

        const totalEggRevenue = canAnalyticsPrice
          ? Math.round(deliveryNotes.reduce((s, d) => s + Number(d.totalInvoiceAmount), 0))
          : undefined;
        const totalEggCogs = canAnalyticsPrice
          ? Math.round(deliveryNotes.reduce((s, d) => s + Number(d.cogsAmount), 0))
          : undefined;
        const arOutstanding = canAnalyticsPrice
          ? Math.round(
              deliveryNotes
                .filter((d) => d.arStatus !== "PAID")
                .reduce((s, d) => s + Number(d.totalInvoiceAmount), 0),
            )
          : undefined;

        return {
          label: "Ringkasan Peternakan Layer Poultry",
          allowed: true,
          data: {
            activeBatchCount: batchSummaries.filter((b) => b.status === "ACTIVE").length,
            totalBatchCount: batchSummaries.length,
            pendingSortingLogsCount: pendingSortCount,
            batches: batchSummaries,
            eggInventory: eggBalances.map((e) => ({
              grade: e.gradeType,
              qtyIkat: Number(e.qtyIkat),
              qtyKg: Number(e.qtyKg),
              ...(canSeePrice ? { movingAvgHppPerKg: Number(e.movingAvgHppPerKg) } : {}),
            })),
            totalFeedStockKg,
            ...(canSales
              ? {
                  salesSummary: {
                    recentPoCount: salesOrders.length,
                    openPoCount: salesOrders.filter((p) => p.status !== "COMPLETED").length,
                    recentDeliveryCount: deliveryNotes.length,
                    ...(canAnalyticsPrice
                      ? {
                          recentEggSalesRevenue: totalEggRevenue,
                          recentEggCogs: totalEggCogs,
                          arOutstanding,
                        }
                      : {}),
                    recentOrders: salesOrders.slice(0, 5).map((p) => ({
                      poNumber: p.poNumber,
                      customer: p.customer?.name ?? "-",
                      status: p.status,
                      deliveredGradeAIkat: Number(p.deliveredGradeAIkat),
                      contractedGradeAIkat: Number(p.contractedGradeAIkat),
                      deliveredGradeBIkat: Number(p.deliveredGradeBIkat),
                      contractedGradeBIkat: Number(p.contractedGradeBIkat),
                    })),
                  },
                }
              : {}),
          },
        };
      }

      default:
        return {
          label: name,
          allowed: false,
          data: { error: `Tool "${name}" tidak dikenal.` },
        };
    }
  }

  private async executeCurrentDocumentDetail(
    user: RequestUser,
    pageContext?: { pathname?: string; module?: string; entityId?: string },
  ): Promise<ToolExecutionResult> {
    const mod = pageContext?.module?.toLowerCase();
    const numId = Number(pageContext?.entityId);
    if (!mod || !Number.isFinite(numId) || numId <= 0) {
      return {
        label: "Konteks Dokumen",
        allowed: false,
        data: { error: "Tidak ada dokumen detail yang sedang dibuka." },
      };
    }

    const role = user.role;

    if (mod === "projects") {
      if (!this.hasMenuLicensed(role, "projects")) {
        return { label: "Detail Proyek", allowed: false, data: { error: "Akses ditolak." } };
      }
      const p = await this.prisma.main.project.findUnique({
        where: { id: numId },
        include: {
          customer: { select: { name: true, pic: true } },
          pic: { select: { name: true } },
          tasks: {
            select: { id: true, name: true, status: true, dueDate: true, assignee: { select: { name: true } } },
            take: 25,
          },
        },
      });
      if (!p) return { label: "Detail Proyek", allowed: false, data: { error: "Proyek tidak ditemukan." } };
      return {
        label: `Detail Proyek #${p.id}`,
        allowed: true,
        data: {
          id: p.id,
          nama: p.name,
          pelanggan: p.customer?.name ?? "-",
          pic: p.pic?.name ?? "-",
          status: p.status,
          progres: p.progress,
          pembayaran: p.paymentStatus,
          mulai: p.startDate ? getWibDateString(new Date(p.startDate)) : null,
          selesai: p.endDate ? getWibDateString(new Date(p.endDate)) : null,
          tugas: p.tasks.map((t) => ({
            nama: t.name,
            status: t.status,
            pic: t.assignee?.name ?? "-",
            deadline: t.dueDate ? getWibDateString(new Date(t.dueDate)) : null,
          })),
        },
      };
    }

    if (mod === "leads") {
      if (!this.hasMenuLicensed(role, "leads")) {
        return { label: "Detail Prospek", allowed: false, data: { error: "Akses ditolak." } };
      }
      const l = await this.prisma.main.lead.findUnique({
        where: { id: numId },
        include: {
          owner: { select: { name: true } },
          customer: { select: { name: true } },
          followUps: { orderBy: { date: "desc" }, take: 10 },
        },
      });
      if (!l) return { label: "Detail Prospek", allowed: false, data: { error: "Prospek tidak ditemukan." } };
      return {
        label: `Detail Prospek #${l.id}`,
        allowed: true,
        data: {
          id: l.id,
          nama: l.name,
          pelanggan: l.customer?.name ?? "-",
          kontak: l.contactName ?? "-",
          kebutuhan: l.need ?? "-",
          stage: l.stage,
          estimasi: l.estimatedValue ? Number(l.estimatedValue) : 0,
          pemilik: l.owner?.name ?? "-",
          followUpsTerakhir: l.followUps.map((f) => ({
            tanggal: getWibDateString(new Date(f.date)),
            status: f.status,
            catatan: f.notes,
          })),
        },
      };
    }

    if (mod === "invoices") {
      if (!this.canLicensed(role, "invoices", "L") && !this.canLicensed(role, "accounting", "L")) {
        return { label: "Detail Faktur", allowed: false, data: { error: "Akses ditolak." } };
      }
      const inv = await this.prisma.main.invoiceOut.findUnique({
        where: { id: numId },
        include: {
          customer: { select: { name: true } },
          project: { select: { name: true } },
        },
      });
      if (!inv) return { label: "Detail Faktur", allowed: false, data: { error: "Faktur tidak ditemukan." } };
      return {
        label: `Detail Faktur ${inv.number}`,
        allowed: true,
        data: {
          id: inv.id,
          nomor: inv.number,
          pelanggan: inv.customer?.name ?? "-",
          proyek: inv.project?.name ?? "-",
          tanggal: inv.date ? getWibDateString(new Date(inv.date)) : null,
          jatuhTempo: inv.dueDate ? getWibDateString(new Date(inv.dueDate)) : null,
          total: Number(inv.total || 0),
          terbayar: Number(inv.paidAmount || 0),
          sisaTagihan: Math.max(0, Number(inv.total || 0) - Number(inv.paidAmount || 0)),
          status: inv.status,
        },
      };
    }

    if (mod === "quotations") {
      if (!this.hasMenuLicensed(role, "quotations")) {
        return { label: "Detail Penawaran", allowed: false, data: { error: "Akses ditolak." } };
      }
      const q = await this.prisma.main.quotation.findUnique({
        where: { id: numId },
        include: {
          customer: { select: { name: true } },
          lead: { select: { name: true } },
        },
      });
      if (!q) return { label: "Detail Penawaran", allowed: false, data: { error: "Penawaran tidak ditemukan." } };
      return {
        label: `Detail Penawaran ${q.number}`,
        allowed: true,
        data: {
          id: q.id,
          nomor: q.number,
          pelanggan: q.customer?.name ?? "-",
          prospek: q.lead?.name ?? "-",
          status: q.status,
          total: Number(q.total || 0),
          ppn: Number(q.ppn || 0),
          grandTotal: Number(q.grandTotal || 0),
        },
      };
    }

    if (mod === "supplier-pos") {
      if (!this.hasMenuLicensed(role, "supplier-pos")) {
        return { label: "Detail PO Supplier", allowed: false, data: { error: "Akses ditolak." } };
      }
      const po = await this.prisma.main.supplierPO.findUnique({
        where: { id: numId },
        include: {
          supplier: { select: { name: true } },
          project: { select: { name: true } },
        },
      });
      if (!po) return { label: "Detail PO Supplier", allowed: false, data: { error: "PO tidak ditemukan." } };
      return {
        label: `Detail PO ${po.number}`,
        allowed: true,
        data: {
          id: po.id,
          nomor: po.number,
          pemasok: po.supplier.name,
          proyek: po.project?.name ?? "-",
          tanggal: getWibDateString(new Date(po.date)),
          eta: po.eta ? getWibDateString(new Date(po.eta)) : null,
          status: po.status,
          pengiriman: po.shipmentStatus,
          ...(this.canLicensed(role, "supplier-pos", "P") ? { total: Number(po.total || 0) } : {}),
        },
      };
    }

    if (mod === "customers") {
      if (!this.hasMenuLicensed(role, "customers")) {
        return { label: "Detail Pelanggan", allowed: false, data: { error: "Akses ditolak." } };
      }
      const c = await this.prisma.main.customer.findUnique({ where: { id: numId } });
      if (!c) return { label: "Detail Pelanggan", allowed: false, data: { error: "Pelanggan tidak ditemukan." } };
      return {
        label: `Detail Pelanggan ${c.name}`,
        allowed: true,
        data: { id: c.id, nama: c.name, pic: c.pic, telepon: c.phone, email: c.email, alamat: c.address },
      };
    }

    if (mod === "contracts") {
      if (!this.hasMenuLicensed(role, "contracts")) {
        return { label: "Detail Kontrak", allowed: false, data: { error: "Akses ditolak." } };
      }
      const c = await this.prisma.main.ctrContract.findUnique({ where: { id: numId } });
      if (!c) return { label: "Detail Kontrak", allowed: false, data: { error: "Kontrak tidak ditemukan." } };
      return {
        label: `Detail Kontrak ${c.contractNumber}`,
        allowed: true,
        data: {
          id: c.id,
          nomor: c.contractNumber,
          judul: c.title,
          pihak: c.counterpartyName,
          status: c.status,
          mulai: getWibDateString(new Date(c.effectiveDate)),
          berakhir: getWibDateString(new Date(c.expirationDate)),
          ...(this.canLicensed(role, "contracts", "P") ? { nilai: Number(c.contractValue || 0) } : {}),
        },
      };
    }

    if (mod === "purchase-requests") {
      if (!this.hasMenuLicensed(role, "purchase-requests") && !this.hasMenuLicensed(role, "requests")) {
        return { label: "Detail Permintaan Barang", allowed: false, data: { error: "Akses ditolak." } };
      }
      const pr = await this.prisma.main.purchaseRequest.findUnique({
        where: { id: numId },
        include: {
          requester: { select: { name: true } },
          project: { select: { name: true } },
          items: { include: { product: { select: { name: true, sku: true } } }, take: 25 },
        },
      });
      if (!pr) return { label: "Detail Permintaan Barang", allowed: false, data: { error: "Permintaan barang tidak ditemukan." } };
      return {
        label: `Detail PR ${pr.number}`,
        allowed: true,
        data: {
          id: pr.id,
          nomor: pr.number,
          pemohon: pr.requester?.name ?? "-",
          proyek: pr.project?.name ?? "-",
          tipeBiaya: pr.costType,
          sumberPengadaan: pr.procurementSource,
          status: pr.status,
          item: pr.items.map((it) => ({
            nama: it.product?.name ?? it.customName ?? "-",
            sku: it.product?.sku ?? null,
            qty: it.qty,
          })),
        },
      };
    }

    return {
      label: `Konteks ${mod} #${numId}`,
      allowed: false,
      data: { error: `Detail otomatis untuk modul "${mod}" belum didukung.` },
    };
  }
}
