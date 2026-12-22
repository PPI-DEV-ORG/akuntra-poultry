import { renderPdf } from "../pdf.js";
import {
  buildPdfLetterhead,
  INK_HEX,
  LINE_HEX,
  MUTED_HEX,
  resolveThemeColors,
  type ResolvedLetterhead,
} from "../letterhead/letterhead.service.js";
import {
  calcFinancials,
  defaultShowSerialColumn,
  DOC_TITLES,
  formatWibDateIndo,
  isPricedDoc,
  type DocumentPartyDto,
  type DocumentSignatureDto,
  type GenerateDocumentDto,
} from "./document-types.js";
import { terbilangRupiah } from "./terbilang.js";

type PdfNode = Record<string, unknown>;

function fmtRp(n: number): string {
  return Math.round(n).toLocaleString("id-ID");
}

function fmtNum(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString("id-ID") : n.toLocaleString("id-ID", { maximumFractionDigits: 2 });
}

function sectionTitle(text: string, accentHex: string): PdfNode {
  return {
    text,
    fontSize: 10,
    bold: true,
    color: accentHex,
    margin: [0, 10, 0, 4],
    keepWithNext: true,
  };
}

function kvLine(label: string, value?: string): PdfNode {
  return {
    text: [
      { text: `${label}: `, color: INK_HEX, fontSize: 9 },
      { text: value?.trim() || "-", bold: Boolean(value?.trim()), color: INK_HEX, fontSize: 9 },
    ],
    margin: [0, 1.5, 0, 1.5],
  };
}

function twoColBox(
  leftTitle: string,
  leftLines: PdfNode[],
  rightTitle: string,
  rightLines: PdfNode[],
  panelHex: string,
): PdfNode {
  return {
    table: {
      widths: ["*", "*"],
      body: [
        [
          {
            text: leftTitle,
            bold: true,
            fontSize: 8.5,
            color: INK_HEX,
            fillColor: panelHex,
            margin: [6, 4, 6, 4],
          },
          {
            text: rightTitle,
            bold: true,
            fontSize: 8.5,
            color: INK_HEX,
            fillColor: panelHex,
            margin: [6, 4, 6, 4],
          },
        ],
        [
          { stack: leftLines, margin: [6, 5, 6, 5] },
          { stack: rightLines, margin: [6, 5, 6, 5] },
        ],
      ],
    },
    layout: {
      hLineWidth: () => 0.7,
      vLineWidth: () => 0.7,
      hLineColor: () => LINE_HEX,
      vLineColor: () => LINE_HEX,
    },
    margin: [0, 4, 0, 8],
    unbreakable: true,
  };
}

function partyPersonLines(party?: DocumentPartyDto, fallbackCompany?: string): PdfNode[] {
  return [
    kvLine("Perusahaan", party?.company || fallbackCompany),
    kvLine("Nama PIC", party?.pic),
    kvLine("Jabatan", party?.title),
  ];
}

function partyAddressLines(party?: DocumentPartyDto, fallbackName?: string): PdfNode[] {
  return [
    kvLine("Nama", party?.company || fallbackName),
    kvLine("Alamat", party?.address),
    kvLine("Telp/PIC", [party?.pic, party?.phone].filter(Boolean).join(" / ") || undefined),
  ];
}

function warehouseLines(party?: DocumentPartyDto): PdfNode[] {
  return [
    kvLine("Nama gudang", party?.company),
    kvLine("Alamat", party?.address),
    kvLine("PIC", party?.pic),
  ];
}

function defaultSignatures(dto: GenerateDocumentDto, companyName: string): DocumentSignatureDto[] {
  if (dto.signatures && dto.signatures.length > 0) return dto.signatures.slice(0, 4);
  switch (dto.docType) {
    case "serah-terima":
      return [
        { heading: "PIHAK PERTAMA", subtitle: "Yang Menyerahkan", company: companyName },
        { heading: "PIHAK KEDUA", subtitle: "Yang Menerima", company: dto.partyRight?.company || "" },
        { heading: "Mengetahui", subtitle: "", company: companyName },
      ];
    case "surat-jalan": {
      const driver = dto.driver?.trim() || "";
      return [
        { heading: "Dikeluarkan oleh", subtitle: "Gudang", company: companyName },
        ...(driver ? [{ heading: "Dikirim oleh", subtitle: driver }] : []),
        { heading: "Diterima oleh", subtitle: "Stempel dan tanggal terima" },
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
        { heading: "Disetujui / Dikonfirmasi oleh", company: dto.partyLeft?.company || "" },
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

function buildSignatureBlock(signatures: DocumentSignatureDto[], accentHex: string): PdfNode {
  const list = signatures.slice(0, 4);
  const makeStack = (s: DocumentSignatureDto, align: "left" | "center" | "right"): PdfNode[] => {
    const stack: PdfNode[] = [
      { text: s.heading || "", bold: true, fontSize: 9, color: INK_HEX, alignment: align },
    ];
    if (s.subtitle?.trim()) {
      stack.push({ text: s.subtitle.trim(), fontSize: 8, color: MUTED_HEX, alignment: align, margin: [0, 1, 0, 0] });
    }
    stack.push({ text: " ", margin: [0, 0, 0, 44] });
    stack.push({
      text: `( ${s.name?.trim() || "............................"} )`,
      fontSize: 9,
      bold: Boolean(s.name?.trim()),
      color: INK_HEX,
      alignment: align,
    });
    const cleanTitle = s.title?.trim();
    if (cleanTitle && cleanTitle !== "-") {
      stack.push({ text: cleanTitle, fontSize: 8, color: MUTED_HEX, alignment: align, margin: [0, 1, 0, 0] });
    }
    const cleanCompany = s.company?.trim();
    if (cleanCompany && cleanCompany !== "-") {
      stack.push({ text: cleanCompany, fontSize: 8, color: INK_HEX, alignment: align, margin: [0, 1, 0, 0] });
    }
    return stack;
  };

  let cols: PdfNode[];
  if (list.length === 1) {
    // 1 TTD: rata kiri
    cols = [
      { width: 200, stack: makeStack(list[0], "left") },
      { width: "*", text: "" },
    ];
  } else if (list.length === 2) {
    // 2 TTD: rata kiri & kanan
    cols = [
      { width: 190, stack: makeStack(list[0], "center") },
      { width: "*", text: "" },
      { width: 190, stack: makeStack(list[1], "center") },
    ];
  } else if (list.length === 3) {
    // 3 TTD: rata kiri, tengah, kanan
    cols = [
      { width: 162, stack: makeStack(list[0], "center") },
      { width: "*", text: "" },
      { width: 162, stack: makeStack(list[1], "center") },
      { width: "*", text: "" },
      { width: 162, stack: makeStack(list[2], "center") },
    ];
  } else {
    // 4 TTD: 4 kolom merata
    cols = list.map((s) => ({ width: "*", stack: makeStack(s, "center") }));
  }

  return {
    unbreakable: true,
    margin: [0, 16, 0, 0],
    stack: [
      {
        canvas: [
          {
            type: "line",
            x1: 0,
            y1: 0,
            x2: 531,
            y2: 0,
            lineWidth: 1.5,
            lineColor: accentHex,
          },
        ],
        margin: [0, 0, 0, 8],
      },
      {
        columns: cols,
        columnGap: 10,
      },
    ],
  };
}

function buildItemsTable(dto: GenerateDocumentDto, accentHex: string): PdfNode {
  const showSn = dto.showSerialColumn ?? defaultShowSerialColumn(dto.docType, dto.items);
  const priced = isPricedDoc(dto.docType);
  const hasSku = dto.docType === "po" || dto.docType === "transfer";
  const fin = priced ? calcFinancials(dto) : null;

  const headers: string[] = ["No."];
  const widths: (number | string)[] = [24];

  if (hasSku) {
    headers.push("Kode/SKU");
    widths.push(64);
  }
  headers.push(dto.docType === "penawaran" || dto.docType === "invoice" ? "Deskripsi" : "Deskripsi Barang");
  widths.push("*");

  if (showSn) {
    headers.push("Serial Number");
    widths.push(priced ? 78 : 102);
  }

  headers.push("Qty", "Satuan");
  widths.push(36, 44);

  if (priced) {
    headers.push("Harga Satuan (Rp)", "Jumlah (Rp)");
    widths.push(78, 82);
  } else if (dto.docType === "surat-jalan") {
    headers.push("Keterangan");
    widths.push(86);
  } else {
    headers.push("Kondisi");
    widths.push(68);
  }

  const headerRow = headers.map((h) => ({
    text: h,
    bold: true,
    fontSize: 8.5,
    color: "#ffffff",
    fillColor: accentHex,
    alignment: "center",
    margin: [3, 5, 3, 5],
  }));

  const rows = dto.items.length > 0 ? dto.items : [{ description: "", qty: 0, unit: "" }];
  const bodyRows = rows.map((it, idx) => {
    const cells: PdfNode[] = [
      { text: String(idx + 1), fontSize: 8.5, alignment: "center", color: INK_HEX, margin: [2, 4, 2, 4] },
    ];
    if (hasSku) {
      cells.push({ text: it.sku?.trim() || "", fontSize: 8.5, color: INK_HEX, margin: [3, 4, 3, 4] });
    }
    const discNote =
      priced && Number(it.discount) > 0 ? `\nDiskon: -Rp ${fmtRp(Number(it.discount))}` : "";
    cells.push({
      text: `${it.description || ""}${discNote}`,
      fontSize: 8.5,
      color: INK_HEX,
      margin: [3, 4, 3, 4],
    });
    if (showSn) {
      // Sesuai keputusan user: bila barang tidak ada SN, kolom tetap tampil dan sel dibiarkan kosong.
      cells.push({
        text: it.serialNumber?.trim() || "",
        fontSize: 8,
        color: INK_HEX,
        margin: [3, 4, 3, 4],
      });
    }
    cells.push({
      text: it.qty ? fmtNum(Number(it.qty)) : "",
      fontSize: 8.5,
      alignment: "right",
      color: INK_HEX,
      margin: [3, 4, 3, 4],
    });
    cells.push({
      text: it.unit?.trim() || "",
      fontSize: 8.5,
      alignment: "center",
      color: INK_HEX,
      margin: [2, 4, 2, 4],
    });

    if (priced && fin) {
      const price = Number(it.unitPrice) || 0;
      const lineTotal = fin.lineTotals[idx] ?? 0;
      cells.push({
        text: price > 0 ? fmtRp(price) : "",
        fontSize: 8.5,
        alignment: "right",
        color: INK_HEX,
        margin: [3, 4, 3, 4],
      });
      cells.push({
        text: lineTotal > 0 ? fmtRp(lineTotal) : "",
        fontSize: 8.5,
        alignment: "right",
        color: INK_HEX,
        margin: [3, 4, 3, 4],
      });
    } else if (dto.docType === "surat-jalan") {
      cells.push({
        text: it.remark?.trim() || it.condition?.trim() || "",
        fontSize: 8.5,
        color: INK_HEX,
        margin: [3, 4, 3, 4],
      });
    } else {
      cells.push({
        text: it.condition?.trim() || it.remark?.trim() || "",
        fontSize: 8.5,
        alignment: "center",
        color: INK_HEX,
        margin: [3, 4, 3, 4],
      });
    }
    return cells;
  });

  return {
    table: {
      headerRows: 1,
      dontBreakRows: true,
      widths,
      body: [headerRow, ...bodyRows],
    },
    layout: {
      hLineWidth: (i: number) => (i === 0 || i === 1 ? 0.8 : 0.6),
      vLineWidth: () => 0.6,
      hLineColor: (i: number) => (i === 0 || i === 1 ? accentHex : LINE_HEX),
      vLineColor: () => LINE_HEX,
    },
    margin: [0, 4, 0, 8],
  };
}

function buildTotalsBlock(dto: GenerateDocumentDto, accentHex: string, panelHex: string): PdfNode {
  const fin = calcFinancials(dto);
  const rows: PdfNode[][] = [
    [
      { text: "Subtotal", fontSize: 9, color: INK_HEX, margin: [4, 3, 4, 3] },
      { text: `Rp ${fmtRp(fin.subtotal)}`, fontSize: 9, alignment: "right", color: INK_HEX, margin: [4, 3, 4, 3] },
    ],
  ];
  if (fin.discount > 0) {
    rows.push([
      { text: "Diskon (Rp)", fontSize: 9, color: INK_HEX, margin: [4, 3, 4, 3] },
      { text: `-Rp ${fmtRp(fin.discount)}`, fontSize: 9, alignment: "right", color: INK_HEX, margin: [4, 3, 4, 3] },
    ]);
  }
  rows.push([
    {
      text: fin.ppnRate > 0 ? `PPN ${fin.ppnRate}%${dto.ppnIncluded ? " (Sudah Termasuk)" : ""}` : "PPN",
      fontSize: 9,
      color: INK_HEX,
      margin: [4, 3, 4, 3],
    },
    { text: `Rp ${fmtRp(fin.ppnAmount)}`, fontSize: 9, alignment: "right", color: INK_HEX, margin: [4, 3, 4, 3] },
  ]);
  if (fin.pphAmount > 0) {
    rows.push([
      { text: dto.pphLabel?.trim() || "Potongan PPh", fontSize: 9, color: INK_HEX, margin: [4, 3, 4, 3] },
      { text: `-Rp ${fmtRp(fin.pphAmount)}`, fontSize: 9, alignment: "right", color: INK_HEX, margin: [4, 3, 4, 3] },
    ]);
  }
  rows.push([
    { text: "TOTAL (Rp)", bold: true, fontSize: 9.5, color: accentHex, fillColor: panelHex, margin: [4, 4, 4, 4] },
    { text: `Rp ${fmtRp(fin.grandTotal)}`, bold: true, fontSize: 9.5, alignment: "right", color: accentHex, fillColor: panelHex, margin: [4, 4, 4, 4] },
  ]);
  if (dto.dpLabel?.trim() && Number(dto.dpAmount) > 0) {
    rows.push([
      { text: dto.dpLabel.trim(), bold: true, fontSize: 9, color: INK_HEX, margin: [4, 3, 4, 3] },
      { text: `Rp ${fmtRp(Number(dto.dpAmount))}`, bold: true, fontSize: 9, alignment: "right", color: INK_HEX, margin: [4, 3, 4, 3] },
    ]);
  }

  const stack: PdfNode[] = [
    {
      columns: [
        { width: "*", text: "" },
        {
          width: 245,
          table: {
            widths: ["*", 105],
            body: rows,
          },
          layout: {
            hLineWidth: (i: number) => (i === 0 ? 0 : 0.6),
            vLineWidth: () => 0,
            hLineColor: () => "#e1e4ef",
          },
        },
      ],
    },
  ];

  if (dto.docType === "penawaran" || dto.docType === "invoice" || dto.docType === "so") {
    const terbilang = dto.terbilangText?.trim() || terbilangRupiah(fin.grandTotal);
    stack.push({
      text: [
        { text: "Terbilang: ", bold: true, fontSize: 9, color: INK_HEX },
        { text: terbilang, italics: true, fontSize: 9, color: INK_HEX },
      ],
      margin: [0, 8, 0, 4],
    });
  }

  return { unbreakable: true, stack };
}

/** Bangun docDefinition pdfmake untuk semua 7 jenis dokumen sesuai template CV. Ghina Multi Prima. */
export function buildUnifiedDocDefinition(
  dto: GenerateDocumentDto,
  lh: ResolvedLetterhead,
): Record<string, unknown> {
  const { content: headerContent, images } = buildPdfLetterhead(lh);
  const { accentHex, panelHex } = resolveThemeColors(lh);
  const title = dto.customTitle?.trim() || lh.docTitle?.trim() || DOC_TITLES[dto.docType];
  const city = dto.city?.trim() || lh.city || "Bekasi";
  const dateDisplay = dto.dateText?.trim()
    ? dto.dateText.trim().includes(",")
      ? dto.dateText.trim()
      : `${city}, ${formatWibDateIndo(dto.dateText)}`
    : `${city}, ${formatWibDateIndo()}`;

  const content: PdfNode[] = [
    ...headerContent,
    {
      text: title,
      fontSize: 15,
      bold: true,
      alignment: "center",
      color: INK_HEX,
      margin: [0, 4, 0, 8],
    },
    kvLine("Nomor", dto.docNumber),
    kvLine("Tanggal", dateDisplay),
  ];

  // Bagian atas spesifik per jenis dokumen (persis Template Dokumen CV. Ghina Multi Prima.html)
  if (dto.docType === "serah-terima") {
    content.push(
      sectionTitle("Identitas Para Pihak", accentHex),
      twoColBox(
        "PIHAK PERTAMA (Yang Menyerahkan)",
        partyPersonLines(dto.partyLeft, lh.companyName),
        "PIHAK KEDUA (Yang Menerima)",
        partyPersonLines(dto.partyRight),
        panelHex,
      ),
      sectionTitle("Referensi Pekerjaan (Opsional)", accentHex),
      twoColBox(
        "Proyek",
        [kvLine("Nama proyek", dto.projectName)],
        "Dokumen",
        [kvLine(dto.refPoLabel?.trim() || "Ref. SO", dto.refPoNumber)],
        panelHex,
      ),
      sectionTitle("Pernyataan Serah Terima", accentHex),
      {
        text:
          dto.intro?.trim() ||
          "Dengan ini, PIHAK PERTAMA menyatakan telah menyerahkan barang kepada PIHAK KEDUA, dan PIHAK KEDUA menyatakan telah menerima barang tersebut dengan rincian sebagai berikut:",
        fontSize: 9,
        color: INK_HEX,
        margin: [0, 0, 0, 4],
      },
    );
  } else if (dto.docType === "surat-jalan") {
    const shippingLines: PdfNode[] = [kvLine(dto.refPoLabel?.trim() || "Ref. SO", dto.refPoNumber)];
    if (dto.vehicle?.trim()) shippingLines.push(kvLine("Kendaraan / No. polisi", dto.vehicle));
    if (dto.driver?.trim()) shippingLines.push(kvLine("Pengemudi/Kurir", dto.driver));
    content.push(
      twoColBox(
        "Dikirim kepada",
        partyAddressLines(dto.partyLeft),
        "Pengiriman",
        shippingLines,
        panelHex,
      ),
    );
  } else if (dto.docType === "penawaran") {
    if (dto.validUntil?.trim()) content.push(kvLine("Berlaku hingga", dto.validUntil));
    const toLines: PdfNode[] = [{ text: "Kepada Yth.", bold: true, fontSize: 9, color: INK_HEX }];
    if (dto.partyLeft?.company?.trim()) toLines.push({ text: dto.partyLeft.company.trim(), fontSize: 9, color: INK_HEX });
    if (dto.partyLeft?.pic?.trim()) toLines.push({ text: `Up. ${dto.partyLeft.pic.trim()}`, fontSize: 9, color: INK_HEX });
    if (dto.partyLeft?.address?.trim()) toLines.push({ text: dto.partyLeft.address.trim(), fontSize: 9, color: INK_HEX });
    content.push({ stack: toLines, margin: [0, 6, 0, 4] });
    content.push({
      text: [{ text: "Perihal: ", bold: true, fontSize: 9 }, { text: dto.subject?.trim() || "Penawaran Harga", fontSize: 9 }],
      margin: [0, 2, 0, 4],
    });
    content.push({
      text:
        dto.intro?.trim() ||
        `Dengan hormat, bersama ini kami ${lh.companyName} mengajukan penawaran harga sebagai berikut:`,
      fontSize: 9,
      color: INK_HEX,
      margin: [0, 2, 0, 4],
    });
  } else if (dto.docType === "po") {
    if (dto.refVendorQuote?.trim()) content.push(kvLine("Referensi penawaran vendor", dto.refVendorQuote));
    content.push(
      twoColBox(
        "Kepada (Vendor)",
        partyAddressLines(dto.partyLeft),
        "Dikirim ke",
        partyAddressLines(dto.partyRight, lh.companyName),
        panelHex,
      ),
    );
  } else if (dto.docType === "invoice") {
    if (dto.dueDate?.trim()) content.push(kvLine("Jatuh tempo", dto.dueDate));
    if (dto.refPoNumber?.trim()) content.push(kvLine(dto.refPoLabel?.trim() || "Ref. SO", dto.refPoNumber));
    if (dto.refDeliveryNumber?.trim()) content.push(kvLine("Ref. surat jalan", dto.refDeliveryNumber));
    const billLines: PdfNode[] = [{ text: "Ditagihkan kepada:", bold: true, fontSize: 9, color: INK_HEX }];
    if (dto.partyLeft?.company?.trim()) billLines.push({ text: dto.partyLeft.company.trim(), fontSize: 9, color: INK_HEX });
    if (dto.partyLeft?.pic?.trim()) billLines.push({ text: `Up. ${dto.partyLeft.pic.trim()}`, fontSize: 9, color: INK_HEX });
    const addrNpwp = [
      dto.partyLeft?.address?.trim(),
      dto.partyLeft?.npwp?.trim() ? `NPWP: ${dto.partyLeft.npwp.trim()}` : "",
    ]
      .filter(Boolean)
      .join("   ");
    if (addrNpwp) billLines.push({ text: addrNpwp, fontSize: 9, color: INK_HEX });
    content.push({ stack: billLines, margin: [0, 6, 0, 6] });
  } else if (dto.docType === "transfer") {
    if (dto.transferReason?.trim()) content.push(kvLine("Alasan transfer", dto.transferReason));
    content.push(
      twoColBox(
        "Gudang asal",
        warehouseLines(dto.partyLeft),
        "Gudang tujuan",
        warehouseLines(dto.partyRight),
        panelHex,
      ),
    );
  } else if (dto.docType === "so") {
    if (dto.refPoNumber?.trim()) content.push(kvLine(dto.refPoLabel?.trim() || "Ref. PO Pelanggan / Penawaran", dto.refPoNumber));
    content.push(
      twoColBox(
        "Pelanggan",
        partyAddressLines(dto.partyLeft),
        "Informasi Pesanan",
        [
          kvLine("Proyek", dto.projectName),
          kvLine("Syarat Pembayaran", dto.paymentTerms),
          kvLine("Perkiraan Kirim", dto.deliveryDate),
        ],
        panelHex,
      ),
    );
  }

  // Tabel item (headerRows: 1 + dontBreakRows: true untuk page break halaman 2, 3, dst.)
  content.push(buildItemsTable(dto, accentHex));

  // Ringkasan total untuk dokumen bernilai
  if (isPricedDoc(dto.docType)) {
    content.push(buildTotalsBlock(dto, accentHex, panelHex));
  }

  // Catatan / Ketentuan / Pembayaran (dibungkus unbreakable agar tidak terbelah)
  const notesBlock: PdfNode[] = [];
  const rawNotes =
    dto.notes && dto.notes.length > 0
      ? dto.notes
      : lh.defaultNote
        ? lh.defaultNote.split(/\r?\n/)
        : [];
  const notesList = rawNotes.map((n) => n.trim()).filter(Boolean);

  if (dto.docType === "serah-terima") {
    notesBlock.push(sectionTitle("Catatan Serah Terima", accentHex));
    const items =
      notesList.length > 0
        ? notesList
        : [
            "Barang telah diserahkan dan diterima sesuai dengan rincian yang tercantum dalam dokumen ini.",
            "Kondisi dan kelengkapan barang diperiksa oleh PIHAK KEDUA pada saat penerimaan.",
            `Catatan atau ketidaksesuaian (jika ada): ${dto.noteText?.trim() || "-"}`,
          ];
    notesBlock.push({ ol: items, fontSize: 8.8, color: INK_HEX, margin: [0, 0, 0, 6] });
    notesBlock.push({
      text:
        dto.closing?.trim() ||
        "Demikian Surat Serah Terima Barang ini dibuat dengan sebenar-benarnya sebagai bukti administrasi penyerahan dan penerimaan barang oleh kedua belah pihak.",
      fontSize: 8.8,
      color: INK_HEX,
      margin: [0, 2, 0, 4],
    });
  } else if (dto.docType === "surat-jalan") {
    notesBlock.push({
      text: `Barang telah diperiksa dan diterima dalam kondisi baik dan jumlah sesuai, kecuali dicatat lain: ${dto.noteText?.trim() || "-"}`,
      fontSize: 8.8,
      color: INK_HEX,
      margin: [0, 4, 0, 4],
    });
    if (notesList.length > 0) {
      notesBlock.push({ ol: notesList, fontSize: 8.8, color: INK_HEX, margin: [0, 2, 0, 4] });
    }
  } else if (dto.docType === "penawaran") {
    if (notesList.length > 0) {
      notesBlock.push(sectionTitle("Syarat dan Ketentuan", accentHex));
      notesBlock.push({ ol: notesList, fontSize: 8.8, color: INK_HEX, margin: [0, 0, 0, 6] });
    }
    notesBlock.push({
      text:
        dto.closing?.trim() ||
        "Demikian penawaran ini kami sampaikan. Atas perhatian dan kerja samanya, kami ucapkan terima kasih.",
      fontSize: 8.8,
      color: INK_HEX,
      margin: [0, 2, 0, 4],
    });
  } else if (dto.docType === "po") {
    notesBlock.push(sectionTitle("Ketentuan", accentHex));
    const poNotes =
      notesList.length > 0
        ? notesList
        : [
            ...(dto.deliveryDate?.trim() ? [`Tanggal pengiriman diminta: ${dto.deliveryDate.trim()}`] : []),
            ...(dto.paymentTerms?.trim() ? [`Syarat pembayaran: ${dto.paymentTerms.trim()}`] : []),
            "Barang harus sesuai spesifikasi; barang cacat atau tidak sesuai dapat dikembalikan.",
            "Cantumkan nomor PO ini pada surat jalan dan invoice.",
          ];
    notesBlock.push({ ol: poNotes, fontSize: 8.8, color: INK_HEX, margin: [0, 0, 0, 4] });
  } else if (dto.docType === "invoice") {
    const bankName = dto.bankName?.trim() || lh.bankName;
    const bankAccount = dto.bankAccount?.trim() || lh.bankAccount;
    const bankHolder = dto.bankHolder?.trim() || lh.bankHolder || lh.companyName;
    notesBlock.push(sectionTitle("Informasi Pembayaran", accentHex));
    notesBlock.push({
      text: `Mohon transfer ke Bank ${bankName || "-"}, No. rekening ${bankAccount || "-"}, a.n. ${bankHolder}. Cantumkan nomor invoice pada berita transfer.`,
      fontSize: 8.8,
      color: INK_HEX,
      margin: [0, 0, 0, 4],
    });
    if (dto.noteText?.trim()) {
      notesBlock.push({ text: `Catatan: ${dto.noteText.trim()}`, fontSize: 8.8, color: INK_HEX, margin: [0, 0, 0, 4] });
    }
    if (notesList.length > 0) {
      notesBlock.push({ ol: notesList, fontSize: 8.8, color: INK_HEX, margin: [0, 2, 0, 4] });
    }
  } else if (dto.docType === "transfer") {
    if (dto.vehicle?.trim() || dto.driver?.trim()) {
      notesBlock.push(kvLine("Kendaraan / No. polisi", dto.vehicle));
      notesBlock.push(kvLine("Pengemudi", dto.driver));
    }
    notesBlock.push(kvLine("Catatan atau selisih saat penerimaan", dto.noteText || "-"));
    if (notesList.length > 0) {
      notesBlock.push({ ol: notesList, fontSize: 8.8, color: INK_HEX, margin: [0, 4, 0, 4] });
    }
  } else if (dto.docType === "so") {
    if (notesList.length > 0) {
      notesBlock.push(sectionTitle("Catatan & Ketentuan", accentHex));
      notesBlock.push({ ol: notesList, fontSize: 8.8, color: INK_HEX, margin: [0, 0, 0, 4] });
    } else if (dto.noteText?.trim()) {
      notesBlock.push(kvLine("Catatan", dto.noteText));
    }
  }

  if (notesBlock.length > 0) {
    content.push({ unbreakable: true, stack: notesBlock });
  }

  // Blok tanda tangan (unbreakable agar tidak terpotong antar halaman)
  content.push(buildSignatureBlock(defaultSignatures(dto, lh.companyName), accentHex));

  // Tidak menampilkan nomor halaman di footer sesuai permintaan user.
  return {
    pageSize: "A4",
    pageMargins: [32, 30, 32, 32],
    ...(Object.keys(images).length > 0 ? { images } : {}),
    content,
  };
}

/** Render dokumen terstandar menjadi Buffer PDF. */
export async function buildUnifiedDocumentPdf(
  dto: GenerateDocumentDto,
  lh: ResolvedLetterhead,
): Promise<Buffer> {
  const def = buildUnifiedDocDefinition(dto, lh);
  return renderPdf(def);
}
