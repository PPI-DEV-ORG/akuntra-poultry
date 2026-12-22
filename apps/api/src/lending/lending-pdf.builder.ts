import ExcelJS from "exceljs";
import { renderPdf } from "../common/pdf.js";
import {
  applyExcelLetterhead,
  buildPdfLetterhead,
  INK_HEX,
  LINE_HEX,
  resolveThemeColors,
  type ResolvedLetterhead,
} from "../common/letterhead/letterhead.service.js";
import { toWibDateIso } from "../common/utils/wib.js";

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draf",
  PENDING_APPROVAL: "Menunggu Persetujuan",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  ON_LOAN: "Dipinjam",
  OVERDUE: "Terlambat",
  PARTIALLY_RETURNED: "Kembali Sebagian",
  RETURNED: "Selesai / Dikembalikan",
  LOST_DAMAGED: "Hilang / Rusak",
  CANCELLED: "Dibatalkan",
};

const CONDITION_LABEL: Record<string, string> = {
  BAIK: "Baik",
  RUSAK_RINGAN: "Rusak Ringan",
  RUSAK_BERAT: "Rusak Berat",
  HILANG: "Hilang",
};

function fmtDate(d?: Date | string | null): string {
  if (!d) return "-";
  const iso = typeof d === "string" ? d.slice(0, 10) : toWibDateIso(d);
  const [y, m, day] = iso.split("-");
  return `${day}/${m}/${y}`;
}

export async function buildLendingReceiptPdf(tx: any, lh: ResolvedLetterhead): Promise<Buffer> {
  const { content: headerContent, images } = buildPdfLetterhead(lh);
  const { accentHex, panelHex } = resolveThemeColors(lh);
  const title = lh.docTitle?.trim() || "FORM PEMINJAMAN & SERAH TERIMA BARANG";

  const itemRows = (tx.items ?? []).map((it: any, idx: number) => [
    { text: String(idx + 1), alignment: "center", fontSize: 8.5 },
    { text: it.product?.sku || "-", fontSize: 8.5 },
    {
      text: `${it.product?.name || "-"}${it.product?.brand ? ` (${it.product.brand})` : ""}`,
      fontSize: 8.5,
      bold: true,
    },
    { text: it.serialNumber || it.serialUnit?.sn || "-", fontSize: 8 },
    { text: it.warehouse?.name || tx.warehouse?.name || "-", fontSize: 8 },
    { text: `${it.qtyBorrowed} ${it.product?.unit || "unit"}`, alignment: "right", fontSize: 8.5 },
    { text: CONDITION_LABEL[it.conditionOut] || it.conditionOut || "Baik", alignment: "center", fontSize: 8 },
  ]);

  const noteLines = (lh.defaultNote || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const docDefinition: Record<string, unknown> = {
    pageSize: "A4",
    pageMargins: [32, 28, 32, 32],
    ...(Object.keys(images).length > 0 ? { images } : {}),
    content: [
      ...headerContent,
      {
        text: title,
        fontSize: 14,
        bold: true,
        alignment: "center",
        color: accentHex,
        margin: [0, 4, 0, 8],
      },
      {
        table: {
          widths: ["*", "*"],
          body: [
            [
              {
                text: "INFORMASI TRANSAKSI",
                bold: true,
                fontSize: 8.5,
                fillColor: panelHex,
                color: accentHex,
                margin: [6, 4, 6, 4],
              },
              {
                text: "DATA PEMINJAM",
                bold: true,
                fontSize: 8.5,
                fillColor: panelHex,
                color: accentHex,
                margin: [6, 4, 6, 4],
              },
            ],
            [
              {
                stack: [
                  { text: `No. Peminjaman: ${tx.loanNumber}`, fontSize: 8.5, bold: true },
                  { text: `Status: ${STATUS_LABEL[tx.status] || tx.status}`, fontSize: 8.5 },
                  { text: `Tanggal Pinjam: ${fmtDate(tx.loanDate)}`, fontSize: 8.5 },
                  { text: `Jatuh Tempo: ${fmtDate(tx.dueDate)}`, fontSize: 8.5, bold: true },
                  { text: `Gudang Asal: ${tx.warehouse?.name || "-"}`, fontSize: 8.5 },
                ],
                margin: [6, 5, 6, 5],
              },
              {
                stack: [
                  { text: `Kategori: ${tx.borrowerType === "INTERNAL" ? "Internal (Karyawan)" : "Eksternal"}`, fontSize: 8.5 },
                  { text: `Nama Peminjam: ${tx.borrowerName}`, fontSize: 8.5, bold: true },
                  ...(tx.borrowerOrg ? [{ text: `Instansi/Divisi: ${tx.borrowerOrg}`, fontSize: 8.5 }] : []),
                  { text: `Kontak PIC: ${tx.picContact || "-"}`, fontSize: 8.5 },
                  { text: `Lokasi Penggunaan: ${tx.usageLocation || "-"}`, fontSize: 8.5 },
                ],
                margin: [6, 5, 6, 5],
              },
            ],
          ],
        },
        layout: {
          hLineWidth: () => 0.7,
          vLineWidth: () => 0.7,
          hLineColor: () => LINE_HEX,
          vLineColor: () => LINE_HEX,
        },
        margin: [0, 0, 0, 8],
      },
      {
        text: [
          { text: "Tujuan Peminjaman: ", bold: true, fontSize: 9, color: INK_HEX },
          { text: tx.purpose || "-", fontSize: 9, color: INK_HEX },
        ],
        margin: [0, 0, 0, 8],
      },
      {
        table: {
          headerRows: 1,
          widths: [22, 68, "*", 78, 72, 48, 52],
          body: [
            [
              { text: "No", bold: true, fontSize: 8.5, color: "#ffffff", fillColor: accentHex, alignment: "center" },
              { text: "SKU", bold: true, fontSize: 8.5, color: "#ffffff", fillColor: accentHex },
              { text: "Nama Barang", bold: true, fontSize: 8.5, color: "#ffffff", fillColor: accentHex },
              { text: "Serial Number", bold: true, fontSize: 8.5, color: "#ffffff", fillColor: accentHex },
              { text: "Gudang", bold: true, fontSize: 8.5, color: "#ffffff", fillColor: accentHex },
              { text: "Qty", bold: true, fontSize: 8.5, color: "#ffffff", fillColor: accentHex, alignment: "right" },
              { text: "Kondisi", bold: true, fontSize: 8.5, color: "#ffffff", fillColor: accentHex, alignment: "center" },
            ],
            ...itemRows,
          ],
        },
        layout: {
          hLineWidth: () => 0.6,
          vLineWidth: () => 0.6,
          hLineColor: () => LINE_HEX,
          vLineColor: () => LINE_HEX,
          paddingLeft: () => 4,
          paddingRight: () => 4,
          paddingTop: () => 4,
          paddingBottom: () => 4,
        },
        margin: [0, 0, 0, 10],
      },
      ...(tx.handoverNotes
        ? [
            {
              text: [
                { text: "Catatan Serah Terima: ", bold: true, fontSize: 8.5 },
                { text: tx.handoverNotes, fontSize: 8.5 },
              ],
              margin: [0, 0, 0, 8],
            },
          ]
        : []),
      ...(noteLines.length > 0
        ? [
            { text: "Ketentuan Peminjaman:", bold: true, fontSize: 9, color: accentHex, margin: [0, 4, 0, 3] },
            { ol: noteLines, fontSize: 8.2, color: INK_HEX, margin: [0, 0, 0, 10] },
          ]
        : [
            {
              text: "Peminjam bertanggung jawab penuh atas keamanan, kelengkapan, dan pengembalian barang sesuai tanggal jatuh tempo dalam kondisi baik.",
              fontSize: 8.5,
              italics: true,
              color: INK_HEX,
              margin: [0, 2, 0, 12],
            },
          ]),
      {
        table: {
          widths: ["*", "*", "*"],
          body: [
            [
              { text: "Diserahkan Oleh (Gudang)", alignment: "center", bold: true, fontSize: 8.5 },
              { text: "Disetujui Oleh", alignment: "center", bold: true, fontSize: 8.5 },
              { text: "Diterima Oleh (Peminjam)", alignment: "center", bold: true, fontSize: 8.5 },
            ],
            [
              { text: "\n\n\n\n", fontSize: 8.5 },
              { text: "\n\n\n\n", fontSize: 8.5 },
              { text: "\n\n\n\n", fontSize: 8.5 },
            ],
            [
              { text: `(${tx.handoverBy?.name || "Admin Gudang"})`, alignment: "center", fontSize: 8.5 },
              { text: `(${tx.approvedBy?.name || "Approver"})`, alignment: "center", fontSize: 8.5 },
              { text: `(${tx.picName || tx.borrowerName})`, alignment: "center", fontSize: 8.5 },
            ],
          ],
        },
        layout: "noBorders",
        unbreakable: true,
      },
    ],
  };

  return renderPdf(docDefinition);
}

export async function buildLendingReportPdf(rows: any[], lh: ResolvedLetterhead): Promise<Buffer> {
  const { content: headerContent, images } = buildPdfLetterhead(lh, 770);
  const { accentHex } = resolveThemeColors(lh);

  const tableBody = [
    [
      { text: "No. Pinjam", bold: true, fontSize: 8, color: "#ffffff", fillColor: accentHex },
      { text: "Peminjam", bold: true, fontSize: 8, color: "#ffffff", fillColor: accentHex },
      { text: "Tipe", bold: true, fontSize: 8, color: "#ffffff", fillColor: accentHex },
      { text: "Gudang", bold: true, fontSize: 8, color: "#ffffff", fillColor: accentHex },
      { text: "Tgl Pinjam", bold: true, fontSize: 8, color: "#ffffff", fillColor: accentHex },
      { text: "Jatuh Tempo", bold: true, fontSize: 8, color: "#ffffff", fillColor: accentHex },
      { text: "Jml Item", bold: true, fontSize: 8, color: "#ffffff", fillColor: accentHex, alignment: "right" },
      { text: "Status", bold: true, fontSize: 8, color: "#ffffff", fillColor: accentHex },
    ],
    ...rows.map((r) => [
      { text: r.loanNumber, fontSize: 8, bold: true },
      { text: r.borrowerName, fontSize: 8 },
      { text: r.borrowerType, fontSize: 8 },
      { text: r.warehouse?.name || "-", fontSize: 8 },
      { text: fmtDate(r.loanDate), fontSize: 8 },
      { text: fmtDate(r.dueDate), fontSize: 8 },
      { text: String((r.items ?? []).reduce((s: number, i: any) => s + Number(i.qtyBorrowed || 0), 0)), fontSize: 8, alignment: "right" },
      { text: STATUS_LABEL[r.status] || r.status, fontSize: 8 },
    ]),
  ];

  return renderPdf({
    pageSize: "A4",
    pageOrientation: "landscape",
    pageMargins: [28, 24, 28, 24],
    ...(Object.keys(images).length > 0 ? { images } : {}),
    content: [
      ...headerContent,
      { text: "LAPORAN RIWAYAT PEMINJAMAN BARANG", fontSize: 13, bold: true, alignment: "center", color: accentHex, margin: [0, 4, 0, 2] },
      { text: `Dicetak pada ${fmtDate(new Date())} (WIB) · Total ${rows.length} transaksi`, fontSize: 8.5, alignment: "center", margin: [0, 0, 0, 8] },
      {
        table: { headerRows: 1, widths: [95, "*", 58, 95, 62, 62, 48, 85], body: tableBody },
        layout: {
          hLineWidth: () => 0.5,
          vLineWidth: () => 0.5,
          hLineColor: () => LINE_HEX,
          vLineColor: () => LINE_HEX,
          paddingLeft: () => 4,
          paddingRight: () => 4,
          paddingTop: () => 3,
          paddingBottom: () => 3,
        },
      },
    ],
  });
}

export async function buildLendingReportExcel(rows: any[], lh: ResolvedLetterhead): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Riwayat Peminjaman");
  applyExcelLetterhead(wb, ws, lh, 9);

  const { accentArgb } = resolveThemeColors(lh);
  ws.mergeCells("A6:I6");
  const titleCell = ws.getCell("A6");
  titleCell.value = "LAPORAN RIWAYAT PEMINJAMAN BARANG";
  titleCell.font = { name: "Calibri", size: 13, bold: true, color: { argb: accentArgb } };
  titleCell.alignment = { horizontal: "center" };

  const headers = [
    "No. Pinjam",
    "Tipe",
    "Peminjam",
    "Kontak PIC",
    "Gudang",
    "Tgl Pinjam",
    "Jatuh Tempo",
    "Total Qty",
    "Status",
  ];
  const headerRow = ws.getRow(8);
  headers.forEach((h, idx) => {
    const c = headerRow.getCell(idx + 1);
    c.value = h;
    c.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: accentArgb } };
  });

  rows.forEach((r, idx) => {
    const row = ws.getRow(9 + idx);
    const totalQty = (r.items ?? []).reduce((s: number, i: any) => s + Number(i.qtyBorrowed || 0), 0);
    row.values = [
      r.loanNumber,
      r.borrowerType,
      r.borrowerName,
      r.picContact,
      r.warehouse?.name || "-",
      fmtDate(r.loanDate),
      fmtDate(r.dueDate),
      totalQty,
      STATUS_LABEL[r.status] || r.status,
    ];
  });

  ws.columns = [
    { width: 20 },
    { width: 12 },
    { width: 24 },
    { width: 18 },
    { width: 22 },
    { width: 13 },
    { width: 13 },
    { width: 11 },
    { width: 20 },
  ];

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}
