import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { sanitizeWorksheetName, toXlsx } from "./exporters.js";

describe("reports exporters", () => {
  it("membersihkan karakter terlarang Excel dan membatasi panjang nama worksheet <= 31", () => {
    const name = sanitizeWorksheetName("Laporan Posisi Keuangan / Neraca");
    expect(name.length).toBeLessThanOrEqual(31);
    expect(name).not.toMatch(/[*?:\\/[\]]/);
    expect(sanitizeWorksheetName("///???***")).toBe("-");
    expect(sanitizeWorksheetName("   ")).toBe("Laporan");
  });

  it("toXlsx berhasil mengekspor judul yang mengandung garis miring seperti Neraca", async () => {
    const buf = await toXlsx({
      title: "Laporan Posisi Keuangan / Neraca",
      columns: ["Akun", "Saldo"],
      rows: [["Kas & Bank", 1000000]],
    });
    expect(buf.byteLength).toBeGreaterThan(0);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    expect(wb.worksheets).toHaveLength(1);
    expect(wb.worksheets[0]!.name).not.toMatch(/[*?:\\/[\]]/);
  });
});
