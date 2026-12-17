import * as React from "react";
import { View, Pressable } from "react-native";
import { ArrowLeft, Pencil, Plus } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { PageHeader, FormField } from "@/components/akuntra/basics";
import { DataTable } from "@/components/akuntra/data-table";
import { SearchableSelect } from "@/components/akuntra/dialogs";
import { useApp } from "@/store/app-store";
import { colors } from "@/tokens";

interface MasterGudangViewProps {
  data: any;
  user: any;
  onBack: () => void;
  addRow: (module: string, payload: any) => void;
  patchRow?: (module: string, id: string | number, payload: any) => Promise<boolean> | void;
  toast: (msg: string, type?: "success" | "danger" | "info" | "warning") => void;
  renderActions?: (row: any) => React.ReactNode;
}

export function MasterGudangView({
  data,
  user,
  onBack,
  addRow,
  patchRow,
  toast,
  renderActions,
}: MasterGudangViewProps) {
  const [gudangOpen, setGudangOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [gudangNama, setGudangNama] = React.useState("");
  const [gudangKota, setGudangKota] = React.useState("");
  const [gudangStaf, setGudangStaf] = React.useState("");
  const [gudangStatus, setGudangStatus] = React.useState<"Aktif" | "Nonaktif">("Aktif");
  const [saving, setSaving] = React.useState(false);

  const { can } = useApp();
  const canAddGudang = can("warehouses", "C") || can("warehouses", "U");

  function openCreate() {
    setEditingId(null);
    setGudangNama("");
    setGudangKota("");
    setGudangStaf("");
    setGudangStatus("Aktif");
    setGudangOpen(true);
  }

  function openEdit(row: any) {
    setEditingId(String(row.id));
    setGudangNama(String(row.nama || row.name || ""));
    setGudangKota(String(row.kota || row.city || ""));
    const rawStaf = String(row.pic || row.staf || "").trim();
    setGudangStaf(rawStaf && rawStaf !== "-" && rawStaf !== "Belum ditugaskan" ? rawStaf : "");
    setGudangStatus(String(row.status || "").toLowerCase().includes("non") ? "Nonaktif" : "Aktif");
    setGudangOpen(true);
  }

  async function handleSaveGudang() {
    if (!gudangNama.trim() || !gudangKota.trim()) {
      toast("Nama gudang dan kota wajib diisi", "danger");
      return;
    }
    if (editingId && patchRow) {
      setSaving(true);
      try {
        const ok = await patchRow("warehouses", editingId, {
          nama: gudangNama.trim(),
          kota: gudangKota.trim(),
          staf: gudangStaf.trim(),
          pic: gudangStaf.trim(),
          status: gudangStatus,
        });
        if (ok === false) return;
        setGudangOpen(false);
        setEditingId(null);
        toast("Data gudang berhasil diperbarui");
      } finally {
        setSaving(false);
      }
      return;
    }
    addRow("warehouses", {
      nama: gudangNama.trim(),
      kota: gudangKota.trim(),
      staf: gudangStaf.trim(),
      pic: gudangStaf.trim(),
      status: "Aktif",
    });
    setGudangOpen(false);
    setGudangNama("");
    setGudangKota("");
    setGudangStaf("");
    toast("Master gudang berhasil ditambahkan");
  }

  return (
    <View className="gap-5">
      <PageHeader
        back
        title="Daftar Gudang Perusahaan"
        subtitle={`${data.warehouses?.length || 0} lokasi gudang operasional (Dikelola Procurement)`}
        action={
          <View className="flex-row flex-wrap items-center gap-2 max-w-full">
            <Button variant="outline" size="sm" onPress={onBack}>
              <ArrowLeft size={15} color={colors.text} />
              <Text className="text-xs">Kembali</Text>
            </Button>
            {canAddGudang ? (
              <Button size="sm" onPress={openCreate}>
                <Plus size={15} color={colors.background} />
                <Text className="text-xs">Tambah Gudang</Text>
              </Button>
            ) : null}
          </View>
        }
      />
      <DataTable
        searchable
        searchPlaceholder="Cari nama gudang, kode, kota, atau alamat..."
        columns={[
          { key: "nama", label: "Nama Gudang", primary: true, flex: 1.6 },
          { key: "kota", label: "Lokasi Kota", flex: 1.2 },
          { key: "staf", label: "Staf Penanggung Jawab", flex: 1.5 },
          { key: "status", label: "Status Operasional", fmt: "status", flex: 1 },
        ]}
        rows={data.warehouses || []}
        pageSize={8}
        actionsWidth={canAddGudang ? 104 : 64}
        renderActions={(row) => (
          <View className="flex-row items-center gap-1.5">
            {canAddGudang && patchRow ? (
              <Pressable
                onPress={() => openEdit(row)}
                className="p-1.5 rounded-lg bg-primary/10 active:opacity-70"
                accessibilityLabel="Edit gudang"
              >
                <Pencil size={14} color={colors.primary} />
              </Pressable>
            ) : null}
            {renderActions ? renderActions(row) : null}
          </View>
        )}
      />

      <Dialog open={gudangOpen} onOpenChange={setGudangOpen}>
        <DialogContent className="sm:max-w-xl md:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit Data Gudang" : "Tambah Gudang Operasional"}</DialogTitle>
          </DialogHeader>
          <View className="gap-4">
            <FormField label="Nama Gudang" required>
              <Input
                value={gudangNama}
                onChangeText={setGudangNama}
                placeholder="Contoh: Gudang Transit Bandung"
              />
            </FormField>
            <FormField label="Lokasi Kota" required>
              <Input
                value={gudangKota}
                onChangeText={setGudangKota}
                placeholder="Contoh: Bandung"
              />
            </FormField>
            <FormField label="Staf Penanggung Jawab (PIC)">
              <Input
                value={gudangStaf}
                onChangeText={setGudangStaf}
                placeholder="Nama staf / PIC gudang (opsional)"
              />
            </FormField>
            {editingId ? (
              <FormField label="Status Operasional">
                <SearchableSelect
                  value={gudangStatus}
                  options={["Aktif", "Nonaktif"]}
                  onChange={(v) => setGudangStatus(v === "Nonaktif" ? "Nonaktif" : "Aktif")}
                  placeholder="Pilih status"
                />
              </FormField>
            ) : null}
          </View>
          <DialogFooter>
            <Button variant="outline" onPress={() => setGudangOpen(false)} disabled={saving}>
              <Text>Batal</Text>
            </Button>
            <Button onPress={handleSaveGudang} disabled={saving}>
              <Text>{saving ? "Menyimpan..." : editingId ? "Simpan Perubahan" : "Simpan Gudang"}</Text>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </View>
  );
}

