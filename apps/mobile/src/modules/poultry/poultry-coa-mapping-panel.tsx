import * as React from "react";
import { ScrollView, View } from "react-native";
import { BookOpen, Save } from "lucide-react-native";
import { Panel } from "@/components/akuntra/basics";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { poultryApi } from "@/services/api";
import { useApp } from "@/store/app-store";
import { POULTRY_COA_MAPPING_ITEMS } from "./poultry-utils";

export function PoultryCoaMappingPanel({ compact = false }: { compact?: boolean }) {
  const { toast } = useApp();
  const [mappings, setMappings] = React.useState<Record<string, string>>({});
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const [loading, setLoading] = React.useState(true);
  const [savingKey, setSavingKey] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await poultryApi.getAccountMappings();
      setMappings(res || {});
      const initDrafts: Record<string, string> = {};
      for (const item of POULTRY_COA_MAPPING_ITEMS) {
        initDrafts[item.key] = res?.[item.key] ?? item.defaultCode;
      }
      setDrafts(initDrafts);
    } catch (e: any) {
      toast(e?.message || "Gagal memuat mapping akun Poultry.", "danger");
    } finally {
      setLoading(false);
    }
  }, [toast]);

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

  const content = (
    <View className="gap-4">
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
