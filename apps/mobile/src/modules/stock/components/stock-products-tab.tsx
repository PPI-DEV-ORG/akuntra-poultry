import * as React from "react";
import { View } from "react-native";
import { Chip } from "@/components/akuntra/basics";
import { DataTable } from "@/components/akuntra/data-table";
import { rupiah } from "@/lib/format";
import type { DetailTarget } from "../types";

interface StockProductsTabProps {
  products: any[];
  filteredProducts: any[];
  stockSummary?: any[];
  itemFilter: "all" | "sn" | "non-sn" | "jasa";
  setItemFilter: (filter: "all" | "sn" | "non-sn" | "jasa") => void;
  saldoOfProduct: (productId: string) => number;
  onSelectDetail: (target: DetailTarget) => void;
}

export function StockProductsTab({
  products,
  filteredProducts,
  stockSummary = [],
  itemFilter,
  setItemFilter,
  saldoOfProduct,
  onSelectDetail,
}: StockProductsTabProps) {
  const warehouseBreakdownByProduct = React.useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of stockSummary) {
      const qty = Number(s.saldo ?? s.qty ?? 0);
      if (qty <= 0) continue;
      const pid = String(s.productId);
      const whName = String(s.warehouseName || `Gudang #${s.warehouseId}`)
        .replace(/^Gudang\s+/i, "")
        .trim();
      const arr = map.get(pid) ?? [];
      arr.push(`${whName}: ${qty}`);
      map.set(pid, arr);
    }
    return map;
  }, [stockSummary]);

  return (
    <View className="gap-3">
      <View className="flex-row flex-wrap items-center gap-2">
        <Chip
          label={`Semua (${products.length})`}
          active={itemFilter === "all"}
          onPress={() => setItemFilter("all")}
        />
        <Chip
          label={`Barang Ber-SN (${products.filter((p) => p.type !== "JASA" && p.berSN).length})`}
          active={itemFilter === "sn"}
          onPress={() => setItemFilter("sn")}
        />
        <Chip
          label={`Barang Non-SN (${products.filter((p) => p.type !== "JASA" && !p.berSN).length})`}
          active={itemFilter === "non-sn"}
          onPress={() => setItemFilter("non-sn")}
        />
        <Chip
          label={`Jasa (${products.filter((p) => p.type === "JASA").length})`}
          active={itemFilter === "jasa"}
          onPress={() => setItemFilter("jasa")}
        />
      </View>
      <DataTable
        columns={[
          { key: "nama", label: "Nama Barang / Jasa", primary: true, flex: 1.8 },
          { key: "brandDisplay", label: "Brand", bold: true, flex: 1 },
          { key: "sku", label: "SKU / Kode", flex: 1 },
          { key: "tipeDisplay", label: "Tipe Item", flex: 1.1 },
          { key: "kategori", label: "Kategori", flex: 1 },
          { key: "totalDisplay", label: "Total Stok / Tarif", flex: 1.6 },
          { key: "minDisplay", label: "Batas Min", flex: 0.9 },
          { key: "statusStok", label: "Status", fmt: "status", flex: 1 },
        ]}
        rows={filteredProducts.map((p) => {
          const isJasa = p.type === "JASA" || p.jenisItem === "Jasa";
          const total = saldoOfProduct(String(p.id));
          const satuan = String(p.satuan ?? "");
          const rawBrand = String(p.merk ?? p.brand ?? "").trim();
          const brandDisplay = rawBrand && rawBrand !== "-" ? rawBrand : "Tanpa Brand";
          const whParts = !isJasa ? warehouseBreakdownByProduct.get(String(p.id)) : undefined;
          const whDetail = whParts && whParts.length > 0 ? ` (${whParts.join(" · ")})` : "";
          return {
            ...p,
            brandDisplay,
            tipeDisplay: isJasa ? "Jasa" : p.berSN ? "Barang Ber-SN" : "Barang Non-SN",
            // tarif jasa hanya tampil bila server mengirim harga (peran dengan hak harga)
            totalDisplay: isJasa
              ? p.hargaBeli
                ? `${rupiah(p.hargaBeli)} / ${satuan || "lot"}`
                : "-"
              : `${total} ${satuan}${whDetail}`,
            minDisplay: isJasa ? "-" : `${p.min ?? 0} ${satuan}`,
            statusStok: isJasa ? "Aktif" : total < Number(p.min ?? 0) ? "Stok Menipis" : "Tersedia",
          };
        })}
        pageSize={8}
        onRowPress={(p) => onSelectDetail({ type: "product", data: p })}
      />
    </View>
  );
}

