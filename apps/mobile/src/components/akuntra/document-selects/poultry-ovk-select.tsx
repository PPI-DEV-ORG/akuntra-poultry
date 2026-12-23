import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";

export interface PoultryOvkBalanceItem {
  id?: number;
  productId: number;
  qtySubUnit?: number | string;
  qtyKg?: number | string;
  movingAvgPerSub?: number | string;
  product?: {
    id: number;
    sku?: string;
    name: string;
    unit?: string;
    ovkCategory?: string | null;
    subUnit?: string | null;
    subUnitsPerUnit?: number | string | null;
  } | null;
}

interface PoultryOvkTableSelectProps {
  balances: PoultryOvkBalanceItem[];
  selectedProductId: number | null;
  onSelect: (balance: PoultryOvkBalanceItem) => void;
  placeholder?: string;
  title?: string;
  categoryFilter?: string;
  canSeePrice?: boolean;
}

export function PoultryOvkTableSelect({
  balances,
  selectedProductId,
  onSelect,
  placeholder = "Pilih vitamin / vaksin / desinfektan...",
  title = "Pilih Obat / Vitamin / Vaksin / Desinfektan",
  categoryFilter,
  canSeePrice = false,
}: PoultryOvkTableSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [page, setPage] = React.useState(1);
  const pageSize = 8;

  const selected = React.useMemo(
    () => balances.find((b) => b.productId === selectedProductId) ?? null,
    [balances, selectedProductId],
  );

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return balances.filter((b) => {
      if (categoryFilter && b.product?.ovkCategory && b.product.ovkCategory !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      const name = (b.product?.name ?? "").toLowerCase();
      const sku = (b.product?.sku ?? "").toLowerCase();
      const cat = (b.product?.ovkCategory ?? "").toLowerCase();
      return name.includes(q) || sku.includes(q) || cat.includes(q);
    });
  }, [balances, categoryFilter, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, filtered.length);
  const paged = filtered.slice(startIdx, endIdx);

  const getSubQty = (b: PoultryOvkBalanceItem) => {
    const conv = Math.max(1, Number(b.product?.subUnitsPerUnit ?? 1));
    return Number(b.qtySubUnit ?? Number(b.qtyKg ?? 0) * conv);
  };

  const getSubUnitLabel = (b: PoultryOvkBalanceItem) =>
    b.product?.subUnit || b.product?.unit || "gram";

  const triggerText = selected
    ? `${selected.product?.name ?? `#${selected.productId}`} (Stok: ${getSubQty(selected).toLocaleString("id-ID")} ${getSubUnitLabel(selected)})`
    : placeholder;

  return (
    <>
      <Pressable
        onPress={() => {
          setQuery("");
          setPage(1);
          setOpen(true);
        }}
        className="bg-input border-border h-10 flex-row items-center justify-between rounded-lg border px-3 gap-2"
      >
        <Text
          className={`text-sm flex-1 min-w-0 ${!selected ? "text-muted-foreground" : "text-foreground font-medium"}`}
          numberOfLines={1}
        >
          {triggerText}
        </Text>
        <ChevronDown size={16} color="#64748B" />
      </Pressable>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[95vw] sm:w-[92vw] md:w-[860px] max-w-5xl z-[60]">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>

          <View className="bg-input border-border h-11 flex-row items-center gap-2 rounded-lg border px-3">
            <Search size={16} color="#64748B" />
            <Input
              value={query}
              onChangeText={(v) => {
                setQuery(v);
                setPage(1);
              }}
              placeholder="Cari nama obat, vitamin, vaksin, atau kode SKU..."
              autoFocus
              className="h-9 flex-1 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
            />
          </View>

          <View className="rounded-xl border border-border/80 overflow-hidden bg-card">
            <View className="sm:hidden bg-muted/50 border-b border-border/80 px-3.5 py-2">
              <Text className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Daftar Stok Obat / Vitamin / Vaksin
              </Text>
            </View>
            <View className="hidden sm:flex flex-row items-center bg-muted/50 border-b border-border/80 px-4 py-2.5 gap-4">
              <Text className="flex-[1.8] min-w-[140px] text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Nama Barang
              </Text>
              <Text className="w-28 text-xs font-semibold uppercase tracking-wide text-muted-foreground text-center">
                Kategori
              </Text>
              <Text className="w-36 text-xs font-semibold uppercase tracking-wide text-muted-foreground text-right">
                Sisa Stok
              </Text>
              {canSeePrice ? (
                <Text className="w-32 text-xs font-semibold uppercase tracking-wide text-muted-foreground text-right">
                  Harga / Satuan
                </Text>
              ) : null}
            </View>

            <ScrollView className="max-h-[400px]">
              {paged.length === 0 ? (
                <View className="py-8 px-4 items-center">
                  <Text className="text-sm text-muted-foreground">
                    Tidak ada stok obat/vitamin yang cocok di gudang.
                  </Text>
                </View>
              ) : (
                paged.map((b, idx) => {
                  const active = b.productId === selectedProductId;
                  const subQty = getSubQty(b);
                  const subUnit = getSubUnitLabel(b);
                  const cat = b.product?.ovkCategory || "VITAMIN";
                  const avgCost = Number(b.movingAvgPerSub ?? 0);
                  return (
                    <Pressable
                      key={`${b.productId}-${idx}`}
                      onPress={() => {
                        onSelect(b);
                        setOpen(false);
                      }}
                      className={`${idx > 0 ? "border-t border-border/50" : ""} ${
                        active ? "bg-primary/10" : "active:bg-muted/40"
                      }`}
                    >
                      {/* Mobile Card Row */}
                      <View className="sm:hidden px-3.5 py-3 gap-1">
                        <View className="flex-row items-center justify-between gap-2">
                          <View className="flex-row items-center gap-1.5 flex-1 min-w-0">
                            {active ? <Check size={14} color="#01A481" /> : null}
                            <Text
                              className={`text-sm flex-1 min-w-0 ${
                                active ? "font-bold text-primary" : "font-semibold text-foreground"
                              }`}
                              numberOfLines={1}
                            >
                              {b.product?.name ?? `#${b.productId}`}
                            </Text>
                          </View>
                          <View className="rounded-full border border-border/80 bg-muted/40 px-2 py-0.5">
                            <Text className="text-[10px] font-semibold text-foreground">{cat}</Text>
                          </View>
                        </View>
                        <Text className="text-xs text-muted-foreground">
                          Stok: {subQty.toLocaleString("id-ID")} {subUnit}
                          {b.product?.sku ? ` · ${b.product.sku}` : ""}
                          {canSeePrice && avgCost > 0
                            ? ` · Rp ${Math.round(avgCost).toLocaleString("id-ID")}/${subUnit}`
                            : ""}
                        </Text>
                      </View>

                      {/* Tablet/Desktop Table Row */}
                      <View className="hidden sm:flex flex-row items-center px-4 py-3 gap-4">
                        <View className="flex-[1.8] min-w-[140px] flex-row items-center gap-2">
                          {active ? <Check size={15} color="#01A481" /> : null}
                          <View className="flex-1 min-w-0">
                            <Text
                              className={`text-sm ${
                                active ? "font-bold text-primary" : "font-semibold text-foreground"
                              }`}
                              numberOfLines={1}
                            >
                              {b.product?.name ?? `#${b.productId}`}
                            </Text>
                            {b.product?.sku ? (
                              <Text className="text-xs text-muted-foreground" numberOfLines={1}>
                                {b.product.sku}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                        <View className="w-28 items-center">
                          <View className="rounded-full border border-border/80 bg-muted/40 px-2.5 py-0.5">
                            <Text className="text-[11px] font-semibold text-foreground">{cat}</Text>
                          </View>
                        </View>
                        <Text className="w-36 text-sm font-semibold text-foreground text-right">
                          {subQty.toLocaleString("id-ID")} {subUnit}
                        </Text>
                        {canSeePrice ? (
                          <Text className="w-32 text-xs text-muted-foreground text-right">
                            Rp {Math.round(avgCost).toLocaleString("id-ID")}/{subUnit}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          </View>

          {filtered.length > 0 ? (
            <View className="pt-2 border-t border-border/60 flex-row flex-wrap items-center justify-between gap-2">
              <Text className="text-xs text-muted-foreground">
                Menampilkan {startIdx + 1}–{endIdx} dari {filtered.length} item
              </Text>
              <View className="flex-row items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={safePage <= 1}
                  onPress={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 px-2.5"
                >
                  <ChevronLeft size={14} />
                  <Text className="text-xs">Prev</Text>
                </Button>
                <Text className="text-xs font-medium text-foreground px-2">
                  {safePage} / {totalPages}
                </Text>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={safePage >= totalPages}
                  onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-8 px-2.5"
                >
                  <Text className="text-xs">Next</Text>
                  <ChevronRight size={14} />
                </Button>
              </View>
            </View>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
