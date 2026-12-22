import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import type { LpBatch, LpCoop } from "@/modules/poultry/types";

export interface PoultryCoopTableSelectProps {
  coops: LpCoop[];
  activeBatches: LpBatch[];
  selectedName: string;
  onSelect: (coop: LpCoop) => void;
  placeholder?: string;
  title?: string;
}

/**
 * Select Lokasi Kandang berbentuk Tabel lebar dengan status keterisian batch aktif.
 */
export function PoultryCoopTableSelect({
  coops,
  activeBatches,
  selectedName,
  onSelect,
  placeholder = "Pilih kandang...",
  title = "Pilih Lokasi Kandang",
}: PoultryCoopTableSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [warningMsg, setWarningMsg] = React.useState<string | null>(null);
  const pageSize = 8;

  const activeByCoop = React.useMemo(() => {
    const map = new Map<string, LpBatch>();
    for (const b of activeBatches) {
      if (b.status !== "ACTIVE") continue;
      if (b.coopId != null) map.set(`id:${b.coopId}`, b);
      if (b.coopName) map.set(`name:${b.coopName.trim().toLowerCase()}`, b);
    }
    return map;
  }, [activeBatches]);

  const getActiveBatchForCoop = React.useCallback(
    (c: LpCoop): LpBatch | undefined =>
      activeByCoop.get(`id:${c.id}`) ?? activeByCoop.get(`name:${c.name.trim().toLowerCase()}`),
    [activeByCoop],
  );

  const selected = React.useMemo(
    () => coops.find((c) => c.name === selectedName) ?? null,
    [coops, selectedName],
  );

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return coops;
    return coops.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q),
    );
  }, [coops, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, filtered.length);
  const paged = React.useMemo(
    () => filtered.slice(startIdx, endIdx),
    [filtered, startIdx, endIdx],
  );

  const triggerText = selected
    ? `${selected.name} (${selected.code}) · Kapasitas ${selected.capacityBirds.toLocaleString("id-ID")} ekr`
    : placeholder;

  return (
    <>
      <Pressable
        onPress={() => {
          setQuery("");
          setPage(1);
          setWarningMsg(null);
          setOpen(true);
        }}
        className="bg-input border-border h-10 flex-row items-center justify-between rounded-lg border px-3 gap-2"
      >
        <Text
          className={`text-sm flex-1 min-w-0 ${!selected ? "text-muted-foreground" : "text-foreground"}`}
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
              placeholder="Cari nama atau kode kandang..."
              autoFocus
              className="h-9 flex-1 border-0 bg-transparent px-0 text-sm shadow-none focus-visible:ring-0"
            />
          </View>

          {warningMsg ? (
            <View className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-3.5 py-2.5 flex-row items-center gap-2">
              <AlertTriangle size={16} color="#D97706" />
              <Text className="flex-1 text-xs sm:text-sm font-medium text-foreground">
                {warningMsg}
              </Text>
            </View>
          ) : null}

          <View className="rounded-xl border border-border/80 overflow-hidden bg-card">
            <View className="sm:hidden bg-muted/50 border-b border-border/80 px-3.5 py-2">
              <Text className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Pilih Kandang
              </Text>
            </View>
            <View className="hidden sm:flex flex-row items-center bg-muted/50 border-b border-border/80 px-4 py-2.5 gap-4">
              <Text className="w-32 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Kode
              </Text>
              <Text className="flex-[1.5] min-w-[120px] text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Nama Kandang
              </Text>
              <Text className="w-28 text-xs font-semibold uppercase tracking-wide text-muted-foreground text-right">
                Kapasitas
              </Text>
              <Text className="w-44 text-xs font-semibold uppercase tracking-wide text-muted-foreground text-center">
                Status Kandang
              </Text>
            </View>

            <ScrollView className="max-h-[420px]">
              {paged.length === 0 ? (
                <View className="py-8 px-4 items-center">
                  <Text className="text-sm text-muted-foreground">
                    Tidak ada kandang yang cocok dengan pencarian.
                  </Text>
                </View>
              ) : (
                paged.map((c, idx) => {
                  const occupiedBy = getActiveBatchForCoop(c);
                  const isOccupied = Boolean(occupiedBy);
                  const active = c.name === selectedName;
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => {
                        if (occupiedBy) {
                          setWarningMsg(
                            `Kandang "${c.name}" sedang dipakai batch aktif ${occupiedBy.batchCode}. Pilih kandang lain yang kosong atau tutup siklus batch lama terlebih dahulu.`,
                          );
                          return;
                        }
                        setWarningMsg(null);
                        onSelect(c);
                        setOpen(false);
                      }}
                      className={`${idx > 0 ? "border-t border-border/50" : ""} ${
                        isOccupied
                          ? "bg-muted/30 opacity-60"
                          : active
                            ? "bg-primary/10"
                            : "active:bg-muted/40"
                      }`}
                    >
                      {/* Mobile Card Row */}
                      <View className="sm:hidden px-3.5 py-3 gap-1">
                        <View className="flex-row flex-wrap items-center justify-between gap-2">
                          <View className="flex-row items-center gap-1.5 flex-1 min-w-0">
                            {active && !isOccupied ? <Check size={14} color="#01A481" /> : null}
                            <Text
                              className={`text-sm flex-1 min-w-0 ${
                                active && !isOccupied ? "font-bold text-primary" : "font-semibold text-foreground"
                              }`}
                              numberOfLines={1}
                            >
                              {c.code} · {c.name}
                            </Text>
                          </View>
                          {occupiedBy ? (
                            <View className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5">
                              <Text className="text-[11px] font-semibold text-amber-600 dark:text-amber-400" numberOfLines={1}>
                                Terisi · {occupiedBy.batchCode}
                              </Text>
                            </View>
                          ) : (
                            <View className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5">
                              <Text className="text-[11px] font-semibold text-primary">
                                Kosong / Siap
                              </Text>
                            </View>
                          )}
                        </View>
                        <Text className="text-xs text-muted-foreground">
                          Kapasitas {c.capacityBirds.toLocaleString("id-ID")} ekor
                        </Text>
                      </View>

                      {/* Tablet/Desktop Table Row */}
                      <View className="hidden sm:flex flex-row items-center px-4 py-3 gap-4">
                        <View className="w-32 flex-row items-center gap-1.5">
                          {active && !isOccupied ? <Check size={14} color="#01A481" /> : null}
                          <Text
                            className={`text-sm font-mono ${
                              active && !isOccupied ? "font-bold text-primary" : "font-medium text-foreground"
                            }`}
                            numberOfLines={1}
                          >
                            {c.code}
                          </Text>
                        </View>
                        <View className="flex-[1.5] min-w-[120px]">
                          <Text
                            className={`text-sm ${
                              active && !isOccupied ? "font-bold text-primary" : "font-semibold text-foreground"
                            }`}
                            numberOfLines={1}
                          >
                            {c.name}
                          </Text>
                        </View>
                        <Text className="w-28 text-sm font-medium text-foreground text-right">
                          {c.capacityBirds.toLocaleString("id-ID")} ekr
                        </Text>
                        <View className="w-44 items-center">
                          {occupiedBy ? (
                            <View className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5">
                              <Text className="text-[11px] font-semibold text-amber-600 dark:text-amber-400" numberOfLines={1}>
                                Terisi · {occupiedBy.batchCode}
                              </Text>
                            </View>
                          ) : (
                            <View className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5">
                              <Text className="text-[11px] font-semibold text-primary">
                                Kosong / Siap
                              </Text>
                            </View>
                          )}
                        </View>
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
                Menampilkan {startIdx + 1}–{endIdx} dari {filtered.length} kandang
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
