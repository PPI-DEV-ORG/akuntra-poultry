import * as React from "react";
import { View, Pressable, Platform, ScrollView, Image } from "react-native";
import {
  Upload,
  Eye,
  Edit3,
  FileText,
  ExternalLink,
  Image as ImageIcon,
  X,
  CornerDownRight,
  GitBranch,
  ArrowUpRight,
} from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/text";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField } from "@/components/akuntra/basics";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { DatePicker, SearchableSelect, UserSelect } from "@/components/akuntra/dialogs";
import { FileUploader, type FileUploaderHandle } from "@/components/akuntra/file-uploader";
import { useApp } from "@/store/app-store";
import { openFilePreview } from "@/components/akuntra/file-preview-modal";
import { authFileUrl } from "@/services/api";
import { tanggal } from "@/lib/format";
import { cn } from "@/lib/utils";
import { colors } from "@/tokens";
import { type Row } from "@/constants/modules";
import { MarkdownView } from "./markdown-view";
import {
  buildParentTreeOptions,
  buildTaskTree,
  getTaskImageFiles,
  getTaskParentId,
  resolveParentName,
  type TaskImageFile,
  type TaskTreeNode,
} from "./task-tree";

const STATUSES = ["TODO", "IN PROGRESS", "PENDING", "TESTED", "DONE", "REJECTED", "BLOCKED"];

/** Detail + edit task. Klik "Edit" untuk mengubah nama, deskripsi, gambar, induk, PIC, tenggat, status. */
export function TaskDetailDialog({
  task,
  open,
  onOpenChange,
  onSaved,
  onSelectTask,
}: {
  task: Row | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved?: (updatedTask: Row) => void;
  onSelectTask?: (nextTask: Row) => void;
}) {
  const { data, can, patchRow, toast } = useApp();
  const canSetDeadline = can("projects", "C");
  const [prevKey, setPrevKey] = React.useState<string | null>(null);
  const [editing, setEditing] = React.useState(false);
  const [editorTab, setEditorTab] = React.useState<"write" | "preview">("write");
  const [saving, setSaving] = React.useState(false);
  const [nama, setNama] = React.useState("");
  const [deskripsi, setDeskripsi] = React.useState("");
  const [parentId, setParentId] = React.useState<string | null>(null);
  const [pic, setPic] = React.useState("");
  const [tenggat, setTenggat] = React.useState("");
  const [status, setStatus] = React.useState("TODO");
  const [proofFileId, setProofFileId] = React.useState<number | null>(null);
  const [completionNote, setCompletionNote] = React.useState("");
  const [attachedImages, setAttachedImages] = React.useState<TaskImageFile[]>([]);
  const [imageUploaderKey, setImageUploaderKey] = React.useState(0);

  const fileInputRef = React.useRef<any>(null);
  const fileUploaderRef = React.useRef<FileUploaderHandle | null>(null);
  const imageUploaderRef = React.useRef<FileUploaderHandle | null>(null);

  const liveTask = React.useMemo(() => {
    if (!task) return null;
    return (data.tasks ?? []).find((t: Row) => String(t.id) === String(task.id)) ?? task;
  }, [data.tasks, task]);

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

  const currentKey = open && task ? `${task.id}-${open}` : null;
  if (currentKey !== prevKey) {
    setPrevKey(currentKey);
    if (task && open) {
      const active = (data.tasks ?? []).find((t: Row) => String(t.id) === String(task.id)) ?? task;
      setEditing(false);
      setEditorTab("write");
      setNama(String(active.nama ?? ""));
      setDeskripsi(String(active.deskripsi ?? ""));
      setParentId(getTaskParentId(active));
      setPic(String(active.pic ?? ""));
      setTenggat(String(active.tenggat ?? ""));
      setStatus(String(active.status ?? "TODO"));
      setProofFileId(
        active.proofFileId || active.bastFileId || active.fileId
          ? Number(active.proofFileId || active.bastFileId || active.fileId)
          : null,
      );
      setCompletionNote(String(active.completionNote ?? ""));
      setAttachedImages(getTaskImageFiles(active));
      setImageUploaderKey((k) => k + 1);
    }
  }

  const allTasks = React.useMemo(() => data.tasks ?? [], [data.tasks]);
  const activeTask = liveTask ?? task;

  const projectTasks = React.useMemo(() => {
    if (!activeTask) return [];
    const pid = activeTask.projectId != null ? String(activeTask.projectId) : null;
    if (!pid) return allTasks;
    return allTasks.filter((t: Row) => String(t.projectId ?? "") === pid);
  }, [allTasks, activeTask]);

  const parentTreeOptions = React.useMemo(
    () => (activeTask ? buildParentTreeOptions(projectTasks, activeTask.id) : []),
    [projectTasks, activeTask],
  );
  const selectedParentOption = React.useMemo(
    () => parentTreeOptions.find((o) => o.id === parentId) ?? parentTreeOptions[0],
    [parentTreeOptions, parentId],
  );

  // Bangun subtree khusus keturunan dari task ini
  const subTreeNodes = React.useMemo(() => {
    if (!activeTask) return [];
    const roots = buildTaskTree(projectTasks, projectTasks);
    const findNode = (nodes: TaskTreeNode[]): TaskTreeNode | null => {
      for (const n of nodes) {
        if (String(n.task.id) === String(activeTask.id)) return n;
        const found = findNode(n.children);
        if (found) return found;
      }
      return null;
    };
    return findNode(roots)?.children ?? [];
  }, [projectTasks, activeTask]);

  if (!task || !activeTask) return null;

  const resolvedParentId = editing ? parentId : getTaskParentId(activeTask);
  const resolvedParentRow = resolvedParentId
    ? allTasks.find((t: Row) => String(t.id) === resolvedParentId) ?? null
    : null;
  const resolvedParentName = resolvedParentId ? resolveParentName(activeTask, allTasks) : "";
  const displayedImages = editing ? attachedImages : getTaskImageFiles(activeTask);

  async function save() {
    if (!nama.trim()) {
      toast("Nama tugas wajib diisi", "danger");
      return;
    }

    if (imageUploaderRef.current?.hasStaged()) {
      try {
        await imageUploaderRef.current.flush();
      } catch {}
    }

    let finalFid = proofFileId;
    if (!finalFid && fileUploaderRef.current?.hasStaged()) {
      try {
        finalFid = await fileUploaderRef.current.flush();
      } catch {}
    }

    if (
      status === "DONE" &&
      !finalFid &&
      !liveTask?.proofFileId &&
      !task?.proofFileId &&
      !liveTask?.bastFileId &&
      !task?.bastFileId &&
      !liveTask?.fileId &&
      !task?.fileId
    ) {
      toast("Bukti selesai tugas (foto/dokumen) wajib diunggah sebelum status dapat diubah ke DONE", "danger");
      return;
    }

    setSaving(true);
    try {
      const nextParentRow = parentId
        ? projectTasks.find((t: Row) => String(t.id) === parentId) ?? null
        : null;
      const patch = {
        nama: nama.trim(),
        deskripsi: deskripsi.trim(),
        parentId: parentId ? Number(parentId) : null,
        parent: parentId ?? "",
        parentName: nextParentRow ? String(nextParentRow.nama || nextParentRow.name || "") : "",
        pic,
        ...(canSetDeadline ? { tenggat: tenggat || undefined } : {}),
        status,
        imageFileIds: attachedImages.map((img) => img.id),
        imageFiles: attachedImages,
        ...(finalFid ? { proofFileId: finalFid, fileId: finalFid } : {}),
        ...(status === "DONE" ? { completionNote: completionNote.trim() } : {}),
      };
      const ok = await patchRow("tasks", task!.id, patch);
      if (!ok) return;
      toast("Tugas berhasil diperbarui");
      setEditing(false);
      onSaved?.({ ...task!, ...patch });
    } finally {
      setSaving(false);
    }
  }

  const renderSubTreeItem = (node: TaskTreeNode, isLast: boolean, level = 0): React.ReactNode => {
    const s = node.task;
    return (
      <View key={String(s.id)} className="relative pl-5">
        <View
          pointerEvents="none"
          className="absolute left-2 top-0 w-[1.5px] bg-primary/35"
          style={{ bottom: isLast ? undefined : 0, height: isLast ? 18 : undefined }}
        />
        <View
          pointerEvents="none"
          className="absolute left-2 top-[17px] w-2.5 h-[1.5px] bg-primary/35"
        />
        <Pressable
          onPress={() => onSelectTask?.(s)}
          disabled={!onSelectTask}
          className={cn(
            "flex-row items-center justify-between gap-2 rounded-lg border border-border/80 bg-card px-2.5 py-2 mb-1.5",
            onSelectTask && "active:opacity-75",
          )}
        >
          <View className="flex-row items-center gap-1.5 flex-1 min-w-0">
            <CornerDownRight size={11} color={colors.primary} />
            <View className="flex-1 min-w-0">
              <Text className="text-xs font-medium text-foreground" numberOfLines={1}>
                {s.nama || s.name}
              </Text>
              <Text className="text-[10px] text-muted-foreground" numberOfLines={1}>
                PIC: {s.pic || "-"}{s.tenggat ? ` · ${tanggal(s.tenggat)}` : ""}
              </Text>
            </View>
          </View>
          <View className="flex-row items-center gap-1.5 shrink-0">
            <StatusBadge status={s.status} />
            {onSelectTask ? <ArrowUpRight size={12} color={colors.muted} /> : null}
          </View>
        </Pressable>
        {node.children.length > 0 ? (
          <View>
            {node.children.map((child, idx) =>
              renderSubTreeItem(child, idx === node.children.length - 1, level + 1),
            )}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl md:max-w-4xl lg:max-w-5xl xl:max-w-6xl w-[94vw] max-h-[92vh] flex flex-col p-6">
        <DialogHeader className="shrink-0 mb-1">
          <DialogTitle>{editing ? "Edit Tugas" : "Detail Tugas"}</DialogTitle>
        </DialogHeader>
        <ScrollView className="flex-1 -mx-2 px-2" contentContainerClassName="gap-3 py-1 pb-4" showsVerticalScrollIndicator>
        {editing ? (
          <View className="gap-3 py-1">
            <FormField label="Nama Tugas" required>
              <Input value={nama} onChangeText={setNama} />
            </FormField>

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
                        className="flex-row items-center gap-1 px-2 py-1 rounded-md bg-muted/70 hover:bg-muted border border-border/80"
                      >
                        <Upload size={12} color={colors.text} />
                        <Text className="text-[11px] font-medium text-foreground">Upload .md</Text>
                      </Pressable>
                    </>
                  )}
                  <View className="flex-row items-center rounded-lg bg-muted/60 p-0.5 border border-border/60">
                    <Pressable
                      onPress={() => setEditorTab("write")}
                      className={`flex-row items-center gap-1 px-2 py-0.5 rounded-md ${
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
                      className={`flex-row items-center gap-1 px-2 py-0.5 rounded-md ${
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
                    placeholder="Deskripsi tugas... Mendukung format Markdown (.md), tabel, checklist [ ], dll."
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
                    <MarkdownView content={deskripsi} />
                  </ScrollView>
                </View>
              )}
            </View>

            {/* Multiple Image Upload pada Edit Tugas */}
            <View className="gap-2 rounded-xl border border-border/80 bg-panel/30 p-3">
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-1.5">
                  <ImageIcon size={14} color={colors.primary} />
                  <Text className="text-xs font-semibold text-foreground">
                    Lampiran Gambar ({attachedImages.length})
                  </Text>
                </View>
                {attachedImages.length > 0 ? (
                  <Text className="text-[11px] text-muted-foreground">Ketuk gambar untuk preview</Text>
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
                          <Image source={{ uri: url }} className="w-full h-full" resizeMode="cover" />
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
                key={imageUploaderKey}
                label="Tambah gambar lampiran (bisa pilih banyak sekaligus)"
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
              label="Sub-tugas dari (Tugas Induk)"
              hint="Pindahkan tugas ini di bawah tugas induk lain atau jadikan Tugas Utama."
            >
              <SearchableSelect
                value={selectedParentOption?.label ?? "(Tugas Utama — Tanpa Induk)"}
                onChange={(pickedLabel) => {
                  const match = parentTreeOptions.find((o) => o.label === pickedLabel);
                  setParentId(match?.id ?? null);
                }}
                options={parentTreeOptions.map((o) => o.label)}
                placeholder="Pilih tugas induk (opsional)"
              />
            </FormField>

            <FormField label="PIC">
              <UserSelect
                value={pic}
                onChange={(u) => setPic(u?.name || u?.nama || "")}
                placeholder="Pilih PIC..."
                title="Pilih PIC Tugas"
              />
            </FormField>
            <FormField
              label="Tenggat Waktu"
              hint={canSetDeadline ? undefined : "Hanya peran dengan akses buat proyek (seperti PM) yang dapat mengatur tenggat waktu"}
            >
              {canSetDeadline ? (
                <DatePicker value={tenggat} onChange={setTenggat} />
              ) : (
                <View className="bg-muted/30 border-border h-11 justify-center rounded-lg border px-3">
                  <Text className="text-sm text-muted-foreground">
                    {tenggat ? tanggal(tenggat) : "Belum ditentukan"}
                  </Text>
                </View>
              )}
            </FormField>
            <FormField label="Status">
              <SearchableSelect value={status} onChange={setStatus} options={STATUSES} />
            </FormField>

            {status === "DONE" && (
              <View className="gap-1 mt-1 p-3 rounded-xl border border-primary/30 bg-primary/5">
                <Text className="text-xs font-semibold text-foreground">
                  Bukti Selesai Tugas (Wajib untuk Status DONE) *
                </Text>
                <Text className="text-[11px] text-muted-foreground mb-1.5">
                  Lampirkan foto hasil pekerjaan, screenshot pengujian, atau dokumen serah terima pekerjaan.
                </Text>
                <FileUploader
                  label="Upload Bukti Selesai (Foto / Dokumen / PDF) *"
                  kind="semua"
                  accept="image/*,application/pdf,.pdf,.jpg,.jpeg,.png,.webp"
                  allowedExtensions={["jpg", "jpeg", "png", "webp", "pdf"]}
                  category="task-proof"
                  handleRef={(h) => { fileUploaderRef.current = h; }}
                  autoFlush
                  onUploaded={(id) => setProofFileId(id)}
                />
                <View className="gap-1 mt-2">
                  <Text className="text-xs font-medium text-muted-foreground">Catatan Penyelesaian (Opsional)</Text>
                  <Textarea
                    value={completionNote}
                    onChangeText={setCompletionNote}
                    placeholder="Contoh: Pekerjaan selesai dites normal, dokumentasi terlampir..."
                    numberOfLines={3}
                  />
                </View>
              </View>
            )}
          </View>
        ) : (
          <View className="gap-3 py-1">
            {/* Banner relasi Parent jika ini adalah sub-tugas */}
            {resolvedParentId && resolvedParentName ? (
              <Pressable
                onPress={() => resolvedParentRow && onSelectTask?.(resolvedParentRow)}
                disabled={!resolvedParentRow || !onSelectTask}
                className="flex-row items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/10 px-3 py-2 active:opacity-80"
              >
                <View className="flex-row items-center gap-1.5 flex-1 min-w-0">
                  <CornerDownRight size={13} color={colors.primary} />
                  <Text className="text-xs text-primary font-semibold flex-1" numberOfLines={1}>
                    Sub-tugas dari: {resolvedParentName}
                  </Text>
                </View>
                {resolvedParentRow && onSelectTask ? (
                  <View className="flex-row items-center gap-0.5 shrink-0">
                    <Text className="text-[11px] font-medium text-primary">Buka Induk</Text>
                    <ArrowUpRight size={12} color={colors.primary} />
                  </View>
                ) : null}
              </Pressable>
            ) : null}

            <View className="flex-row items-center justify-between gap-2">
              <Text className="text-base font-bold flex-1">{nama || liveTask?.nama || task.nama}</Text>
              <StatusBadge status={status || liveTask?.status || task.status} />
            </View>
            <View className="gap-1">
              <Text className="text-xs font-semibold text-muted-foreground">Deskripsi / Spesifikasi</Text>
              <View className="bg-panel/40 border border-border/80 rounded-xl p-3.5 max-h-[500px]">
                <ScrollView
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                  className="max-h-[460px]"
                >
                  <MarkdownView content={deskripsi !== undefined ? deskripsi : (liveTask?.deskripsi ?? task.deskripsi)} />
                </ScrollView>
              </View>
            </View>

            {/* Galeri Lampiran Gambar */}
            {displayedImages.length > 0 ? (
              <View className="gap-2 p-3 rounded-xl border border-border bg-card">
                <View className="flex-row items-center gap-1.5">
                  <ImageIcon size={14} color={colors.primary} />
                  <Text className="text-xs font-semibold text-foreground">
                    Lampiran Gambar ({displayedImages.length})
                  </Text>
                </View>
                <View className="flex-row flex-wrap gap-2.5">
                  {displayedImages.map((img) => {
                    const url = authFileUrl(img.id);
                    return (
                      <Pressable
                        key={img.id}
                        onPress={() => openFilePreview({ url, title: img.originalName })}
                        className="w-24 rounded-lg overflow-hidden border border-border bg-panel active:opacity-80"
                      >
                        <Image
                          source={{ uri: url }}
                          className="w-24 h-20"
                          resizeMode="cover"
                        />
                        <View className="px-1.5 py-1 bg-card border-t border-border/60">
                          <Text className="text-[10px] text-muted-foreground" numberOfLines={1}>
                            {img.originalName}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ) : null}

            <View className="gap-1">
              <Text className="text-xs text-muted-foreground">Project: {liveTask?.project || task.project || "-"}</Text>
              <Text className="text-xs text-muted-foreground">PIC: {pic || liveTask?.pic || task.pic || "-"}</Text>
              <Text className="text-xs text-muted-foreground">Tenggat: {(tenggat || liveTask?.tenggat || task.tenggat) ? tanggal(tenggat || liveTask?.tenggat || task.tenggat) : "-"}</Text>
              <Text className="text-xs text-muted-foreground">Perlu pembelian barang: {(liveTask?.perluBarang ?? task.perluBarang) ? "Ya" : "Tidak"}</Text>
            </View>
            {(() => {
              const resolvedNote = String(completionNote || liveTask?.completionNote || task.completionNote || "").trim();
              if (!resolvedNote) return null;
              return (
                <View className="gap-1.5 p-3 rounded-xl border border-primary/25 bg-primary/5">
                  <Text className="text-xs font-semibold text-foreground">Catatan Penyelesaian</Text>
                  <Text className="text-xs text-foreground leading-5">{resolvedNote}</Text>
                </View>
              );
            })()}
            {(liveTask?.proofFileId || task.proofFileId || liveTask?.bastFileId || task.bastFileId || liveTask?.fileId || task.fileId) ? (() => {
              const fid = liveTask?.proofFileId || task.proofFileId || liveTask?.bastFileId || task.bastFileId || liveTask?.fileId || task.fileId;
              const fileUrl = authFileUrl(fid);
              return (
                <View className="gap-1.5 p-3 rounded-xl border border-border bg-card">
                  <Text className="text-xs font-semibold text-foreground">Bukti Selesai Tugas (Lampiran)</Text>
                  <View className="flex-row items-center justify-between">
                    <View className="flex-row items-center gap-2 flex-1 mr-2">
                      <FileText size={16} color={colors.primary} />
                      <Text className="text-xs text-foreground font-medium truncate" numberOfLines={1}>
                        Bukti Selesai #{fid}
                      </Text>
                    </View>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 px-2.5 flex-row items-center gap-1"
                      onPress={() => openFilePreview({ url: fileUrl, title: `Bukti Selesai #${fid}` })}
                    >
                      <ExternalLink size={12} color={colors.textSecondary} />
                      <Text className="text-xs">Buka Bukti</Text>
                    </Button>
                  </View>
                </View>
              );
            })() : null}

            {/* Sub-tugas dalam bentuk Visual Tree */}
            {subTreeNodes.length > 0 ? (
              <View className="gap-1.5 p-3 rounded-xl border border-primary/25 bg-panel/40">
                <View className="flex-row items-center gap-1.5">
                  <GitBranch size={13} color={colors.primary} />
                  <Text className="text-xs font-semibold text-foreground">
                    Struktur Sub-tugas ({subTreeNodes.length})
                  </Text>
                </View>
                <View className="mt-0.5">
                  {subTreeNodes.map((child, idx) =>
                    renderSubTreeItem(child, idx === subTreeNodes.length - 1),
                  )}
                </View>
              </View>
            ) : null}
          </View>
        )}
        </ScrollView>
        <DialogFooter className="shrink-0 mt-2 pt-2 gap-2">
          {editing ? (
            <>
              <Button variant="outline" onPress={() => setEditing(false)} disabled={saving}>
                <Text>Batal</Text>
              </Button>
              <Button onPress={save} disabled={saving}>
                <Text className="text-white font-semibold">{saving ? "Menyimpan..." : "Simpan"}</Text>
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onPress={() => onOpenChange(false)}>
                <Text>Tutup</Text>
              </Button>
              <Button onPress={() => {
                setAttachedImages(getTaskImageFiles(activeTask));
                setParentId(getTaskParentId(activeTask));
                setImageUploaderKey((k) => k + 1);
                setEditing(true);
              }}>
                <Text className="text-white font-semibold">Edit Tugas</Text>
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
