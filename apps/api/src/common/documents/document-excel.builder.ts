import ExcelJS from "exceljs";
import {
  applyExcelLetterhead,
  LINE_ARGB,
  resolveThemeColors,
  type ResolvedLetterhead,
} from "../letterhead/letterhead.service.js";
import {
  calcFinancials,
  defaultShowSerialColumn,
  DOC_TITLES,
  formatWibDateIndo,
  isPricedDoc,
  type DocumentSignatureDto,
  type GenerateDocumentDto,
} from "./document-types.js";
import { terbilangRupiah } from "./terbilang.js";

function colLetter(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const rem = (x - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: LINE_ARGB } },
  bottom: { style: "thin", color: { argb: LINE_ARGB } },
  left: { style: "thin", color: { argb: LINE_ARGB } },
  right: { style: "thin", color: { argb: LINE_ARGB } },
};

const FONT_REG: Partial<ExcelJS.Font> = { name: "Calibri", size: 10, color: { argb: "FF1B1F33" } };
const FONT_BOLD: Partial<ExcelJS.Font> = { name: "Calibri", size: 10, bold: true, color: { argb: "FF1B1F33" } };
const RP_FMT = '"Rp "#,##0';

function defaultExcelSignatures(dto: GenerateDocumentDto, companyName: string): DocumentSignatureDto[] {
  if (dto.signatures && dto.signatures.length > 0) return dto.signatures.slice(0, 4);
  switch (dto.docType) {
    case "serah-terima":
      return [
        { heading: "PIHAK PERTAMA", subtitle: "Yang Menyerahkan", company: companyName },
        { heading: "PIHAK KEDUA", subtitle: "Yang Menerima", company: dto.partyRight?.company || "" },
        { heading: "Mengetahui", company: companyName },
      ];
    case "surat-jalan": {
      const driver = dto.driver?.trim() || "";
      return [
        { heading: "Dikeluarkan oleh", subtitle: "Gudang", company: companyName },
        ...(driver ? [{ heading: "Dikirim oleh", subtitle: driver }] : []),
        { heading: "Diterima oleh", subtitle: "Stempel & tanggal terima" },
      ];
    }
    case "penawaran":
      return [{ heading: "Hormat kami", title: "Sales", company: companyName }];
    case "invoice":
      return [{ heading: "Hormat kami", company: companyName }];
    case "po":
      return [
        { heading: "Dibuat oleh", title: "Procurement", company: companyName },
        { heading: "Disetujui oleh", title: "Finance", company: companyName },
      ];
    case "so":
      return [
        { heading: "Diterbitkan oleh", company: companyName },
        { heading: "Disetujui oleh", company: dto.partyLeft?.company || "" },
      ];
    case "transfer":
      return [
        { heading: "Dibuat oleh" },
        { heading: "Dikirim oleh", subtitle: "Gudang asal" },
        { heading: "Diterima oleh", subtitle: "Gudang tujuan" },
        { heading: "Disetujui oleh" },
      ];
  }
}

/** Render dokumen terstandar menjadi Buffer XLSX (ExcelJS) dengan kop resmi, rumus aktif, dan print setup A4. */
export async function buildUnifiedDocumentExcel(
  dto: GenerateDocumentDto,
  lh: ResolvedLetterhead,
): Promise<Buffer> {
  const { accentArgb, panelArgb } = resolveThemeColors(lh);
  const fontAccentBold: Partial<ExcelJS.Font> = { name: "Calibri", size: 10.5, bold: true, color: { argb: accentArgb } };
  const wb = new ExcelJS.Workbook();
  wb.calcProperties.fullCalcOnLoad = true;
  const title = DOC_TITLES[dto.docType];
  const ws = wb.addWorksheet(title.slice(0, 31), {
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9, // A4
      orientation: "portrait",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.45, header: 0.2, footer: 0.2 },
    },
  });

  const showSn = dto.showSerialColumn ?? defaultShowSerialColumn(dto.docType, dto.items);
  const priced = isPricedDoc(dto.docType);
  const hasSku = dto.docType === "po" || dto.docType === "transfer";

  type ColDef = { header: string; width: number; key: string };
  const cols: ColDef[] = [{ header: "No.", width: 6, key: "no" }];
  if (hasSku) cols.push({ header: "Kode/SKU", width: 15, key: "sku" });
  cols.push({
    header: dto.docType === "penawaran" || dto.docType === "invoice" ? "Deskripsi" : "Deskripsi Barang",
    width: showSn ? 34 : 44,
    key: "desc",
  });
  if (showSn) cols.push({ header: "Serial Number", width: 22, key: "sn" });
  cols.push({ header: "Qty", width: 9, key: "qty" });
  cols.push({ header: "Satuan", width: 11, key: "unit" });
  if (priced) {
    cols.push({ header: "Harga Satuan (Rp)", width: 18, key: "price" });
    cols.push({ header: "Jumlah (Rp)", width: 19, key: "total" });
  } else if (dto.docType === "surat-jalan") {
    cols.push({ header: "Keterangan", width: 22, key: "remark" });
  } else {
    cols.push({ header: "Kondisi", width: 16, key: "condition" });
  }

  ws.columns = cols.map((c) => ({ key: c.key, width: c.width }));
  const colCount = cols.length;
  const lastCol = colLetter(colCount);

  // 1. Kop Surat di baris 1..4
  applyExcelLetterhead(wb, ws, lh, colCount);

  // 2. Judul Dokumen
  let row = 6;
  ws.mergeCells(`A${row}:${lastCol}${row}`);
  const titleCell = ws.getCell(`A${row}`);
  titleCell.value = title;
  titleCell.font = { name: "Calibri", size: 14, bold: true, color: { argb: accentArgb } };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(row).height = 24;
  row += 2;

  const city = dto.city?.trim() || lh.city || "Bekasi";
  const dateDisplay = dto.dateText?.trim()
    ? dto.dateText.trim().includes(",")
      ? dto.dateText.trim()
      : `${city}, ${formatWibDateIndo(dto.dateText)}`
    : `${city}, ${formatWibDateIndo()}`;

  const addMetaRow = (label: string, val?: string) => {
    ws.mergeCells(`A${row}:B${row}`);
    ws.mergeCells(`C${row}:${lastCol}${row}`);
    ws.getCell(`A${row}`).value = label;
    ws.getCell(`A${row}`).font = FONT_BOLD;
    ws.getCell(`C${row}`).value = val?.trim() || "-";
    ws.getCell(`C${row}`).font = FONT_REG;
    row++;
  };

  addMetaRow("Nomor", dto.docNumber);
  addMetaRow("Tanggal", dateDisplay);

  const mid = Math.max(2, Math.floor(colCount / 2));
  const midLeftEnd = colLetter(mid);
  const midRightStart = colLetter(mid + 1);

  const addTwoColBox = (leftHeader: string, leftLines: string[], rightHeader: string, rightLines: string[]) => {
    row++;
    ws.mergeCells(`A${row}:${midLeftEnd}${row}`);
    ws.mergeCells(`${midRightStart}${row}:${lastCol}${row}`);
    const lhCell = ws.getCell(`A${row}`);
    const rhCell = ws.getCell(`${midRightStart}${row}`);
    lhCell.value = leftHeader;
    rhCell.value = rightHeader;
    for (const c of [lhCell, rhCell]) {
      c.font = FONT_BOLD;
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: panelArgb } };
    }
    for (let c = 1; c <= colCount; c++) ws.getCell(row, c).border = THIN_BORDER;
    row++;

    const maxLines = Math.max(leftLines.length, rightLines.length);
    for (let i = 0; i < maxLines; i++) {
      ws.mergeCells(`A${row}:${midLeftEnd}${row}`);
      ws.mergeCells(`${midRightStart}${row}:${lastCol}${row}`);
      ws.getCell(`A${row}`).value = leftLines[i] ?? "";
      ws.getCell(`A${row}`).font = FONT_REG;
      ws.getCell(`${midRightStart}${row}`).value = rightLines[i] ?? "";
      ws.getCell(`${midRightStart}${row}`).font = FONT_REG;
      for (let c = 1; c <= colCount; c++) ws.getCell(row, c).border = THIN_BORDER;
      row++;
    }
  };

  // Info pihak per jenis dokumen
  if (dto.docType === "serah-terima") {
    addTwoColBox(
      "PIHAK PERTAMA (Yang Menyerahkan)",
      [
        `Perusahaan: ${dto.partyLeft?.company || lh.companyName}`,
        `Nama PIC: ${dto.partyLeft?.pic || "-"}`,
        `Jabatan: ${dto.partyLeft?.title || "-"}`,
      ],
      "PIHAK KEDUA (Yang Menerima)",
      [
        `Perusahaan: ${dto.partyRight?.company || "-"}`,
        `Nama PIC: ${dto.partyRight?.pic || "-"}`,
        `Jabatan: ${dto.partyRight?.title || "-"}`,
      ],
    );
    addTwoColBox(
      "Proyek",
      [`Nama proyek: ${dto.projectName || "-"}`],
      "Dokumen",
      [`${dto.refPoLabel?.trim() || "Ref. SO"}: ${dto.refPoNumber || "-"}`],
    );
  } else if (dto.docType === "surat-jalan") {
    const shippingMeta = [`${dto.refPoLabel?.trim() || "Ref. SO"}: ${dto.refPoNumber || "-"}`];
    if (dto.vehicle?.trim()) shippingMeta.push(`Kendaraan / No. polisi: ${dto.vehicle}`);
    if (dto.driver?.trim()) shippingMeta.push(`Pengemudi/Kurir: ${dto.driver}`);
    addTwoColBox(
      "Dikirim kepada",
      [
        `Nama: ${dto.partyLeft?.company || "-"}`,
        `Alamat: ${dto.partyLeft?.address || "-"}`,
        `Telp/PIC: ${[dto.partyLeft?.pic, dto.partyLeft?.phone].filter(Boolean).join(" / ") || "-"}`,
      ],
      "Pengiriman",
      shippingMeta,
    );
  } else if (dto.docType === "penawaran") {
    if (dto.validUntil?.trim()) addMetaRow("Berlaku hingga", dto.validUntil);
    addMetaRow("Kepada Yth.", dto.partyLeft?.company || "-");
    if (dto.partyLeft?.pic?.trim()) addMetaRow("Up.", dto.partyLeft.pic);
    addMetaRow("Alamat", dto.partyLeft?.address || "Di Tempat");
    addMetaRow("Perihal", dto.subject || "Penawaran Harga");
  } else if (dto.docType === "po") {
    if (dto.refVendorQuote?.trim()) addMetaRow("Ref. Penawaran Vendor", dto.refVendorQuote);
    addTwoColBox(
      "Kepada (Vendor)",
      [
        `Nama: ${dto.partyLeft?.company || "-"}`,
        `Alamat: ${dto.partyLeft?.address || "-"}`,
        `Telp/PIC: ${[dto.partyLeft?.pic, dto.partyLeft?.phone].filter(Boolean).join(" / ") || "-"}`,
      ],
      "Dikirim ke",
      [
        `Lokasi: ${dto.partyRight?.company || lh.companyName}`,
        `Alamat: ${dto.partyRight?.address || lh.address || "-"}`,
        `PIC penerima: ${dto.partyRight?.pic || "-"}`,
      ],
    );
  } else if (dto.docType === "invoice") {
    if (dto.dueDate?.trim()) addMetaRow("Jatuh tempo", dto.dueDate);
    if (dto.refPoNumber?.trim()) addMetaRow(dto.refPoLabel?.trim() || "Ref. SO", dto.refPoNumber);
    if (dto.refDeliveryNumber?.trim()) addMetaRow("Ref. Surat Jalan", dto.refDeliveryNumber);
    addMetaRow("Ditagihkan kepada", dto.partyLeft?.company || "-");
    if (dto.partyLeft?.pic?.trim()) addMetaRow("Up.", dto.partyLeft.pic);
    addMetaRow("Alamat / NPWP", [dto.partyLeft?.address, dto.partyLeft?.npwp ? `NPWP: ${dto.partyLeft.npwp}` : ""].filter(Boolean).join(" | ") || "-");
  } else if (dto.docType === "transfer") {
    if (dto.transferReason?.trim()) addMetaRow("Alasan transfer", dto.transferReason);
    addTwoColBox(
      "Gudang asal",
      [
        `Nama gudang: ${dto.partyLeft?.company || "-"}`,
        `Alamat: ${dto.partyLeft?.address || "-"}`,
        `PIC: ${dto.partyLeft?.pic || "-"}`,
      ],
      "Gudang tujuan",
      [
        `Nama gudang: ${dto.partyRight?.company || "-"}`,
        `Alamat: ${dto.partyRight?.address || "-"}`,
        `PIC: ${dto.partyRight?.pic || "-"}`,
      ],
    );
  } else if (dto.docType === "so") {
    if (dto.refPoNumber?.trim()) addMetaRow("Ref. PO / Penawaran", dto.refPoNumber);
    addTwoColBox(
      "Pelanggan",
      [
        `Nama: ${dto.partyLeft?.company || "-"}`,
        `Alamat: ${dto.partyLeft?.address || "-"}`,
        `Telp/PIC: ${[dto.partyLeft?.pic, dto.partyLeft?.phone].filter(Boolean).join(" / ") || "-"}`,
      ],
      "Informasi Pesanan",
      [
        `Proyek: ${dto.projectName || "-"}`,
        `Syarat Pembayaran: ${dto.paymentTerms || "-"}`,
        `Perkiraan Kirim: ${dto.deliveryDate || "-"}`,
      ],
    );
  }

  // 3. Tabel Item
  row++;
  const tableHeaderRow = row;
  ws.pageSetup.printTitlesRow = `${tableHeaderRow}:${tableHeaderRow}`;
  ws.getRow(tableHeaderRow).height = 22;
  cols.forEach((col, i) => {
    const cell = ws.getCell(tableHeaderRow, i + 1);
    cell.value = col.header;
    cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: accentArgb } };
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = {
      top: { style: "thin", color: { argb: accentArgb } },
      bottom: { style: "thin", color: { argb: accentArgb } },
      left: { style: "thin", color: { argb: accentArgb } },
      right: { style: "thin", color: { argb: accentArgb } },
    };
  });
  row++;

  const qtyColIdx = cols.findIndex((c) => c.key === "qty") + 1;
  const priceColIdx = cols.findIndex((c) => c.key === "price") + 1;
  const totalColIdx = cols.findIndex((c) => c.key === "total") + 1;
  const qtyColL = colLetter(qtyColIdx);
  const priceColL = priceColIdx > 0 ? colLetter(priceColIdx) : "";
  const totalColL = totalColIdx > 0 ? colLetter(totalColIdx) : "";

  const firstItemRow = row;
  const items = dto.items.length > 0 ? dto.items : [{ description: "", qty: 0, unit: "" }];
  const fin = priced ? calcFinancials(dto) : null;

  items.forEach((it, idx) => {
    cols.forEach((col, cIdx) => {
      const cell = ws.getCell(row, cIdx + 1);
      cell.font = FONT_REG;
      cell.border = THIN_BORDER;
      cell.alignment = { vertical: "top", wrapText: true };

      if (col.key === "no") {
        cell.value = idx + 1;
        cell.alignment = { horizontal: "center", vertical: "top" };
      } else if (col.key === "sku") {
        cell.value = it.sku?.trim() || "";
      } else if (col.key === "desc") {
        cell.value = it.description || "";
      } else if (col.key === "sn") {
        // Kolom SN tetap tampil, bila kosong dibiarkan kosong.
        cell.value = it.serialNumber?.trim() || "";
      } else if (col.key === "qty") {
        cell.value = Number(it.qty) || 0;
        cell.alignment = { horizontal: "right", vertical: "top" };
      } else if (col.key === "unit") {
        cell.value = it.unit?.trim() || "";
        cell.alignment = { horizontal: "center", vertical: "top" };
      } else if (col.key === "price") {
        cell.value = Number(it.unitPrice) || 0;
        cell.numFmt = RP_FMT;
        cell.alignment = { horizontal: "right", vertical: "top" };
      } else if (col.key === "total") {
        const lineDisc = Math.max(0, Number(it.discount) || 0);
        const formula =
          lineDisc > 0
            ? `MAX(0,${qtyColL}${row}*${priceColL}${row}-${lineDisc})`
            : `${qtyColL}${row}*${priceColL}${row}`;
        cell.value = { formula, result: fin?.lineTotals[idx] ?? 0 };
        cell.numFmt = RP_FMT;
        cell.alignment = { horizontal: "right", vertical: "top" };
      } else if (col.key === "remark") {
        cell.value = it.remark?.trim() || it.condition?.trim() || "";
      } else if (col.key === "condition") {
        cell.value = it.condition?.trim() || it.remark?.trim() || "";
        cell.alignment = { horizontal: "center", vertical: "top" };
      }
    });
    row++;
  });
  const lastItemRow = row - 1;

  // 4. Ringkasan Keuangan (dengan rumus Excel aktif)
  if (priced && fin) {
    const labelCol = colLetter(totalColIdx - 1);
    const subRow = row;
    ws.getCell(`${labelCol}${row}`).value = "Subtotal";
    ws.getCell(`${labelCol}${row}`).font = FONT_BOLD;
    ws.getCell(`${labelCol}${row}`).alignment = { horizontal: "right" };
    ws.getCell(`${totalColL}${row}`).value = {
      formula: `SUM(${totalColL}${firstItemRow}:INDEX(${totalColL}:${totalColL},ROW()-1))`,
      result: fin.subtotal,
    };
    ws.getCell(`${totalColL}${row}`).font = FONT_BOLD;
    ws.getCell(`${totalColL}${row}`).numFmt = RP_FMT;
    row++;

    let discRow: number | null = null;
    if (fin.discount > 0) {
      discRow = row;
      ws.getCell(`${labelCol}${row}`).value = "Diskon (Rp)";
      ws.getCell(`${labelCol}${row}`).font = FONT_REG;
      ws.getCell(`${labelCol}${row}`).alignment = { horizontal: "right" };
      ws.getCell(`${totalColL}${row}`).value = fin.discount;
      ws.getCell(`${totalColL}${row}`).numFmt = RP_FMT;
      row++;
    }

    const baseExpr = discRow ? `MAX(0,${totalColL}${subRow}-${totalColL}${discRow})` : `${totalColL}${subRow}`;
    const ppnRow = row;
    ws.getCell(`${labelCol}${row}`).value =
      fin.ppnRate > 0 ? `PPN ${fin.ppnRate}%${dto.ppnIncluded ? " (Sudah Termasuk)" : ""}` : "PPN";
    ws.getCell(`${labelCol}${row}`).font = FONT_REG;
    ws.getCell(`${labelCol}${row}`).alignment = { horizontal: "right" };
    ws.getCell(`${totalColL}${row}`).value =
      fin.ppnRate > 0
        ? {
            formula: dto.ppnIncluded
              ? `ROUND(${baseExpr}*${fin.ppnRate}/(100+${fin.ppnRate}),0)`
              : `ROUND(${baseExpr}*${fin.ppnRate}/100,0)`,
            result: fin.ppnAmount,
          }
        : 0;
    ws.getCell(`${totalColL}${row}`).numFmt = RP_FMT;
    row++;

    let pphRow: number | null = null;
    if (fin.pphAmount > 0) {
      pphRow = row;
      ws.getCell(`${labelCol}${row}`).value = dto.pphLabel?.trim() || "Potongan PPh";
      ws.getCell(`${labelCol}${row}`).font = FONT_REG;
      ws.getCell(`${labelCol}${row}`).alignment = { horizontal: "right" };
      ws.getCell(`${totalColL}${row}`).value = fin.pphAmount;
      ws.getCell(`${totalColL}${row}`).numFmt = RP_FMT;
      row++;
    }

    const gtFormula = `${baseExpr}${dto.ppnIncluded ? "" : `+${totalColL}${ppnRow}`}${pphRow ? `-${totalColL}${pphRow}` : ""}`;
    ws.getCell(`${labelCol}${row}`).value = "TOTAL (Rp)";
    ws.getCell(`${labelCol}${row}`).font = fontAccentBold;
    ws.getCell(`${labelCol}${row}`).alignment = { horizontal: "right" };
    ws.getCell(`${labelCol}${row}`).fill = { type: "pattern", pattern: "solid", fgColor: { argb: panelArgb } };
    ws.getCell(`${totalColL}${row}`).value = { formula: gtFormula, result: fin.grandTotal };
    ws.getCell(`${totalColL}${row}`).font = fontAccentBold;
    ws.getCell(`${totalColL}${row}`).numFmt = RP_FMT;
    ws.getCell(`${totalColL}${row}`).fill = { type: "pattern", pattern: "solid", fgColor: { argb: panelArgb } };
    row++;

    if (dto.dpLabel?.trim() && Number(dto.dpAmount) > 0) {
      ws.getCell(`${labelCol}${row}`).value = dto.dpLabel.trim();
      ws.getCell(`${labelCol}${row}`).font = FONT_BOLD;
      ws.getCell(`${labelCol}${row}`).alignment = { horizontal: "right" };
      ws.getCell(`${totalColL}${row}`).value = Number(dto.dpAmount);
      ws.getCell(`${totalColL}${row}`).font = FONT_BOLD;
      ws.getCell(`${totalColL}${row}`).numFmt = RP_FMT;
      row++;
    }

    if (dto.docType === "penawaran" || dto.docType === "invoice" || dto.docType === "so") {
      row++;
      ws.mergeCells(`A${row}:${lastCol}${row}`);
      ws.getCell(`A${row}`).value = `Terbilang: ${dto.terbilangText?.trim() || terbilangRupiah(fin.grandTotal)}`;
      ws.getCell(`A${row}`).font = { name: "Calibri", size: 10, italic: true, color: { argb: "FF1B1F33" } };
      row++;
    }
  }

  // 5. Catatan / Ketentuan / Info Pembayaran
  row++;
  if (dto.docType === "invoice") {
    ws.mergeCells(`A${row}:${lastCol}${row}`);
    ws.getCell(`A${row}`).value = "Informasi Pembayaran";
    ws.getCell(`A${row}`).font = fontAccentBold;
    row++;
    ws.mergeCells(`A${row}:${lastCol}${row}`);
    ws.getCell(`A${row}`).value = `Mohon transfer ke Bank ${dto.bankName?.trim() || lh.bankName || "-"}, No. rekening ${dto.bankAccount?.trim() || lh.bankAccount || "-"}, a.n. ${dto.bankHolder?.trim() || lh.bankHolder || lh.companyName}. Cantumkan nomor invoice pada berita transfer.`;
    ws.getCell(`A${row}`).font = FONT_REG;
    ws.getCell(`A${row}`).alignment = { wrapText: true };
    ws.getRow(row).height = 26;
    row++;
  }

  const notesList = (dto.notes ?? []).map((n) => n.trim()).filter(Boolean);
  if (notesList.length > 0) {
    ws.mergeCells(`A${row}:${lastCol}${row}`);
    ws.getCell(`A${row}`).value =
      dto.docType === "penawaran" || dto.docType === "po" ? "Syarat dan Ketentuan" : "Catatan";
    ws.getCell(`A${row}`).font = fontAccentBold;
    row++;
    notesList.forEach((n, idx) => {
      ws.mergeCells(`A${row}:${lastCol}${row}`);
      ws.getCell(`A${row}`).value = `${idx + 1}. ${n}`;
      ws.getCell(`A${row}`).font = FONT_REG;
      ws.getCell(`A${row}`).alignment = { wrapText: true };
      row++;
    });
  } else if (dto.noteText?.trim()) {
    ws.mergeCells(`A${row}:${lastCol}${row}`);
    ws.getCell(`A${row}`).value = `Catatan: ${dto.noteText.trim()}`;
    ws.getCell(`A${row}`).font = FONT_REG;
    row++;
  }

  // 6. Blok Tanda Tangan
  row += 2;
  const sigs = defaultExcelSignatures(dto, lh.companyName);
  const sigCount = Math.max(1, sigs.length);
  for (let c = 1; c <= colCount; c++) {
    ws.getCell(row, c).border = { top: { style: "medium", color: { argb: accentArgb } } };
  }
  sigs.forEach((s, i) => {
    let startC: number;
    let endC: number;
    let horiz: "left" | "center" = "center";
    if (sigCount === 1) {
      startC = 1;
      endC = Math.min(colCount, 2);
      horiz = "left";
    } else if (sigCount === 2) {
      const half = Math.max(1, Math.min(2, Math.floor(colCount / 2)));
      startC = i === 0 ? 1 : Math.max(half + 1, colCount - half + 1);
      endC = i === 0 ? half : colCount;
    } else {
      const span = Math.max(1, Math.floor(colCount / sigCount));
      startC = i * span + 1;
      endC = i === sigCount - 1 ? colCount : Math.min(colCount, (i + 1) * span);
    }
    if (startC <= colCount) {
      if (endC > startC) {
        ws.mergeCells(row, startC, row, endC);
        ws.mergeCells(row + 1, startC, row + 1, endC);
        ws.mergeCells(row + 5, startC, row + 5, endC);
        ws.mergeCells(row + 6, startC, row + 6, endC);
      }
      ws.getCell(row, startC).value = s.heading;
      ws.getCell(row, startC).font = FONT_BOLD;
      ws.getCell(row, startC).alignment = { horizontal: horiz };

      ws.getCell(row + 1, startC).value = s.subtitle || "";
      ws.getCell(row + 1, startC).font = { name: "Calibri", size: 9, color: { argb: "FF5A6078" } };
      ws.getCell(row + 1, startC).alignment = { horizontal: horiz };

      ws.getCell(row + 5, startC).value = `( ${s.name?.trim() || "........................"} )`;
      ws.getCell(row + 5, startC).font = FONT_BOLD;
      ws.getCell(row + 5, startC).alignment = { horizontal: horiz };

      ws.getCell(row + 6, startC).value = [s.title?.trim(), s.company?.trim()]
        .filter((v): v is string => Boolean(v) && v !== "-")
        .join(" · ");
      ws.getCell(row + 6, startC).font = { name: "Calibri", size: 9, color: { argb: "FF5A6078" } };
      ws.getCell(row + 6, startC).alignment = { horizontal: horiz };
    }
  });

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}
