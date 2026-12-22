import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { usePathname } from "expo-router";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, MoreVertical, Search, Trash2, Edit } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Cell, Chip } from "@/components/akuntra/basics";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { statusText } from "@/lib/labels";
import { DatePicker } from "@/components/akuntra/dialogs";
import { useBreakpoint } from "@/hooks/use-breakpoint";
import { colors } from "@/tokens";
import { cn } from "@/lib/utils";
import type { Col, Row } from "@/constants/modules";

const DEFAULT_PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 20, 30, 50, 100] as const;
// Ingat halaman & jumlah baris per halaman tiap rute/tabel agar tidak reset ke halaman 1 saat kembali dari halaman detail
const paginationMemory = new Map<string, { page: number; limit: number }>();

export function FilterBar({
  search,
  onSearch,
  statuses,
  status,
  onStatus,
  right,
  placeholder = "Cari",
  date,
  onDate,
  datePlaceholder = "Filter tanggal...",
}: {
  search: string;
  onSearch: (v: string) => void;
  statuses?: string[];
  status?: string;
  onStatus?: (v: string) => void;
  right?: React.ReactNode;
  placeholder?: string;
  date?: string;
  onDate?: (v: string) => void;
  datePlaceholder?: string;
}) {
  return (
    <View className="mb-4 gap-3">
      <View className="flex-row flex-wrap items-center gap-2.5 w-full">
        <View className="bg-card border-border/80 h-10 w-full sm:w-auto sm:max-w-md sm:flex-1 sm:min-w-[200px] flex-row items-center gap-2.5 rounded-xl border px-3 shadow-sm">
          <Search size={15} color={colors.muted} />
          <Input
            value={search}
            onChangeText={onSearch}
            placeholder={placeholder}
            className="h-8 flex-1 border-0 bg-transparent px-0 shadow-none text-xs sm:h-8"
          />
        </View>
        {onDate ? (
          <View className="w-full sm:w-auto">
            <DatePicker
              value={date}
              onChange={onDate}
              placeholder={datePlaceholder}
              clearable
              className="h-10 w-full sm:w-auto sm:min-w-[170px] sm:max-w-[240px] rounded-xl bg-card border-border/80 shadow-sm px-3"
            />
          </View>
        ) : null}
        <Text className="text-muted-foreground hidden text-xs md:flex">Urutan: terbaru</Text>
        {right}
      </View>
      {statuses && statuses.length > 1 && onStatus ? (
        <View className="flex-row flex-wrap items-center gap-2 w-full">
          <Chip label="Semua" active={!status} onPress={() => onStatus("")} />
          {statuses.map((s) => (
            <Chip key={s} label={statusText(s)} active={status === s} onPress={() => onStatus(s === status ? "" : s)} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function DataTable({
  columns,
  rows,
  onRowPress,
  selectedId,
  selectable = true,
  selectedIds: controlledSelectedIds,
  onSelectionChange,
  pageSize = DEFAULT_PAGE_SIZE,
  renderActions,
  actionsWidth,
  onBulkDelete,
  bulkActions,
  searchable = false,
  searchPlaceholder = "Cari data...",
  hidePagination = false,
}: {
  columns: Col[];
  rows: Row[];
  onRowPress?: (r: Row) => void;
  selectedId?: string;
  selectable?: boolean;
  selectedIds?: string[];
  onSelectionChange?: (selectedIds: string[]) => void;
  pageSize?: number;
  renderActions?: (r: Row) => React.ReactNode;
  actionsWidth?: number;
  onBulkDelete?: (selectedIds: string[]) => void;
  bulkActions?: (selectedIds: string[], clearSelection: () => void) => React.ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  hidePagination?: boolean;
}) {
  const { isMobile } = useBreakpoint();
  const pathname = usePathname();
  const colSignature = React.useMemo(() => columns.map((c) => c.key).join("|"), [columns]);
  const memoryKey = `${pathname || "root"}::${colSignature}`;
  const defaultLimit = pageSize === 8 ? 10 : pageSize;
  const [mobileViewMode, setMobileViewMode] = React.useState<"cards" | "table">("cards");
  const effectiveActionsWidth = actionsWidth ?? (renderActions ? 136 : 64);
  const [currentPage, setCurrentPage] = React.useState<number>(() => paginationMemory.get(memoryKey)?.page ?? 1);
  const [limit, setLimit] = React.useState<number>(() => paginationMemory.get(memoryKey)?.limit ?? defaultLimit);
  const prevMemoryKeyRef = React.useRef(memoryKey);

  React.useEffect(() => {
    if (prevMemoryKeyRef.current !== memoryKey) {
      prevMemoryKeyRef.current = memoryKey;
      const saved = paginationMemory.get(memoryKey);
      setCurrentPage(saved?.page ?? 1);
      setLimit(saved?.limit ?? defaultLimit);
      return;
    }
    paginationMemory.set(memoryKey, { page: currentPage, limit });
  }, [memoryKey, currentPage, limit, defaultLimit]);
  const [internalSelectedIds, setInternalSelectedIds] = React.useState<string[]>([]);
  const selectedIds = controlledSelectedIds !== undefined ? controlledSelectedIds : internalSelectedIds;

  const updateSelectedIds = React.useCallback(
    (newIds: string[]) => {
      if (controlledSelectedIds === undefined) {
        setInternalSelectedIds(newIds);
      }
      onSelectionChange?.(newIds);
    },
    [controlledSelectedIds, onSelectionChange]
  );

  const [sortKey, setSortKey] = React.useState<string | null>(null);
  const [sortOrder, setSortOrder] = React.useState<"asc" | "desc">("asc");
  const [searchQuery, setSearchQuery] = React.useState("");

  const filteredRows = React.useMemo(() => {
    if (!rows || !rows.length) return [];
    const q = searchable ? searchQuery.trim().toLowerCase() : "";
    if (!q) return rows;
    const colKeys = columns.map((c) => c.key);
    return rows.filter((row) => {
      for (const key of colKeys) {
        const v = row[key];
        if (v !== undefined && v !== null && String(v).toLowerCase().includes(q)) {
          return true;
        }
      }
      return false;
    });
  }, [rows, searchable, searchQuery, columns]);

  // Sort logic
  const sortedRows = React.useMemo(() => {
    if (!filteredRows.length) return [];
    if (!sortKey) return filteredRows;
    return [...filteredRows].sort((a, b) => {
      const valA = a[sortKey];
      const valB = b[sortKey];
      if (valA === valB) return 0;
      if (valA === undefined || valA === null) return 1;
      if (valB === undefined || valB === null) return -1;
      const res = String(valA).localeCompare(String(valB), undefined, { numeric: true });
      return sortOrder === "asc" ? res : -res;
    });
  }, [filteredRows, sortKey, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / limit));
  const validPage = Math.min(currentPage, totalPages);
  const startIndex = (validPage - 1) * limit;
  const currentRows = hidePagination ? sortedRows : sortedRows.slice(startIndex, startIndex + limit);

  function handleSelectAll() {
    const currentPageIds = currentRows.map((r) => String(r.id));
    const allPageSelected = currentPageIds.length > 0 && currentPageIds.every((id) => selectedIds.includes(id));
    if (allPageSelected) {
      const next = selectedIds.filter((id) => !currentPageIds.includes(id));
      updateSelectedIds(next);
    } else {
      const next = Array.from(new Set([...selectedIds, ...currentPageIds]));
      updateSelectedIds(next);
    }
  }

  function handleToggleRow(id: string | number) {
    const sid = String(id);
    const next = selectedIds.includes(sid)
      ? selectedIds.filter((x) => x !== sid)
      : [...selectedIds, sid];
    updateSelectedIds(next);
  }

  function handleSort(key: string) {
    if (sortKey === key) {
      if (sortOrder === "asc") setSortOrder("desc");
      else {
        setSortKey(null);
        setSortOrder("asc");
      }
    } else {
      setSortKey(key);
      setSortOrder("asc");
    }
  }

  const allSelected = currentRows.length > 0 && currentRows.every((r) => selectedIds.includes(String(r.id)));

  const tableContent = (
    <View className="bg-card border-border/80 w-full overflow-hidden rounded-2xl border shadow-sm">
      {selectable && selectedIds.length > 0 ? (
        <View className="bg-primary/10 border-b border-primary/20 px-4 py-2.5 flex-row flex-wrap items-center justify-between gap-2">
          <View className="flex-row items-center gap-2">
            <View className="bg-primary size-5 rounded-full items-center justify-center">
              <Text className="text-[11px] font-bold text-white">{selectedIds.length}</Text>
            </View>
            <Text className="text-xs font-semibold text-foreground">
              {selectedIds.length} data terpilih
            </Text>
          </View>
          <View className="flex-row items-center gap-2">
            {onBulkDelete ? (
              <Button
                size="sm"
                variant="destructive"
                className="h-8 px-2.5 flex-row items-center gap-1.5 bg-danger"
                onPress={() => onBulkDelete(selectedIds)}
              >
                <Trash2 size={13} color="#ffffff" />
                <Text className="text-xs font-semibold text-white">Hapus Terpilih ({selectedIds.length})</Text>
              </Button>
            ) : null}
            {bulkActions ? bulkActions(selectedIds, () => updateSelectedIds([])) : null}
            <Button
              size="sm"
              variant="outline"
              className="h-8 px-2.5"
              onPress={() => updateSelectedIds([])}
            >
              <Text className="text-xs">Batalkan</Text>
            </Button>
          </View>
        </View>
      ) : null}
      {isMobile ? (
        <View className="flex-row items-center justify-between px-3.5 py-2.5 border-b border-border/60 bg-muted/30">
          <Text className="text-[11px] font-semibold text-muted-foreground">
            {sortedRows.length} data ditemukan
          </Text>
          <View className="flex-row items-center rounded-lg border border-border/70 bg-card p-0.5">
            <Pressable
              onPress={() => setMobileViewMode("cards")}
              className={cn(
                "px-2.5 py-1 rounded-md",
                mobileViewMode === "cards" ? "bg-primary" : "hover:bg-muted/30"
              )}
            >
              <Text className={cn("text-[10px] font-bold", mobileViewMode === "cards" ? "text-primary-foreground" : "text-muted-foreground")}>
                Kartu
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setMobileViewMode("table")}
              className={cn(
                "px-2.5 py-1 rounded-md",
                mobileViewMode === "table" ? "bg-primary" : "hover:bg-muted/30"
              )}
            >
              <Text className={cn("text-[10px] font-bold", mobileViewMode === "table" ? "text-primary-foreground" : "text-muted-foreground")}>
                Tabel
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {isMobile && mobileViewMode === "cards" ? (
        <View className="p-3 gap-2.5">
          {selectable && (
            <View className="flex-row items-center justify-between px-1 py-1">
              <Pressable
                onPress={handleSelectAll}
                className="flex-row items-center gap-2"
              >
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={handleSelectAll}
                />
                <Text className="text-xs font-semibold text-muted-foreground">
                  Pilih Semua di Halaman Ini
                </Text>
              </Pressable>
            </View>
          )}

          {currentRows.map((r, rowIdx) => {
            if (!r) return null;
            const rowKey = r.id != null ? `${r.id}-${r.direction ?? ""}-${rowIdx}` : `row-${rowIdx}`;
            const isRowSelected = (selectedIds && selectedIds.includes(String(r.id))) || selectedId === String(r.id);

            const primaryCol = columns.find((c) => c.primary) || columns[0];
            const statusCol = columns.find((c) => c.fmt === "status" || c.key === "status");
            const otherCols = columns.filter((c) => c.key !== primaryCol?.key && c.key !== statusCol?.key);

            const primaryValue = primaryCol ? String(r[primaryCol.key] ?? "-") : `Item #${r.id}`;
            const statusValue = statusCol ? r[statusCol.key] : r.status;

            return (
              <Pressable
                key={rowKey}
                onPress={() => onRowPress?.(r)}
                className={cn(
                  "p-3.5 rounded-xl border border-border/80 bg-card active:bg-panel transition-colors gap-2.5 shadow-xs",
                  isRowSelected ? "bg-primary/5 border-primary" : ""
                )}
              >
                {/* Header Card: Seleksi + Kolom Utama + Status */}
                <View className="flex-row items-start justify-between gap-2">
                  <View className="flex-1 flex-row items-start gap-2.5">
                    {selectable && (
                      <View
                        className="pt-0.5"
                        onStartShouldSetResponder={() => true}
                        onTouchEnd={(e) => {
                          e.stopPropagation();
                          handleToggleRow(r.id);
                        }}
                      >
                        <Checkbox
                          checked={selectedIds.includes(String(r.id))}
                          onCheckedChange={() => handleToggleRow(r.id)}
                        />
                      </View>
                    )}
                    <View className="flex-1">
                      <Text className={cn("text-sm font-bold", isRowSelected ? "text-primary" : "text-foreground")}>
                        {primaryValue}
                      </Text>
                      {primaryCol && primaryCol.label && (
                        <Text className="text-[10px] text-muted-foreground">
                          {primaryCol.label}
                        </Text>
                      )}
                    </View>
                  </View>

                  {statusValue != null && statusValue !== "" ? (
                    <StatusBadge status={String(statusValue)} />
                  ) : null}
                </View>

                {/* Body Card: Kolom-kolom pendukung */}
                {otherCols.length > 0 && (
                  <View className="border-t border-border/40 pt-2 gap-1.5">
                    {otherCols.map((c) => {
                      const val = r[c.key];
                      if (val === undefined || val === null || val === "") return null;
                      return (
                        <View key={c.key} className="flex-row items-center justify-between gap-2">
                          <Text className="text-[11px] text-muted-foreground w-1/3" numberOfLines={1}>
                            {c.label}
                          </Text>
                          <View className="flex-1 items-end">
                            {c.bold ? (
                              <Text className="text-xs font-bold text-foreground" numberOfLines={1}>
                                {String(val ?? "-")}
                              </Text>
                            ) : (
                              <Cell fmt={c.fmt} value={val} />
                            )}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Footer Card: Aksi */}
                <View className="flex-row items-center justify-end border-t border-border/30 pt-2 mt-0.5">
                  {renderActions ? (
                    <View
                      className="flex-row items-center gap-1.5"
                      onStartShouldSetResponder={() => true}
                      onTouchEnd={(e) => e.stopPropagation()}
                    >
                      {renderActions(r)}
                    </View>
                  ) : (
                    <View className="flex-row items-center gap-1">
                      <Text className="text-[11px] font-semibold text-primary">Lihat Detail</Text>
                      <ChevronRight size={14} color={colors.primary} />
                    </View>
                  )}
                </View>
              </Pressable>
            );
          })}

          {currentRows.length === 0 && (
            <View className="p-8 items-center justify-center">
              <Text className="text-sm font-semibold text-muted-foreground">
                Tidak ada data
              </Text>
            </View>
          )}
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={isMobile}
          contentContainerStyle={{ minWidth: "100%", width: isMobile ? "auto" : "100%" }}
        >
          <View className="w-full flex-1" style={{ minWidth: isMobile ? 760 : undefined }}>
            {/* Header Row */}
            <View className="border-border/70 bg-card/60 flex-row items-center border-b px-4 py-3.5 w-full">
              {selectable && (
                <View className="w-9 items-center justify-center pr-2">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={handleSelectAll}
                  />
                </View>
              )}

              {columns.map((c) => {
                const colStyle = isMobile
                  ? { width: (c.width ? c.width : Math.max(140, (c.flex ?? 1) * 140)) as any }
                  : { flex: c.flex ?? 1, minWidth: (c.width ? c.width : 100) as any };
                return (
                  <Pressable
                    key={c.key}
                    onPress={() => handleSort(c.key)}
                    style={colStyle}
                    className="flex-row items-center gap-1.5 pr-4"
                  >
                    <Text className="text-muted-foreground text-xs font-semibold tracking-wider" numberOfLines={1}>
                      {c.label}
                    </Text>
                    {sortKey === c.key ? (
                      sortOrder === "asc" ? (
                        <ArrowUp size={12} color={colors.primary} />
                      ) : (
                        <ArrowDown size={12} color={colors.primary} />
                      )
                    ) : (
                      <ArrowUpDown size={11} color={colors.muted} />
                    )}
                  </Pressable>
                );
              })}

              <View style={{ width: effectiveActionsWidth }} className="items-center justify-center pr-2">
                <Text className="text-muted-foreground text-xs font-semibold">Aksi</Text>
              </View>
            </View>

            {/* Table Rows */}
            {currentRows.map((r, rowIdx) => {
              if (!r) return null;
              const rowKey = r.id != null ? `${r.id}-${r.direction ?? ""}-${rowIdx}` : `row-${rowIdx}`;
              const isRowSelected = (selectedIds && selectedIds.includes(String(r.id))) || selectedId === String(r.id);
              return (
                <Pressable
                  key={rowKey}
                  onPress={() => onRowPress?.(r)}
                  className={cn(
                    "border-border/40 hover:bg-panel/40 active:bg-panel/60 flex-row items-center border-b px-4 py-3.5 transition-colors w-full",
                    isRowSelected ? "bg-primary/5" : "bg-card"
                  )}
                >
                  {selectable && (
                    <View
                      className="w-9 items-center justify-center pr-2"
                      onStartShouldSetResponder={() => true}
                      onTouchEnd={(e) => {
                        e.stopPropagation();
                        handleToggleRow(r.id);
                      }}
                    >
                      <Checkbox
                        checked={selectedIds.includes(String(r.id))}
                        onCheckedChange={() => handleToggleRow(r.id)}
                      />
                    </View>
                  )}

                  {columns.map((c) => {
                    const cellStyle = isMobile
                      ? { width: (c.width ? c.width : Math.max(140, (c.flex ?? 1) * 140)) as any }
                      : { flex: c.flex ?? 1, minWidth: (c.width ? c.width : 100) as any };
                    return (
                      <View
                        key={c.key}
                        style={cellStyle}
                        className="pr-4 justify-center"
                      >
                        {c.primary ? (
                          <Text className="text-sm font-semibold text-foreground" numberOfLines={1} ellipsizeMode="tail">
                            {String(r[c.key] ?? "-")}
                          </Text>
                        ) : c.bold ? (
                          <Text className="text-sm font-bold text-foreground" numberOfLines={1} ellipsizeMode="tail">
                            {String(r[c.key] ?? "-")}
                          </Text>
                        ) : (
                          <Cell fmt={c.fmt} value={r[c.key]} />
                        )}
                      </View>
                    );
                  })}

                  {/* Actions column */}
                  <View
                    style={{ width: effectiveActionsWidth }}
                    className="flex-row items-center justify-center gap-1.5 pr-2"
                    onStartShouldSetResponder={() => true}
                    onTouchEnd={(e) => e.stopPropagation()}
                  >
                    {renderActions ? (
                      renderActions(r)
                    ) : (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 rounded-lg hover:bg-panel"
                        onPress={() => onRowPress?.(r)}
                      >
                        <ChevronRight size={16} color={colors.muted} />
                      </Button>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      )}

      {/* Pagination Footer */}
      {!hidePagination ? (
      <View className="border-border/60 bg-card/60 flex-row flex-wrap items-center justify-between border-t px-4 py-3 gap-3">
        <View className="flex-row flex-wrap items-center gap-2">
          <Text className="text-xs text-muted-foreground">Tampilkan:</Text>
          <View className="flex-row items-center gap-1">
            {PAGE_SIZE_OPTIONS.map((opt) => {
              const active = limit === opt;
              return (
                <Pressable
                  key={opt}
                  onPress={() => {
                    setLimit(opt);
                    setCurrentPage(1);
                  }}
                  className={cn(
                    "h-7 px-2 items-center justify-center rounded-md border",
                    active
                      ? "bg-primary/15 border-primary"
                      : "bg-panel border-border/80 hover:bg-panel/80"
                  )}
                >
                  <Text
                    className={cn(
                      "text-xs",
                      active ? "text-primary font-bold" : "text-muted-foreground font-medium"
                    )}
                  >
                    {opt}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text className="text-xs text-muted-foreground ml-1">
            ({sortedRows.length === 0 ? 0 : startIndex + 1}-{Math.min(startIndex + limit, sortedRows.length)} dari {sortedRows.length})
          </Text>
        </View>

        <View className="flex-row flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={validPage <= 1}
            onPress={() => setCurrentPage(Math.max(1, validPage - 1))}
            className={cn("h-9 rounded-xl px-2.5 sm:px-3 border-border/80 flex-row items-center gap-1", validPage <= 1 && "opacity-40")}
          >
            <ChevronLeft size={15} color={colors.text} />
            <Text className="text-xs font-semibold">Prev</Text>
          </Button>

          {/* Page numbers indicator */}
          <View className="flex-row items-center gap-1">
            {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
              const p = i + 1;
              const isActive = p === validPage;
              return (
                <Pressable
                  key={p}
                  onPress={() => setCurrentPage(p)}
                  className={cn(
                    "size-8 items-center justify-center rounded-lg border",
                    isActive
                      ? "bg-primary border-primary"
                      : "border-transparent hover:bg-panel"
                  )}
                >
                  <Text
                    className={cn(
                      "text-xs font-semibold",
                      isActive ? "text-primary-foreground font-bold" : "text-muted-foreground"
                    )}
                  >
                    {p}
                  </Text>
                </Pressable>
              );
            })}
            {totalPages > 5 && (
              <>
                <Text className="text-muted-foreground text-xs px-1">...</Text>
                <Pressable
                  onPress={() => setCurrentPage(totalPages)}
                  className={cn(
                    "size-8 items-center justify-center rounded-lg border",
                    validPage === totalPages
                      ? "bg-primary border-primary"
                      : "border-transparent hover:bg-panel"
                  )}
                >
                  <Text
                    className={cn(
                      "text-xs font-semibold",
                      validPage === totalPages ? "text-primary-foreground font-bold" : "text-muted-foreground"
                    )}
                  >
                    {totalPages}
                  </Text>
                </Pressable>
              </>
            )}
          </View>

          <Button
            variant="outline"
            size="sm"
            disabled={validPage >= totalPages}
            onPress={() => setCurrentPage(Math.min(totalPages, validPage + 1))}
            className={cn("h-9 rounded-xl px-3 border-border/80 flex-row items-center gap-1.5", validPage >= totalPages && "opacity-40")}
          >
            <Text className="text-xs font-semibold">Next</Text>
            <ChevronRight size={15} color={colors.text} />
          </Button>
        </View>
      </View>
      ) : null}
    </View>
  );

  if (!searchable) return tableContent;

  return (
    <View className="w-full">
      <FilterBar
        search={searchQuery}
        onSearch={(v) => {
          setSearchQuery(v);
          setCurrentPage(1);
        }}
        placeholder={searchPlaceholder}
      />
      {tableContent}
    </View>
  );
}
