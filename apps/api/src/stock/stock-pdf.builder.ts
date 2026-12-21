import { Injectable } from "@nestjs/common";
import ExcelJS from "exceljs";
import { PrismaService } from "../prisma/prisma.service.js";
import { renderPdf } from "../common/pdf.js";
import {
  applyExcelLetterhead,
  buildPdfLetterhead,
  INK_HEX,
  LINE_HEX,
  LetterheadService,
  MUTED_HEX,
  resolveThemeColors,
  type ResolvedLetterhead,
} from "../common/letterhead/letterhead.service.js";
import { canSeeModulePrice } from "../common/utils/price-privacy.js";
import { toWibDateIso } from "../common/utils/wib.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import type { StockExportPdfQuery } from "./dto.js";

type PdfNode = Record<string, unknown>;

export interface StockPdfRow {
  sku: string;
  name: string;
  category: string;
  hasSerial: boolean;
  unit: string;
  warehouseName: string;
  masuk: number;
  keluar: number;
  saldo: number;
  minStock: number;
  status: "HABIS" | "MENIPIS" | "AMAN";
  unitCost: number;
  totalValue: number;
}

export interface StockPdfWarehouseSummary {
  name: string;
  skuCount: number;
  totalQty: number;
  lowStockCount: number;
  totalValue: number;
}

export interface StockPdfSerialGroup {
  sku: string;
  productName: string;
  warehouseName: string;
  serials: string[];
}

export interface StockPdfBuildInput {
  letterhead: ResolvedLetterhead;
  printedAtWib: string;
  printedByName: string;
  printedByRole?: string;
  preparedByName: string;
  preparedByTitle: string;
  approvedByName: string;
  approvedByTitle: string;
  signCity: string;
  filterSummary: string;
  showValuation: boolean;
  rows: StockPdfRow[];
  warehouseSummaries: StockPdfWarehouseSummary[];
  serialGroups: StockPdfSerialGroup[];
}

const MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

function formatWibDateTimeIndo(date: Date = new Date()): string {
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const dd = String(wib.getUTCDate()).padStart(2, "0");
  const mm = MONTHS_ID[wib.getUTCMonth()] ?? "";
  const yyyy = wib.getUTCFullYear();
  const hh = String(wib.getUTCHours()).padStart(2, "0");
  const min = String(wib.getUTCMinutes()).padStart(2, "0");
  return `${dd} ${mm} ${yyyy}, ${hh}:${min} WIB`;
}

function formatWibDateIndo(date: Date = new Date()): string {
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const dd = String(wib.getUTCDate()).padStart(2, "0");
  const mm = MONTHS_ID[wib.getUTCMonth()] ?? "";
  const yyyy = wib.getUTCFullYear();
  return `${dd} ${mm} ${yyyy}`;
}

function fmtNum(n: number): string {
  return Math.round(n).toLocaleString("id-ID");
}

function fmtRp(n: number): string {
  return `Rp ${Math.round(n).toLocaleString("id-ID")}`;
}

/** Susun definisi dokumen pdfmake untuk Laporan Data Gudang (murni, mudah diuji). */
export function buildStockReportDocDefinition(input: StockPdfBuildInput): Record<string, unknown> {
  const { letterhead, showValuation, rows, warehouseSummaries, serialGroups } = input;
  const { accentHex, panelHex } = resolveThemeColors(letterhead);

  // A4 Landscape usable width: 841.89 - 60 = ~781pt
  const pageUsableWidth = 780;
  const lhBlock = buildPdfLetterhead(letterhead, pageUsableWidth);

  const uniqueSkuSet = new Set(rows.map((r) => r.sku));
  const totalQty = rows.reduce((sum, r) => sum + r.saldo, 0);
  const lowOrEmptyCount = rows.filter((r) => r.status !== "AMAN").length;
  const emptyCount = rows.filter((r) => r.status === "HABIS").length;
  const totalValuation = showValuation ? rows.reduce((sum, r) => sum + r.totalValue, 0) : 0;

  const kpiCards: PdfNode[] = [
    {
      stack: [
        { text: "TOTAL ITEM (SKU)", fontSize: 7.5, color: MUTED_HEX, bold: true },
        { text: `${fmtNum(uniqueSkuSet.size)} SKU`, fontSize: 13, bold: true, color: accentHex, margin: [0, 2, 0, 0] },
        { text: `${fmtNum(rows.length)} baris stok gudang`, fontSize: 7.5, color: MUTED_HEX },
      ],
      fillColor: panelHex,
      margin: [8, 6, 8, 6],
    },
    {
      stack: [
        { text: "TOTAL SALDO FISIK", fontSize: 7.5, color: MUTED_HEX, bold: true },
        { text: fmtNum(totalQty), fontSize: 13, bold: true, color: INK_HEX, margin: [0, 2, 0, 0] },
        { text: `Tersebar di ${fmtNum(warehouseSummaries.length)} gudang`, fontSize: 7.5, color: MUTED_HEX },
      ],
      fillColor: panelHex,
      margin: [8, 6, 8, 6],
    },
    {
      stack: [
        { text: "PERLU PERHATIAN", fontSize: 7.5, color: MUTED_HEX, bold: true },
        {
          text: `${fmtNum(lowOrEmptyCount)} Item`,
          fontSize: 13,
          bold: true,
          color: lowOrEmptyCount > 0 ? "#b91c1c" : "#15803d",
          margin: [0, 2, 0, 0],
        },
        { text: `Habis: ${fmtNum(emptyCount)} · Menipis: ${fmtNum(lowOrEmptyCount - emptyCount)}`, fontSize: 7.5, color: MUTED_HEX },
      ],
      fillColor: panelHex,
      margin: [8, 6, 8, 6],
    },
  ];

  if (showValuation) {
    kpiCards.push({
      stack: [
        { text: "ESTIMASI NILAI STOK (HPP)", fontSize: 7.5, color: MUTED_HEX, bold: true },
        { text: fmtRp(totalValuation), fontSize: 12, bold: true, color: accentHex, margin: [0, 2, 0, 0] },
        { text: "Berdasarkan HPP rata-rata", fontSize: 7.5, color: MUTED_HEX },
      ],
      fillColor: panelHex,
      margin: [8, 6, 8, 6],
    });
  }

  const content: PdfNode[] = [
    ...lhBlock.content,
    {
      columns: [
        {
          width: "*",
          stack: [
            { text: "LAPORAN DATA PERSEDIAAN GUDANG", fontSize: 13, bold: true, color: accentHex },
            { text: input.filterSummary, fontSize: 8.5, color: MUTED_HEX, margin: [0, 2, 0, 0] },
          ],
        },
        {
          width: "auto",
          stack: [
            { text: `Tanggal Cetak: ${input.printedAtWib}`, fontSize: 8, color: INK_HEX, alignment: "right" },
            {
              text: `Dicetak oleh: ${input.printedByName}${input.printedByRole ? ` (${input.printedByRole})` : ""}`,
              fontSize: 8,
              color: MUTED_HEX,
              alignment: "right",
              margin: [0, 1, 0, 0],
            },
          ],
        },
      ],
      margin: [0, 0, 0, 8],
    },
    // KPI Ringkasan Eksekutif
    {
      table: {
        widths: kpiCards.map(() => "*"),
        body: [kpiCards],
      },
      layout: {
        hLineWidth: () => 0.7,
        vLineWidth: () => 0.7,
        hLineColor: () => LINE_HEX,
        vLineColor: () => LINE_HEX,
      },
      margin: [0, 0, 0, 10],
    },
  ];

  // Ringkasan per Gudang (jika > 1 gudang)
  if (warehouseSummaries.length > 0) {
    const whHeader: PdfNode[] = [
      { text: "Nama Gudang", bold: true, color: "#ffffff", fillColor: accentHex, fontSize: 8, margin: [4, 4, 4, 4] },
      { text: "Jumlah SKU", bold: true, color: "#ffffff", fillColor: accentHex, fontSize: 8, alignment: "right", margin: [4, 4, 4, 4] },
      { text: "Total Saldo Fisik", bold: true, color: "#ffffff", fillColor: accentHex, fontSize: 8, alignment: "right", margin: [4, 4, 4, 4] },
      { text: "Stok Menipis / Habis", bold: true, color: "#ffffff", fillColor: accentHex, fontSize: 8, alignment: "right", margin: [4, 4, 4, 4] },
      ...(showValuation
        ? [{ text: "Nilai Persediaan (HPP)", bold: true, color: "#ffffff", fillColor: accentHex, fontSize: 8, alignment: "right", margin: [4, 4, 4, 4] }]
        : []),
    ];

    const whBody = warehouseSummaries.map((w, idx) => {
      const fill = idx % 2 === 1 ? "#f8fafc" : undefined;
      return [
        { text: w.name, fontSize: 8, bold: true, color: INK_HEX, fillColor: fill, margin: [4, 3, 4, 3] },
        { text: fmtNum(w.skuCount), fontSize: 8, alignment: "right", color: INK_HEX, fillColor: fill, margin: [4, 3, 4, 3] },
        { text: fmtNum(w.totalQty), fontSize: 8, bold: true, alignment: "right", color: INK_HEX, fillColor: fill, margin: [4, 3, 4, 3] },
        {
          text: fmtNum(w.lowStockCount),
          fontSize: 8,
          alignment: "right",
          color: w.lowStockCount > 0 ? "#b91c1c" : "#15803d",
          bold: w.lowStockCount > 0,
          fillColor: fill,
          margin: [4, 3, 4, 3],
        },
        ...(showValuation
          ? [{ text: fmtRp(w.totalValue), fontSize: 8, alignment: "right", color: INK_HEX, fillColor: fill, margin: [4, 3, 4, 3] }]
          : []),
      ];
    });

    content.push(
      { text: "A. RINGKASAN PER GUDANG", fontSize: 9.5, bold: true, color: accentHex, margin: [0, 2, 0, 4], keepWithNext: true },
      {
        table: {
          headerRows: 1,
          widths: showValuation ? ["*", 75, 95, 105, 130] : ["*", 85, 110, 120],
          body: [whHeader, ...whBody],
        },
        layout: {
          hLineWidth: (i: number) => (i === 0 || i === 1 ? 0.8 : 0.4),
          vLineWidth: () => 0.4,
          hLineColor: () => LINE_HEX,
          vLineColor: () => LINE_HEX,
        },
        margin: [0, 0, 0, 10],
      },
    );
  }

  // Tabel Detail Stok Barang
  const detailCols: { label: string; width: string | number; align?: string }[] = [
    { label: "No", width: 22, align: "center" },
    { label: "SKU", width: 78 },
    { label: "Nama Barang", width: "*" },
    { label: "Kategori", width: 76 },
    { label: "Tipe", width: 38, align: "center" },
    { label: "Gudang", width: 82 },
    { label: "Masuk", width: 38, align: "right" },
    { label: "Keluar", width: 38, align: "right" },
    { label: "Saldo", width: 54, align: "right" },
    { label: "Min", width: 32, align: "right" },
    { label: "Status", width: 46, align: "center" },
  ];
  if (showValuation) {
    detailCols.push(
      { label: "HPP / Unit", width: 68, align: "right" },
      { label: "Nilai Stok", width: 78, align: "right" },
    );
  }

  const detailHeader = detailCols.map((c) => ({
    text: c.label,
    bold: true,
    color: "#ffffff",
    fillColor: accentHex,
    fontSize: 7.5,
    alignment: c.align ?? "left",
    margin: [3, 4, 3, 4],
  }));

  const detailBody: PdfNode[][] =
    rows.length === 0
      ? [
          [
            {
              text: "Tidak ada data persediaan yang sesuai dengan filter yang dipilih.",
              colSpan: detailCols.length,
              alignment: "center",
              italics: true,
              fontSize: 8.5,
              color: MUTED_HEX,
              margin: [6, 12, 6, 12],
            },
            ...Array.from({ length: detailCols.length - 1 }, () => ({ text: "" })),
          ],
        ]
      : rows.map((r, idx) => {
          const fill = idx % 2 === 1 ? "#f8fafc" : undefined;
          const statusColor = r.status === "HABIS" ? "#b91c1c" : r.status === "MENIPIS" ? "#b45309" : "#15803d";
          const cells: PdfNode[] = [
            { text: String(idx + 1), fontSize: 7.5, alignment: "center", color: MUTED_HEX, fillColor: fill, margin: [2, 3, 2, 3] },
            { text: r.sku, fontSize: 7.2, color: INK_HEX, fillColor: fill, margin: [3, 3, 3, 3] },
            { text: r.name, fontSize: 7.5, bold: true, color: INK_HEX, fillColor: fill, margin: [3, 3, 3, 3] },
            { text: r.category || "-", fontSize: 7.2, color: MUTED_HEX, fillColor: fill, margin: [3, 3, 3, 3] },
            { text: r.hasSerial ? "Ber-SN" : "Non-SN", fontSize: 7, alignment: "center", color: INK_HEX, fillColor: fill, margin: [2, 3, 2, 3] },
            { text: r.warehouseName, fontSize: 7.2, color: INK_HEX, fillColor: fill, margin: [3, 3, 3, 3] },
            { text: fmtNum(r.masuk), fontSize: 7.5, alignment: "right", color: "#15803d", fillColor: fill, margin: [3, 3, 3, 3] },
            { text: fmtNum(r.keluar), fontSize: 7.5, alignment: "right", color: "#b91c1c", fillColor: fill, margin: [3, 3, 3, 3] },
            { text: `${fmtNum(r.saldo)} ${r.unit}`, fontSize: 7.5, bold: true, alignment: "right", color: INK_HEX, fillColor: fill, margin: [3, 3, 3, 3] },
            { text: fmtNum(r.minStock), fontSize: 7.5, alignment: "right", color: MUTED_HEX, fillColor: fill, margin: [3, 3, 3, 3] },
            { text: r.status, fontSize: 7, bold: true, alignment: "center", color: statusColor, fillColor: fill, margin: [2, 3, 2, 3] },
          ];
          if (showValuation) {
            cells.push(
              { text: fmtRp(r.unitCost), fontSize: 7.2, alignment: "right", color: INK_HEX, fillColor: fill, margin: [3, 3, 3, 3] },
              { text: fmtRp(r.totalValue), fontSize: 7.2, bold: true, alignment: "right", color: INK_HEX, fillColor: fill, margin: [3, 3, 3, 3] },
            );
          }
          return cells;
        });

  if (showValuation && rows.length > 0) {
    const totalRow: PdfNode[] = [
      {
        text: "TOTAL NILAI PERSEDIAAN",
        colSpan: detailCols.length - 1,
        bold: true,
        fontSize: 8,
        alignment: "right",
        color: accentHex,
        fillColor: panelHex,
        margin: [4, 5, 6, 5],
      },
      ...Array.from({ length: detailCols.length - 2 }, () => ({ text: "", fillColor: panelHex })),
      {
        text: fmtRp(totalValuation),
        bold: true,
        fontSize: 8,
        alignment: "right",
        color: accentHex,
        fillColor: panelHex,
        margin: [3, 5, 3, 5],
      },
    ];
    detailBody.push(totalRow);
  }

  content.push(
    { text: "B. RINCIAN STOK BARANG PER GUDANG", fontSize: 9.5, bold: true, color: accentHex, margin: [0, 2, 0, 4], keepWithNext: true },
    {
      table: {
        headerRows: 1,
        widths: detailCols.map((c) => c.width),
        body: [detailHeader, ...detailBody],
      },
      layout: {
        hLineWidth: (i: number) => (i === 0 || i === 1 ? 0.8 : 0.4),
        vLineWidth: () => 0.4,
        hLineColor: () => LINE_HEX,
        vLineColor: () => LINE_HEX,
      },
      margin: [0, 0, 0, 12],
    },
  );

  // Opsional: Lampiran Daftar SN Aktif
  if (serialGroups.length > 0) {
    const snHeader: PdfNode[] = [
      { text: "SKU", bold: true, color: "#ffffff", fillColor: accentHex, fontSize: 7.5, margin: [4, 4, 4, 4] },
      { text: "Nama Barang", bold: true, color: "#ffffff", fillColor: accentHex, fontSize: 7.5, margin: [4, 4, 4, 4] },
      { text: "Gudang", bold: true, color: "#ffffff", fillColor: accentHex, fontSize: 7.5, margin: [4, 4, 4, 4] },
      { text: "Qty SN", bold: true, color: "#ffffff", fillColor: accentHex, fontSize: 7.5, alignment: "right", margin: [4, 4, 4, 4] },
      { text: "Daftar Serial Number Aktif (Di Gudang)", bold: true, color: "#ffffff", fillColor: accentHex, fontSize: 7.5, margin: [4, 4, 4, 4] },
    ];
    const snBody = serialGroups.map((g, idx) => {
      const fill = idx % 2 === 1 ? "#f8fafc" : undefined;
      return [
        { text: g.sku, fontSize: 7.2, color: INK_HEX, fillColor: fill, margin: [4, 3, 4, 3] },
        { text: g.productName, fontSize: 7.5, bold: true, color: INK_HEX, fillColor: fill, margin: [4, 3, 4, 3] },
        { text: g.warehouseName, fontSize: 7.2, color: INK_HEX, fillColor: fill, margin: [4, 3, 4, 3] },
        { text: fmtNum(g.serials.length), fontSize: 7.5, bold: true, alignment: "right", color: INK_HEX, fillColor: fill, margin: [4, 3, 4, 3] },
        { text: g.serials.join(", "), fontSize: 6.8, color: MUTED_HEX, fillColor: fill, margin: [4, 3, 4, 3], lineHeight: 1.25 },
      ];
    });

    content.push(
      { text: "C. LAMPIRAN DAFTAR SERIAL NUMBER AKTIF (DI GUDANG)", fontSize: 9.5, bold: true, color: accentHex, margin: [0, 4, 0, 4], keepWithNext: true },
      {
        table: {
          headerRows: 1,
          widths: [80, 140, 90, 42, "*"],
          body: [snHeader, ...snBody],
        },
        layout: {
          hLineWidth: (i: number) => (i === 0 || i === 1 ? 0.8 : 0.4),
          vLineWidth: () => 0.4,
          hLineColor: () => LINE_HEX,
          vLineColor: () => LINE_HEX,
        },
        margin: [0, 0, 0, 12],
      },
    );
  }

  // Blok Tanda Tangan untuk Laporan ke Bos
  const cityLabel = input.signCity.trim() || letterhead.city || "Bekasi";
  const signDate = formatWibDateIndo();
  const makerTitle = input.preparedByTitle.trim() || "PIC Gudang / Admin Persediaan";
  const makerName = input.preparedByName.trim() || "( ........................................ )";
  const bossTitle = input.approvedByTitle.trim() || letterhead.signatoryTitle || "Pimpinan / Direktur";
  const bossName = input.approvedByName.trim() || letterhead.signatoryName || "( ........................................ )";

  content.push({
    unbreakable: true,
    margin: [0, 8, 0, 0],
    columns: [
      {
        width: "*",
        stack: [
          { text: "Dibuat oleh,", fontSize: 8.5, color: INK_HEX, alignment: "center" },
          { text: makerTitle, fontSize: 8, color: MUTED_HEX, alignment: "center", margin: [0, 1, 0, 38] },
          { text: makerName, fontSize: 8.5, bold: true, color: INK_HEX, alignment: "center" },
        ],
      },
      { width: 80, text: "" },
      {
        width: "*",
        stack: [
          { text: `${cityLabel}, ${signDate}`, fontSize: 8.5, color: INK_HEX, alignment: "center" },
          { text: `Mengetahui, ${bossTitle}`, fontSize: 8, color: MUTED_HEX, alignment: "center", margin: [0, 1, 0, 38] },
          { text: bossName, fontSize: 8.5, bold: true, color: INK_HEX, alignment: "center" },
        ],
      },
    ],
  });

  return {
    pageSize: "A4",
    pageOrientation: "landscape",
    pageMargins: [30, 28, 30, 36],
    images: lhBlock.images,
    footer: (currentPage: number, pageCount: number) => ({
      columns: [
        {
          text: `${letterhead.companyName} — Laporan Data Gudang · ${input.printedAtWib}`,
          fontSize: 7.5,
          color: MUTED_HEX,
          margin: [30, 8, 0, 0],
        },
        {
          text: `Halaman ${currentPage} dari ${pageCount}`,
          fontSize: 7.5,
          color: MUTED_HEX,
          alignment: "right",
          margin: [0, 8, 30, 0],
        },
      ],
    }),
    content,
  };
}

/** Susun workbook Excel (.xlsx) untuk Laporan Data Gudang dengan kop surat & multi-sheet opsional. */
export async function buildStockReportExcelBuffer(input: StockPdfBuildInput): Promise<Buffer> {
  const { letterhead, showValuation, rows, warehouseSummaries, serialGroups } = input;
  const { accentArgb, panelArgb } = resolveThemeColors(letterhead);
  const wb = new ExcelJS.Workbook();
  wb.creator = letterhead.companyName;
  wb.created = new Date();

  const detailHeaders = [
    "No",
    "SKU",
    "Nama Barang",
    "Kategori",
    "Tipe",
    "Gudang",
    "Masuk",
    "Keluar",
    "Saldo",
    "Satuan",
    "Min. Stok",
    "Status",
    ...(showValuation ? ["HPP / Unit (Rp)", "Nilai Stok (Rp)"] : []),
  ];

  const ws = wb.addWorksheet("Laporan Stok Gudang");
  applyExcelLetterhead(wb, ws, letterhead, detailHeaders.length);

  // Baris 5: kosong; Baris 6..8: judul & metadata
  ws.addRow([]);
  const titleRow = ws.addRow(["LAPORAN DATA PERSEDIAAN GUDANG"]);
  ws.mergeCells(titleRow.number, 1, titleRow.number, detailHeaders.length);
  titleRow.getCell(1).font = { name: "Calibri", size: 13, bold: true, color: { argb: accentArgb } };

  const filterRow = ws.addRow([
    `${input.filterSummary}  |  Dicetak: ${input.printedAtWib} oleh ${input.printedByName}${input.printedByRole ? ` (${input.printedByRole})` : ""}`,
  ]);
  ws.mergeCells(filterRow.number, 1, filterRow.number, detailHeaders.length);
  filterRow.getCell(1).font = { name: "Calibri", size: 9.5, italic: true, color: { argb: "FF5A6078" } };

  ws.addRow([]);

  // A. Ringkasan per Gudang
  if (warehouseSummaries.length > 0) {
    const secA = ws.addRow(["A. RINGKASAN PER GUDANG"]);
    secA.getCell(1).font = { name: "Calibri", size: 10.5, bold: true, color: { argb: accentArgb } };

    const whHeaders = [
      "Nama Gudang",
      "Jumlah SKU",
      "Total Saldo Fisik",
      "Stok Menipis / Habis",
      ...(showValuation ? ["Nilai Persediaan (Rp)"] : []),
    ];
    const whHeadRow = ws.addRow(whHeaders);
    whHeadRow.eachCell((cell) => {
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: accentArgb } };
      cell.alignment = { horizontal: "center", vertical: "middle" };
    });

    for (const w of warehouseSummaries) {
      const r = ws.addRow([
        w.name,
        w.skuCount,
        w.totalQty,
        w.lowStockCount,
        ...(showValuation ? [w.totalValue] : []),
      ]);
      r.getCell(2).numFmt = "#,##0";
      r.getCell(3).numFmt = "#,##0";
      r.getCell(4).numFmt = "#,##0";
      if (showValuation) r.getCell(5).numFmt = "#,##0";
    }
    ws.addRow([]);
  }

  // B. Rincian Stok Barang per Gudang
  const secB = ws.addRow(["B. RINCIAN STOK BARANG PER GUDANG"]);
  secB.getCell(1).font = { name: "Calibri", size: 10.5, bold: true, color: { argb: accentArgb } };

  const headRow = ws.addRow(detailHeaders);
  headRow.height = 22;
  headRow.eachCell((cell) => {
    cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: accentArgb } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
  });

  rows.forEach((r, idx) => {
    const row = ws.addRow([
      idx + 1,
      r.sku,
      r.name,
      r.category || "-",
      r.hasSerial ? "Ber-SN" : "Non-SN",
      r.warehouseName,
      r.masuk,
      r.keluar,
      r.saldo,
      r.unit,
      r.minStock,
      r.status,
      ...(showValuation ? [r.unitCost, r.totalValue] : []),
    ]);
    row.getCell(1).alignment = { horizontal: "center" };
    row.getCell(5).alignment = { horizontal: "center" };
    row.getCell(7).numFmt = "#,##0";
    row.getCell(8).numFmt = "#,##0";
    row.getCell(9).numFmt = "#,##0";
    row.getCell(11).numFmt = "#,##0";
    row.getCell(12).alignment = { horizontal: "center" };
    if (r.status === "HABIS") {
      row.getCell(12).font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFB91C1C" } };
    } else if (r.status === "MENIPIS") {
      row.getCell(12).font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFB45309" } };
    } else {
      row.getCell(12).font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF15803D" } };
    }
    if (showValuation) {
      row.getCell(13).numFmt = "#,##0";
      row.getCell(14).numFmt = "#,##0";
    }
  });

  if (showValuation && rows.length > 0) {
    const totalVal = rows.reduce((s, r) => s + r.totalValue, 0);
    const totalRow = ws.addRow([
      ...Array.from({ length: detailHeaders.length - 2 }, () => ""),
      "TOTAL NILAI PERSEDIAAN",
      totalVal,
    ]);
    totalRow.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: panelArgb } };
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: accentArgb } };
    });
    totalRow.getCell(detailHeaders.length).numFmt = "#,##0";
  }

  const colWidths = [6, 18, 34, 20, 10, 22, 10, 10, 12, 10, 10, 12, ...(showValuation ? [16, 18] : [])];
  colWidths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  // Sheet opsional: Daftar Serial Number Aktif
  if (serialGroups.length > 0) {
    const wsSn = wb.addWorksheet("Daftar Serial Number");
    applyExcelLetterhead(wb, wsSn, letterhead, 5);
    wsSn.addRow([]);
    const snTitle = wsSn.addRow(["LAMPIRAN DAFTAR SERIAL NUMBER AKTIF (DI GUDANG)"]);
    wsSn.mergeCells(snTitle.number, 1, snTitle.number, 5);
    snTitle.getCell(1).font = { name: "Calibri", size: 12, bold: true, color: { argb: accentArgb } };
    wsSn.addRow([]);

    const snHead = wsSn.addRow(["SKU", "Nama Barang", "Gudang", "Qty SN", "Daftar Serial Number"]);
    snHead.eachCell((cell) => {
      cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: accentArgb } };
    });
    for (const g of serialGroups) {
      const r = wsSn.addRow([g.sku, g.productName, g.warehouseName, g.serials.length, g.serials.join(", ")]);
      r.getCell(4).numFmt = "#,##0";
      r.getCell(5).alignment = { wrapText: true };
    }
    [18, 32, 22, 10, 60].forEach((w, i) => {
      wsSn.getColumn(i + 1).width = w;
    });
  }

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

@Injectable()
export class StockPdfService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly letterheadService: LetterheadService,
  ) {}

  private async collectReportData(
    q: StockExportPdfQuery,
    user: RequestUser,
  ): Promise<{ input: StockPdfBuildInput; filenameBase: string }> {
    const canSeePrice = canSeeModulePrice(user.role, "products");
    const showValuation = Boolean(q.includeValuation) && canSeePrice;
    const includeZero = q.includeZeroStock !== false;
    const includeSerials = Boolean(q.includeSerials);

    const [letterhead, warehouses, products, balances, moves, serials] = await Promise.all([
      this.letterheadService.resolve(),
      this.prisma.main.warehouse.findMany({
        where: {
          status: "AKTIF",
          ...(q.warehouseId ? { id: q.warehouseId } : {}),
        },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
      this.prisma.main.product.findMany({
        where: {
          status: "AKTIF",
          NOT: [{ type: "JASA" }, { type: "NON_MASTER" }, { sku: { startsWith: "SKU-PR-" } }],
          ...(q.categoryId ? { categoryId: q.categoryId } : {}),
          ...(q.itemType === "sn" ? { hasSerial: true } : q.itemType === "non-sn" ? { hasSerial: false } : {}),
        },
        include: { category: { select: { id: true, name: true } } },
        orderBy: [{ name: "asc" }, { sku: "asc" }],
      }),
      this.prisma.main.stockBalance.findMany({
        where: q.warehouseId ? { warehouseId: q.warehouseId } : undefined,
        select: { productId: true, warehouseId: true, qty: true },
      }),
      this.prisma.main.stockMovement.groupBy({
        by: ["productId", "type", "fromWarehouseId", "toWarehouseId"],
        _sum: { qty: true },
        where: q.warehouseId
          ? { OR: [{ fromWarehouseId: q.warehouseId }, { toWarehouseId: q.warehouseId }] }
          : undefined,
      }),
      includeSerials
        ? this.prisma.main.serialUnit.findMany({
            where: {
              status: "DI_GUDANG",
              ...(q.warehouseId ? { warehouseId: q.warehouseId } : {}),
            },
            select: { sn: true, productId: true, warehouseId: true },
            orderBy: { sn: "asc" },
          })
        : Promise.resolve([]),
    ]);

    const whById = new Map(warehouses.map((w) => [w.id, w.name]));
    const searchQ = q.q?.trim().toLowerCase() || "";

    const filteredProducts = products.filter((p) => {
      if (p.description?.includes("Non-Master")) return false;
      if (!searchQ) return true;
      return (
        p.name.toLowerCase().includes(searchQ) ||
        p.sku.toLowerCase().includes(searchQ) ||
        (p.category?.name?.toLowerCase().includes(searchQ) ?? false)
      );
    });
    const productById = new Map(filteredProducts.map((p) => [p.id, p]));

    const moveAgg = new Map<string, { masuk: number; keluar: number }>();
    for (const m of moves) {
      const qty = m._sum?.qty ?? 0;
      if (m.toWarehouseId != null && (m.type === "IN" || m.type === "TRANSFER")) {
        const key = `${m.productId}:${m.toWarehouseId}`;
        const cur = moveAgg.get(key) ?? { masuk: 0, keluar: 0 };
        cur.masuk += qty;
        moveAgg.set(key, cur);
      }
      if (m.fromWarehouseId != null && (m.type === "OUT" || m.type === "TRANSFER")) {
        const key = `${m.productId}:${m.fromWarehouseId}`;
        const cur = moveAgg.get(key) ?? { masuk: 0, keluar: 0 };
        cur.keluar += qty;
        moveAgg.set(key, cur);
      }
    }

    const balanceMap = new Map<string, number>();
    const productHasAnyBalance = new Set<number>();
    for (const b of balances) {
      if (!productById.has(b.productId) || !whById.has(b.warehouseId)) continue;
      balanceMap.set(`${b.productId}:${b.warehouseId}`, b.qty);
      productHasAnyBalance.add(b.productId);
    }

    const rows: StockPdfRow[] = [];
    for (const p of filteredProducts) {
      const unitCost = showValuation ? Number(p.avgCost) || Number(p.purchasePrice) || 0 : 0;
      const productWhIds = warehouses
        .map((w) => w.id)
        .filter((wid) => balanceMap.has(`${p.id}:${wid}`));

      // Jika produk belum punya row StockBalance sama sekali dan includeZero aktif, tampilkan 1 baris saldo 0
      if (productWhIds.length === 0) {
        if (!includeZero) continue;
        const status: StockPdfRow["status"] = "HABIS";
        if (q.lowStockOnly && p.minStock <= 0) continue;
        rows.push({
          sku: p.sku,
          name: p.name,
          category: p.category?.name ?? "-",
          hasSerial: p.hasSerial,
          unit: p.unit || "unit",
          warehouseName: q.warehouseId ? (whById.get(q.warehouseId) ?? "-") : "Belum ada saldo",
          masuk: 0,
          keluar: 0,
          saldo: 0,
          minStock: p.minStock,
          status,
          unitCost,
          totalValue: 0,
        });
        continue;
      }

      for (const wid of productWhIds) {
        const saldo = balanceMap.get(`${p.id}:${wid}`) ?? 0;
        if (!includeZero && saldo <= 0) continue;
        const mv = moveAgg.get(`${p.id}:${wid}`) ?? { masuk: 0, keluar: 0 };
        const status: StockPdfRow["status"] =
          saldo <= 0 ? "HABIS" : p.minStock > 0 && saldo <= p.minStock ? "MENIPIS" : "AMAN";
        if (q.lowStockOnly && status === "AMAN") continue;

        rows.push({
          sku: p.sku,
          name: p.name,
          category: p.category?.name ?? "-",
          hasSerial: p.hasSerial,
          unit: p.unit || "unit",
          warehouseName: whById.get(wid) ?? `Gudang #${wid}`,
          masuk: mv.masuk,
          keluar: mv.keluar,
          saldo,
          minStock: p.minStock,
          status,
          unitCost,
          totalValue: showValuation ? Math.round(saldo * unitCost) : 0,
        });
      }
    }

    // Ringkasan per Gudang
    const whSummaryMap = new Map<string, StockPdfWarehouseSummary>();
    for (const r of rows) {
      const cur = whSummaryMap.get(r.warehouseName) ?? {
        name: r.warehouseName,
        skuCount: 0,
        totalQty: 0,
        lowStockCount: 0,
        totalValue: 0,
      };
      cur.skuCount += 1;
      cur.totalQty += r.saldo;
      if (r.status !== "AMAN") cur.lowStockCount += 1;
      cur.totalValue += r.totalValue;
      whSummaryMap.set(r.warehouseName, cur);
    }

    // Opsional: Kelompokkan SN aktif per Produk + Gudang
    const serialGroups: StockPdfSerialGroup[] = [];
    if (includeSerials && serials.length > 0) {
      const grouped = new Map<string, StockPdfSerialGroup>();
      for (const s of serials) {
        const p = productById.get(s.productId);
        if (!p) continue;
        const whName = s.warehouseId ? (whById.get(s.warehouseId) ?? `Gudang #${s.warehouseId}`) : "-";
        const key = `${p.id}:${whName}`;
        const cur = grouped.get(key) ?? {
          sku: p.sku,
          productName: p.name,
          warehouseName: whName,
          serials: [],
        };
        cur.serials.push(s.sn);
        grouped.set(key, cur);
      }
      serialGroups.push(...grouped.values());
    }

    // Susun ringkasan filter yang aktif
    const filterParts: string[] = [];
    filterParts.push(q.warehouseId ? `Gudang: ${whById.get(q.warehouseId) ?? `#${q.warehouseId}`}` : "Gudang: Semua Gudang");
    if (q.categoryId) {
      const catName = filteredProducts.find((p) => p.categoryId === q.categoryId)?.category?.name;
      filterParts.push(`Kategori: ${catName ?? `#${q.categoryId}`}`);
    }
    if (q.itemType === "sn") filterParts.push("Tipe: Ber-SN");
    else if (q.itemType === "non-sn") filterParts.push("Tipe: Non-SN");
    if (q.lowStockOnly) filterParts.push("Filter: Hanya Stok Menipis / Habis");
    if (searchQ) filterParts.push(`Pencarian: "${q.q?.trim()}"`);

    const customPrinter = q.printedByName?.trim();
    const printedByName = customPrinter || user.name || "Pengguna";
    const input: StockPdfBuildInput = {
      letterhead,
      printedAtWib: formatWibDateTimeIndo(),
      printedByName,
      printedByRole: customPrinter ? undefined : user.role,
      preparedByName: q.preparedByName?.trim() || printedByName,
      preparedByTitle: q.preparedByTitle?.trim() || "PIC Gudang / Admin Persediaan",
      approvedByName: q.approvedByName?.trim() || letterhead.signatoryName || "",
      approvedByTitle: q.approvedByTitle?.trim() || letterhead.signatoryTitle || "Direktur",
      signCity: q.signCity?.trim() || letterhead.city || "Bekasi",
      filterSummary: filterParts.join("  ·  "),
      showValuation,
      rows,
      warehouseSummaries: Array.from(whSummaryMap.values()),
      serialGroups,
    };

    const dateStamp = toWibDateIso();
    const whSlug = q.warehouseId
      ? `-${(whById.get(q.warehouseId) ?? "gudang").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`
      : "";
    return {
      input,
      filenameBase: `laporan-data-gudang${whSlug}-${dateStamp}`,
    };
  }

  async generateReportPdf(
    q: StockExportPdfQuery,
    user: RequestUser,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const { input, filenameBase } = await this.collectReportData(q, user);
    const docDef = buildStockReportDocDefinition(input);
    const buffer = await renderPdf(docDef);
    return { buffer, filename: `${filenameBase}.pdf` };
  }

  async generateReportExcel(
    q: StockExportPdfQuery,
    user: RequestUser,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const { input, filenameBase } = await this.collectReportData(q, user);
    const buffer = await buildStockReportExcelBuffer(input);
    return { buffer, filename: `${filenameBase}.xlsx` };
  }
}
