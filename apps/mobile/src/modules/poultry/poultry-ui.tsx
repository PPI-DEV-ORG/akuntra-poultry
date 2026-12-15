import * as React from "react";
import { Pressable, View } from "react-native";
import { Check, ChevronLeft, ChevronRight } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";

export interface WizardStepDef {
  title: string;
  hint?: string;
}

/**
 * Stepper bernomor ringkas untuk alur bertahap yang jelas dan mudah diikuti.
 */
export function PoultryStepBar({
  steps,
  current,
  onStepPress,
}: {
  steps: WizardStepDef[];
  current: number;
  onStepPress?: (idx: number) => void;
}) {
  const activeStep = steps[current];
  return (
    <View className="rounded-xl border border-border/80 bg-card p-3 gap-2.5">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-xs font-semibold uppercase tracking-wider text-primary">
          Langkah {current + 1} dari {steps.length}
        </Text>
        <Text className="text-xs text-muted-foreground">
          {Math.round(((current + 1) / steps.length) * 100)}% selesai
        </Text>
      </View>

      <View className="flex-row items-center gap-1.5">
        {steps.map((s, idx) => {
          const done = idx < current;
          const active = idx === current;
          const clickable = Boolean(onStepPress && done);
          return (
            <Pressable
              key={s.title}
              disabled={!clickable}
              onPress={() => clickable && onStepPress?.(idx)}
              className={`flex-1 min-w-0 rounded-lg border px-1.5 py-1.5 items-center gap-1 ${
                active
                  ? "border-primary bg-primary/12"
                  : done
                    ? "border-primary/40 bg-primary/5"
                    : "border-border/70 bg-background/50"
              }`}
            >
              <View
                className={`size-5 rounded-full items-center justify-center ${
                  active || done ? "bg-primary" : "bg-muted"
                }`}
              >
                {done ? (
                  <Check size={12} color="#FFFFFF" />
                ) : (
                  <Text
                    className={
                      active
                        ? "text-[11px] font-bold text-white"
                        : "text-[11px] font-bold text-muted-foreground"
                    }
                  >
                    {idx + 1}
                  </Text>
                )}
              </View>
              <Text
                numberOfLines={1}
                className={
                  active
                    ? "text-[11px] font-semibold text-primary text-center"
                    : done
                      ? "text-[11px] font-medium text-foreground text-center"
                      : "text-[11px] text-muted-foreground text-center"
                }
              >
                {s.title}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {activeStep?.hint ? (
        <View className="rounded-lg bg-primary/10 px-2.5 py-1.5">
          <Text className="text-xs text-foreground">{activeStep.hint}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Kartu pilihan yang jelas dengan tanda centang dan ukuran proporsional.
 */
export function BigChoiceCard({
  active,
  title,
  subtitle,
  badge,
  onPress,
}: {
  active: boolean;
  title: string;
  subtitle?: string;
  badge?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      className={`rounded-xl border px-3 py-2.5 flex-row items-center justify-between gap-2.5 ${
        active
          ? "border-primary bg-primary/10"
          : "border-border/80 bg-background/60"
      }`}
    >
      <View className="flex-1 min-w-0">
        <View className="flex-row flex-wrap items-center gap-1.5">
          <Text
            className={
              active
                ? "text-sm font-semibold text-primary"
                : "text-sm font-medium text-foreground"
            }
          >
            {title}
          </Text>
          {badge ? (
            <Text className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-foreground font-medium">
              {badge}
            </Text>
          ) : null}
        </View>
        {subtitle ? (
          <Text className="text-xs text-muted-foreground mt-0.5">{subtitle}</Text>
        ) : null}
      </View>
      <View
        className={`size-5 rounded-full border items-center justify-center shrink-0 ${
          active ? "border-primary bg-primary" : "border-border bg-card"
        }`}
      >
        {active ? <Check size={12} color="#FFFFFF" /> : null}
      </View>
    </Pressable>
  );
}

/**
 * Bar navigasi bawah wizard (Kembali / Lanjut / Simpan) ukuran standar.
 */
export function WizardFooterNav({
  step,
  totalSteps,
  onBack,
  onNext,
  onSubmit,
  submitting,
  submitLabel = "Simpan Sekarang",
  nextLabel = "Lanjut",
}: {
  step: number;
  totalSteps: number;
  onBack: () => void;
  onNext: () => void;
  onSubmit: () => void;
  submitting?: boolean;
  submitLabel?: string;
  nextLabel?: string;
}) {
  const isFirst = step === 0;
  const isLast = step === totalSteps - 1;
  return (
    <View className="flex-row flex-wrap items-center justify-between gap-2 pt-1">
      {!isFirst ? (
        <Button size="sm" variant="outline" className="h-auto min-h-[36px] py-1.5" onPress={onBack}>
          <ChevronLeft size={15} />
          <Text>Kembali</Text>
        </Button>
      ) : (
        <View />
      )}
      {isLast ? (
        <Button
          size="sm"
          disabled={submitting}
          onPress={onSubmit}
          className="h-auto min-h-[36px] max-w-full py-1.5 px-3"
        >
          <Check size={15} color="#FFFFFF" />
          <Text className="text-center shrink">{submitting ? "Menyimpan..." : submitLabel}</Text>
        </Button>
      ) : (
        <Button
          size="sm"
          onPress={onNext}
          className="h-auto min-h-[36px] max-w-full py-1.5 px-3"
        >
          <Text className="text-center shrink">{nextLabel}</Text>
          <ChevronRight size={15} color="#FFFFFF" />
        </Button>
      )}
    </View>
  );
}

/**
 * Baris ringkasan "Cek Dulu Sebelum Simpan".
 */
export function SummaryRow({
  label,
  value,
  highlight = false,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <View className="flex-row flex-wrap items-start justify-between gap-x-3 gap-y-0.5 border-b border-border/50 py-1.5">
      <Text className="text-xs text-muted-foreground flex-1 min-w-[120px]">{label}</Text>
      <Text
        className={
          highlight
            ? "text-sm font-semibold text-primary text-right shrink"
            : "text-xs font-medium text-foreground text-right shrink"
        }
      >
        {value}
      </Text>
    </View>
  );
}

/**
 * Footer pagination standar Akuntra untuk daftar kartu atau tabel Poultry.
 */
export function PoultryPagination({
  totalItems,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [5, 10, 20],
}: {
  totalItems: number;
  page: number;
  pageSize: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
  pageSizeOptions?: number[];
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, totalItems);

  React.useEffect(() => {
    if (page > totalPages) onPageChange(totalPages);
  }, [page, totalPages, onPageChange]);

  if (totalItems === 0) return null;

  const pageNumbers: number[] = [];
  const windowStart = Math.max(1, Math.min(safePage - 1, totalPages - 2));
  const windowEnd = Math.min(totalPages, windowStart + 2);
  for (let p = windowStart; p <= windowEnd; p += 1) pageNumbers.push(p);

  return (
    <View className="mt-3 pt-3 border-t border-border/60 flex-row flex-wrap items-center justify-between gap-2.5">
      <View className="flex-row flex-wrap items-center gap-2">
        {onPageSizeChange ? (
          <View className="flex-row items-center gap-1">
            <Text className="text-xs text-muted-foreground mr-0.5">Tampil:</Text>
            {pageSizeOptions.map((opt) => {
              const active = pageSize === opt;
              return (
                <Pressable
                  key={opt}
                  onPress={() => {
                    onPageSizeChange(opt);
                    onPageChange(1);
                  }}
                  className={`h-7 px-2 items-center justify-center rounded-md border ${
                    active ? "bg-primary/15 border-primary" : "bg-card border-border/80"
                  }`}
                >
                  <Text className={`text-xs ${active ? "text-primary font-bold" : "text-muted-foreground font-medium"}`}>
                    {opt}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        <Text className="text-xs text-muted-foreground">
          {startIdx + 1}–{endIdx} dari {totalItems}
        </Text>
      </View>

      <View className="flex-row items-center gap-1.5">
        <Button
          size="sm"
          variant="outline"
          disabled={safePage <= 1}
          onPress={() => onPageChange(Math.max(1, safePage - 1))}
          className="h-8 px-2.5"
        >
          <ChevronLeft size={14} />
          <Text className="text-xs">Prev</Text>
        </Button>

        {pageNumbers.map((p) => {
          const active = p === safePage;
          return (
            <Pressable
              key={p}
              onPress={() => onPageChange(p)}
              className={`h-8 min-w-[32px] px-2 items-center justify-center rounded-lg border ${
                active ? "bg-primary border-primary" : "bg-card border-border/80"
              }`}
            >
              <Text className={`text-xs font-semibold ${active ? "text-white" : "text-foreground"}`}>
                {p}
              </Text>
            </Pressable>
          );
        })}

        <Button
          size="sm"
          variant="outline"
          disabled={safePage >= totalPages}
          onPress={() => onPageChange(Math.min(totalPages, safePage + 1))}
          className="h-8 px-2.5"
        >
          <Text className="text-xs">Next</Text>
          <ChevronRight size={14} />
        </Button>
      </View>
    </View>
  );
}
