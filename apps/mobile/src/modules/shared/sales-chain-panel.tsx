import * as React from "react";
import { View } from "react-native";
import { Check, CheckCircle2, Clock} from "lucide-react-native";
import { Text } from "@/components/ui/text";
import { Panel } from "@/components/akuntra/basics";
import { useApp } from "@/store/app-store";
import { colors } from "@/tokens";
import type { Row } from "@/constants/modules";
import { evaluateSales, SALES_STEPS } from "@/lib/sales-flow";

/** Rantai penjualan: Penawaran → Sales Order → Surat Jalan + Faktur → Pembayaran. */
export function SalesChainPanel({ moduleKey, row }: { moduleKey: string; row: Row }) {
  const { data, isPackageEnabled } = useApp();
  const hasDownstream = isPackageEnabled("finance") || isPackageEnabled("supply_chain");
  const flow = React.useMemo(
    () => evaluateSales(moduleKey, row, data as Record<string, Row[]>),
    [moduleKey, row, data],
  );

  const steps = React.useMemo(() => {
    return (flow.steps ?? SALES_STEPS).map((step) => {
      const stepInFlow = flow.steps?.find((s) => s.key === step.key);
      const isDone = Boolean(stepInFlow?.done ?? (Array.isArray((flow as any).doneKeys) && (flow as any).doneKeys.includes(step.key)));
      const isCurrent = flow.currentKey === step.key;
      return {
        key: step.key,
        label: step.label,
        owner: step.owner,
        done: isDone,
        current: isCurrent,
      };
    });
  }, [flow]);

  const allCompleted = steps.every((s) => s.done);
 
  if (!hasDownstream) return null;

  return (
    <View className="gap-3">
      <Panel
        title="Alur Penjualan"
        subtitle="Rantai dokumen dari Penawaran Harga, Sales Order, Surat Jalan hingga Pelunasan Faktur"
      >
        {/* Stepper Row */}
        <View className="flex-row items-start py-1">
          {steps.map((st, idx) => {
            const isFirst = idx === 0;
            const isLast = idx === steps.length - 1;
            const prevDone = idx > 0 && steps[idx - 1]?.done && st.done;
            const nextDone = !isLast && st.done && steps[idx + 1]?.done;
            return (
              <View key={st.key} className="relative flex-1 items-center px-0.5">
                {!isFirst ? (
                  <View
                    className={`absolute left-0 right-1/2 top-[13px] h-[2px] ${
                      prevDone ? "bg-emerald-600" : "bg-border"
                    }`}
                  />
                ) : null}
                {!isLast ? (
                  <View
                    className={`absolute left-1/2 right-0 top-[13px] h-[2px] ${
                      nextDone ? "bg-emerald-600" : "bg-border"
                    }`}
                  />
                ) : null}
                <View
                  className={`z-10 h-7 w-7 rounded-full items-center justify-center ${
                    st.done
                      ? "bg-emerald-600 border border-emerald-600"
                      : st.current
                      ? "bg-primary border border-primary"
                      : "bg-muted border border-border"
                  }`}
                >
                  {st.done ? (
                    <Check size={14} color="#fff" />
                  ) : (
                    <Text
                      className={`text-[10px] font-bold ${
                        st.current ? "text-white" : "text-muted-foreground"
                      }`}
                    >
                      {idx + 1}
                    </Text>
                  )}
                </View>
                <Text
                  className={`text-[10px] leading-tight mt-1.5 text-center font-medium ${
                    st.current
                      ? "text-primary font-bold"
                      : st.done
                      ? "text-foreground font-semibold"
                      : "text-muted-foreground"
                  }`}
                >
                  {st.label}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Status Banner */}
        {allCompleted ? (
          <View className="mt-3 bg-emerald-500/15 border border-emerald-500/40 rounded-xl p-3 flex-row items-center gap-2.5">
            <CheckCircle2 size={18} color="#10b981" />
            <View className="flex-1">
              <Text className="text-emerald-700 dark:text-emerald-400 font-bold text-xs">
                Rangkaian Penjualan Selesai & Lunas
              </Text>
              <Text className="text-muted-foreground text-[11px] mt-0.5">
                Barang telah terkirim via Surat Jalan dan seluruh pembayaran faktur telah dilunasi oleh pelanggan.
              </Text>
            </View>
          </View>
        ) : (
          <View className="mt-3 pt-2.5 border-t border-border/60 flex-row flex-wrap items-center justify-between gap-2">
            <View className="flex-row items-center gap-1.5">
              <Clock size={13} color={colors.primary} />
              <Text className="text-xs text-muted-foreground">Tahap saat ini:</Text>
              <Text className="text-xs font-bold text-primary">
                {steps.find((s) => s.current)?.label || "Diproses"}
              </Text>
            </View>
            <View className="flex-row items-center gap-2 flex-wrap">
              <Text className="text-[11px] text-muted-foreground">
                Dokumen terkait dicari otomatis dari penawaran, Sales Order, dan proyek yang sama.
              </Text>
            </View>
          </View>
        )}
      </Panel>
    </View>
  );
}
