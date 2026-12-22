import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { StatusBadge } from "@/components/akuntra/basics";
import type { LpBatch } from "@/modules/poultry/types";

export interface PoultryBatchTableSelectProps {
  batches: LpBatch[];
  selectedId: number | null;
  onSelect: (batch: LpBatch) => void;
  includeAllOption?: boolean;
  allOptionLabel?: string;
  onSelectAll?: () => void;
  placeholder?: string;
  title?: string;
}

/**
 * Select Batch / Kandang berbentuk Tabel lebar dengan pencarian dan pagination.
 */
export function PoultryBatchTableSelect({
  batches,
  selectedId,
  onSelect,
  includeAllOption = false,
  allOptionLabel = "Semua Flock (Gabungan)",
  onSelectAll,
  placeholder = "Pilih kandang / batch...",
  title = "Pilih Kandang & Batch Ayam",
}: PoultryBatchTableSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [page, setPage] = React.useState(1);
  const pageSize = 8;

  const selected = React.useMemo(
    () => batches.find((b) => b.id === selectedId) ?? null,
    [batches, selectedId],
  );

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return batches;
    return batches.filter(
      (b) =>
        b.batchCode.toLowerCase().includes(q) ||
        b.coopName.toLowerCase().includes(q) ||
        (b.strainType ?? "").toLowerCase().includes(q),
    );
  }, [batches, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, filtered.length);
  const paged = React.useMemo(
    () => filtered.slice(startIdx, endIdx),
    [filtered, startIdx, endIdx],
  );

  const isAllSelected = includeAllOption && selectedId === 0;
  const triggerText = isAllSelected
    ? allOptionLabel
    : selected
      ? `${selected.coopName} — ${selected.batchCode} (Umur ${selected.currentAgeWeeks ?? selected.weekIntake} Mgg)`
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
          className={`text-sm flex-1 min-w-0 ${!selected && !isAllSelected ? "text-muted-foreground" : "text-foreground font-medium"}`}
          numberOfLines={1}
        >
          {triggerText}
        </Text>
        <ChevronDown size={16} color="#64748B" />
      </Pressable>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[95vw] sm:w-[92vw] md:w-[900px] lg:w-[1040px] max-w-6xl z-[60]">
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
              placeholder="Cari kode batch, kandang, atau jenis ayam..."
              autoFocus
              className="h-9 flex-1 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
            />
          </View>

          <View className="rounded-xl border border-border/80 overflow-hidden bg-card">
            <View className="sm:hidden bg-muted/50 border-b border-border/80 px-3.5 py-2">
              <Text className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Pilih Batch / Flock
              </Text>
            </View>
            <View className="hidden sm:flex flex-row items-center bg-muted/50 border-b border-border/80 px-4 py-2.5 gap-4">
              <Text className="flex-[1.3] min-w-[95px] text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Kandang
              </Text>
              <Text className="flex-[1.2] min-w-[105px] text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Kode Batch
              </Text>
              <Text className="w-24 text-xs font-semibold uppercase tracking-wide text-muted-foreground text-center">
                Umur
              </Text>
              <Text className="w-28 text-xs font-semibold uppercase tracking-wide text-muted-foreground text-center">
                Status
              </Text>
              <Text className="w-28 text-xs font-semibold uppercase tracking-wide text-muted-foreground text-right">
                Ayam Hidup
              </Text>
            </View>

            <ScrollView className="max-h-[420px]">
              {includeAllOption &&
              safePage === 1 &&
              (!query.trim() ||
                allOptionLabel.toLowerCase().includes(query.trim().toLowerCase()) ||
                "semua".includes(query.trim().toLowerCase())) ? (
                <Pressable
                  onPress={() => {
                    onSelectAll?.();
                    setOpen(false);
                  }}
                  className={`border-b border-border/60 ${
                    isAllSelected ? "bg-primary/10" : "active:bg-muted/40"
                  }`}
                >
                  {/* Mobile Card Row */}
                  <View className="sm:hidden px-3.5 py-3 gap-1">
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="flex-row items-center gap-1.5 flex-1 min-w-0">
                        {isAllSelected ? <Check size={15} color="#01A481" /> : null}
                        <Text
                          className={`text-sm flex-1 min-w-0 ${
                            isAllSelected ? "font-bold text-primary" : "font-semibold text-foreground"
                          }`}
                          numberOfLines={1}
                        >
                          {allOptionLabel}
                        </Text>
                      </View>
                      <StatusBadge status="ACTIVE" />
                    </View>
                    <Text className="text-xs text-muted-foreground">
                      ALL FLOCK • {batches.filter((b) => b.status === "ACTIVE").length} batch aktif •{" "}
                      {batches
                        .filter((b) => b.status === "ACTIVE")
                        .reduce((s, b) => s + Number(b.livePopulation ?? 0), 0)
                        .toLocaleString("id-ID")}{" "}
                      ekor
                    </Text>
                  </View>

                  {/* Tablet/Desktop Table Row */}
                  <View className="hidden sm:flex flex-row items-center px-4 py-3 gap-4">
                    <View className="flex-[1.3] min-w-[95px] flex-row items-center gap-2">
                      {isAllSelected ? <Check size={15} color="#01A481" /> : null}
                      <Text
                        className={`text-sm flex-1 min-w-0 ${
                          isAllSelected ? "font-bold text-primary" : "font-semibold text-foreground"
                        }`}
                        numberOfLines={1}
                      >
                        {allOptionLabel}
                      </Text>
                    </View>
                    <View className="flex-[1.2] min-w-[105px]">
                      <Text className="text-sm font-semibold text-foreground">ALL FLOCK</Text>
                      <Text className="text-xs text-muted-foreground mt-0.5">
                        {batches.filter((b) => b.status === "ACTIVE").length} batch aktif
                      </Text>
                    </View>
                    <View className="w-24 items-center">
                      <Text className="text-xs text-muted-foreground">—</Text>
                    </View>
                    <View className="w-28 items-center">
                      <StatusBadge status="ACTIVE" />
                    </View>
                    <View className="w-28 items-end">
                      <Text className="text-sm font-semibold text-foreground">
                        {batches
                          .filter((b) => b.status === "ACTIVE")
                          .reduce((s, b) => s + Number(b.livePopulation ?? 0), 0)
                          .toLocaleString("id-ID")}{" "}
                        ekor
                      </Text>
                    </View>
                  </View>
                </Pressable>
              ) : null}
              {paged.length === 0 ? (
                <View className="py-8 px-4 items-center">
                  <Text className="text-sm text-muted-foreground">
                    Tidak ada batch yang cocok dengan pencarian.
                  </Text>
                </View>
              ) : (
                paged.map((b, idx) => {
                  const active = b.id === selectedId;
                  return (
                    <Pressable
                      key={b.id}
                      onPress={() => {
                        onSelect(b);
                        setOpen(false);
                      }}
                      className={`${
                        idx > 0 ? "border-t border-border/50" : ""
                      } ${active ? "bg-primary/10" : "active:bg-muted/40"}`}
                    >
                      {/* Mobile Card Row */}
                      <View className="sm:hidden px-3.5 py-3 gap-1">
                        <View className="flex-row items-center justify-between gap-2">
                          <View className="flex-row items-center gap-1.5 flex-1 min-w-0">
                            {active ? <Check size={15} color="#01A481" /> : null}
                            <Text
                              className={`text-sm flex-1 min-w-0 ${
                                active ? "font-bold text-primary" : "font-semibold text-foreground"
                              }`}
                              numberOfLines={1}
                            >
                              {b.batchCode} · {b.coopName}
                            </Text>
                          </View>
                          <StatusBadge status={b.status} />
                        </View>
                        <Text className="text-xs text-muted-foreground">
                          {b.strainType ? `${b.strainType} • ` : ""}Mgg {b.currentAgeWeeks ?? b.weekIntake} •{" "}
                          {b.livePopulation.toLocaleString("id-ID")} ekor
                        </Text>
                      </View>

                      {/* Tablet/Desktop Table Row */}
                      <View className="hidden sm:flex flex-row items-center px-4 py-3 gap-4">
                        <View className="flex-[1.3] min-w-[95px] flex-row items-center gap-2">
                          {active ? <Check size={15} color="#01A481" /> : null}
                          <Text
                            className={`text-sm flex-1 min-w-0 ${
                              active ? "font-bold text-primary" : "font-medium text-foreground"
                            }`}
                            numberOfLines={1}
                          >
                            {b.coopName}
                          </Text>
                        </View>
                        <View className="flex-[1.2] min-w-[105px]">
                          <Text
                            className={`text-sm ${
                              active ? "font-bold text-primary" : "font-semibold text-foreground"
                            }`}
                            numberOfLines={1}
                          >
                            {b.batchCode}
                          </Text>
                          {b.strainType ? (
                            <Text className="text-xs text-muted-foreground mt-0.5" numberOfLines={1}>
                              {b.strainType}
                            </Text>
                          ) : null}
                        </View>
                        <View className="w-24 items-center">
                          <Text className="text-sm font-medium text-foreground">
                            Mgg {b.currentAgeWeeks ?? b.weekIntake}
                          </Text>
                        </View>
                        <View className="w-28 items-center">
                          <StatusBadge status={b.status} />
                        </View>
                        <Text className="w-28 text-sm font-semibold text-foreground text-right">
                          {b.livePopulation.toLocaleString("id-ID")} ekr
                        </Text>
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
                Menampilkan {startIdx + 1}–{endIdx} dari {filtered.length} batch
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
