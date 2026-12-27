import * as React from "react";
import { View, Pressable, Platform, ScrollView, Image } from "react-native";
import { Upload, Eye, Edit3, X, Image as ImageIcon } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/text";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/akuntra/basics";
import { DatePicker, SearchableSelect, UserSelect } from "@/components/akuntra/dialogs";
import { FileUploader, type FileUploaderHandle } from "@/components/akuntra/file-uploader";
import { openFilePreview } from "@/components/akuntra/file-preview-modal";
import { authFileUrl } from "@/services/api";
import { useApp } from "@/store/app-store";
import { colors } from "@/tokens";
import { MarkdownView } from "./markdown-view";
import { buildParentTreeOptions, type TaskImageFile } from "./task-tree";

export function CreateTaskDialog({
  open,
  onOpenChange,
  projectId,
  projectName,
  existingTasks = [],
  defaultParentId = null,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  projectId?: string | number;
  projectName?: string;
  existingTasks?: any[];
  defaultParentId?: string | number | null;
  onCreated?: () => void;
}) {
  const { can, addRow, toast } = useApp();
  const canSetDeadline = can("projects", "C");
  const [nama, setNama] = React.useState("");
  const [deskripsi, setDeskripsi] = React.useState("");
  const [parentId, setParentId] = React.useState<string | null>(null);
  const [pic, setPic] = React.useState("");
  const [assigneeId, setAssigneeId] = React.useState<string | number | undefined>(undefined);
  const [tenggat, setTenggat] = React.useState("");
  const [perluBarang, setPerluBarang] = React.useState("Tidak");
  const [editorTab, setEditorTab] = React.useState<"write" | "preview">("write");
  const [attachedImages, setAttachedImages] = React.useState<TaskImageFile[]>([]);
  const [uploaderKey, setUploaderKey] = React.useState(0);
  const [saving, setSaving] = React.useState(false);

  const fileInputRef = React.useRef<any>(null);
  const imageUploaderRef = React.useRef<FileUploaderHandle | null>(null);

  const [prevOpen, setPrevOpen] = React.useState(false);
  if (open && !prevOpen) {
    setPrevOpen(true);
    setNama("");
    setDeskripsi("");
    setParentId(defaultParentId != null && defaultParentId !== "" ? String(defaultParentId) : null);
    setPic("");
    setAssigneeId(undefined);
    setTenggat("");
    setPerluBarang("Tidak");
    setEditorTab("write");
    setAttachedImages([]);
    setUploaderKey((k) => k + 1);
  } else if (!open && prevOpen) {
    setPrevOpen(false);
  }

  const handleUploadMdFile = (e: any) => {
    const file = e?.target?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = String(event.target?.result ?? "");
      setDeskripsi(text);
      toast(`File "${file.name}" berhasil dimuat ke deskripsi tugas!`, "success");
      setEditorTab("preview");
    };
    reader.readAsText(file);
    if (e.target) e.target.value = "";
  };

  const parentTreeOptions = React.useMemo(
    () => buildParentTreeOptions(existingTasks),
    [existingTasks],
  );
  const selectedParentOption = React.useMemo(
    () => parentTreeOptions.find((o) => o.id === parentId) ?? parentTreeOptions[0]!,
    [parentTreeOptions, parentId],
  );

  async function handleSave() {
    if (!nama.trim()) {
      toast("Nama tugas wajib diisi", "danger");
      return;
    }
    if (!pic.trim()) {
      toast("PIC tugas wajib dipilih", "danger");
      return;
    }

    setSaving(true);
    try {
      if (imageUploaderRef.current?.hasStaged()) {
        await imageUploaderRef.current.flush().catch(() => {});
      }

      await addRow("tasks", {
        projectId,
        project: projectName,
        parentId: parentId ? Number(parentId) : undefined,
        nama: nama.trim(),
        deskripsi: deskripsi.trim() || undefined,
        pic,
        assigneeId: assigneeId ? Number(assigneeId) : undefined,
        ...(canSetDeadline ? { tenggat: tenggat || new Date().toISOString().slice(0, 10) } : {}),
        perluBarang: perluBarang === "Ya",
        status: "TODO",
        imageFileIds: attachedImages.map((img) => img.id),
      });

      toast("Tugas proyek berhasil ditambahkan", "success");
      onOpenChange(false);
      onCreated?.();
    } catch (e: any) {
      toast(e?.message ?? "Gagal menyimpan tugas", "danger");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl md:max-w-4xl lg:max-w-5xl xl:max-w-6xl w-[94vw] max-h-[92vh] flex flex-col p-6">
        <DialogHeader className="shrink-0 mb-1">
          <DialogTitle>Tambah Tugas Proyek</DialogTitle>
        </DialogHeader>

        <ScrollView className="flex-1 -mx-2 px-2" contentContainerClassName="gap-4 py-1 pb-4" showsVerticalScrollIndicator>
          <FormField label="Nama Tugas" required>
            <Input
              value={nama}
              onChangeText={setNama}
              placeholder="Contoh: Penarikan kabel lantai 2"
            />
          </FormField>

          {/* Deskripsi dengan opsi Upload MD & Preview */}
          <View className="gap-1.5">
            <View className="flex-row items-center justify-between">
              <Text className="text-xs font-semibold text-muted-foreground">Deskripsi / Spesifikasi Tugas</Text>
              <View className="flex-row items-center gap-2">
                {Platform.OS === "web" && (
                  <>
                    <input
                      type="file"
                      ref={fileInputRef}
                      accept=".md,.markdown,.txt"
                      style={{ display: "none" }}
                      onChange={handleUploadMdFile}
                    />
                    <Pressable
                      onPress={() => fileInputRef.current?.click()}
                      className="flex-row items-center gap-1 px-2.5 py-1 rounded-md bg-muted/70 hover:bg-muted border border-border/80"
                    >
                      <Upload size={12} color={colors.text} />
                      <Text className="text-[11px] font-medium text-foreground">Upload .md</Text>
                    </Pressable>
                  </>
                )}
                <View className="flex-row items-center rounded-lg bg-muted/60 p-0.5 border border-border/60">
                  <Pressable
                    onPress={() => setEditorTab("write")}
                    className={`flex-row items-center gap-1 px-2.5 py-1 rounded-md ${
                      editorTab === "write" ? "bg-background shadow-xs" : ""
                    }`}
                  >
                    <Edit3 size={11} color={editorTab === "write" ? colors.primary : colors.muted} />
                    <Text
                      className={`text-[11px] font-medium ${
                        editorTab === "write" ? "text-primary font-bold" : "text-muted-foreground"
                      }`}
                    >
                      Tulis
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setEditorTab("preview")}
                    className={`flex-row items-center gap-1 px-2.5 py-1 rounded-md ${
                      editorTab === "preview" ? "bg-background shadow-xs" : ""
                    }`}
                  >
                    <Eye size={11} color={editorTab === "preview" ? colors.primary : colors.muted} />
                    <Text
                      className={`text-[11px] font-medium ${
                        editorTab === "preview" ? "text-primary font-bold" : "text-muted-foreground"
                      }`}
                    >
                      Preview
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>

            {editorTab === "write" ? (
              <View className="border border-border/80 rounded-xl overflow-hidden bg-card/60">
                <Textarea
                  value={deskripsi}
                  onChangeText={setDeskripsi}
                  numberOfLines={8}
                  placeholder="Detail instruksi / spesifikasi pengerjaan tugas... Mendukung format Markdown (.md), tabel, checklist [ ], dll."
                  className="min-h-[140px] max-h-[450px] font-mono text-xs border-0 bg-transparent rounded-none w-full"
                />
              </View>
            ) : (
              <View className="bg-panel/40 border border-border/80 rounded-xl p-3 min-h-[100px] max-h-[450px]">
                <ScrollView
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                  className="max-h-[420px]"
                >
                  <MarkdownView content={deskripsi || "*Belum ada deskripsi yang ditulis.*"} />
                </ScrollView>
              </View>
            )}
          </View>

          {/* Multiple Image Upload */}
          <View className="gap-2 rounded-xl border border-border/80 bg-panel/30 p-3">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-1.5">
                <ImageIcon size={14} color={colors.primary} />
                <Text className="text-xs font-semibold text-foreground">
                  Lampiran Gambar Referensi (Opsional · Bisa Banyak)
                </Text>
              </View>
              {attachedImages.length > 0 ? (
                <Text className="text-[11px] font-semibold text-primary">
                  {attachedImages.length} gambar siap dilampirkan
                </Text>
              ) : null}
            </View>

            {attachedImages.length > 0 ? (
              <View className="flex-row flex-wrap gap-2">
                {attachedImages.map((img) => {
                  const url = authFileUrl(img.id);
                  return (
                    <View
                      key={img.id}
                      className="relative w-20 h-20 rounded-lg overflow-hidden border border-border bg-card"
                    >
                      <Pressable
                        onPress={() => openFilePreview({ url, title: img.originalName })}
                        className="w-full h-full"
                      >
                        <Image
                          source={{ uri: url }}
                          className="w-full h-full"
                          resizeMode="cover"
                        />
                      </Pressable>
                      <Pressable
                        onPress={() => setAttachedImages((prev) => prev.filter((x) => x.id !== img.id))}
                        accessibilityLabel={`Hapus ${img.originalName}`}
                        className="absolute top-1 right-1 size-5 rounded-full bg-black/70 items-center justify-center"
                      >
                        <X size={11} color="#ffffff" />
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : null}

            <FileUploader
              key={uploaderKey}
              label="Pilih atau tarik beberapa gambar sekaligus (JPG, PNG, WebP)"
              kind="foto"
              multiple
              autoFlush
              category="task-image"
              handleRef={(h) => { imageUploaderRef.current = h; }}
              onUploaded={(fileId, file) => {
                setAttachedImages((prev) =>
                  prev.some((x) => x.id === fileId)
                    ? prev
                    : [...prev, { id: fileId, originalName: file.name, mimeType: file.mimeType || "image/jpeg" }],
                );
              }}
              onRemoved={(fileId) => {
                if (fileId != null) {
                  setAttachedImages((prev) => prev.filter((x) => x.id !== fileId));
                }
              }}
            />
          </View>

          <FormField
            label="Sub-tugas dari (Struktur Tree · Opsional)"
            hint="Pilih tugas induk jika tugas ini adalah sub-tugas (child) dari tugas lain."
          >
            <SearchableSelect
              value={selectedParentOption.label}
              onChange={(pickedLabel) => {
                const match = parentTreeOptions.find((o) => o.label === pickedLabel);
                setParentId(match?.id ?? null);
              }}
              options={parentTreeOptions.map((o) => o.label)}
              placeholder="Pilih tugas induk (opsional)"
            />
          </FormField>

          <FormField label="PIC Tugas" required>
            <UserSelect
              value={pic}
              userId={assigneeId}
              onChange={(user) => {
                setPic(user?.name || user?.nama || "");
                setAssigneeId(user?.id);
              }}
              placeholder="Cari & pilih PIC tugas..."
              title="Pilih PIC Tugas"
            />
          </FormField>

          {canSetDeadline ? (
            <FormField label="Tenggat Waktu">
              <DatePicker
                value={tenggat}
                onChange={setTenggat}
                placeholder="Pilih tenggat waktu"
              />
            </FormField>
          ) : null}

          <FormField label="Perlu Pembelian Barang?">
            <SearchableSelect
              value={perluBarang}
              onChange={setPerluBarang}
              options={["Tidak", "Ya"]}
            />
          </FormField>
        </ScrollView>

        <DialogFooter className="shrink-0 mt-2 pt-2 gap-2">
          <Button variant="outline" onPress={() => onOpenChange(false)} disabled={saving}>
            <Text>Batal</Text>
          </Button>
          <Button onPress={handleSave} disabled={saving}>
            <Text className="text-white font-semibold">{saving ? "Menyimpan..." : "Simpan Tugas"}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
