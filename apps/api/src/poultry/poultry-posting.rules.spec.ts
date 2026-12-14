import { describe, expect, it } from "vitest";
import { round, type JournalLineSpec } from "../accounting/accounting.types.js";
import { POULTRY_MAPPING_DEFAULTS, PoultryPostingRules } from "./poultry-posting.rules.js";

function assertBalanced(lines: JournalLineSpec[]) {
  const debit = round(lines.reduce((s, l) => s + Number(l.debit ?? 0), 0));
  const credit = round(lines.reduce((s, l) => s + Number(l.credit ?? 0), 0));
  expect(lines.length).toBeGreaterThanOrEqual(2);
  expect(debit).toBe(credit);
  return { debit, credit };
}

describe("PoultryPostingRules (PSAK 69 — EVT-01 s/d EVT-06)", () => {
  const map = { ...POULTRY_MAPPING_DEFAULTS };

  it("EVT-01: Setup Batch Pullet (W13) menggunakan AccountMapping dinamis & seimbang", () => {
    const customMap = { ...map, POULTRY_BIO_ASSET: "1519", AP: "210999" };
    const lines = PoultryPostingRules.buildPulletIntakeLines(
      {
        batchCode: "BATCH-2025-A1",
        totalPulletCost: 415_000_000,
        acquisitionMode: "PAYABLE",
        supplierId: 7,
      },
      customMap,
    );

    const { debit } = assertBalanced(lines);
    expect(debit).toBe(415_000_000);
    expect(lines[0]).toMatchObject({ accountCode: "1519", debit: 415_000_000, credit: 0 });
    expect(lines[1]).toMatchObject({
      accountCode: "210999",
      debit: 0,
      credit: 415_000_000,
      partyType: "SUPPLIER",
      partyId: 7,
    });
  });

  it("EVT-02 & EVT-03: W30 produksi harian (3 akun WIP 5201/5202/5203) + sortir Grade A/B 0 selisih & clearing WIP ke 0", () => {
    const wipLines = PoultryPostingRules.buildDailyProductionCostLines(
      {
        batchCode: "BATCH-2025-A1",
        logDateIso: "2025-07-15",
        feedCostTotal: 4_200_000,
        amortCostApplied: 423_588.04,
        ovkCostApplied: 150_000,
      },
      map,
    );

    const { debit: wipTotal } = assertBalanced(wipLines);
    expect(wipTotal).toBe(4_773_588);
    expect(wipLines.find((l) => l.accountCode === "5201")?.debit).toBe(4_200_000);
    expect(wipLines.find((l) => l.accountCode === "5202")?.debit).toBe(423_588);
    expect(wipLines.find((l) => l.accountCode === "5203")?.debit).toBe(150_000);
    expect(wipLines.find((l) => l.accountCode === "1511")?.credit).toBe(423_588);

    const sortLines = PoultryPostingRules.buildWarehouseSortingLines(
      {
        batchCode: "BATCH-2025-A1",
        sortingDateIso: "2025-07-15",
        gradeAKg: 264,
        gradeBKg: 15,
        feedCostTotal: 4_200_000,
        amortCostApplied: 423_588.04,
        ovkCostApplied: 150_000,
      },
      map,
    );

    const { debit: sortTotal } = assertBalanced(sortLines);
    expect(sortTotal).toBe(wipTotal);
    const gradeA = sortLines.find((l) => l.accountCode === "1143")?.debit ?? 0;
    const gradeB = sortLines.find((l) => l.accountCode === "1144")?.debit ?? 0;
    expect(gradeA + gradeB).toBe(wipTotal);
    expect(sortLines.find((l) => l.accountCode === "5201")?.credit).toBe(4_200_000);
    expect(sortLines.find((l) => l.accountCode === "5202")?.credit).toBe(423_588);
    expect(sortLines.find((l) => l.accountCode === "5203")?.credit).toBe(150_000);
  });

  it("EVT-02 W13-W24 (amortisasi = 0) tidak memposting baris 1511 & 5202", () => {
    const lines = PoultryPostingRules.buildDailyProductionCostLines(
      {
        batchCode: "BATCH-2025-A1",
        logDateIso: "2025-04-01",
        feedCostTotal: 2_100_000,
        amortCostApplied: 0,
        ovkCostApplied: 100_000,
      },
      map,
    );

    assertBalanced(lines);
    expect(lines.find((l) => l.accountCode === "1511")).toBeUndefined();
    expect(lines.find((l) => l.accountCode === "5202")).toBeUndefined();
    expect(lines.find((l) => l.accountCode === "5201")?.debit).toBe(2_100_000);
    expect(lines.find((l) => l.accountCode === "5203")?.debit).toBe(100_000);
  });

  it("EVT-04: Surat Jalan Parsial B2B mencatat AR/Revenue + HPP/Persediaan Telur Grade A", () => {
    const lines = PoultryPostingRules.buildEggDeliveryLines(
      {
        sjNumber: "SJ-LP-2025-001",
        poNumber: "PO-SMB-2025-001",
        customerId: 12,
        gradeType: "GRADE_A",
        totalInvoiceAmount: 7_392_000,
        cogsAmount: 4_516_943,
      },
      map,
    );

    assertBalanced(lines);
    expect(lines.find((l) => l.accountCode === "110302")).toMatchObject({
      debit: 7_392_000,
      partyType: "CUSTOMER",
      partyId: 12,
    });
    expect(lines.find((l) => l.accountCode === "4101")?.credit).toBe(7_392_000);
    expect(lines.find((l) => l.accountCode === "5110")?.debit).toBe(4_516_943);
    expect(lines.find((l) => l.accountCode === "1143")?.credit).toBe(4_516_943);
  });

  it("EVT-06 (Addendum #6) ABNORMAL_MORTALITY + PARTIAL_CULL_SALE lalu EVT-05 Final menolkan 1510 & 1511 menjadi Rp 0", () => {
    // 1. Setup awal: 1510 = Rp 415.000.000
    let balance1510 = 415_000_000;
    // Simulasi amortisasi berjalan sampai W50 = Rp 100.000.000 (kredit di 1511)
    let balance1511 = 100_000_000;

    // 2. Wabah (ABNORMAL_MORTALITY) 10% populasi: hapus 10% gross (41,5jt) & 10% akum (10jt)
    const evt6Wabah = PoultryPostingRules.buildDepletionEventLines(
      {
        batchCode: "BATCH-2025-A1",
        eventType: "ABNORMAL_MORTALITY",
        affectedBirds: 500,
        grossAssetReduction: 41_500_000,
        accumAmortReduction: 10_000_000,
      },
      map,
    );
    assertBalanced(evt6Wabah);
    expect(evt6Wabah.find((l) => l.accountCode === "7204")?.debit).toBe(31_500_000);
    expect(evt6Wabah.find((l) => l.accountCode === "1511")?.debit).toBe(10_000_000);
    expect(evt6Wabah.find((l) => l.accountCode === "1510")?.credit).toBe(41_500_000);
    balance1510 -= 41_500_000;
    balance1511 -= 10_000_000;

    // 3. Afkir Parsial (PARTIAL_CULL_SALE): hapus gross 37,35jt, akum 9jt (NBV 28,35jt), dijual Rp 20jt (rugi Rp 8,35jt)
    const evt6Cull = PoultryPostingRules.buildDepletionEventLines(
      {
        batchCode: "BATCH-2025-A1",
        eventType: "PARTIAL_CULL_SALE",
        affectedBirds: 450,
        grossAssetReduction: 37_350_000,
        accumAmortReduction: 9_000_000,
        revenueAmount: 20_000_000,
        settlementMode: "CASH",
      },
      map,
    );
    assertBalanced(evt6Cull);
    expect(evt6Cull.find((l) => l.accountCode === "1000.02")?.debit).toBe(20_000_000);
    expect(evt6Cull.find((l) => l.accountCode === "7203")?.debit).toBe(8_350_000);
    balance1510 -= 37_350_000;
    balance1511 -= 9_000_000;

    // 4. Lanjut amortisasi sisa periode hingga W110 (+Rp 125.000.000)
    balance1511 += 125_000_000;

    // 5. Afkir Final W110 (EVT-05) memakai netOriginalCost & netAccumAmort -> saldo 1510 & 1511 tepat Rp 0!
    // Sisa NBV = 336.150.000 - 206.000.000 = 130.150.000; dijual Rp 140.000.000 -> Laba Rp 9.850.000
    const evt5 = PoultryPostingRules.buildAfkirDisposalLines(
      {
        batchCode: "BATCH-2025-A1",
        netOriginalCost: balance1510,
        netAccumAmort: balance1511,
        totalDisposalRevenue: 140_000_000,
        settlementMode: "CASH",
      },
      map,
    );
    assertBalanced(evt5);
    expect(evt5.find((l) => l.accountCode === "7101")?.credit).toBe(9_850_000);

    const credit1510 = evt5.find((l) => l.accountCode === "1510")?.credit ?? 0;
    const debit1511 = evt5.find((l) => l.accountCode === "1511")?.debit ?? 0;
    expect(balance1510 - credit1510).toBe(0);
    expect(balance1511 - debit1511).toBe(0);
  });
});
