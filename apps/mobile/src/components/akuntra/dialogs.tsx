import * as React from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Calendar as CalendarIcon, Check, ChevronDown, ChevronLeft, ChevronRight, Clock as ClockIcon, Search, FileDown, X, Plus } from "lucide-react-native";
import { QuickAddCustomerDialog } from "./quick-add-customer-dialog";
import { QuickAddSupplierDialog } from "./quick-add-supplier-dialog";
import { QuickAddDealTypeDialog } from "./quick-add-deal-type-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/text";
import { FormField } from "@/components/akuntra/basics";
import { useApp } from "@/store/app-store";
import { colors, BOS_THRESHOLD } from "@/tokens";
import { rupiah, tanggal } from "@/lib/format";
import { cn } from "@/lib/utils";
import { api } from "@/services/api";
import { FileUploader, type FileUploaderHandle } from "@/components/akuntra/file-uploader";
import { downloadQuotationPdf } from "@/modules/quotation/quotation-files";
import { pphRateFor, PPH_MODE_OPTIONS, pphModeToTipe, sumItemDiscounts, type PphMode } from "@/modules/quotation/lib";
import { MODULES, type CreateField, type ModuleDef, type Row } from "@/constants/modules";
import {
  CustomerSelect,
  PoClientSelect,
  QuotationSelect,
  LeadSelect,
  ContinuableInvoiceSelect,
  ProjectSelect,
  SurveySelect,
  PocSelect,
  VisitSelect,
  MaintenanceSelect,
  SupplierPoSelect,
  PurchaseRequestSelect,
  DraftReceivingSelect,
  UserSelect,
  UserMultiSelect,
} from "./document-select";

/** Format angka saat diketik: "1000000" → "1.000.000". Hanya digit yang disimpan. */
export { QuickAddCustomerDialog } from "./quick-add-customer-dialog";
export { QuickAddSupplierDialog } from "./quick-add-supplier-dialog";
export { QuickAddDealTypeDialog } from "./quick-add-deal-type-dialog";
import {
  SupplierSelect,
  formatSupplierLabel,
  getSupplierTagsText,
  cleanSupplierName,
  findSupplierMatch,
} from "./supplier-select";
export { ProductSelect } from "./product-select";
export { UserSelect, UserMultiSelect } from "./document-select";
export {
  SupplierSelect,
  formatSupplierLabel,
  getSupplierTagsText,
  cleanSupplierName,
  findSupplierMatch,
};
export {
  CustomerSelect,
  PoClientSelect,
  QuotationSelect,
  LeadSelect,
  ContinuableInvoiceSelect,
  ProjectSelect,
  SurveySelect,
  PocSelect,
  VisitSelect,
  MaintenanceSelect,
  SupplierPoSelect,
  PurchaseRequestSelect,
  DraftReceivingSelect,
} from "./document-select";
export function formatThousands(raw: any): string {
  if (raw == null || raw === "") return "";
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) return "";
  return Number(digits).toLocaleString("id-ID");
}

const MONTHS_ID = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];
const DAYS_ID = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseIsoDate(v?: string): Date {
  if (v && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const [y, m, d] = v.slice(0, 10).split("-").map(Number);
    if (y && m && d) return new Date(y, m - 1, d);
  }
  return new Date();
}

export function DatePicker({
  value,
  onChange,
  placeholder = "Pilih tanggal",
  error,
  className,
  formatLabel,
  clearable,
}: {
  value?: string;
  onChange: (v: string) => void;
  placeholder?: string;
  error?: boolean;
  className?: string;
  formatLabel?: (iso: string) => string;
  clearable?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const initial = parseIsoDate(value);
  const [viewYear, setViewYear] = React.useState(initial.getFullYear());
  const [viewMonth, setViewMonth] = React.useState(initial.getMonth());
  const [showJump, setShowJump] = React.useState(false);
  const [yearBase, setYearBase] = React.useState(() => Math.floor(initial.getFullYear() / 12) * 12);

  function openPicker() {
    const cur = parseIsoDate(value);
    setViewYear(cur.getFullYear());
    setViewMonth(cur.getMonth());
    setYearBase(Math.floor(cur.getFullYear() / 12) * 12);
    setShowJump(false);
    setOpen(true);
  }

  function prevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function selectQuick(offsetDays: number) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    onChange(toIsoDate(d));
    setOpen(false);
  }

  const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
  // Senin = 0 ... Minggu = 6
  const startOffset = (firstDayOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: (number | null)[] = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const todayIso = toIsoDate(new Date());
  const selectedIso = value ? value.slice(0, 10) : "";

  return (
    <>
      <Pressable
        onPress={openPicker}
        className={cn(
          "bg-input border-border h-11 flex-row items-center justify-between gap-2 rounded-lg border px-3 overflow-hidden",
          error && "border-danger",
          className
        )}
      >
        <Text className={cn("flex-1 min-w-0 text-sm", !selectedIso && "text-muted-foreground")} numberOfLines={1}>
          {selectedIso ? (formatLabel ? formatLabel(selectedIso) : tanggal(selectedIso)) : placeholder}
        </Text>
        <View className="flex-row items-center gap-1.5 shrink-0">
          {clearable && selectedIso ? (
            <Pressable
              hitSlop={8}
              onPress={(e) => {
                e.stopPropagation?.();
                onChange("");
              }}
              className="p-1 hover:bg-muted/30 rounded-full"
            >
              <X size={14} color={colors.muted} />
            </Pressable>
          ) : null}
          <CalendarIcon size={16} color={colors.muted} />
        </View>
      </Pressable>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{placeholder}</DialogTitle>
          </DialogHeader>

          <View className="gap-3">
            {/* Quick shortcuts */}
            <View className="flex-row flex-wrap gap-1.5">
              {clearable ? (
                <Pressable
                  onPress={() => {
                    onChange("");
                    setOpen(false);
                  }}
                  className="bg-danger/10 border-danger/30 hover:bg-danger/20 rounded-lg border px-2.5 py-1.5"
                >
                  <Text className="text-xs font-semibold text-danger">Reset Tanggal</Text>
                </Pressable>
              ) : null}
              {[
                { label: "Hari ini", offset: 0 },
                { label: "Besok", offset: 1 },
                { label: "+7 Hari", offset: 7 },
                { label: "+14 Hari", offset: 14 },
                { label: "+30 Hari", offset: 30 },
              ].map((q) => (
                <Pressable
                  key={q.label}
                  onPress={() => selectQuick(q.offset)}
                  className="bg-panel border-border hover:bg-primary/15 active:bg-primary/20 rounded-lg border px-2.5 py-1.5"
                >
                  <Text className="text-xs font-medium text-foreground">{q.label}</Text>
                </Pressable>
              ))}
            </View>

            {/* Month & Year Navigator */}
            <View className="bg-panel/60 border-border flex-row items-center justify-between rounded-xl border px-2 py-1.5">
              <Pressable
                onPress={prevMonth}
                hitSlop={8}
                className="size-9 items-center justify-center rounded-lg hover:bg-card active:bg-card"
              >
                <ChevronLeft size={18} color={colors.text} />
              </Pressable>
              <Pressable
                onPress={() => {
                  setYearBase(Math.floor(viewYear / 12) * 12);
                  setShowJump((v) => !v);
                }}
                className="flex-row items-center gap-1.5 rounded-lg border border-border/70 bg-card px-3 py-1.5 hover:border-primary/50"
              >
                <Text className="text-sm font-bold text-foreground">
                  {MONTHS_ID[viewMonth]} {viewYear}
                </Text>
                <ChevronDown size={14} color={colors.primary} />
              </Pressable>
              <Pressable
                onPress={nextMonth}
                hitSlop={8}
                className="size-9 items-center justify-center rounded-lg hover:bg-card active:bg-card"
              >
                <ChevronRight size={18} color={colors.text} />
              </Pressable>
            </View>

            {showJump ? (
              <View className="gap-3 rounded-xl border border-border bg-panel/40 p-3">
                {/* Pilih Tahun */}
                <View className="gap-1.5">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Pilih Tahun ({yearBase} – {yearBase + 11})
                    </Text>
                    <View className="flex-row items-center gap-1">
                      <Pressable
                        onPress={() => setYearBase((b) => b - 12)}
                        className="rounded-md border border-border bg-card px-2 py-1"
                      >
                        <ChevronLeft size={14} color={colors.text} />
                      </Pressable>
                      <Pressable
                        onPress={() => setYearBase((b) => b + 12)}
                        className="rounded-md border border-border bg-card px-2 py-1"
                      >
                        <ChevronRight size={14} color={colors.text} />
                      </Pressable>
                    </View>
                  </View>
                  <View className="flex-row flex-wrap gap-1.5">
                    {Array.from({ length: 12 }, (_, i) => yearBase + i).map((yr) => {
                      const activeYr = yr === viewYear;
                      return (
                        <Pressable
                          key={yr}
                          onPress={() => setViewYear(yr)}
                          className={cn(
                            "w-[23%] items-center justify-center rounded-lg border py-2",
                            activeYr
                              ? "border-primary bg-primary"
                              : "border-border bg-card hover:bg-panel",
                          )}
                        >
                          <Text
                            className={cn(
                              "text-xs font-semibold",
                              activeYr ? "text-background font-bold" : "text-foreground",
                            )}
                          >
                            {yr}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                {/* Pilih Bulan */}
                <View className="gap-1.5">
                  <Text className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Pilih Bulan
                  </Text>
                  <View className="flex-row flex-wrap gap-1.5">
                    {MONTHS_ID.map((mName, mIdx) => {
                      const activeMo = mIdx === viewMonth;
                      return (
                        <Pressable
                          key={mName}
                          onPress={() => {
                            setViewMonth(mIdx);
                            setShowJump(false);
                          }}
                          className={cn(
                            "w-[31.5%] items-center justify-center rounded-lg border py-2",
                            activeMo
                              ? "border-primary bg-primary"
                              : "border-border bg-card hover:bg-panel",
                          )}
                        >
                          <Text
                            className={cn(
                              "text-xs font-semibold",
                              activeMo ? "text-background font-bold" : "text-foreground",
                            )}
                          >
                            {mName.slice(0, 3)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </View>
            ) : (
              <>
                {/* Day Headers */}
                <View className="flex-row">
                  {DAYS_ID.map((d) => (
                    <View key={d} className="flex-1 items-center py-1">
                      <Text className="text-[11px] font-semibold text-muted-foreground">{d}</Text>
                    </View>
                  ))}
                </View>

                {/* Calendar Grid */}
                <View className="gap-1">
                  {Array.from({ length: cells.length / 7 }, (_, weekIdx) => (
                    <View key={weekIdx} className="flex-row">
                      {cells.slice(weekIdx * 7, weekIdx * 7 + 7).map((dayNum, di) => {
                        if (!dayNum) {
                          return <View key={`empty-${di}`} className="flex-1 h-10" />;
                        }
                        const iso = toIsoDate(new Date(viewYear, viewMonth, dayNum));
                        const isSelected = iso === selectedIso;
                        const isToday = iso === todayIso;
                        return (
                          <Pressable
                            key={iso}
                            onPress={() => {
                              onChange(iso);
                              setOpen(false);
                            }}
                            className={cn(
                              "flex-1 h-10 items-center justify-center rounded-lg m-0.5",
                              isSelected
                                ? "bg-primary"
                                : isToday
                                  ? "border border-primary/60 bg-primary/10"
                                  : "hover:bg-panel active:bg-panel"
                            )}
                          >
                            <Text
                              className={cn(
                                "text-xs font-medium",
                                isSelected ? "text-background font-bold" : isToday ? "text-primary font-bold" : "text-foreground"
                              )}
                            >
                              {dayNum}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </View>
              </>
            )}
          </View>

          <DialogFooter>
            <Button variant="outline" onPress={() => setOpen(false)}>
              <Text>Tutup</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

const TIME_HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"));
const TIME_MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

function rowsOf<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

function parseTimeValue(v?: string): { hour: string; minute: string } {
  const match = /^(\d{1,2}):(\d{2})/.exec((v ?? "").trim());
  if (!match) return { hour: "09", minute: "00" };
  const hour = Math.min(23, Math.max(0, Number(match[1])));
  const minute = Math.min(59, Math.max(0, Number(match[2])));
  return {
    hour: String(hour).padStart(2, "0"),
    minute: String(minute).padStart(2, "0"),
  };
}

function TimeColumn({
  title,
  values,
  selected,
  onSelect,
}: {
  title: string;
  values: string[];
  selected: string;
  onSelect: (value: string) => void;
}) {
  return (
    <View className="flex-1 gap-1.5">
      <Text className="text-muted-foreground text-xs font-semibold">{title}</Text>
      <ScrollView
        className="bg-input/40 border-border max-h-48 rounded-lg border"
        showsVerticalScrollIndicator
        nestedScrollEnabled
      >
        <View className="gap-0.5 p-1">
          {rowsOf(values, 4).map((row, rowIndex) => (
            <View key={`${title}-${rowIndex}`} className="flex-row gap-0.5">
              {row.map((value) => (
                <Pressable
                  key={value}
                  onPress={() => onSelect(value)}
                  className={cn(
                    "min-h-[34px] flex-1 items-center justify-center rounded-md",
                    value === selected ? "bg-primary" : "hover:bg-panel active:bg-panel",
                  )}
                >
                  <Text
                    className={cn(
                      "text-xs font-medium tabular-nums",
                      value === selected ? "text-background font-bold" : "text-foreground",
                    )}
                  >
                    {value}
                  </Text>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

export function TimePicker({
  value,
  onChange,
  placeholder = "Pilih jam",
  error,
  className,
}: {
  value?: string;
  onChange: (v: string) => void;
  placeholder?: string;
  error?: boolean;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const initial = parseTimeValue(value);
  const [hour, setHour] = React.useState(initial.hour);
  const [minute, setMinute] = React.useState(initial.minute);

  function openPicker() {
    const current = parseTimeValue(value);
    setHour(current.hour);
    setMinute(current.minute);
    setOpen(true);
  }

  function apply() {
    onChange(`${hour}:${minute}`);
    setOpen(false);
  }

  const label = value ? `${parseTimeValue(value).hour}:${parseTimeValue(value).minute}` : "";

  return (
    <>
      <Pressable
        onPress={openPicker}
        className={cn(
          "bg-input border-border h-11 flex-row items-center justify-between rounded-lg border px-3",
          error && "border-danger",
          className,
        )}
      >
        <Text
          className={cn("text-base md:text-sm tabular-nums", !label && "text-muted-foreground")}
          numberOfLines={1}
        >
          {label || placeholder}
        </Text>
        <ClockIcon size={16} color={colors.muted} />
      </Pressable>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Pilih Jam (WIB)</DialogTitle>
          </DialogHeader>

          <View className="gap-3">
            <View className="bg-panel/60 border-border items-center rounded-xl border py-3">
              <Text className="text-foreground text-4xl font-bold tabular-nums">
                {hour}:{minute}
              </Text>
              <Text className="text-muted-foreground text-[11px] font-semibold tracking-wider">WIB</Text>
            </View>

            <View className="flex-row gap-2.5">
              <TimeColumn title="Jam" values={TIME_HOURS} selected={hour} onSelect={setHour} />
              <TimeColumn title="Menit" values={TIME_MINUTES} selected={minute} onSelect={setMinute} />
            </View>
          </View>

          <DialogFooter>
            <Button variant="outline" onPress={() => setOpen(false)}>
              <Text>Batal</Text>
            </Button>
            <Button onPress={apply}>
              <Text>Gunakan Jam</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ConfirmDialog({
  open, onOpenChange, title, description, confirmLabel = "Ya, lanjutkan", destructive, onConfirm, reasonLabel, reasonOptions,
}: {
  open: boolean; onOpenChange: (v: boolean) => void; title: string; description: string; confirmLabel?: string;
  destructive?: boolean; onConfirm: (reason?: string) => unknown; reasonLabel?: string; reasonOptions?: string[];
}) {
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [reason, setReason] = React.useState("");
  const [err, setErr] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setReason("");
      setErr("");
      setSubmitting(false);
    }
  }

  function handleOpenChange(v: boolean) {
    if (!v && submittingRef.current) return;
    if (!v) {
      setReason("");
      setErr("");
    }
    onOpenChange(v);
  }

  async function go() {
    if (submittingRef.current) return;
    if (reasonLabel && !reason.trim()) { setErr(`${reasonLabel} wajib diisi.`); return; }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onConfirm(reason.trim() || undefined);
      submittingRef.current = false;
      setSubmitting(false);
      handleOpenChange(false);
    } catch {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent mobileMode="modal" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {reasonLabel ? (
          <FormField label={reasonLabel} required error={err}>
            {reasonOptions ? (
              <SearchableSelect value={reason} onChange={setReason} options={reasonOptions} placeholder="Pilih alasan" />
            ) : (
              <Textarea value={reason} onChangeText={setReason} placeholder="Tulis alasan singkat" />
            )}
          </FormField>
        ) : null}
        <DialogFooter>
          <Button variant="outline" disabled={submitting} onPress={() => handleOpenChange(false)}><Text>Batal</Text></Button>
          <Button variant={destructive ? "destructive" : "default"} loading={submitting} onPress={go}>
            <Text>{submitting ? "Memproses..." : confirmLabel}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const PRODUCT_UNITS = [
  "unit",
  "pcs",
  "meter",
  "roll",
  "box",
  "pack",
  "set",
  "batang",
  "lembar",
  "pasang",
  "dus",
  "lusin",
  "bungkus",
  "kg",
  "gram",
  "liter",
  "botol",
  "kaleng",
  "lot",
  "titik",
  "paket",
];

export const SERVICE_UNITS = [
  "lot",
  "titik",
  "unit",
  "paket",
  "hari",
  "jam",
  "bulan",
  "tahun",
  "orang",
  "kunjungan",
  "meter",
];

export function SearchableSelect({
  value,
  onChange,
  options,
  placeholder = "Pilih",
  error,
  onAddNew,
  addNewLabel,
  dialogClassName,
  dialogStyle,
  className,
  clearable,
  allowCustom,
}: {
  value?: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder?: string;
  error?: boolean;
  onAddNew?: () => void;
  addNewLabel?: string;
  dialogClassName?: string;
  dialogStyle?: any;
  className?: string;
  clearable?: boolean;
  allowCustom?: boolean;
}) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const allOptions = React.useMemo(() => {
    const base = (options || []).filter((o) => typeof o === "string");
    if (allowCustom && value && value.trim() && !base.some((o) => o.toLowerCase() === value.trim().toLowerCase())) {
      return [value.trim(), ...base];
    }
    return base;
  }, [options, allowCustom, value]);
  const trimmedQ = q.trim();
  const list = allOptions.filter((o) => o.toLowerCase().includes(trimmedQ.toLowerCase()));
  const canUseCustom = Boolean(
    allowCustom &&
      trimmedQ &&
      !allOptions.some((o) => o.toLowerCase() === trimmedQ.toLowerCase()),
  );
  const hasExactMatch = Boolean(value && allOptions.some((o) => o === value));
  const selectedOption = hasExactMatch
    ? value
    : allOptions.find((o) => Boolean(value && value !== "-" && (o.startsWith(`${value} -`) || o.startsWith(`${value} ·`) || o.startsWith(`${value} (`))));
  const displayLabel = selectedOption || value;
  return (
    <>
      <View className="flex-row items-center gap-1.5 w-full">
        <Pressable
          onPress={() => { setQ(""); setOpen(true); }}
          className={cn("bg-input border-border h-11 flex-row items-center justify-between rounded-lg border px-3 flex-1", error && "border-danger", className)}
        >
          <Text className={cn("text-base md:text-sm", !value && "text-muted-foreground")} numberOfLines={1}>{displayLabel || placeholder}</Text>
          <View className="flex-row items-center gap-1.5">
            {clearable && value ? (
              <Pressable
                hitSlop={8}
                onPress={(e) => {
                  e.stopPropagation?.();
                  onChange("");
                }}
                className="p-1 hover:bg-muted/30 rounded-full"
              >
                <X size={14} color={colors.muted} />
              </Pressable>
            ) : null}
            <ChevronDown size={16} color={colors.muted} />
          </View>
        </Pressable>
        {onAddNew ? (
          <Button
            variant="outline"
            size="icon"
            onPress={onAddNew}
            className="h-11 w-11 shrink-0 border-primary/40 bg-primary/10 hover:bg-primary/20 active:bg-primary/30"
          >
            <Plus size={18} color={colors.primary} />
          </Button>
        ) : null}
      </View>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className={cn("sm:max-w-md z-[60]", dialogClassName)}
          style={dialogStyle}
        >
          <DialogHeader><DialogTitle>{placeholder}</DialogTitle></DialogHeader>
          {onAddNew ? (
            <Pressable
              onPress={() => {
                setOpen(false);
                onAddNew();
              }}
              className="flex-row items-center gap-2 px-3 py-2.5 rounded-lg bg-primary/10 border border-primary/30 active:bg-primary/20 mb-1"
            >
              <Plus size={16} color={colors.primary} />
              <Text className="text-sm font-semibold text-primary">
                {addNewLabel || "+ Tambah Baru"}
              </Text>
            </Pressable>
          ) : null}
          <View className="bg-input border-border h-11 flex-row items-center gap-2 rounded-lg border px-3 mb-2">
            <Search size={16} color={colors.muted} />
            <Input
              value={q}
              onChangeText={setQ}
              placeholder={allowCustom ? "Cari atau ketik satuan baru..." : "Cari..."}
              autoFocus
              onSubmitEditing={() => {
                if (canUseCustom) {
                  onChange(trimmedQ);
                  setOpen(false);
                }
              }}
              className="h-9 flex-1 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 focus-visible:border-transparent outline-none ring-0 web:focus-visible:ring-0 web:focus-visible:outline-none"
            />
          </View>
          <ScrollView style={{ maxHeight: 320 }}>
            {canUseCustom ? (
              <Pressable
                onPress={() => {
                  onChange(trimmedQ);
                  setOpen(false);
                }}
                className="flex-row items-center gap-2 px-3 py-2.5 rounded-lg bg-primary/10 border border-primary/30 active:bg-primary/20 mb-1"
              >
                <Plus size={15} color={colors.primary} />
                <Text className="text-sm font-semibold text-primary">
                  Pakai &quot;{trimmedQ}&quot;
                </Text>
              </Pressable>
            ) : null}
            {list.map((o, idx) => {
              const str = String(o ?? "");
              const isSelected = Boolean(selectedOption && str === selectedOption);
              return (
                <Pressable
                  key={`${str}-${idx}`}
                  onPress={() => { onChange(str); setOpen(false); }}
                  className="active:bg-panel hover:bg-panel min-h-[44px] flex-row items-center justify-between rounded-lg px-3"
                >
                  <Text className={cn("flex-1 text-sm", isSelected && "font-semibold text-primary")}>{str}</Text>
                  {isSelected ? <Check size={16} color={colors.primary} /> : null}
                </Pressable>
              );
            })}
            {list.length === 0 && !canUseCustom ? <Text className="text-muted-foreground px-3 py-4 text-sm">Tidak ditemukan.</Text> : null}
          </ScrollView>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function MultiSelect({
  values = [], onChange, options, placeholder = "Pilih", error,
}: { values?: string[]; onChange: (v: string[]) => void; options: string[]; placeholder?: string; error?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const list = options.filter((o) => o.toLowerCase().includes(q.toLowerCase()));

  const norm = (s?: string) => (s ? (s.split("(")[0] ?? "").trim().toLowerCase() : "");
  const isSelected = (o: string) => (values ?? []).some((v) => norm(v) === norm(o) || (v ?? "").trim() === o.trim());

  function toggle(o: string) {
    if (isSelected(o)) {
      onChange((values ?? []).filter((x) => norm(x) !== norm(o) && (x ?? "").trim() !== o.trim()));
    } else {
      onChange([...(values ?? []), o]);
    }
  }

  const displayText = values.length === 0
    ? placeholder
    : values.length <= 2
    ? values.join(", ")
    : `${values.length} dipilih (${values.slice(0, 2).join(", ")}...)`;

  return (
    <>
      <Pressable
        onPress={() => { setQ(""); setOpen(true); }}
        className={cn("bg-input border-border min-h-[44px] flex-row items-center justify-between rounded-lg border px-3 py-2", error && "border-danger")}
      >
        <Text className={cn("text-base md:text-sm flex-1 mr-2", values.length === 0 && "text-muted-foreground")} numberOfLines={2}>
          {displayText}
        </Text>
        <ChevronDown size={16} color={colors.muted} />
      </Pressable>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{placeholder}</DialogTitle>
          </DialogHeader>
          {options.length > 5 ? (
            <View className="bg-input border-border h-11 flex-row items-center gap-2 rounded-lg border px-3">
              <Search size={16} color={colors.muted} />
              <Input
                value={q}
                onChangeText={setQ}
                placeholder={`Cari ${placeholder.replace(/^Pilih\s*/i, "").toLowerCase()}...`}
                className="h-9 flex-1 border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 focus-visible:border-transparent outline-none ring-0 web:focus-visible:ring-0 web:focus-visible:outline-none"
              />
            </View>
          ) : null}
          <ScrollView style={{ maxHeight: 320 }} contentContainerClassName="gap-1">
            {list.map((o) => {
              const selected = isSelected(o);
              return (
                <Pressable
                  key={o}
                  onPress={() => toggle(o)}
                  className={cn(
                    "hover:bg-panel active:bg-panel min-h-[42px] flex-row items-center justify-between rounded-lg px-3 py-2 transition-colors",
                    selected && "bg-primary/10"
                  )}
                >
                  <Text className={cn("flex-1 text-sm", selected ? "font-semibold text-primary" : "text-foreground")}>{o}</Text>
                  {selected ? <Check size={16} color={colors.primary} /> : null}
                </Pressable>
              );
            })}
            {list.length === 0 ? <Text className="text-muted-foreground px-3 py-4 text-sm">Tidak ditemukan.</Text> : null}
          </ScrollView>
          <DialogFooter>
            <Button size="sm" onPress={() => setOpen(false)} className="w-full">
              <Text>Selesai ({values.length} Dipilih)</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function FileField({
  fieldKey, label, kind, category, required, onCount, handleRef,
}: {
  fieldKey: string;
  label: string;
  kind?: "foto" | "dokumen" | "video" | "semua";
  category?: string;
  required?: boolean;
  onCount: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  handleRef?: (h: FileUploaderHandle | null) => void;
}) {
  const handleCount = React.useCallback(
    (count: number) => {
      onCount((s) => ({ ...s, [fieldKey]: `${count} file terlampir` }));
    },
    [fieldKey, onCount],
  );
  const effectiveKind = kind ?? (/foto|gambar|image|nota/i.test(label) ? "foto" : "dokumen");
  const isPrdOrSpk = /prd|spk|spesifikasi/i.test(label);
  const allowedExtensions = isPrdOrSpk
    ? ["pdf", "docx", "doc", "md", "markdown", "txt"]
    : undefined;
  const accept = isPrdOrSpk
    ? ".pdf,.docx,.doc,.md,.markdown,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,text/markdown,text/plain"
    : undefined;

  return (
    <FileUploader
      label={label}
      kind={effectiveKind}
      category={category}
      required={required}
      onChange={handleCount}
      handleRef={handleRef}
      allowedExtensions={allowedExtensions}
      accept={accept}
      hint={isPrdOrSpk ? "Mendukung dokumen PDF, Word (DOCX/DOC), atau Markdown (MD/TXT) maks 15 MB" : undefined}
    />
  );
}

export function getDynamicOptions(
  f: CreateField,
  data: any,
  moduleKey?: string,
  fallbackUsers: any[] = [],
  fallbackProjects: any[] = [],
  fallbackSupplierPos: any[] = []
): string[] | undefined {
  if (!["select", "multiselect"].includes(f.type)) return f.options;
  const nonEmpty = (arr: string[], fallback?: string[]) => (arr.length > 0 ? Array.from(new Set(arr)) : fallback);
  switch (f.key) {
    case "perusahaan":
    case "customer": {
      const custs = (data.customers ?? []).map((r: any) => String(r.nama || r.name || "")).filter(Boolean);
      if (moduleKey === "projects" || moduleKey === "po-client" || moduleKey === "poc-reports" || moduleKey === "visit-reports") return nonEmpty(["-", ...custs], f.options);
      return nonEmpty(custs, f.options);
    }
    case "sumber":
      return nonEmpty((data.leadSources ?? []).map((r: any) => String(r.nama)).filter(Boolean), f.options);
    case "jenisTransaksi": {
      const customTypes = (data.dealTypes ?? []).map((r: any) => String(r.nama || r.name)).filter(Boolean);
      return nonEmpty(
        Array.from(new Set([...(f.options ?? []), ...customTypes])),
        f.options
      );
    }
    case "supplier": {
      const supps = (data.suppliers ?? []).map((r: any) => {
        const name = String(r.nama || r.name || "").trim();
        if (!name) return "";
        let tagText = "";
        if (r.tagSummary) {
          tagText = String(r.tagSummary).trim();
        } else if (Array.isArray(r.tags) && r.tags.length > 0) {
          tagText = r.tags
            .map((t: any) => (typeof t === "string" ? t : t.itemName || t.nama || ""))
            .filter(Boolean)
            .join(", ");
        } else if (Array.isArray(r.itemTags) && r.itemTags.length > 0) {
          tagText = r.itemTags
            .map((t: any) => (typeof t === "string" ? t : t.itemName || t.nama || ""))
            .filter(Boolean)
            .join(", ");
        } else if (r.tagInput) {
          tagText = String(r.tagInput).trim();
        }
        return tagText ? `${name} - ${tagText}` : name;
      }).filter(Boolean);
      if (moduleKey === "po-client") return nonEmpty(["-", ...supps], f.options);
      return nonEmpty(supps, f.options);
    }
    case "lead": {
      const lList = (data.leads ?? []);
      return nonEmpty(
        [
          "-",
          ...lList.map((l: any) => {
            const name = l.nama || l.name || "";
            const comp = l.perusahaan || l.customer || "";
            return comp ? `${name} · ${comp}` : name;
          }).filter(Boolean),
        ],
        f.options
      );
    }
    case "produk":
    case "item":
      return nonEmpty((data.products ?? []).map((r: any) => String(r.nama)).filter(Boolean), f.options);
    case "penawaran": {
      const qList = (data.quotations ?? []);
      if (moduleKey === "po-client") {
        return nonEmpty(
          [
            "-",
            ...qList.map((q: any) => {
              const num = q.nomor || q.number || "";
              const info = [q.customer, q.lead || q.nama].filter(Boolean).join(" · ");
              return info ? `${num} - ${info}` : num;
            }).filter(Boolean),
          ],
          f.options
        );
      }
      return nonEmpty(["-", ...qList.map((r: any) => String(r.nomor)).filter(Boolean)], f.options);
    }
    case "po": {
      if (moduleKey === "invoices") {
        return nonEmpty(["-", ...(data["po-client"] ?? []).map((r: any) => String(r.nomor)).filter(Boolean)], f.options);
      }
      const rawPos = (data["supplier-pos"] && data["supplier-pos"].length > 0) ? data["supplier-pos"] : fallbackSupplierPos;
      const suppList = rawPos.map((r: any) => {
        const no = String(r.nomor || r.number || "");
        if (!no) return "";
        const extra = [r.supplier, r.item].filter(Boolean).join(" · ");
        return extra ? `${no} - ${extra}` : no;
      }).filter(Boolean);
      if (moduleKey === "damage-reports") {
        const clientPos = (data["po-client"] ?? []).map((r: any) => {
          const no = String(r.nomor || r.number || "");
          if (!no) return "";
          return r.customer ? `${no} - ${r.customer} (SO/PO Client)` : no;
        }).filter(Boolean);
        const invs = (data.invoices ?? [])
          .filter((r: any) => r.direction !== "in")
          .map((r: any) => {
            const no = String(r.nomor || r.number || "");
            if (!no) return "";
            return r.customer ? `${no} - ${r.customer} (Invoice)` : no;
          }).filter(Boolean);
        return nonEmpty(["-", ...suppList, ...clientPos, ...invs], f.options);
      }
      return nonEmpty(["-", ...suppList], f.options);
    }
    case "project": {
      const projList = (data.projects && data.projects.length > 0) ? data.projects : fallbackProjects;
      return nonEmpty(
        ["-", ...projList.map((r: any) => String(r.nama || r.name || "")).filter(Boolean)],
        f.options
      );
    }
    case "survey":
      return nonEmpty(
        ["-", ...(data.surveys ?? []).map((s: any) => `Survey #${s.id} - ${s.lead || s.customer || s.lokasi || "Survey"}`)],
        f.options
      );
    case "pocReport":
    case "poc": {
      const pocList = (data["poc-reports"] ?? []);
      return nonEmpty(
        [
          "-",
          ...pocList.map((p: any) => `POC ${p.nomor || p.number} - ${p.judul || p.title}`).filter(Boolean),
        ],
        f.options
      );
    }
    case "visitReport":
    case "visit":
    case "kunjungan": {
      const visitList = (data["visit-reports"] ?? []);
      return nonEmpty(
        [
          "-",
          ...visitList.map((v: any) => `VISIT ${v.nomor || v.number} - ${v.judul || v.title}`).filter(Boolean),
        ],
        f.options
      );
    }
    case "gudang":
    case "warehouse":
      return nonEmpty(["-", ...(data.warehouses ?? []).map((r: any) => String(r.nama)).filter(Boolean)], f.options);
    case "kategori":
      if (moduleKey === "expenses") {
        return nonEmpty((data.expenseCategories ?? []).map((r: any) => String(r.nama)).filter(Boolean), f.options);
      }
      return nonEmpty((data.productCategories ?? []).map((r: any) => String(r.nama)).filter(Boolean), f.options);
    case "tim": {
      const userList = (data.users && data.users.length > 0) ? data.users : fallbackUsers;
      return nonEmpty(
        userList
          .map((u: any) => {
            const nm = u.name || u.nama;
            const rl = u.roleLabel || u.peran || (u.role ? (u.role.charAt(0).toUpperCase() + u.role.slice(1).toLowerCase()) : "");
            return nm ? `${nm}${rl ? ` (${rl})` : ""}` : "";
          })
          .filter(Boolean),
        f.options
      );
    }
    case "pm":
    case "pemilik":
    case "pic": {
      const userList = (data.users && data.users.length > 0) ? data.users : fallbackUsers;
      return nonEmpty(userList.map((u: any) => String(u.name || u.nama || "")).filter(Boolean), f.options);
    }
    default:
      return f.options;
  }
}

export function FormDialog({
  def,
  open,
  onOpenChange,
  initialRow,
  mode = "create",
  title,
  fields: customFields,
  submitLabel,
  onSubmit,
}: {
  def?: ModuleDef;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initialRow?: Row;
  mode?: "create" | "edit";
  title?: string;
  fields?: CreateField[];
  submitLabel?: string;
  onSubmit?: (row: Record<string, any>) => void | Promise<any>;
}) {
  const { addRow, patchRow, refreshModule, data, toast } = useApp();
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [vals, setVals] = React.useState<Record<string, string>>({});
  const [errs, setErrs] = React.useState<Record<string, string>>({});
  const [soPaymentFlow, setSoPaymentFlow] = React.useState<"REGULER" | "WALK_IN">("REGULER");
  const [soPaymentMethod, setSoPaymentMethod] = React.useState<"TRANSFER" | "TUNAI">("TRANSFER");
  const [fallbackUsers, setFallbackUsers] = React.useState<any[]>([]);
  const [fallbackProjects, setFallbackProjects] = React.useState<any[]>([]);
  const [fallbackSupplierPos, setFallbackSupplierPos] = React.useState<any[]>([]);
  const [fallbackSerials, setFallbackSerials] = React.useState<any[]>([]);
  const [quickCustomerKey, setQuickCustomerKey] = React.useState<string | null>(null);
  const [quickSupplierKey, setQuickSupplierKey] = React.useState<string | null>(null);
  const [quickDealTypeKey, setQuickDealTypeKey] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const fileHandles = React.useRef<(FileUploaderHandle | null)[]>([]);
  const fileHandleAt = (i: number) => (h: FileUploaderHandle | null) => { fileHandles.current[i] = h; };

  React.useEffect(() => {
    if (open && (!data.users || data.users.length === 0)) {
      api<any[]>("GET", "/users/options")
        .then((res) => {
          if (Array.isArray(res) && res.length) setFallbackUsers(res);
        })
        .catch(() => {});
    }
    if (open && (!data.projects || data.projects.length === 0)) {
      api<any>("GET", "/projects?limit=200")
        .then((res) => {
          const items = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
          if (items.length) setFallbackProjects(items);
        })
        .catch(() => {});
    }
    if (open && (def?.key === "damage-reports" || def?.key === "receiving") && (!data["supplier-pos"] || data["supplier-pos"].length === 0)) {
      api<any>("GET", "/supplier-pos?limit=200")
        .then((res) => {
          const items = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
          if (items.length) {
            setFallbackSupplierPos(items.map((r: any) => ({
              ...r,
              nomor: r.number ?? r.nomor,
              supplier: r.supplier?.name ?? r.supplier,
              item: r.items?.[0]?.product?.name ?? r.item,
            })));
          }
        })
        .catch(() => {});
    }
    if (open && def?.key === "damage-reports" && (!data.serials || data.serials.length === 0)) {
      api<any>("GET", "/serials?limit=500")
        .then((res) => {
          const items = Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
          if (items.length) {
            setFallbackSerials(
              items.map((s: any) => ({
                ...s,
                produk: s.product?.name ?? s.produk ?? "",
                sku: s.product?.sku ?? s.sku ?? "",
                gudang: s.warehouse?.name ?? s.gudang ?? "-",
              })),
            );
          }
        })
        .catch(() => {});
    }
  }, [open, data, def?.key]);

  const isSoCreate = mode === "create" && def?.key === "po-client";
  const effectiveDef = def;
  const targetKey = def?.key;
  const fields = customFields ?? effectiveDef?.createFields ?? [];

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      const initFields = customFields ?? def?.createFields ?? [];
      if (mode === "edit" && initialRow) {
        const init: Record<string, string> = {};
        initFields.forEach((f) => {
          if (f.type === "file" || f.type === "password") return;
          const rawVal = initialRow[f.key];
          if (rawVal != null && rawVal !== "-") {
            init[f.key] = f.type === "number" ? formatThousands(String(rawVal)) : String(rawVal);
          }
        });
        if (initialRow.sn && initialRow.sn !== "-") {
          init.sn = String(initialRow.sn);
        }
        setVals(init);
      } else {
        const init: Record<string, string> = {};
        const today = toIsoDate(new Date());
        initFields.forEach((f) => {
          if (f.defaultValue != null) {
            init[f.key] = String(f.defaultValue);
          } else if (f.type === "date" && (def?.defaults?.[f.key] || f.required)) {
            init[f.key] = today;
          }
        });
        setVals(init);
        setSoPaymentFlow("REGULER");
        setSoPaymentMethod("TRANSFER");
      }
      setErrs({});
    }
  }

  function handleOpenChange(v: boolean) {
    if (!v && submittingRef.current) return;
    if (!v) {
      setVals({});
      setErrs({});
      fileHandles.current = [];
    }
    onOpenChange(v);
  }

  function dynamicOptions(f: CreateField): string[] | undefined {
    return getDynamicOptions(f, data, targetKey, fallbackUsers, fallbackProjects, fallbackSupplierPos);
  }

  async function submit() {
    if (submittingRef.current) return;
    const e: Record<string, string> = {};
    fields.forEach((f) => {
      if (mode === "edit" && f.type === "password") return;
      if (f.required && !vals[f.key]?.trim()) e[f.key] = "Wajib diisi.";
    });
    setErrs(e);
    if (Object.keys(e).length) return;
    const row: Record<string, any> = {};
    fields.forEach((f) => {
      if (f.type === "file") return;
      if (mode === "edit" && f.type === "password" && !vals[f.key]?.trim()) return;
      row[f.key] = f.type === "number" ? Number(String(vals[f.key] ?? "0").replace(/\D/g, "")) : vals[f.key] ?? "";
    });
    if ((def?.key === "damage-reports" || def?.key === "receiving") && row.po) {
      row.po = (String(row.po).split(" - ")[0] ?? "").trim();
    }
    if (def?.key === "damage-reports" && vals.sn) {
      const cleanSn = (String(vals.sn).split(" (")[0] ?? "").trim();
      row.sn = cleanSn;
      const allSerials = (data.serials && data.serials.length > 0) ? data.serials : fallbackSerials;
      const matchedSn = allSerials.find(
        (s: any) => String(s.sn || "").trim().toLowerCase() === cleanSn.toLowerCase(),
      );
      if (matchedSn?.id) {
        row.serialUnitId = Number(matchedSn.id);
      }
    }
    if (targetKey === "po-client") {
      if (row.penawaran) {
        row.penawaran = (String(row.penawaran).split(" - ")[0] ?? "").trim();
      }
      row.docMode = "SO";
      row.supplier = undefined;
      row.supplierId = undefined;
      if (!row.nomorSo?.trim() && !row.nomor?.trim()) {
        row.nomor = undefined;
        row.nomorSo = undefined;
      } else {
        row.nomor = (row.nomorSo?.trim() || row.nomor?.trim())!;
        row.nomorSo = row.nomor;
      }
      if (row.customer) {
        const cleanCust = (String(row.customer).split(" - ")[0] ?? "").trim();
        const cust = (data.customers ?? []).find(
          (c: any) =>
            (c.nama && c.nama.trim().toLowerCase() === cleanCust.toLowerCase()) ||
            (c.name && c.name.trim().toLowerCase() === cleanCust.toLowerCase())
        );
        if (cust?.id) row.customerId = Number(cust.id);
      }
    }
    if (targetKey === "supplier-pos") {
      if (row.supplier) {
        const cleanSupp = (String(row.supplier).split(" - ")[0] ?? "").trim();
        const suppList = (data.suppliers ?? []);
        const match = suppList.find(
          (s: any) => {
            const sName = String(s.nama || s.name || "").trim().toLowerCase();
            return sName === String(row.supplier).trim().toLowerCase() || sName === cleanSupp.toLowerCase();
          }
        );
        if (match?.id) {
          row.supplierId = Number(match.id);
        }
        row.supplier = cleanSupp;
      }
      const now = new Date(row.tanggal || new Date().toISOString());
      const ym = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
      const seq = String((data["supplier-pos"]?.length || 0) + 1).padStart(3, "0");
      if (!row.nomor?.trim()) {
        row.nomor = `PO/${ym}/${seq}`;
      }
    }
    if (def?.key === "projects") {
      if (row.lead) {
        row.lead = (String(row.lead).split(" · ")[0] ?? "").trim();
      }
      const allUsers = (data.users && data.users.length > 0) ? data.users : fallbackUsers;
      if (row.pm) {
        const pmMatch = allUsers.find((u: any) => {
          const nm = String(u.name || u.nama || "").trim().toLowerCase();
          return nm === String(row.pm).trim().toLowerCase();
        });
        if (pmMatch?.id) row.pmId = Number(pmMatch.id);
      }
      if (row.tim !== undefined) {
        const names = String(row.tim)
          .split(",")
          .map((s) => (s.split("(")[0] ?? "").trim().toLowerCase())
          .filter(Boolean);
        row.memberIds = allUsers
          .filter((u: any) => names.includes(String(u.name ?? u.nama ?? "").trim().toLowerCase()))
          .map((u: any) => Number(u.id))
          .filter((x: number) => !Number.isNaN(x) && x > 0);
      }
    }
    if (def?.key === "invoices") {
      const rawNilai = row.nilai || 0;
      row.tipePpn = vals.tipePpn || "Exclude PPN (11%)";
      row.ppnMode = vals.ppnMode || (row.tipePpn.includes("No") ? "none" : row.tipePpn.includes("Include") ? "include" : "exclude");
      row.pphMode = (vals.pphMode as PphMode) || "none";
      row.tipePph = vals.tipePph || pphModeToTipe(row.pphMode);

      const isNoPpn = row.ppnMode === "none" || row.tipePpn.includes("No");
      const isIncludePpn = row.ppnMode === "include" || row.tipePpn.includes("Include");
      const dpp = isIncludePpn ? Math.round(rawNilai / 1.11) : rawNilai;
      row.ppn = isNoPpn ? 0 : isIncludePpn ? Math.max(0, rawNilai - dpp) : Math.round(rawNilai * 0.11);
      const pphRate = pphRateFor(row.pphMode);
      const pph = Math.round(dpp * pphRate);
      row.pph = pph; // dipotong customer saat membayar
      row.total = isIncludePpn ? rawNilai : rawNilai + row.ppn;
    }
    if (def?.key === "quotations") {
      const tot = Number(row.nilai || row.total || 0);
      // Diskon header tidak boleh lebih kecil dari total diskon per item (diskon item diatur di rincian item).
      const itemDiscFloor = mode === "edit" && Array.isArray(initialRow?.items) ? sumItemDiscounts(initialRow.items) : 0;
      const disc = Math.max(Number(row.disc || 0), itemDiscFloor);
      if (itemDiscFloor > 0) row.disc = disc;
      const net = Math.max(0, tot - disc);
      row.tipePpn = vals.tipePpn || "Exclude PPN (11%)";
      row.ppnMode = vals.ppnMode || (row.tipePpn.includes("No") ? "none" : row.tipePpn.includes("Include") ? "include" : "exclude");
      row.pphMode = (vals.pphMode as PphMode) || "none";
      row.tipePph = vals.tipePph || pphModeToTipe(row.pphMode);

      const isNoPpn = row.ppnMode === "none" || row.tipePpn.includes("No");
      const isIncludePpn = row.ppnMode === "include" || row.tipePpn.includes("Include");
      const dpp = isIncludePpn ? Math.round(net / 1.11) : net;
      if (isNoPpn) {
        row.ppn = 0;
        row.totalAfterDisc = net;
      } else if (isIncludePpn) {
        row.ppn = Math.max(0, net - dpp);
        row.totalAfterDisc = net;
      } else {
        row.ppn = Math.round(net * 0.11);
        row.totalAfterDisc = net + row.ppn;
      }
      // PPh dipotong customer saat membayar: dicatat terpisah, tidak mengurangi nilai penawaran.
      const pphRate = pphRateFor(row.pphMode);
      row.pph = Math.round(dpp * pphRate);
      row.total = tot;
      row.grandTotal = row.totalAfterDisc;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      let uploadedIds: (number | null)[] = [];
      try {
        uploadedIds = await Promise.all(fileHandles.current.map((h) => h?.flush() ?? Promise.resolve(null)));
      } catch (err: any) {
        toast(err?.message || "Gagal mengunggah file lampiran. Periksa format dan ukuran file.", "danger");
        return;
      }
      fields.forEach((f, idx) => {
        const fid = uploadedIds[idx];
        if (f.type === "file" && fid != null) {
          if (f.key === "dokumen" || f.key === "fileId") {
            row.fileId = fid;
          } else {
            row[f.key] = fid;
          }
        }
      });
      if (row.fileId == null) {
        const fallbackFirst = uploadedIds.find((id, idx) => id != null && fields[idx]?.key !== "soFileId");
        if (fallbackFirst != null) row.fileId = fallbackFirst;
      }

      if (onSubmit) {
        await onSubmit(row);
        submittingRef.current = false;
        setSubmitting(false);
        handleOpenChange(false);
      } else if (def) {
        if (mode === "edit" && initialRow) {
          await patchRow(targetKey!, initialRow.id, row);
          toast(`${effectiveDef?.singular ?? def.singular} diperbarui`);
          submittingRef.current = false;
          setSubmitting(false);
          handleOpenChange(false);
        } else {
          const saved = await addRow(targetKey!, row);
          if (saved) {
            toast(`${effectiveDef?.singular ?? def.singular} berhasil dibuat`);
            if (def?.key === "po-client") {
              void refreshModule("po-client");
            }
            submittingRef.current = false;
            setSubmitting(false);
            handleOpenChange(false);
          }
        }
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl md:max-w-2xl lg:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {title ?? (mode === "edit" ? `Ubah ${effectiveDef?.singular ?? "Data"}` : (effectiveDef?.createLabel ?? `Tambah ${effectiveDef?.singular ?? "Data"}`))}
          </DialogTitle>
        </DialogHeader>
        <ScrollView
          style={{ maxHeight: 520 }}
          contentContainerClassName="gap-4 pb-1"
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
        >
          {isSoCreate ? (
            <View className="bg-panel border-border/80 rounded-xl border p-3 gap-2">
              <Text className="text-xs font-bold text-foreground">
                Alur Penjualan & Pembayaran Customer:
              </Text>
              <View className="flex-row flex-wrap gap-1.5">
                <Button
                  size="sm"
                  variant={soPaymentFlow === "REGULER" ? "default" : "outline"}
                  onPress={() => setSoPaymentFlow("REGULER")}
                  className="flex-1 min-w-[160px] h-8 px-2.5"
                >
                  <Text className="text-xs font-semibold">Reguler / PO Client (Tempo / DP)</Text>
                </Button>
                <Button
                  size="sm"
                  variant={soPaymentFlow === "WALK_IN" ? "default" : "outline"}
                  onPress={() => setSoPaymentFlow("WALK_IN")}
                  className="flex-1 min-w-[160px] h-8 px-2.5"
                >
                  <Text className="text-xs font-semibold">Datang Langsung / Nota (Langsung Lunas)</Text>
                </Button>
              </View>
              {soPaymentFlow === "WALK_IN" ? (
                <View className="bg-muted/40 border border-border/60 rounded-lg p-2.5">
                  <Text className="text-[11px] text-muted-foreground">
                    Penjualan langsung / kasir (Walk-in). SO tersimpan tanpa otomatis membuat invoice. Invoice lengkap dengan PPN, diskon &amp; status pelunasan dapat dibuat secara mandiri di detail SO melalui tombol &quot;+ Terbitkan Invoice Keluar&quot;.
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {fields.map((f, i) => {
            const effectiveLabel = f.label;
            const effectivePlaceholder = f.placeholder;
            if (f.type === "file") {
              return (
                <FileField
                  key={f.key}
                  fieldKey={f.key}
                  label={effectiveLabel}
                  kind={f.kind}
                  category={f.category}
                  required={f.required}
                  onCount={setVals}
                  handleRef={fileHandleAt(i)}
                />
              );
            }
            if ((def?.key === "quotations" || def?.key === "invoices") && f.key === "nilai") {
              const currentTipe = vals.tipePpn || "Exclude PPN (11%)";
              const currentPphMode = (vals.pphMode as PphMode) || "none";
              const rawNilai = Number(String(vals.nilai || "").replace(/\D/g, "")) || 0;
              const rawDisc = def?.key === "quotations" ? (Number(String(vals.disc || "").replace(/\D/g, "")) || 0) : 0;
              const netVal = Math.max(0, rawNilai - rawDisc);

              const isInclude = currentTipe.includes("Include");
              const isNoPpn = currentTipe.includes("No") || currentTipe.includes("Tanpa");
              const dppVal = isInclude ? Math.round(netVal / 1.11) : netVal;
              const previewPpn = isNoPpn ? 0 : isInclude ? Math.max(0, netVal - dppVal) : Math.round(netVal * 0.11);
              const pphRate = pphRateFor(currentPphMode);
              const previewPph = Math.round(dppVal * pphRate);
              // Total = DPP + PPN. PPh dipotong customer saat bayar (info), tidak mengurangi total.
              const previewGrand = isInclude ? netVal : netVal + previewPpn;

              const selectedPphOpt = PPH_MODE_OPTIONS.find((o) => o.id === currentPphMode) || PPH_MODE_OPTIONS[0];

              return (
                <View key={f.key} className="gap-2.5">
                  <FormField
                    label={f.label}
                    required={f.required}
                    error={errs[f.key]}
                  >
                    <Input
                      value={vals[f.key] ?? ""}
                      onChangeText={(v) => {
                        const newNilai = Number(v.replace(/\D/g, "")) || 0;
                        setVals((s) => {
                          let nextDisc = s.disc;
                          if (s.discType === "percent" && s.discPercent) {
                            const pct = Number(s.discPercent) || 0;
                            nextDisc = formatThousands(Math.round(newNilai * (pct / 100)));
                          }
                          return {
                            ...s,
                            [f.key]: formatThousands(v),
                            ...(nextDisc !== undefined ? { disc: nextDisc } : {}),
                          };
                        });
                      }}
                      placeholder={f.placeholder || "Contoh: 10.000.000"}
                      keyboardType="numeric"
                      className={cn("h-11 sm:h-11", errs[f.key] && "border-danger")}
                    />
                  </FormField>

                  {/* Switch Include / Exclude PPN / No PPN */}
                  <View className="bg-panel border-border/80 rounded-xl border p-3 gap-2">
                    <Text className="text-xs font-semibold text-foreground">
                      Switch Ketentuan PPN:
                    </Text>
                    <View className="flex-row gap-1.5">
                      {[
                        { id: "Exclude PPN (11%)", label: "Exclude PPN (11%)", mode: "exclude" },
                        { id: "Include PPN (Sudah termasuk)", label: "Include PPN", mode: "include" },
                        { id: "No PPN (Tanpa PPN)", label: "No PPN", mode: "none" },
                      ].map((opt) => {
                        const active = currentTipe === opt.id || (opt.id.startsWith("Exclude") && !vals.tipePpn);
                        return (
                          <Button
                            key={opt.id}
                            size="sm"
                            variant={active ? "default" : "outline"}
                            onPress={() => setVals((s) => ({ ...s, tipePpn: opt.id, ppnMode: opt.mode }))}
                            className="flex-1 h-8 px-2"
                          >
                            <Text className="text-xs">{opt.label}</Text>
                          </Button>
                        );
                      })}
                    </View>
                  </View>

                  {/* Switch Skema PPh (Withholding Tax) */}
                  <View className="bg-panel border-border/80 rounded-xl border p-3 gap-2">
                    <Text className="text-xs font-semibold text-foreground">
                      Skema PPh (Withholding Tax):
                    </Text>
                    <View className="flex-row flex-wrap gap-1.5">
                      {PPH_MODE_OPTIONS.map((opt) => {
                        const active = currentPphMode === opt.id || (opt.id === "none" && !vals.pphMode);
                        return (
                          <Button
                            key={opt.id}
                            size="sm"
                            variant={active ? "default" : "outline"}
                            onPress={() => setVals((s) => ({ ...s, pphMode: opt.id, tipePph: opt.label }))}
                            className="h-8 px-2.5"
                          >
                            <Text className="text-xs">{opt.label}</Text>
                          </Button>
                        );
                      })}
                    </View>
                    <Text className="text-[11px] text-muted-foreground mt-0.5">
                      {selectedPphOpt?.desc}
                    </Text>
                  </View>

                  {/* Ringkasan Estimasi Pajak & Total */}
                  {rawNilai > 0 ? (
                    <View className="bg-card border-border/60 rounded-lg border p-2.5 gap-1 mt-0.5">
                      <View className="flex-row justify-between">
                        <Text className="text-[11px] text-muted-foreground">
                          {isInclude ? "Harga Sebelum PPN (DPP):" : def?.key === "quotations" ? "DPP / Net Setelah Diskon:" : "DPP / Nilai Sebelum Pajak:"}
                        </Text>
                        <Text className="text-[11px] font-medium text-foreground">{rupiah(dppVal)}</Text>
                      </View>
                      <View className="flex-row justify-between">
                        <Text className="text-[11px] text-muted-foreground">
                          {isInclude ? "PPN (11% Termasuk):" : "PPN (11%):"}
                        </Text>
                        <Text className="text-[11px] font-medium text-foreground">
                          {isNoPpn ? "Tanpa PPN (Rp 0)" : rupiah(previewPpn)}
                        </Text>
                      </View>
                      {previewPph > 0 ? (
                        <View className="flex-row justify-between">
                          <Text className="text-[11px] text-muted-foreground">
                            {`PPh dipotong customer saat bayar (${selectedPphOpt?.label ?? "PPh"}):`}
                          </Text>
                          <Text className="text-[11px] font-medium text-muted-foreground">
                            {rupiah(previewPph)}
                          </Text>
                        </View>
                      ) : null}
                      <View className="flex-row justify-between border-t border-border/50 pt-1 mt-0.5">
                        <Text className="text-xs font-bold text-foreground">Estimasi Total (DPP + PPN):</Text>
                        <Text className="text-xs font-bold text-primary">{rupiah(previewGrand)}</Text>
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            }

            if (def?.key === "quotations" && f.key === "disc") {
              const rawNilai = Number(String(vals.nilai || "").replace(/\D/g, "")) || 0;
              const rawDisc = Number(String(vals.disc || "").replace(/\D/g, "")) || 0;
              const isPercent = vals.discType === "percent";
              // Diskon header = diskon per item (diatur di rincian item) + diskon tambahan
              const itemDiscTotal = mode === "edit" && Array.isArray(initialRow?.items) ? sumItemDiscounts(initialRow.items) : 0;
              return (
                <View key={f.key} className="gap-1.5">
                  {itemDiscTotal > 0 ? (
                    <Text className="text-[11px] text-muted-foreground">
                      {`Sudah termasuk diskon per item ${rupiah(itemDiscTotal)}. Diskon tambahan saat ini ${rupiah(Math.max(0, rawDisc - itemDiscTotal))}.`}
                    </Text>
                  ) : null}
                  <View className="flex-row items-center justify-between">
                    <Text className="text-sm font-medium text-foreground">Diskon</Text>
                    <View className="flex-row rounded-lg bg-panel p-0.5 border border-border">
                      <Button
                        size="sm"
                        variant={!isPercent ? "default" : "ghost"}
                        className="h-6 px-2.5 py-0"
                        onPress={() => setVals((s) => ({ ...s, discType: "nominal" }))}
                      >
                        <Text className={`text-xs ${!isPercent ? "text-primary-foreground font-semibold" : "text-muted-foreground"}`}>
                          Nominal (Rp)
                        </Text>
                      </Button>
                      <Button
                        size="sm"
                        variant={isPercent ? "default" : "ghost"}
                        className="h-6 px-2.5 py-0"
                        onPress={() => {
                          const pct = rawNilai > 0 && rawDisc > 0 ? String(Math.round((rawDisc / rawNilai) * 100)) : "";
                          setVals((s) => ({ ...s, discType: "percent", discPercent: pct }));
                        }}
                      >
                        <Text className={`text-xs ${isPercent ? "text-primary-foreground font-semibold" : "text-muted-foreground"}`}>
                          Persen (%)
                        </Text>
                      </Button>
                    </View>
                  </View>
                  {isPercent ? (
                    <View className="gap-1">
                      <Input
                        value={vals.discPercent ?? ""}
                        onChangeText={(p) => {
                          const pctStr = p.replace(/\D/g, "");
                          const pct = Number(pctStr) || 0;
                          const calculatedDisc = Math.round(rawNilai * (pct / 100));
                          setVals((s) => ({
                            ...s,
                            discPercent: pctStr,
                            disc: formatThousands(calculatedDisc),
                          }));
                        }}
                        placeholder="Contoh: 10"
                        keyboardType="numeric"
                        className={cn("h-11 sm:h-11", errs[f.key] && "border-danger")}
                      />
                      <Text className="text-[11px] text-muted-foreground">
                        Nilai diskon: {rupiah(rawDisc)}
                      </Text>
                    </View>
                  ) : (
                    <View className="gap-1">
                      <Input
                        value={vals[f.key] ?? ""}
                        onChangeText={(v) =>
                          setVals((s) => ({
                            ...s,
                            [f.key]: formatThousands(v),
                          }))
                        }
                        placeholder={f.placeholder || "Contoh: 500.000"}
                        keyboardType="numeric"
                        className={cn("h-11 sm:h-11", errs[f.key] && "border-danger")}
                      />
                      {rawNilai > 0 && rawDisc > 0 ? (
                        <Text className="text-[11px] text-muted-foreground">
                          Setara dengan {Math.round((rawDisc / rawNilai) * 100)}%
                        </Text>
                      ) : null}
                    </View>
                  )}
                </View>
              );
            }

            return (
              <FormField
                key={f.key}
                label={mode === "edit" && f.type === "password" ? `${effectiveLabel} (Kosongkan jika tidak diubah)` : effectiveLabel}
                required={mode === "edit" && f.type === "password" ? false : f.required}
                error={errs[f.key]}
              >
                {f.type === "select" ? (
                  (f.key === "supplier" || f.key === "supplierId" || String(f.label || "").toLowerCase() === "supplier") ? (
                    <SupplierSelect
                      value={vals[f.key]}
                      onChange={(v, s) => {
                        setVals((prev) => ({
                          ...prev,
                          [f.key]: v,
                          ...(s?.payment ? { payment: s.payment } : {}),
                        }));
                      }}
                      onAddNew={() => setQuickSupplierKey(f.key)}
                      addNewLabel="+ Tambah Pemasok Baru"
                      placeholder={`Pilih ${f.label.toLowerCase()}...`}
                      error={!!errs[f.key]}
                    />
                  ) : (f.key === "customer" || f.key === "customerId" || f.key === "perusahaan" || String(f.label || "").toLowerCase() === "customer") ? (
                    <CustomerSelect
                      value={vals[f.key]}
                      customerId={vals.customerId}
                      allowClear={!f.required}
                      placeholder={`Pilih ${f.label.toLowerCase()}...`}
                      error={!!errs[f.key]}
                      onAddNew={() => setQuickCustomerKey(f.key)}
                      addNewLabel="+ Tambah Customer Baru"
                      onChange={(cust) => {
                        if (!cust) {
                          setVals((s) => ({
                            ...s,
                            [f.key]: f.required ? "" : "-",
                            ...(s.customerId ? { customerId: "" } : {}),
                          }));
                          return;
                        }
                        const name = cust.nama || cust.name || cust.company || "";
                        const picName = cust.kontak || cust.pic;
                        const picPhone = cust.telepon || cust.phone;
                        const forceContact = Boolean(cust.selectedContactId);
                        setVals((s) => ({
                          ...s,
                          [f.key]: name,
                          customerId: String(cust.id),
                          ...(picName && picName !== "-" && (forceContact || !s.kontak || s.kontak === "-") ? { kontak: picName } : {}),
                          ...(picPhone && (forceContact || !s.telepon || s.telepon === "-") ? { telepon: picPhone } : {}),
                          ...(cust.email && (forceContact || !s.email || s.email === "-") ? { email: cust.email } : {}),
                        }));
                      }}
                    />
                  ) : (f.key === "lead" || f.key === "leadId") ? (
                    <LeadSelect
                      value={vals[f.key]}
                      allowClear={!f.required}
                      placeholder={`Pilih ${f.label.toLowerCase()}...`}
                      error={!!errs[f.key]}
                      onChange={(lead) => {
                        if (!lead) {
                          setVals((s) => ({ ...s, [f.key]: f.required ? "" : "-" }));
                          return;
                        }
                        const cust = lead.perusahaan || lead.customer || "";
                        setVals((s) => ({
                          ...s,
                          [f.key]: lead.nama,
                          ...(cust && (!s.customer || s.customer === "-") ? { customer: cust } : {}),
                          ...(def?.key === "projects" && !s.nama ? { nama: `Project ${lead.nama}` } : {}),
                          ...(def?.key === "surveys" && lead.lokasi && !s.lokasi ? { lokasi: lead.lokasi } : {}),
                        }));
                      }}
                    />
                  ) : (f.key === "project" || f.key === "projectId") ? (
                    <ProjectSelect
                      value={vals[f.key]}
                      projectId={vals.projectId}
                      allowClear={!f.required}
                      placeholder={`Pilih ${f.label.toLowerCase()}...`}
                      error={!!errs[f.key]}
                      onChange={(proj) => {
                        if (!proj) {
                          setVals((s) => ({
                            ...s,
                            [f.key]: f.required ? "" : "-",
                            ...(s.projectId ? { projectId: "" } : {}),
                          }));
                          return;
                        }
                        setVals((s) => ({
                          ...s,
                          [f.key]: proj.nama,
                          projectId: String(proj.id),
                          ...(proj.customer && (!s.customer || s.customer === "-") ? { customer: proj.customer } : {}),
                        }));
                      }}
                    />
                  ) : (f.key === "survey" || f.key === "surveyId") ? (
                    <SurveySelect
                      value={vals[f.key]}
                      surveyId={vals.surveyId}
                      allowClear={!f.required}
                      placeholder={`Pilih ${f.label.toLowerCase()}...`}
                      error={!!errs[f.key]}
                      onChange={(survey) => {
                        if (!survey) {
                          setVals((s) => ({
                            ...s,
                            [f.key]: f.required ? "" : "-",
                            ...(s.surveyId ? { surveyId: "" } : {}),
                          }));
                          return;
                        }
                        const lbl = `Survey #${survey.id} - ${survey.lead || survey.customer || survey.lokasi || "Survey"}`;
                        setVals((s) => ({
                          ...s,
                          [f.key]: lbl,
                          surveyId: String(survey.id),
                        }));
                      }}
                    />
                  ) : (f.key === "pocReport" || f.key === "poc" || f.key === "pocId" || f.key === "pocReportId") ? (
                    <PocSelect
                      value={vals[f.key]}
                      pocId={vals.pocReportId || vals.pocId}
                      allowClear={!f.required}
                      placeholder={`Pilih ${f.label.toLowerCase()}...`}
                      error={!!errs[f.key]}
                      onChange={(poc) => {
                        if (!poc) {
                          setVals((s) => ({
                            ...s,
                            [f.key]: f.required ? "" : "-",
                            ...(s.pocReportId ? { pocReportId: "" } : {}),
                          }));
                          return;
                        }
                        const lbl = `POC ${poc.nomor || poc.number} - ${poc.judul || poc.title}`;
                        setVals((s) => ({
                          ...s,
                          [f.key]: lbl,
                          pocReportId: String(poc.id),
                        }));
                      }}
                    />
                  ) : (f.key === "visitReport" || f.key === "visit" || f.key === "visitId" || f.key === "visitReportId") ? (
                    <VisitSelect
                      value={vals[f.key]}
                      visitId={vals.visitReportId || vals.visitId}
                      allowClear={!f.required}
                      placeholder={`Pilih ${f.label.toLowerCase()}...`}
                      error={!!errs[f.key]}
                      onChange={(visit) => {
                        if (!visit) {
                          setVals((s) => ({
                            ...s,
                            [f.key]: f.required ? "" : "-",
                            ...(s.visitReportId ? { visitReportId: "" } : {}),
                          }));
                          return;
                        }
                        const lbl = `VISIT ${visit.nomor || visit.number} - ${visit.judul || visit.title}`;
                        setVals((s) => ({
                          ...s,
                          [f.key]: lbl,
                          visitReportId: String(visit.id),
                        }));
                      }}
                    />
                  ) : (f.key === "maintenanceReport" || f.key === "maintenance" || f.key === "maintenanceId" || f.key === "maintenanceReportId") ? (
                    <MaintenanceSelect
                      value={vals[f.key]}
                      maintenanceId={vals.maintenanceReportId || vals.maintenanceId}
                      allowClear={!f.required}
                      placeholder={`Pilih ${f.label.toLowerCase()}...`}
                      error={!!errs[f.key]}
                      onChange={(m) => {
                        if (!m) {
                          setVals((s) => ({
                            ...s,
                            [f.key]: f.required ? "" : "-",
                            ...(s.maintenanceReportId ? { maintenanceReportId: "" } : {}),
                          }));
                          return;
                        }
                        const lbl = `MTN ${m.nomor || m.number} - ${m.judul || m.title}`;
                        setVals((s) => ({
                          ...s,
                          [f.key]: lbl,
                          maintenanceReportId: String(m.id),
                        }));
                      }}
                    />
                  ) : (f.key === "penawaran") ? (
                    <QuotationSelect
                      value={vals[f.key]}
                      allowClear={!f.required}
                      placeholder={`Pilih ${f.label.toLowerCase()}...`}
                      error={!!errs[f.key]}
                      onChange={(quote) => {
                        if (!quote) {
                          setVals((s) => ({ ...s, [f.key]: f.required ? "" : "-" }));
                          return;
                        }
                        const lbl = `${quote.nomor} - ${quote.customer || "-"} - ${quote.lead || quote.nama || "-"}`;
                        setVals((s) => ({
                          ...s,
                          [f.key]: lbl,
                          nilai: formatThousands(String(quote.totalAfterDisc || quote.nilai || quote.total || 0)),
                          ...(quote.customer ? { customer: quote.customer } : {}),
                        }));
                      }}
                    />
                  ) : (
                    f.key === "pm" ||
                    f.key === "pic" ||
                    f.key === "pemilik" ||
                    f.key === "user" ||
                    f.key === "userId" ||
                    f.key === "assignee" ||
                    f.key === "assigneeId" ||
                    f.key === "karyawan" ||
                    f.key === "karyawanId" ||
                    (/(?:^|\b)(?:pm|pic|penanggung\s*jawab|manajer\s*proyek|karyawan|staf)(?:\b|$)/i.test(f.label) &&
                      !/klien|pelanggan|customer|kontak/i.test(f.label))
                  ) ? (
                    <UserSelect
                      value={vals[f.key]}
                      userId={vals[`${f.key}Id`]}
                      placeholder={`Pilih ${f.label.toLowerCase()}...`}
                      error={!!errs[f.key]}
                      allowClear={!f.required}
                      title={`Pilih ${f.label}`}
                      onChange={(user) => {
                        if (!user) {
                          setVals((s) => ({
                            ...s,
                            [f.key]: f.required ? "" : "-",
                            ...(s[`${f.key}Id`] ? { [`${f.key}Id`]: "" } : {}),
                          }));
                          return;
                        }
                        const name = user.name || user.nama || "";
                        setVals((s) => ({
                          ...s,
                          [f.key]: name,
                          [`${f.key}Id`]: String(user.id),
                          ...(f.key === "pm" ? { pmId: String(user.id) } : {}),
                          ...(f.key === "pic" ? { picId: String(user.id), assigneeId: String(user.id) } : {}),
                        }));
                      }}
                    />
                  ) : (
                  <View className="gap-1.5">
                    <SearchableSelect
                      value={vals[f.key]}
                      onAddNew={
                        (f.key === "customer" || f.key === "perusahaan" || f.key === "customerId" || String(f.label || "").toLowerCase().includes("customer"))
                          ? () => setQuickCustomerKey(f.key)
                          : (f.key === "supplier" || f.key === "supplierId" || String(f.label || "").toLowerCase().includes("supplier") || String(f.label || "").toLowerCase().includes("vendor"))
                          ? () => setQuickSupplierKey(f.key)
                          : (f.key === "jenisTransaksi" || f.key === "dealType" || f.key === "transactionType" || String(f.label || "").toLowerCase().includes("jenis transaksi") || String(f.label || "").toLowerCase().includes("peluang"))
                          ? () => setQuickDealTypeKey(f.key)
                          : undefined
                      }
                      addNewLabel={
                        (f.key === "jenisTransaksi" || f.key === "dealType" || f.key === "transactionType" || String(f.label || "").toLowerCase().includes("jenis transaksi") || String(f.label || "").toLowerCase().includes("peluang"))
                          ? "+ Tambah Jenis Transaksi Baru"
                          : (f.key === "supplier" || f.key === "supplierId" || String(f.label || "").toLowerCase().includes("supplier") || String(f.label || "").toLowerCase().includes("vendor"))
                          ? "+ Tambah Pemasok Baru"
                          : "+ Tambah Pelanggan Baru"
                      }
                      onChange={(v) => {
                        if (def?.key === "po-client" && f.key === "penawaran") {
                          const selNo = v.split(" - ")[0]?.trim() || v;
                          const quote = (data.quotations ?? []).find(
                            (q: any) => q.nomor === selNo || `${q.nomor} - ${q.customer || "-"} - ${q.lead || q.nama || "-"}` === v
                          );
                          setVals((s) => ({
                            ...s,
                            [f.key]: v,
                            ...(quote ? {
                              nilai: formatThousands(String(quote.totalAfterDisc || quote.nilai || quote.total || 0)),
                              customer: quote.customer || s.customer || "",
                            } : {}),
                          }));
                        } else if (def?.key === "quotations" && f.key === "lead") {
                          const selName = (v.split(" · ")[0] ?? v).trim().toLowerCase();
                          const lead = (v === "-" || !v) ? null : (data.leads ?? []).find(
                            (l: any) => l.nama?.toLowerCase() === selName || l.name?.toLowerCase() === selName
                          );
                          const cust = lead?.perusahaan || lead?.customer || "";
                          setVals((s) => ({
                            ...s,
                            [f.key]: v,
                            ...(cust && (!s.customer || s.customer === "-") ? { customer: cust } : {}),
                          }));
                        } else if (def?.key === "projects" && f.key === "lead") {
                          const selName = (v.split(" · ")[0] ?? v).trim().toLowerCase();
                          const lead = v === "-" ? null : (data.leads ?? []).find(
                            (l: any) => l.nama?.toLowerCase() === selName || l.name?.toLowerCase() === selName
                          );
                          const cust = lead?.perusahaan || lead?.customer || "";
                          setVals((s) => ({
                            ...s,
                            [f.key]: v,
                            ...(cust && (!s.customer || s.customer === "-") ? { customer: cust } : {}),
                            ...(lead && !s.nama ? { nama: `Project ${lead.nama}` } : {}),
                          }));
                        } else if (def?.key === "damage-reports" && f.key === "po") {
                          const selNo = v.split(" - ")[0]?.trim() || v;
                          const poList = (data["supplier-pos"] && data["supplier-pos"].length > 0) ? data["supplier-pos"] : fallbackSupplierPos;
                          const matchedPo = v === "-" ? null : poList.find((p: any) => p.nomor === selNo);
                          const prodName = matchedPo?.item;
                          setVals((s) => ({
                            ...s,
                            [f.key]: v,
                            ...(prodName && (!s.produk || s.produk === "-") ? { produk: prodName } : {}),
                          }));
                        } else if (def?.key === "damage-reports" && f.key === "produk") {
                          setVals((s) => ({ ...s, [f.key]: v, sn: "" }));
                        } else {
                          setVals((s) => ({ ...s, [f.key]: v }));
                        }
                      }}
                      options={dynamicOptions(f) ?? []}
                      placeholder={`Pilih ${f.label.toLowerCase()}`}
                      error={!!errs[f.key]}
                    />
                    {def?.key === "damage-reports" && f.key === "produk" && vals.produk ? (() => {
                      const prodObj = (data.products ?? []).find(
                        (p: any) => p.nama === vals.produk || p.name === vals.produk,
                      );
                      if (!prodObj || !(prodObj.berSN || prodObj.hasSerial)) return null;
                      const allSerials = (data.serials && data.serials.length > 0) ? data.serials : fallbackSerials;
                      const prodSerials = allSerials.filter(
                        (s: any) =>
                          String(s.productId) === String(prodObj.id) ||
                          s.produk === prodObj.nama ||
                          (s.sku && prodObj.sku && s.sku === prodObj.sku),
                      );
                      const snOptions = prodSerials.map((s: any) => {
                        const loc = s.gudang && s.gudang !== "-" ? s.gudang : "Gudang";
                        const st = s.status || s.rawStatus || "Tersedia";
                        return `${s.sn} (${loc} · ${st})`;
                      });
                      return (
                        <View className="mt-2 pt-2 border-t border-border/60 gap-1.5">
                          <Text className="text-sm font-medium text-foreground">
                            Serial Number (SN) Barang <Text className="text-danger">*</Text>
                          </Text>
                          <SearchableSelect
                            value={vals.sn ?? ""}
                            onChange={(snVal) => {
                              const cleanSn = (snVal.split(" (")[0] ?? snVal).trim();
                              setVals((s) => ({
                                ...s,
                                sn: cleanSn,
                                qty: "1",
                              }));
                            }}
                            options={snOptions}
                            placeholder={
                              snOptions.length > 0
                                ? `Pilih SN dari ${prodObj.nama} (${snOptions.length} unit)...`
                                : `Belum ada unit SN terdaftar untuk ${prodObj.nama}`
                            }
                          />
                        </View>
                      );
                    })() : null}
                    {def?.key === "projects" && f.key === "lead" && vals[f.key] && vals[f.key] !== "-" ? (() => {
                      const selName = (vals[f.key]?.split(" · ")[0] ?? vals[f.key] ?? "").trim().toLowerCase();
                      const matchedLead = (data.leads ?? []).find(
                        (l: any) => l.nama?.toLowerCase() === selName || l.name?.toLowerCase() === selName
                      );
                      if (!matchedLead) return null;
                      return (
                        <View className="flex-row items-center justify-between p-2 rounded-lg bg-panel border border-border/80 mt-1">
                          <View className="flex-1 mr-2">
                            <Text className="text-xs font-semibold text-foreground" numberOfLines={1}>
                              Lead: {matchedLead.nama}
                            </Text>
                            <Text className="text-[11px] text-muted-foreground">
                              Customer: {matchedLead.perusahaan || matchedLead.customer || "-"} · Nilai: {rupiah(matchedLead.nilai || 0)}
                            </Text>
                          </View>
                        </View>
                      );
                    })() : null}
                    {def?.key === "po-client" && f.key === "penawaran" && vals[f.key] && vals[f.key] !== "-" ? (() => {
                      const selNo = vals[f.key]?.split(" - ")[0]?.trim() || vals[f.key];
                      const matchedQuote = (data.quotations ?? []).find(
                        (q: any) => q.nomor === selNo || `${q.nomor} - ${q.customer || "-"} - ${q.lead || q.nama || "-"}` === vals[f.key]
                      );
                      if (!matchedQuote) return null;
                      return (
                        <View className="flex-row items-center justify-between p-2 rounded-lg bg-panel border border-border/80 mt-1">
                          <View className="flex-1 mr-2">
                            <Text className="text-xs font-semibold text-foreground" numberOfLines={1}>
                              {matchedQuote.nomor} · {matchedQuote.customer}
                            </Text>
                            <Text className="text-[11px] text-muted-foreground">
                              Total Penawaran: {rupiah(matchedQuote.totalAfterDisc || matchedQuote.nilai || matchedQuote.total || 0)}
                            </Text>
                          </View>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 flex-row items-center gap-1"
                            onPress={() =>
                              downloadQuotationPdf({
                                quotationId: matchedQuote.id,
                                customer: matchedQuote.customer,
                                lead: matchedQuote.lead,
                                nomor: matchedQuote.nomor,
                              })
                            }
                          >
                            <FileDown size={12} color={colors.primary} />
                            <Text className="text-[11px] text-primary font-medium">Download PDF</Text>
                          </Button>
                        </View>
                      );
                    })() : null}
                  </View>
                  )
                ) : f.type === "multiselect" ? (
                  (
                    f.key === "tim" ||
                    f.key === "team" ||
                    f.key === "members" ||
                    f.key === "users" ||
                    f.key === "userIds" ||
                    f.key === "peserta" ||
                    f.key === "anggota" ||
                    /(?:^|\b)(?:tim|anggota|peserta|karyawan|staf|teknisi)(?:\b|$)/i.test(f.label)
                  ) ? (
                    <UserMultiSelect
                      values={vals[f.key]?.split(", ").filter(Boolean) ?? []}
                      onChange={(selectedArr) =>
                        setVals((s) => ({
                          ...s,
                          [f.key]: selectedArr.join(", "),
                        }))
                      }
                      placeholder={`Pilih ${f.label.toLowerCase()}...`}
                      title={f.label}
                      error={!!errs[f.key]}
                    />
                  ) : (
                    <MultiSelect
                      values={vals[f.key]?.split(", ").filter(Boolean) ?? []}
                      onChange={(selectedArr) => setVals((s) => ({ ...s, [f.key]: selectedArr.join(", ") }))}
                      options={dynamicOptions(f) ?? []}
                      placeholder={`Pilih ${f.label.toLowerCase()}`}
                      error={!!errs[f.key]}
                    />
                  )
                ) : f.type === "date" ? (
                  <DatePicker
                    value={vals[f.key]}
                    onChange={(v) => setVals((s) => ({ ...s, [f.key]: v }))}
                    placeholder={f.placeholder || `Pilih ${f.label.toLowerCase()}`}
                    error={!!errs[f.key]}
                  />
                ) : f.type === "textarea" ? (
                  <Textarea value={vals[f.key] ?? ""} onChangeText={(v) => setVals((s) => ({ ...s, [f.key]: v }))} placeholder={f.placeholder} />
                ) : (
                  <Input
                    value={vals[f.key] ?? ""}
                    onChangeText={(v) =>
                      setVals((s) => ({
                        ...s,
                        [f.key]: f.type === "number" ? formatThousands(v) : v,
                      }))
                    }
                    placeholder={effectivePlaceholder}
                    keyboardType={f.type === "number" ? "numeric" : "default"}
                    secureTextEntry={f.type === "password"}
                    className={cn("h-11 sm:h-11", errs[f.key] && "border-danger")}
                  />
                )}
              </FormField>
            );
          })}
        </ScrollView>
        <DialogFooter>
          <Button variant="outline" disabled={submitting} onPress={() => handleOpenChange(false)}><Text>Batal</Text></Button>
          <Button loading={submitting} onPress={submit}>
            <Text>{submitting ? "Menyimpan..." : (submitLabel ?? "Simpan")}</Text>
          </Button>
        </DialogFooter>
        <QuickAddCustomerDialog
          open={!!quickCustomerKey}
          onOpenChange={(op) => { if (!op) setQuickCustomerKey(null); }}
          onSuccess={(newCust) => {
            if (quickCustomerKey) {
              setVals((s) => ({ ...s, [quickCustomerKey]: newCust.nama }));
              setQuickCustomerKey(null);
            }
          }}
        />
        <QuickAddSupplierDialog
          open={!!quickSupplierKey}
          onOpenChange={(op) => { if (!op) setQuickSupplierKey(null); }}
          onSuccess={(newSupp) => {
            if (quickSupplierKey) {
              setVals((s) => ({ ...s, [quickSupplierKey]: newSupp.nama }));
              setQuickSupplierKey(null);
            }
          }}
        />
        <QuickAddDealTypeDialog
          open={!!quickDealTypeKey}
          onOpenChange={(op) => { if (!op) setQuickDealTypeKey(null); }}
          onSuccess={(newType) => {
            if (quickDealTypeKey) {
              setVals((s) => ({ ...s, [quickDealTypeKey]: newType.nama }));
              setQuickDealTypeKey(null);
            }
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

export function ApprovalBar({
  amount, amountLabel, financeOk, onApprove, onReject, compact,
}: { amount: number; amountLabel?: string; financeOk?: boolean; onApprove: () => unknown; onReject: (reason?: string) => unknown; compact?: boolean }) {
  const [rej, setRej] = React.useState(false);
  const big = amount > BOS_THRESHOLD;
  const labelText = amountLabel !== undefined ? amountLabel : (amount > 0 ? rupiah(amount) : null);
  return (
    <View className={cn("flex-row flex-wrap items-center justify-between gap-3", !compact && "bg-card border-border rounded-xl border p-4")}>
      <View className="gap-1">
        {labelText ? <Text className="text-base font-semibold">{labelText}</Text> : null}
        {big ? (
          <Text className="text-warning text-[13px]">{financeOk ? "Finance sudah setuju. Menunggu Bos" : "Perlu persetujuan Bos"}</Text>
        ) : null}
      </View>
      <View className="flex-row gap-2">
        <Button variant="outline" onPress={() => setRej(true)}><Text>Tolak</Text></Button>
        <Button onPress={onApprove}><Text>Setujui</Text></Button>
      </View>
      <ConfirmDialog
        open={rej}
        onOpenChange={setRej}
        title="Tolak dokumen ini?"
        description="Pengaju akan diberi tahu dan dokumen kembali ke dia untuk diperbaiki."
        confirmLabel="Tolak"
        destructive
        reasonLabel="Alasan penolakan"
        onConfirm={(r) => onReject(r)}
      />
    </View>
  );
}
