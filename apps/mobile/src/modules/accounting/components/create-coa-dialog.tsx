import * as React from "react";
import { View } from "react-native";
import { Lock } from "lucide-react-native";
import { Text } from "@/components/ui/text";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/akuntra/basics";
import { SearchableSelect } from "@/components/akuntra/dialogs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { CoaAccount } from "@/lib/accounting";
import { colors } from "@/tokens";
import { COA_CATEGORIES } from "../types";

export interface CoaFormValues {
  code: string;
  name: string;
  category: CoaAccount["category"];
  normalBalance: "DEBIT" | "KREDIT";
  parentCode: string;
}

export interface CoaEditTarget {
  code: string;
  name: string;
  category: CoaAccount["category"];
  normalBalance: "DEBIT" | "KREDIT";
  parentCode?: string | null;
  canEditStructure: boolean;
  lockReason: string | null;
  loading?: boolean;
}

interface CreateCoaDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editTarget?: CoaEditTarget | null;
  parentOptions?: CoaAccount[];
  onSave: (values: CoaFormValues) => Promise<boolean | void> | boolean | void;
}

export function CreateCoaDialog({
  open,
  onOpenChange,
  editTarget = null,
  parentOptions = [],
  onSave,
}: CreateCoaDialogProps) {
  const isEdit = Boolean(editTarget);
  const structureLocked = isEdit && (!editTarget?.canEditStructure || Boolean(editTarget?.loading));

  const [code, setCode] = React.useState(editTarget?.code ?? "");
  const [name, setName] = React.useState(editTarget?.name ?? "");
  const [category, setCategory] = React.useState<CoaAccount["category"]>(
    editTarget?.category ?? "Aset Lancar",
  );
  const [normalBalance, setNormalBalance] = React.useState<"DEBIT" | "KREDIT">(
    editTarget?.normalBalance ?? "DEBIT",
  );
  const [parentCode, setParentCode] = React.useState(editTarget?.parentCode ?? "");
  const [saving, setSaving] = React.useState(false);

  const [prevSyncKey, setPrevSyncKey] = React.useState(
    `${open ? "1" : "0"}:${editTarget?.code ?? ""}`,
  );
  const syncKey = `${open ? "1" : "0"}:${editTarget?.code ?? ""}`;
  if (syncKey !== prevSyncKey) {
    setPrevSyncKey(syncKey);
    if (open) {
      setCode(editTarget?.code ?? "");
      setName(editTarget?.name ?? "");
      setCategory(editTarget?.category ?? "Aset Lancar");
      setNormalBalance(editTarget?.normalBalance ?? "DEBIT");
      setParentCode(editTarget?.parentCode ?? "");
      setSaving(false);
    }
  }

  const availableParents = React.useMemo(() => {
    if (!isEdit || !editTarget) return parentOptions;
    return parentOptions.filter((p) => p.code !== editTarget.code);
  }, [isEdit, editTarget, parentOptions]);

  const selectOptions = React.useMemo(() => {
    const formatted = availableParents.map((p) => `[${p.code}] ${p.name}`);
    return ["- (Akun Induk / Tanpa Parent)", ...formatted];
  }, [availableParents]);

  const selectedLabel = React.useMemo(() => {
    if (!parentCode || parentCode === "-") {
      return "- (Akun Induk / Tanpa Parent)";
    }
    const found = availableParents.find((p) => p.code === parentCode);
    return found ? `[${found.code}] ${found.name}` : "- (Akun Induk / Tanpa Parent)";
  }, [parentCode, availableParents]);

  const handleSelectParent = (label: string) => {
    if (structureLocked) return;
    if (!label || label.startsWith("-")) {
      setParentCode("");
      return;
    }
    const match = label.match(/^\[([^\]]+)\]/);
    const nextParentCode = match?.[1] || "";
    setParentCode(nextParentCode);

    const parentAcc = availableParents.find((p) => p.code === nextParentCode);
    if (parentAcc) {
      setCategory(parentAcc.category);
      setNormalBalance(parentAcc.normalBalance);
      if (!isEdit && (!code.trim() || code.startsWith(`${nextParentCode}.`))) {
        const childCount = availableParents.filter(
          (p) => p.parentCode === nextParentCode || p.code.startsWith(`${nextParentCode}.`),
        ).length;
        const nextSuffix = String(childCount + 1).padStart(2, "0");
        setCode(`${nextParentCode}.${nextSuffix}`);
      }
    }
  };

  const handleSubmit = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const ok = await onSave({
        code: code.trim(),
        name: name.trim(),
        category,
        normalBalance,
        parentCode,
      });
      if (ok !== false) {
        onOpenChange(false);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[96vw] max-w-md max-h-[90vh] p-4 sm:p-6">
        <DialogHeader className="pr-8">
          <DialogTitle>{isEdit ? "Edit Akun COA" : "Tambah Akun Baru ke COA"}</DialogTitle>
        </DialogHeader>

        <View className="gap-3 p-1">
          {isEdit && (
            <View className="rounded-lg border border-border/80 bg-panel/70 px-3 py-2 flex-row items-start gap-2">
              <Lock size={14} color={colors.textSecondary} style={{ marginTop: 2 }} />
              <Text className="text-xs text-muted-foreground flex-1 leading-4">
                {editTarget?.loading
                  ? "Memeriksa riwayat transaksi akun..."
                  : editTarget?.canEditStructure
                    ? "Kode akun tidak dapat diubah. Kategori, saldo normal, dan parent masih dapat diubah karena akun belum dipakai transaksi."
                    : `Hanya Nama Akun yang dapat diubah karena akun ini ${editTarget?.lockReason || "sudah digunakan"}.`}
              </Text>
            </View>
          )}

          <FormField label="Kode Akun" required>
            <Input
              value={code}
              editable={!isEdit}
              onChangeText={(txt) => {
                setCode(txt);
                if (!isEdit && txt.includes(".")) {
                  const prefix = txt.split(".")[0];
                  const found = availableParents.find((p) => p.code === prefix);
                  if (found) {
                    setParentCode(found.code);
                    setCategory(found.category);
                    setNormalBalance(found.normalBalance);
                  }
                }
              }}
              placeholder="Contoh: 6201.05, 1106, 2105"
            />
          </FormField>

          <FormField label="Parent Account (Akun Induk COA)">
            {structureLocked ? (
              <Input value={selectedLabel} editable={false} />
            ) : (
              <SearchableSelect
                value={selectedLabel}
                onChange={handleSelectParent}
                options={selectOptions}
                placeholder="Pilih akun induk (Contoh: [6201] Gaji & Tunjangan)"
              />
            )}
          </FormField>

          <FormField label="Nama Akun" required>
            <Input
              value={name}
              onChangeText={setName}
              placeholder="Contoh: Bank BCA Operasional, Beban Pemeliharaan Server"
            />
          </FormField>

          <FormField label="Kategori Pos" required>
            <View className="flex-row flex-wrap gap-1.5">
              {COA_CATEGORIES.map((cat) => (
                <Button
                  key={cat}
                  size="sm"
                  disabled={structureLocked}
                  variant={category === cat ? "default" : "outline"}
                  onPress={() => {
                    setCategory(cat);
                    if (
                      cat === "Aset Lancar" ||
                      cat === "Beban Pokok (HPP)" ||
                      cat === "Beban Operasional" ||
                      cat === "Beban Diluar Usaha"
                    ) {
                      setNormalBalance("DEBIT");
                    } else {
                      setNormalBalance("KREDIT");
                    }
                  }}
                  className="h-8 px-2.5"
                >
                  <Text className="text-xs">{cat}</Text>
                </Button>
              ))}
            </View>
          </FormField>

          <FormField label="Saldo Normal" required>
            <View className="flex-row gap-2">
              {(["DEBIT", "KREDIT"] as const).map((bal) => (
                <Button
                  key={bal}
                  size="sm"
                  disabled={structureLocked}
                  variant={normalBalance === bal ? "default" : "outline"}
                  onPress={() => setNormalBalance(bal)}
                  className="flex-1 h-8"
                >
                  <Text className="text-xs">{bal}</Text>
                </Button>
              ))}
            </View>
          </FormField>
        </View>

        <DialogFooter className="flex-row justify-between gap-2">
          <Button variant="outline" disabled={saving} onPress={() => onOpenChange(false)}>
            <Text>Batal</Text>
          </Button>
          <Button disabled={saving} onPress={handleSubmit}>
            <Text>{saving ? "Menyimpan..." : isEdit ? "Simpan Perubahan" : "Simpan Akun"}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
