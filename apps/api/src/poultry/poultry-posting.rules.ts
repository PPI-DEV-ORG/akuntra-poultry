import { round, type JournalLineSpec } from "../accounting/accounting.types.js";

/**
 * Kunci pemetaan akun Layer Poultry (dibaca dinamis dari AccountMapping; nilai default hanya fallback).
 */
export const POULTRY_MAPPING_KEYS = {
  FEED_INVENTORY: "POULTRY_FEED_INVENTORY",
  OVK_INVENTORY: "POULTRY_OVK_INVENTORY",
  EGG_GRADE_A_INV: "POULTRY_EGG_GRADE_A_INV",
  EGG_GRADE_B_INV: "POULTRY_EGG_GRADE_B_INV",
  EGG_CRACKED_INV: "POULTRY_EGG_CRACKED_INV",
  BIO_ASSET: "POULTRY_BIO_ASSET",
  BIO_ACCUM_AMORT: "POULTRY_BIO_ACCUM_AMORT",
  EGG_REVENUE: "POULTRY_EGG_REVENUE",
  EGG_COGS: "POULTRY_EGG_COGS",
  WIP_FEED: "POULTRY_WIP_FEED",
  WIP_AMORT: "POULTRY_WIP_AMORT",
  WIP_OVK: "POULTRY_WIP_OVK",
  AFKIR_GAIN: "POULTRY_AFKIR_GAIN",
  AFKIR_LOSS: "POULTRY_AFKIR_LOSS",
  MORTALITY_LOSS: "POULTRY_MORTALITY_LOSS",
} as const;

export const POULTRY_MAPPING_DEFAULTS: Record<string, string> = {
  [POULTRY_MAPPING_KEYS.FEED_INVENTORY]: "1141",
  [POULTRY_MAPPING_KEYS.OVK_INVENTORY]: "1142",
  [POULTRY_MAPPING_KEYS.EGG_GRADE_A_INV]: "1143",
  [POULTRY_MAPPING_KEYS.EGG_GRADE_B_INV]: "1144",
  [POULTRY_MAPPING_KEYS.EGG_CRACKED_INV]: "1145",
  [POULTRY_MAPPING_KEYS.BIO_ASSET]: "1510",
  [POULTRY_MAPPING_KEYS.BIO_ACCUM_AMORT]: "1511",
  [POULTRY_MAPPING_KEYS.EGG_REVENUE]: "4101",
  [POULTRY_MAPPING_KEYS.EGG_COGS]: "5110",
  [POULTRY_MAPPING_KEYS.WIP_FEED]: "5201",
  [POULTRY_MAPPING_KEYS.WIP_AMORT]: "5202",
  [POULTRY_MAPPING_KEYS.WIP_OVK]: "5203",
  [POULTRY_MAPPING_KEYS.AFKIR_GAIN]: "7101",
  [POULTRY_MAPPING_KEYS.AFKIR_LOSS]: "7203",
  [POULTRY_MAPPING_KEYS.MORTALITY_LOSS]: "7204",
  AP: "210102",
  AR: "110302",
  CASH_DEFAULT: "1000.02",
  CASH_PETTY: "1000.01",
  PPN_OUT: "2100",
  EQUITY_INITIAL: "310001",
};

function resolveAccount(map: Record<string, string>, key: string): string {
  const fromMap = map[key]?.trim();
  if (fromMap) return fromMap;
  const fallback = POULTRY_MAPPING_DEFAULTS[key];
  if (fallback) return fallback;
  throw new Error(`Account mapping "${key}" belum dikonfigurasi.`);
}

export interface PulletIntakeJournalInput {
  batchCode: string;
  totalPulletCost: number;
  acquisitionMode: "PAYABLE" | "CASH" | "OPENING_EQUITY";
  acquisitionAccountCode?: string | null;
  supplierId?: number | null;
}

export interface DailyProductionCostJournalInput {
  batchCode: string;
  logDateIso: string;
  feedCostTotal: number;
  amortCostApplied: number;
  ovkCostApplied: number;
  ovkCashCost?: number;
  ovkFromCash?: boolean;
  cashAccountCode?: string | null;
  capitalizeToBioAsset?: boolean;
}

export interface WarehouseSortingJournalInput {
  batchCode: string;
  sortingDateIso: string;
  gradeAKg: number;
  gradeBKg: number;
  crackedKg?: number;
  feedCostTotal: number;
  amortCostApplied: number;
  ovkCostApplied: number;
}

export interface EggDeliveryJournalInput {
  sjNumber: string;
  poNumber: string;
  customerId: number;
  gradeType: "GRADE_A" | "GRADE_B" | "CRACKED";
  totalInvoiceAmount: number;
  ppnAmount?: number;
  cogsAmount: number;
}

export interface AfkirDisposalJournalInput {
  batchCode: string;
  netOriginalCost: number;
  netAccumAmort: number;
  totalDisposalRevenue: number;
  settlementMode: "CASH" | "RECEIVABLE";
  cashAccountCode?: string | null;
  customerId?: number | null;
}

export interface BatchDepletionJournalInput {
  batchCode: string;
  eventType: "ABNORMAL_MORTALITY" | "PARTIAL_CULL_SALE";
  affectedBirds: number;
  grossAssetReduction: number;
  accumAmortReduction: number;
  revenueAmount?: number;
  settlementMode?: "CASH" | "RECEIVABLE";
  cashAccountCode?: string | null;
  customerId?: number | null;
}

export class PoultryPostingRules {
  /**
   * EVT-01: Setup Batch Pullet Masuk (W13)
   * Dr Aset Biologis (1510) / Cr Hutang Usaha (210102) atau Kas/Bank atau Ekuitas Awal
   */
  static buildPulletIntakeLines(
    input: PulletIntakeJournalInput,
    map: Record<string, string>,
  ): JournalLineSpec[] {
    const amount = round(input.totalPulletCost);
    if (amount <= 0) return [];

    const bioAssetAcc = resolveAccount(map, POULTRY_MAPPING_KEYS.BIO_ASSET);
    const customCredit = input.acquisitionAccountCode?.trim();
    let creditAcc: string;
    let partyType: JournalLineSpec["partyType"] = null;
    let partyId: number | null = null;

    if (input.acquisitionMode === "CASH") {
      creditAcc = customCredit || resolveAccount(map, "CASH_DEFAULT");
    } else if (input.acquisitionMode === "OPENING_EQUITY") {
      creditAcc = customCredit || resolveAccount(map, "EQUITY_INITIAL");
    } else {
      creditAcc = customCredit || resolveAccount(map, "AP");
      if (input.supplierId) {
        partyType = "SUPPLIER";
        partyId = input.supplierId;
      }
    }

    return [
      {
        accountCode: bioAssetAcc,
        debit: amount,
        credit: 0,
        memo: `Kapitalisasi Aset Biologis Pullet ${input.batchCode}`,
      },
      {
        accountCode: creditAcc,
        debit: 0,
        credit: amount,
        partyType,
        partyId,
        memo: `Perolehan Pullet ${input.batchCode} (${input.acquisitionMode})`,
      },
    ];
  }

  /**
   * EVT-02: Biaya Produksi Harian (3 akun WIP terpisah sesuai Addendum #7)
   * - Dr POULTRY_WIP_FEED (5201) / Cr POULTRY_FEED_INVENTORY (1141)
   * - Dr POULTRY_WIP_AMORT (5202) / Cr POULTRY_BIO_ACCUM_AMORT (1511)  [hanya W25-W110]
   * - Dr POULTRY_WIP_OVK (5203) / Cr POULTRY_OVK_INVENTORY (1142) | CASH
   * Untuk fase W13-W16 (0 telur), EVT-03 tidak dijalankan sehingga debit 5201/5203 menjadi beban periode.
   */
  static buildDailyProductionCostLines(
    input: DailyProductionCostJournalInput,
    map: Record<string, string>,
  ): JournalLineSpec[] {
    const feedAmt = round(input.feedCostTotal);
    const amortAmt = round(input.amortCostApplied);
    const ovkCashAmt = round(input.ovkCashCost ?? (input.ovkFromCash ? input.ovkCostApplied : 0));
    const ovkInvAmt = round(Math.max(0, input.ovkCostApplied - ovkCashAmt));

    const lines: JournalLineSpec[] = [];
    const pettyCashAcc = input.cashAccountCode?.trim() || resolveAccount(map, "CASH_PETTY");

    // Fase grower sebelum weekPeakStart (mis. W13-W23): kapitalisasi pakan & OVK ke Aset Biologis (1510)
    if (input.capitalizeToBioAsset) {
      const bioAssetAcc = resolveAccount(map, POULTRY_MAPPING_KEYS.BIO_ASSET);
      if (feedAmt > 0) {
        lines.push(
          {
            accountCode: bioAssetAcc,
            debit: feedAmt,
            credit: 0,
            memo: `Kapitalisasi Pakan Grower ${input.batchCode} (${input.logDateIso})`,
          },
          {
            accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.FEED_INVENTORY),
            debit: 0,
            credit: feedAmt,
            memo: `Pemakaian Pakan Grower ${input.batchCode} (${input.logDateIso})`,
          },
        );
      }
      if (ovkInvAmt > 0) {
        lines.push(
          {
            accountCode: bioAssetAcc,
            debit: ovkInvAmt,
            credit: 0,
            memo: `Kapitalisasi OVK Grower ${input.batchCode} (${input.logDateIso})`,
          },
          {
            accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.OVK_INVENTORY),
            debit: 0,
            credit: ovkInvAmt,
            memo: `Pemakaian OVK Grower ${input.batchCode} (${input.logDateIso})`,
          },
        );
      }
      if (ovkCashAmt > 0) {
        lines.push(
          {
            accountCode: bioAssetAcc,
            debit: ovkCashAmt,
            credit: 0,
            memo: `Kapitalisasi OVK Non-Master Grower ${input.batchCode} (${input.logDateIso})`,
          },
          {
            accountCode: pettyCashAcc,
            debit: 0,
            credit: ovkCashAmt,
            memo: `Pembelian Langsung OVK (Kas Kecil) ${input.batchCode} (${input.logDateIso})`,
          },
        );
      }
      return lines;
    }

    if (feedAmt > 0) {
      lines.push(
        {
          accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.WIP_FEED),
          debit: feedAmt,
          credit: 0,
          memo: `Beban Pakan WIP ${input.batchCode} (${input.logDateIso})`,
        },
        {
          accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.FEED_INVENTORY),
          debit: 0,
          credit: feedAmt,
          memo: `Pemakaian Pakan ${input.batchCode} (${input.logDateIso})`,
        },
      );
    }

    if (amortAmt > 0) {
      lines.push(
        {
          accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.WIP_AMORT),
          debit: amortAmt,
          credit: 0,
          memo: `Beban Amortisasi WIP ${input.batchCode} (${input.logDateIso})`,
        },
        {
          accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.BIO_ACCUM_AMORT),
          debit: 0,
          credit: amortAmt,
          memo: `Amortisasi Aset Biologis ${input.batchCode} (${input.logDateIso})`,
        },
      );
    }

    if (ovkInvAmt > 0) {
      lines.push(
        {
          accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.WIP_OVK),
          debit: ovkInvAmt,
          credit: 0,
          memo: `Beban OVK/Vitamin WIP ${input.batchCode} (${input.logDateIso})`,
        },
        {
          accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.OVK_INVENTORY),
          debit: 0,
          credit: ovkInvAmt,
          memo: `Pemakaian OVK/Vitamin ${input.batchCode} (${input.logDateIso})`,
        },
      );
    }

    if (ovkCashAmt > 0) {
      lines.push(
        {
          accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.WIP_OVK),
          debit: ovkCashAmt,
          credit: 0,
          memo: `Beban OVK Non-Master WIP ${input.batchCode} (${input.logDateIso})`,
        },
        {
          accountCode: pettyCashAcc,
          debit: 0,
          credit: ovkCashAmt,
          memo: `Pembelian Langsung OVK (Kas Kecil) ${input.batchCode} (${input.logDateIso})`,
        },
      );
    }

    return lines;
  }

  /**
   * EVT-03: Konfirmasi Timbang Gudang Sortir (telur > 0 Kg)
   * Dr Persediaan Telur Grade A (1143) & Grade B (1144) / Cr WIP Pakan (5201), WIP Amortisasi (5202), WIP OVK (5203)
   * Seluruh 3 akun WIP di-clearing tepat ke Rp 0; sisa pembulatan Rupiah diserap baris terakhir agar 0 selisih.
   */
  static buildWarehouseSortingLines(
    input: WarehouseSortingJournalInput,
    map: Record<string, string>,
  ): JournalLineSpec[] {
    const totalKg = Number(input.gradeAKg) + Number(input.gradeBKg);
    const feedAmt = round(input.feedCostTotal);
    const amortAmt = round(input.amortCostApplied);
    const ovkAmt = round(input.ovkCostApplied);
    const totalCost = round(feedAmt + amortAmt + ovkAmt);
    if (totalKg <= 0 || totalCost <= 0) return [];

    let gradeAAmt = 0;
    let gradeBAmt = 0;

    if (input.gradeAKg > 0 && input.gradeBKg > 0) {
      gradeAAmt = round((totalCost * input.gradeAKg) / totalKg);
      gradeBAmt = round(totalCost - gradeAAmt);
    } else if (input.gradeAKg > 0) {
      gradeAAmt = totalCost;
    } else {
      gradeBAmt = totalCost;
    }

    const lines: JournalLineSpec[] = [];
    if (gradeAAmt > 0) {
      lines.push({
        accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.EGG_GRADE_A_INV),
        debit: gradeAAmt,
        credit: 0,
        memo: `Masuk Stok Telur Grade A ${input.batchCode} (${input.sortingDateIso})`,
      });
    }
    if (gradeBAmt > 0) {
      lines.push({
        accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.EGG_GRADE_B_INV),
        debit: gradeBAmt,
        credit: 0,
        memo: `Masuk Stok Telur Grade B ${input.batchCode} (${input.sortingDateIso})`,
      });
    }

    if (feedAmt > 0) {
      lines.push({
        accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.WIP_FEED),
        debit: 0,
        credit: feedAmt,
        memo: `Clearing WIP Pakan ke Stok Telur ${input.batchCode} (${input.sortingDateIso})`,
      });
    }
    if (amortAmt > 0) {
      lines.push({
        accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.WIP_AMORT),
        debit: 0,
        credit: amortAmt,
        memo: `Clearing WIP Amortisasi ke Stok Telur ${input.batchCode} (${input.sortingDateIso})`,
      });
    }
    if (ovkAmt > 0) {
      lines.push({
        accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.WIP_OVK),
        debit: 0,
        credit: ovkAmt,
        memo: `Clearing WIP OVK ke Stok Telur ${input.batchCode} (${input.sortingDateIso})`,
      });
    }

    return lines;
  }

  /**
   * EVT-04: Penerbitan Surat Jalan Parsial B2B
   * 1) Dr Piutang Usaha (AR, party CUSTOMER) / Cr Penjualan Telur (4101)
   * 2) Dr HPP Telur Terjual (5110) / Cr Persediaan Telur Grade A/B (1143/1144)
   */
  static buildEggDeliveryLines(
    input: EggDeliveryJournalInput,
    map: Record<string, string>,
  ): JournalLineSpec[] {
    const invoiceAmt = round(input.totalInvoiceAmount);
    const ppnAmt = round(input.ppnAmount ?? 0);
    const netRevenue = round(Math.max(0, invoiceAmt - ppnAmt));
    const cogsAmt = round(input.cogsAmount);
    if (invoiceAmt <= 0 && cogsAmt <= 0) return [];

    const arAcc = resolveAccount(map, "AR");
    const revAcc = resolveAccount(map, POULTRY_MAPPING_KEYS.EGG_REVENUE);
    const ppnOutAcc = resolveAccount(map, "PPN_OUT");
    const cogsAcc = resolveAccount(map, POULTRY_MAPPING_KEYS.EGG_COGS);
    const eggInvAcc =
      input.gradeType === "GRADE_A"
        ? resolveAccount(map, POULTRY_MAPPING_KEYS.EGG_GRADE_A_INV)
        : input.gradeType === "CRACKED"
          ? resolveAccount(map, POULTRY_MAPPING_KEYS.EGG_CRACKED_INV)
          : resolveAccount(map, POULTRY_MAPPING_KEYS.EGG_GRADE_B_INV);

    const lines: JournalLineSpec[] = [];

    if (invoiceAmt > 0) {
      lines.push({
        accountCode: arAcc,
        debit: invoiceAmt,
        credit: 0,
        partyType: "CUSTOMER",
        partyId: input.customerId,
        memo: `Piutang Penjualan Telur ${input.sjNumber} (${input.poNumber})`,
      });
      if (netRevenue > 0) {
        lines.push({
          accountCode: revAcc,
          debit: 0,
          credit: netRevenue,
          memo: `Penjualan Telur ${input.gradeType} ${input.sjNumber}`,
        });
      }
      if (ppnAmt > 0) {
        lines.push({
          accountCode: ppnOutAcc,
          debit: 0,
          credit: ppnAmt,
          memo: `PPN Keluaran Telur ${input.sjNumber}`,
        });
      }
    }

    if (cogsAmt > 0) {
      lines.push(
        {
          accountCode: cogsAcc,
          debit: cogsAmt,
          credit: 0,
          memo: `HPP Telur Terjual ${input.sjNumber}`,
        },
        {
          accountCode: eggInvAcc,
          debit: 0,
          credit: cogsAmt,
          memo: `Keluar Stok Telur ${input.gradeType} ${input.sjNumber}`,
        },
      );
    }

    return lines;
  }

  /**
   * EVT-05: Penutupan Siklus Afkir Final (W110)
   * Menggunakan netOriginalCost & netAccumAmort (setelah dikurangi EVT-06 sebelumnya bila ada)
   * agar saldo 1510 & 1511 batch menjadi tepat Rp 0.
   */
  static buildAfkirDisposalLines(
    input: AfkirDisposalJournalInput,
    map: Record<string, string>,
  ): JournalLineSpec[] {
    const orig = round(input.netOriginalCost);
    const accum = round(input.netAccumAmort);
    const rev = round(input.totalDisposalRevenue);
    const remainingBookValue = round(orig - accum);
    const gainLoss = round(rev - remainingBookValue);

    const lines: JournalLineSpec[] = [];

    if (rev > 0) {
      const debitCashOrAr =
        input.settlementMode === "RECEIVABLE"
          ? resolveAccount(map, "AR")
          : input.cashAccountCode?.trim() || resolveAccount(map, "CASH_DEFAULT");
      lines.push({
        accountCode: debitCashOrAr,
        debit: rev,
        credit: 0,
        partyType: input.settlementMode === "RECEIVABLE" && input.customerId ? "CUSTOMER" : null,
        partyId: input.settlementMode === "RECEIVABLE" && input.customerId ? input.customerId : null,
        memo: `Penerimaan Penjualan Afkir ${input.batchCode}`,
      });
    }

    if (accum > 0) {
      lines.push({
        accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.BIO_ACCUM_AMORT),
        debit: accum,
        credit: 0,
        memo: `Tutup Akumulasi Amortisasi Aset Biologis ${input.batchCode}`,
      });
    }

    if (gainLoss < 0) {
      lines.push({
        accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.AFKIR_LOSS),
        debit: Math.abs(gainLoss),
        credit: 0,
        memo: `Rugi Pelepasan Aset Biologis (Afkir) ${input.batchCode}`,
      });
    }

    if (orig > 0) {
      lines.push({
        accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.BIO_ASSET),
        debit: 0,
        credit: orig,
        memo: `Pelepasan Aset Biologis Pullet ${input.batchCode}`,
      });
    }

    if (gainLoss > 0) {
      lines.push({
        accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.AFKIR_GAIN),
        debit: 0,
        credit: gainLoss,
        memo: `Laba Pelepasan Aset Biologis (Afkir) ${input.batchCode}`,
      });
    }

    return lines;
  }

  /**
   * EVT-06 (Addendum #6): Deplesi Aset Biologis Sebelum W110
   * - ABNORMAL_MORTALITY (Wabah / Kematian Massal):
   *   Dr Kerugian Mortalitas Abnormal (7204) + Dr Akum. Amortisasi (1511) / Cr Aset Biologis (1510)
   * - PARTIAL_CULL_SALE (Afkir Parsial):
   *   Dr Kas/Piutang + Dr Akum. Amortisasi (1511) [+ Dr Rugi Afkir] / Cr Aset Biologis (1510) [+ Cr Laba Afkir]
   */
  static buildDepletionEventLines(
    input: BatchDepletionJournalInput,
    map: Record<string, string>,
  ): JournalLineSpec[] {
    const gross = round(input.grossAssetReduction);
    const accum = round(input.accumAmortReduction);
    const bookVal = round(gross - accum);

    if (gross <= 0) return [];

    const bioAssetAcc = resolveAccount(map, POULTRY_MAPPING_KEYS.BIO_ASSET);
    const accumAmortAcc = resolveAccount(map, POULTRY_MAPPING_KEYS.BIO_ACCUM_AMORT);
    const lines: JournalLineSpec[] = [];

    if (input.eventType === "ABNORMAL_MORTALITY") {
      if (bookVal > 0) {
        lines.push({
          accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.MORTALITY_LOSS),
          debit: bookVal,
          credit: 0,
          memo: `Write-Off Mortalitas Abnormal ${input.batchCode} (${input.affectedBirds} ekor)`,
        });
      }
      if (accum > 0) {
        lines.push({
          accountCode: accumAmortAcc,
          debit: accum,
          credit: 0,
          memo: `Hapus Proporsional Akum. Amortisasi ${input.batchCode} (${input.affectedBirds} ekor)`,
        });
      }
      lines.push({
        accountCode: bioAssetAcc,
        debit: 0,
        credit: gross,
        memo: `Hapus Proporsional Aset Biologis ${input.batchCode} (${input.affectedBirds} ekor)`,
      });
      return lines;
    }

    // PARTIAL_CULL_SALE
    const rev = round(input.revenueAmount ?? 0);
    const gainLoss = round(rev - bookVal);

    if (rev > 0) {
      const settlement = input.settlementMode ?? "CASH";
      const debitCashOrAr =
        settlement === "RECEIVABLE"
          ? resolveAccount(map, "AR")
          : input.cashAccountCode?.trim() || resolveAccount(map, "CASH_DEFAULT");
      lines.push({
        accountCode: debitCashOrAr,
        debit: rev,
        credit: 0,
        partyType: settlement === "RECEIVABLE" && input.customerId ? "CUSTOMER" : null,
        partyId: settlement === "RECEIVABLE" && input.customerId ? input.customerId : null,
        memo: `Penjualan Afkir Parsial ${input.batchCode} (${input.affectedBirds} ekor)`,
      });
    }

    if (accum > 0) {
      lines.push({
        accountCode: accumAmortAcc,
        debit: accum,
        credit: 0,
        memo: `Hapus Proporsional Akum. Amortisasi Afkir Parsial ${input.batchCode}`,
      });
    }

    if (gainLoss < 0) {
      lines.push({
        accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.AFKIR_LOSS),
        debit: Math.abs(gainLoss),
        credit: 0,
        memo: `Rugi Afkir Parsial ${input.batchCode} (${input.affectedBirds} ekor)`,
      });
    }

    lines.push({
      accountCode: bioAssetAcc,
      debit: 0,
      credit: gross,
      memo: `Pelepasan Proporsional Aset Biologis ${input.batchCode} (${input.affectedBirds} ekor)`,
    });

    if (gainLoss > 0) {
      lines.push({
        accountCode: resolveAccount(map, POULTRY_MAPPING_KEYS.AFKIR_GAIN),
        debit: 0,
        credit: gainLoss,
        memo: `Laba Afkir Parsial ${input.batchCode} (${input.affectedBirds} ekor)`,
      });
    }

    return lines;
  }
}
