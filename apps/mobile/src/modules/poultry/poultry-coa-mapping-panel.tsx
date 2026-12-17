import * as React from "react";
import { ScrollView, View } from "react-native";
import { BookOpen, Save } from "lucide-react-native";
import { Panel } from "@/components/akuntra/basics";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import { POULTRY_COA_MAPPING_ITEMS, num } from "./poultry-utils";

export function PoultryCoaMappingPanel({ compact = false }: { compact?: boolean }) {
  const { toast } = useApp();
  const [mappings, setMappings] = React.useState<Record<string, string>>({});
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const [eggsPerTray, setEggsPerTray] = React.useState("30");
  const [traysPerIkat, setTraysPerIkat] = React.useState("8");
  const [kgPerIkat, setKgPerIkat] = React.useState("15");
  const [savingUnit, setSavingUnit] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [savingKey, setSavingKey] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const [res, unitRes] = await Promise.all([
        poultryApi.getAccountMappings(),
        poultryApi.getUnitSettings().catch(() => null),
      ]);
      setMappings(res || {});
      const initDrafts: Record<string, string> = {};
      for (const item of POULTRY_COA_MAPPING_ITEMS) {
        initDrafts[item.key] = res?.[item.key] ?? item.defaultCode;
      }
      setDrafts(initDrafts);
      if (unitRes) {
        setEggsPerTray(String(unitRes.eggsPerTray ?? 30));
        setTraysPerIkat(String(unitRes.traysPerIkat ?? 8));
        setKgPerIkat(String(unitRes.kgPerIkat ?? 15));
      }
    } catch (e: any) {
      toast(e?.message || "Gagal memuat mapping akun Poultry.", "danger");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const handleSaveUnits = async () => {
    const ept = Math.max(1, Math.round(num(eggsPerTray)));
    const tpi = Math.max(1, Math.round(num(traysPerIkat)));
    const kpi = Math.max(0.1, num(kgPerIkat));
    setSavingUnit(true);
    try {
      const saved = await poultryApi.updateUnitSettings({
        eggsPerTray: ept,
        traysPerIkat: tpi,
        kgPerIkat: kpi,
      });
      setEggsPerTray(String(saved.eggsPerTray));
      setTraysPerIkat(String(saved.traysPerIkat));
      setKgPerIkat(String(saved.kgPerIkat));
      toast(
        `Standar satuan telur disimpan: 1 Ikat = ${saved.traysPerIkat} Tray (${saved.eggsPerIkat} Btr / ${saved.kgPerIkat} Kg).`,
      );
    } catch (e: any) {
      toast(e?.message || "Gagal menyimpan pengaturan satuan telur.", "danger");
    } finally {
      setSavingUnit(false);
    }
  };

  React.useEffect(() => {
    const t = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const handleSave = async (key: string) => {
    const code = (drafts[key] || "").trim();
    if (!code) {
      toast("Kode akun tidak boleh kosong.", "warning");
      return;
    }
    setSavingKey(key);
    try {
      await poultryApi.setAccountMapping(key, code);
      setMappings((prev) => ({ ...prev, [key]: code }));
      toast(`Mapping ${key} diperbarui ke akun ${code}.`);
    } catch (e: any) {
      toast(e?.message || "Gagal menyimpan mapping akun.", "danger");
    } finally {
      setSavingKey(null);
    }
  };

  const groups = [
    "Persediaan & Aset Biologis",
    "Pendapatan & WIP/HPP",
    "Afkir & Mortalitas",
  ] as const;

  const previewEpt = Math.max(1, Math.round(num(eggsPerTray)));
  const previewTpi = Math.max(1, Math.round(num(traysPerIkat)));
  const previewKpi = Math.max(0.1, num(kgPerIkat));
  const previewKgPerTray = previewKpi / previewTpi;

  const content = (
    <View className="gap-4">
      {/* Pengaturan Standar Konversi Satuan Telur */}
      <View className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 gap-3">
        <View className="gap-0.5">
          <Text className="text-sm font-bold text-foreground">
            Standar Konversi Satuan Telur (Default)
          </Text>
          <Text className="text-xs text-muted-foreground">
            Mengatur standar 1 Tray berapa butir, 1 Ikat berapa Tray, dan 1 Ikat berapa Kg.
          </Text>
        </View>
        <View className="flex-col sm:flex-row gap-2.5">
          <View className="flex-1 gap-1">
            <Text className="text-xs font-medium text-foreground">Butir / Tray</Text>
            <Input
              value={eggsPerTray}
              onChangeText={setEggsPerTray}
              keyboardType="numeric"
              className="h-9 text-sm"
            />
          </View>
          <View className="flex-1 gap-1">
            <Text className="text-xs font-medium text-foreground">Tray / Ikat</Text>
            <Input
              value={traysPerIkat}
              onChangeText={setTraysPerIkat}
              keyboardType="numeric"
              className="h-9 text-sm"
            />
          </View>
          <View className="flex-1 gap-1">
            <Text className="text-xs font-medium text-foreground">Kg / Ikat</Text>
            <Input
              value={kgPerIkat}
              onChangeText={setKgPerIkat}
              keyboardType="decimal-pad"
              className="h-9 text-sm"
            />
          </View>
        </View>
        <View className="flex-row flex-wrap items-center justify-between gap-2">
          <Text className="text-xs text-primary font-medium flex-1">
            1 Ikat = {previewTpi} Tray ({previewEpt * previewTpi} Butir) = {previewKpi.toFixed(1)} Kg • 1 Tray ≈ {previewKgPerTray.toFixed(2)} Kg
          </Text>
          <Button size="sm" disabled={savingUnit} onPress={() => void handleSaveUnits()}>
            <Save size={14} color="#FFFFFF" />
            <Text>{savingUnit ? "Menyimpan..." : "Simpan Satuan"}</Text>
          </Button>
        </View>
      </View>

      {loading ? (
        <Text className="text-muted-foreground text-sm">Memuat mapping COA Poultry...</Text>
      ) : (
        groups.map((grp) => (
          <View key={grp} className="gap-2">
            <Text className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {grp}
            </Text>
            {POULTRY_COA_MAPPING_ITEMS.filter((i) => i.group === grp).map((item) => {
              const current = drafts[item.key] ?? item.defaultCode;
              const saved = mappings[item.key] ?? item.defaultCode;
              const dirty = current.trim() !== saved;
              return (
                <View
                  key={item.key}
                  className="flex-row flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/60 p-3"
                >
                  <View className="flex-1 min-w-[180px]">
                    <Text className="text-sm font-medium text-foreground">{item.label}</Text>
                    <Text className="text-xs text-muted-foreground">
                      {item.key} · Default {item.defaultCode}
                    </Text>
                  </View>
                  <View className="flex-row items-center gap-2">
                    <Input
                      value={current}
                      onChangeText={(v) => setDrafts((prev) => ({ ...prev, [item.key]: v }))}
                      placeholder={item.defaultCode}
                      className="w-28 h-9 text-sm"
                    />
                    <Button
                      size="sm"
                      variant={dirty ? "default" : "outline"}
                      disabled={savingKey === item.key}
                      onPress={() => void handleSave(item.key)}
                    >
                      <Save size={14} color={dirty ? "#FFFFFF" : undefined} />
                      <Text>{savingKey === item.key ? "..." : "Simpan"}</Text>
                    </Button>
                  </View>
                </View>
              );
            })}
          </View>
        ))
      )}
    </View>
  );

  if (compact) {
    return <ScrollView showsVerticalScrollIndicator={false}>{content}</ScrollView>;
  }

  return (
    <Panel
      title="Mapping Akun COA — Layer Poultry (PSAK 69)"
      subtitle="Seluruh jurnal otomatis EVT-01 s/d EVT-06 membaca kode akun dari pemetaan dinamis ini (zero hardcode)."
      icon={BookOpen}
    >
      {content}
    </Panel>
  );
}
