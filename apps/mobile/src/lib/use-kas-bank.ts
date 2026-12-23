import * as React from "react";
import { fetchAccounts } from "@/services/api";
import { getKasBankAccounts } from "@/lib/accounting";

export type KasBankOption = { code: string; name: string; rawName: string };

/**
 * Daftar akun kas/bank diambil dari COA di database (satu sumber dengan jurnal), bukan dari daftar bawaan aplikasi.
 * Hasil di-cache sekali per sesi; sebelum data server tiba dipakai daftar lokal sebagai cadangan.
 */
let cache: KasBankOption[] | null = null;
let inflight: Promise<KasBankOption[]> | null = null;

function load(): Promise<KasBankOption[]> {
  if (cache) return Promise.resolve(cache);
  if (!inflight) {
    inflight = fetchAccounts({ cash: true, postable: true })
      .then((rows) => {
        const list = (Array.isArray(rows) ? rows : [])
          .filter((a: any) => a && a.code && (a.status ?? "AKTIF") === "AKTIF")
          .map((a: any) => ({ code: String(a.code), name: `${a.name} [${a.code}]`, rawName: String(a.name) }));
        if (list.length) cache = list;
        return list.length ? list : getKasBankAccounts();
      })
      .catch(() => getKasBankAccounts())
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

export function useKasBankAccounts(): KasBankOption[] {
  const [list, setList] = React.useState<KasBankOption[]>(() => cache ?? getKasBankAccounts());
  React.useEffect(() => {
    let alive = true;
    void load().then((l) => {
      if (alive) setList(l);
    });
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

let paymentSourceCache: KasBankOption[] | null = null;
let paymentSourceInflight: Promise<KasBankOption[]> | null = null;

function isHutangPiutangOrKas(a: any): boolean {
  if (!a || !a.code || (a.status ?? "AKTIF") !== "AKTIF") return false;
  const code = String(a.code);
  const name = String(a.name || "").toLowerCase();
  const type = String(a.type || "").toUpperCase();
  const category = String(a.category || "").toLowerCase();
  if (a.isCash || a.isCashBank || code.startsWith("10")) return true;
  if (
    type === "LIABILITY" ||
    category.includes("kewajiban") ||
    category.includes("hutang") ||
    category.includes("utang") ||
    code.startsWith("2") ||
    /hutang|utang|paylater|kartu kredit/i.test(name)
  ) {
    return true;
  }
  if (code.startsWith("11") || /piutang/i.test(name)) return true;
  return false;
}

function loadPaymentSources(): Promise<KasBankOption[]> {
  if (paymentSourceCache) return Promise.resolve(paymentSourceCache);
  if (!paymentSourceInflight) {
    paymentSourceInflight = fetchAccounts({ postable: true })
      .then((rows) => {
        const list = (Array.isArray(rows) ? rows : [])
          .filter(isHutangPiutangOrKas)
          .sort((a: any, b: any) => {
            const rank = (x: any) => {
              const c = String(x.code || "");
              if (x.isCash || x.isCashBank || c.startsWith("10")) return 0;
              if (c.startsWith("11") || /piutang/i.test(String(x.name || ""))) return 1;
              return 2;
            };
            const rDiff = rank(a) - rank(b);
            return rDiff !== 0 ? rDiff : String(a.code).localeCompare(String(b.code));
          })
          .map((a: any) => ({
            code: String(a.code),
            name: `${a.name} [${a.code}]`,
            rawName: String(a.name),
          }));
        if (list.length) paymentSourceCache = list;
        return list.length ? list : getKasBankAccounts();
      })
      .catch(() => getKasBankAccounts())
      .finally(() => {
        paymentSourceInflight = null;
      });
  }
  return paymentSourceInflight;
}

/** Daftar akun Kas/Bank + Piutang + Hutang dari COA (untuk pembayaran / edit pembayaran toko online). */
export function usePaymentSourceAccounts(): KasBankOption[] {
  const [list, setList] = React.useState<KasBankOption[]>(
    () => paymentSourceCache ?? cache ?? getKasBankAccounts(),
  );
  React.useEffect(() => {
    let alive = true;
    void loadPaymentSources().then((l) => {
      if (alive) setList(l);
    });
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

/** Panggil setelah akun COA ditambah / diubah agar daftar dimuat ulang. */
export function invalidateKasBankAccounts() {
  cache = null;
  paymentSourceCache = null;
}
