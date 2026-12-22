import * as React from "react";
import { View, ScrollView, Pressable } from "react-native";
import { Plus, Trash2, Building2, User, Warehouse as WarehouseIcon, ChevronDown, Search, Check, Package } from "lucide-react-native";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/text";
import { NativeTextInput } from "@/components/ui/native-text-input";
import { FormField } from "@/components/akuntra/basics";
import { FileUploader } from "@/components/akuntra/file-uploader";
import { UserSelect, CustomerSelect, ProjectSelect } from "@/components/akuntra/document-select";
import { SerialItemPickerModal } from "@/components/akuntra/serial-item-picker";
import { api } from "@/services/api";
import { useApp } from "@/store/app-store";
import { colors } from "@/tokens";
import { cn } from "@/lib/utils";
import type { Row } from "@/constants/modules";
import type { QuotationItem } from "@/modules/quotation/types";
import type { LendingBorrowerType, LendingTransactionRecord } from "./types";

interface WarehouseOption {
  id: number;
  name: string;
  city?: string | null;
  pic?: string | null;
}

interface PickedLendingLine {
  key: string;
  productId: number;
  productName: string;
  sku?: string;
  unit: string;
  warehouseId?: number;
  warehouseName?: string;
  hasSerial: boolean;
  serialUnitIds: number[];
  serialNumbers: string[];
  qty: number;
  notes: string;
}

function todayIso(): string {
  const now = new Date();
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  return wib.toISOString().slice(0, 10);
}

function plusDaysIso(days: number): string {
  const now = new Date();
  const wib = new Date(now.getTime() + (7 * 60 + days * 24 * 60) * 60 * 1000);
  return wib.toISOString().slice(0, 10);
}

/** Table Select modal untuk memilih Gudang Asal (konsisten dengan pola Table Select Akuntra). */
function WarehouseTableSelect({
  warehouses,
  value,
  onChange,
  placeholder = "Cari & pilih gudang asal...",
}: {
  warehouses: WarehouseOption[];
  value: string;
  onChange: (wh: WarehouseOption) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const selected = warehouses.find((w) => String(w.id) === value);
  const filtered = React.useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return warehouses;
    return warehouses.filter(
      (w) =>
        w.name.toLowerCase().includes(s) ||
        (w.city || "").toLowerCase().includes(s) ||
        (w.pic || "").toLowerCase().includes(s),
    );
  }, [warehouses, q]);

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        className="flex-row items-center justify-between gap-2 bg-input/60 border border-border rounded-xl px-3.5 py-2.5 min-h-[42px]"
      >
        <View className="flex-row items-center gap-2 flex-1 min-w-0">
          <WarehouseIcon size={15} color={selected ? colors.primary : colors.muted} />
          <Text
            className={cn("text-sm flex-1", selected ? "text-foreground font-medium" : "text-muted-foreground")}
            numberOfLines={1}
          >
            {selected ? `${selected.name}${selected.city ? ` (${selected.city})` : ""}` : placeholder}
          </Text>
        </View>
        <ChevronDown size={15} color={colors.muted} />
      </Pressable>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[82vh]">
          <DialogHeader>
            <DialogTitle>Pilih Gudang Asal</DialogTitle>
          </DialogHeader>
          <View className="flex-row items-center gap-2 bg-panel border border-border rounded-xl px-3 py-2 mb-2">
            <Search size={15} color={colors.muted} />
            <NativeTextInput
              value={q}
              onChangeText={setQ}
              placeholder="Cari nama gudang, kota, atau PIC..."
              className="flex-1 text-sm text-foreground"
            />
          </View>
          <View className="border border-border rounded-xl overflow-hidden flex-1 min-h-[200px]">
            <View className="flex-row bg-panel px-3 py-2 border-b border-border">
              <Text className="text-xs font-semibold text-muted-foreground flex-[2]">Nama Gudang</Text>
              <Text className="text-xs font-semibold text-muted-foreground flex-1">Kota / Lokasi</Text>
              <Text className="text-xs font-semibold text-muted-foreground flex-1">PIC</Text>
              <Text className="text-xs font-semibold text-muted-foreground w-14 text-right">Aksi</Text>
            </View>
            <ScrollView showsVerticalScrollIndicator>
              {filtered.length === 0 ? (
                <Text className="text-xs text-muted-foreground text-center py-8">Gudang tidak ditemukan.</Text>
              ) : (
                filtered.map((w) => {
                  const isSel = String(w.id) === value;
                  return (
                    <Pressable
                      key={w.id}
                      onPress={() => {
                        onChange(w);
                        setOpen(false);
                      }}
                      className={cn(
                        "flex-row items-center px-3 py-2.5 border-b border-border/60",
                        isSel ? "bg-primary/10" : "bg-card",
                      )}
                    >
                      <Text className="text-xs font-semibold text-foreground flex-[2]" numberOfLines={1}>
                        {w.name}
                      </Text>
                      <Text className="text-xs text-muted-foreground flex-1" numberOfLines={1}>
                        {w.city || "-"}
                      </Text>
                      <Text className="text-xs text-muted-foreground flex-1" numberOfLines={1}>
                        {w.pic || "-"}
                      </Text>
                      <View className="w-14 items-end">
                        {isSel ? (
                          <Check size={15} color={colors.primary} />
                        ) : (
                          <Text className="text-xs font-semibold text-primary">Pilih</Text>
                        )}
                      </View>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          </View>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function LendingFormDialog({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initial?: LendingTransactionRecord | null;
  onSaved: () => void;
}) {
  const { user, data, refreshModule, toast } = useApp();
  const [borrowerType, setBorrowerType] = React.useState<LendingBorrowerType>("INTERNAL");
  const [borrowerUserId, setBorrowerUserId] = React.useState("");
  const [borrowerCustomerId, setBorrowerCustomerId] = React.useState("");
  const [borrowerName, setBorrowerName] = React.useState("");
  const [borrowerOrg, setBorrowerOrg] = React.useState("");
  const [picName, setPicName] = React.useState("");
  const [picContact, setPicContact] = React.useState("");
  const [picIdentity, setPicIdentity] = React.useState("");
  const [warehouseId, setWarehouseId] = React.useState("");
  const [projectName, setProjectName] = React.useState("");
  const [projectId, setProjectId] = React.useState<number | null>(null);
  const [usageLocation, setUsageLocation] = React.useState("");
  const [purpose, setPurpose] = React.useState("");
  const [loanDate, setLoanDate] = React.useState(todayIso());
  const [dueDate, setDueDate] = React.useState(plusDaysIso(7));
  const [supportingDocIds, setSupportingDocIds] = React.useState<number[]>([]);
  const [lines, setLines] = React.useState<PickedLendingLine[]>([]);

  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [fetchedWarehouses, setFetchedWarehouses] = React.useState<WarehouseOption[]>([]);
  const [saving, setSaving] = React.useState(false);

  const warehouses = React.useMemo<WarehouseOption[]>(() => {
    const storeList = (data.warehouses ?? []) as any[];
    if (storeList.length > 0) {
      return storeList
        .map((w) => ({
          id: Number(w.rawId ?? w.id),
          name: String(w.nama ?? w.name ?? `Gudang #${w.id}`),
          city: w.kota ?? w.city ?? null,
          pic: w.pic ?? null,
        }))
        .filter((w) => Number.isFinite(w.id) && w.id > 0);
    }
    return fetchedWarehouses;
  }, [data.warehouses, fetchedWarehouses]);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    if (refreshModule) {
      void Promise.all([
        refreshModule("warehouses"),
        refreshModule("projects"),
        refreshModule("customers"),
        refreshModule("users"),
      ]);
    }
    api<any>("GET", "/warehouses?limit=100")
      .then((whRes) => {
        if (cancelled) return;
        const rawList = Array.isArray(whRes) ? whRes : (whRes?.items ?? []);
        const whList: WarehouseOption[] = rawList
          .map((w: any) => ({
            id: Number(w.id),
            name: String(w.name ?? w.nama ?? `Gudang #${w.id}`),
            city: w.city ?? w.kota ?? null,
            pic: w.pic ?? null,
          }))
          .filter((w: WarehouseOption) => Number.isFinite(w.id) && w.id > 0);
        setFetchedWarehouses(whList);
        if (!initial && whList[0]?.id) {
          const firstId = String(whList[0].id);
          setWarehouseId((cur) => cur || firstId);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, initial, refreshModule]);

  const [prevFormKey, setPrevFormKey] = React.useState("");
  const curFormKey = `${open}:${initial?.id ?? 0}`;
  if (curFormKey !== prevFormKey) {
    setPrevFormKey(curFormKey);
    if (open) {
      if (initial) {
        setBorrowerType(initial.borrowerType);
        setBorrowerUserId(initial.borrowerUserId ? String(initial.borrowerUserId) : "");
        setBorrowerCustomerId(initial.borrowerCustomerId ? String(initial.borrowerCustomerId) : "");
        setBorrowerName(initial.borrowerName || "");
        setBorrowerOrg(initial.borrowerOrg || "");
        setPicName(initial.picName || "");
        setPicContact(initial.picContact || "");
        setPicIdentity(initial.picIdentity || "");
        setWarehouseId(String(initial.warehouseId));
        setProjectName("");
        setProjectId(null);
        setUsageLocation(initial.usageLocation || "");
        setPurpose(initial.purpose || "");
        setLoanDate(String(initial.loanDate).slice(0, 10));
        setDueDate(String(initial.dueDate).slice(0, 10));
        setSupportingDocIds(Array.isArray(initial.supportingDocIds) ? initial.supportingDocIds : []);
        setLines(
          initial.items.map((it, idx) => ({
            key: String(it.id || idx + 1),
            productId: it.productId,
            productName: it.product?.name || "Barang",
            sku: it.product?.sku,
            unit: it.product?.unit || "unit",
            warehouseId: it.warehouseId,
            warehouseName: it.warehouse?.name,
            hasSerial: Boolean(it.product?.hasSerial),
            serialUnitIds: it.serialUnitId ? [it.serialUnitId] : [],
            serialNumbers: it.serialNumber ? [it.serialNumber] : it.serialUnit?.sn ? [it.serialUnit.sn] : [],
            qty: it.qtyBorrowed,
            notes: it.notes || "",
          })),
        );
      } else {
        setBorrowerType("INTERNAL");
        setBorrowerUserId(user?.id ? String(user.id) : "");
        setBorrowerCustomerId("");
        setBorrowerName(user?.name || "");
        setBorrowerOrg("");
        setPicName(user?.name || "");
        setPicContact((user as any)?.phone || "");
        setPicIdentity("");
        setProjectName("");
        setProjectId(null);
        setUsageLocation("");
        setPurpose("");
        setLoanDate(todayIso());
        setDueDate(plusDaysIso(7));
        setSupportingDocIds([]);
        setLines([]);
      }
    }
  }

  /** Konversi hasil dari SerialItemPickerModal (sama seperti Surat Jalan) ke daftar barang peminjaman. */
  function handlePickedItems(newItems: QuotationItem[]) {
    setPickerOpen(false);
    const existingSnSet = new Set<string>();
    lines.forEach((l) => l.serialNumbers.forEach((s) => existingSnSet.add(s.trim().toUpperCase())));

    const toAdd: PickedLendingLine[] = [];
    const dups: string[] = [];

    newItems.forEach((it, idx) => {
      const pid = Number(it.productId ?? 0);
      if (!pid) return;

      const snFromArray = Array.isArray(it.serialNumbers)
        ? it.serialNumbers.map((s) => String(s).trim()).filter(Boolean)
        : [];
      const snMatch = String(it.item || "").match(/\(SN:\s*([^)]+)\)/i)?.[1]?.trim();
      const allSns = snFromArray.length > 0 ? snFromArray : snMatch ? [snMatch] : [];
      const snIds = Array.isArray(it.serialUnitIds)
        ? it.serialUnitIds.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
        : [];

      const hasDup = allSns.some((s) => existingSnSet.has(s.toUpperCase()));
      if (hasDup) {
        dups.push(allSns.join(", "));
        return;
      }
      allSns.forEach((s) => existingSnSet.add(s.toUpperCase()));

      const cleanName = String(it.item || "Barang").replace(/\s*\(SN:[^)]+\)/gi, "").trim();
      toAdd.push({
        key: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        productId: pid,
        productName: cleanName || "Barang",
        sku: it.sku,
        unit: it.satuan || it.unit || "unit",
        warehouseId: it.warehouseId || (Number(warehouseId) || undefined),
        warehouseName:
          it.warehouseName ||
          warehouses.find((w) => w.id === (it.warehouseId || Number(warehouseId)))?.name,
        hasSerial: Boolean(it.hasSerial || allSns.length > 0),
        serialUnitIds: snIds,
        serialNumbers: allSns,
        qty: allSns.length > 0 ? allSns.length : Math.max(1, Number(it.qty) || 1),
        notes: "",
      });
    });

    if (dups.length > 0) {
      toast(`SN (${dups.join(", ")}) sudah ada di daftar barang`, "warning");
    }
    if (toAdd.length > 0) {
      setLines((prev) => [...prev, ...toAdd]);
      // Jika gudang asal belum dipilih dan item membawa warehouseId, set otomatis
      if (!warehouseId && toAdd[0]?.warehouseId) {
        setWarehouseId(String(toAdd[0].warehouseId));
      }
    }
  }

  /** Ubah existingItems ke format QuotationItem agar SerialItemPicker menandai SN yg sudah dipilih. */
  const existingForPicker = React.useMemo(
    () =>
      lines.map((l) => ({
        id: l.key,
        productId: l.productId,
        item: l.productName,
        qty: l.qty,
        satuan: l.unit,
        harga: 0,
        warehouseId: l.warehouseId,
        hasSerial: l.hasSerial,
        serialUnitIds: l.serialUnitIds,
        serialNumbers: l.serialNumbers,
      })),
    [lines],
  );

  async function handleSubmit(andSubmitApproval: boolean) {
    const whId = Number(warehouseId) || Number(lines[0]?.warehouseId ?? 0);
    if (!whId) return toast("Pilih gudang asal terlebih dahulu", "warning");
    if (!borrowerName.trim()) return toast("Nama peminjam wajib diisi", "warning");
    if (!picContact.trim()) return toast("Kontak PIC wajib diisi", "warning");
    if (!usageLocation.trim()) return toast("Lokasi penggunaan wajib diisi", "warning");
    if (!purpose.trim()) return toast("Tujuan peminjaman wajib diisi", "warning");
    if (lines.length === 0) return toast("Pilih minimal 1 barang untuk dipinjam", "warning");

    // Pecah baris ber-SN dengan multi SN menjadi 1 item payload per SN (qty 1), non-SN tetap 1 item dengan qty sesuai
    const payloadItems: {
      productId: number;
      warehouseId: number;
      serialUnitId?: number;
      serialNumber?: string;
      qtyBorrowed: number;
      notes?: string;
    }[] = [];

    for (const line of lines) {
      const itemWhId = line.warehouseId || whId;
      if (line.serialNumbers.length > 0) {
        line.serialNumbers.forEach((sn, idx) => {
          const snId = line.serialUnitIds[idx];
          payloadItems.push({
            productId: line.productId,
            warehouseId: itemWhId,
            ...(snId ? { serialUnitId: snId } : {}),
            serialNumber: sn,
            qtyBorrowed: 1,
            notes: line.notes.trim() || undefined,
          });
        });
      } else {
        payloadItems.push({
          productId: line.productId,
          warehouseId: itemWhId,
          qtyBorrowed: Math.max(1, line.qty),
          notes: line.notes.trim() || undefined,
        });
      }
    }

    setSaving(true);
    try {
      const payload = {
        borrowerType,
        ...(borrowerType === "INTERNAL" && Number(borrowerUserId) > 0 ? { borrowerUserId: Number(borrowerUserId) } : {}),
        ...(borrowerType === "EXTERNAL" && Number(borrowerCustomerId) > 0 ? { borrowerCustomerId: Number(borrowerCustomerId) } : {}),
        borrowerName: borrowerName.trim(),
        borrowerOrg: borrowerOrg.trim() || undefined,
        picName: picName.trim() || undefined,
        picContact: picContact.trim(),
        picIdentity: picIdentity.trim() || undefined,
        warehouseId: whId,
        usageLocation: usageLocation.trim(),
        purpose: purpose.trim(),
        loanDate,
        dueDate,
        supportingDocIds: supportingDocIds.length > 0 ? supportingDocIds : undefined,
        items: payloadItems,
      };

      const saved = initial
        ? await api<LendingTransactionRecord>("PUT", `/lending/${initial.id}`, payload)
        : await api<LendingTransactionRecord>("POST", "/lending", payload);

      if (andSubmitApproval) {
        await api("POST", `/lending/${saved.id}/submit`, {});
        toast(`Pengajuan peminjaman ${saved.loanNumber} berhasil dikirim untuk persetujuan!`);
      } else {
        toast(`Draf peminjaman ${saved.loanNumber} berhasil disimpan.`);
      }
      onOpenChange(false);
      onSaved();
    } catch (e: unknown) {
      toast((e as Error)?.message ?? "Gagal menyimpan peminjaman barang", "danger");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[92vh]">
        <DialogHeader>
          <DialogTitle>{initial ? `Edit Peminjaman ${initial.loanNumber}` : "Ajukan Peminjaman Barang"}</DialogTitle>
          <Text className="text-xs text-muted-foreground">
            Catat peminjaman barang internal maupun eksternal. Stok akan direservasi setelah disetujui Finance/Procurement.
          </Text>
        </DialogHeader>

        <ScrollView className="flex-1" showsVerticalScrollIndicator>
          <View className="gap-4 pb-4">
            {/* Tipe Peminjam */}
            <View className="flex-row gap-2">
              {(["INTERNAL", "EXTERNAL"] as const).map((t) => {
                const active = borrowerType === t;
                return (
                  <Pressable
                    key={t}
                    onPress={() => {
                      setBorrowerType(t);
                      if (t === "INTERNAL" && user) {
                        setBorrowerUserId(String(user.id));
                        setBorrowerName(user.name || "");
                        setBorrowerCustomerId("");
                      } else if (t === "EXTERNAL") {
                        setBorrowerUserId("");
                        setBorrowerName("");
                      }
                    }}
                    className={cn(
                      "flex-1 flex-row items-center justify-center gap-2 py-2.5 rounded-xl border",
                      active ? "bg-primary/10 border-primary" : "bg-panel border-border",
                    )}
                  >
                    {t === "INTERNAL" ? (
                      <User size={15} color={active ? colors.primary : colors.text} />
                    ) : (
                      <Building2 size={15} color={active ? colors.primary : colors.text} />
                    )}
                    <Text className={cn("text-xs font-semibold", active ? "text-primary" : "text-foreground")}>
                      {t === "INTERNAL" ? "Internal (Karyawan)" : "Eksternal (Klien / Mitra)"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Data Peminjam — Table Select Akuntra */}
            <View className="flex-row flex-wrap gap-3">
              {borrowerType === "INTERNAL" ? (
                <View className="flex-1 min-w-[220px]">
                  <FormField label="Pilih Karyawan">
                    <UserSelect
                      userId={borrowerUserId || null}
                      value={borrowerName}
                      title="Pilih Karyawan Peminjam"
                      placeholder="Cari & pilih karyawan..."
                      onChange={(u: Row | null) => {
                        if (!u) {
                          setBorrowerUserId("");
                          return;
                        }
                        const rawId = String(u.rawId ?? u.id ?? "");
                        const name = String(u.nama ?? u.name ?? "");
                        const phone = String(u.telepon ?? u.phone ?? "");
                        setBorrowerUserId(rawId);
                        if (name) {
                          setBorrowerName(name);
                          setPicName(name);
                        }
                        if (phone) setPicContact(phone);
                      }}
                    />
                  </FormField>
                </View>
              ) : (
                <View className="flex-1 min-w-[220px]">
                  <FormField label="Pilih Klien (Opsional)">
                    <CustomerSelect
                      customerId={borrowerCustomerId || null}
                      value={borrowerName}
                      placeholder="Cari & pilih klien..."
                      onChange={(c: Row | null) => {
                        if (!c) {
                          setBorrowerCustomerId("");
                          return;
                        }
                        const rawId = String(c.rawId ?? c.id ?? "");
                        const name = String(c.nama ?? c.name ?? "");
                        const phone = String(c.telepon ?? c.phone ?? c.picPhone ?? "");
                        setBorrowerCustomerId(rawId);
                        if (name) {
                          setBorrowerName(name);
                          setBorrowerOrg(name);
                        }
                        if (phone) setPicContact(phone);
                      }}
                    />
                  </FormField>
                </View>
              )}

              <View className="flex-1 min-w-[220px]">
                <FormField label="Nama Peminjam *">
                  <Input value={borrowerName} onChangeText={setBorrowerName} placeholder="Nama karyawan / instansi" />
                </FormField>
              </View>
            </View>

            <View className="flex-row flex-wrap gap-3">
              <View className="flex-1 min-w-[180px]">
                <FormField label="Divisi / Perusahaan">
                  <Input value={borrowerOrg} onChangeText={setBorrowerOrg} placeholder="mis. Divisi Teknis / PT Mitra" />
                </FormField>
              </View>
              <View className="flex-1 min-w-[180px]">
                <FormField label="Kontak PIC (No. WA/HP) *">
                  <Input value={picContact} onChangeText={setPicContact} placeholder="08xxxxxxxxxx" />
                </FormField>
              </View>
              {borrowerType === "EXTERNAL" ? (
                <View className="flex-1 min-w-[180px]">
                  <FormField label="No. Identitas PIC (KTP/SIM)">
                    <Input value={picIdentity} onChangeText={setPicIdentity} placeholder="Opsional" />
                  </FormField>
                </View>
              ) : null}
            </View>

            {/* Gudang Asal (Table Select) & Proyek (Opsional) */}
            <View className="flex-row flex-wrap gap-3">
              <View className="flex-1 min-w-[220px]">
                <FormField label="Gudang Asal *">
                  <WarehouseTableSelect
                    warehouses={warehouses}
                    value={warehouseId}
                    onChange={(wh) => setWarehouseId(String(wh.id))}
                  />
                </FormField>
              </View>
              <View className="flex-1 min-w-[220px]">
                <FormField label="Proyek Terkait (Opsional)">
                  <ProjectSelect
                    projectId={projectId}
                    value={projectName}
                    placeholder="Pilih proyek (opsional)..."
                    onChange={(p: Row | null) => {
                      const pName = p ? String(p.nama ?? p.name ?? "") : "";
                      const pid = p ? Number(p.rawId ?? p.id ?? 0) : 0;
                      setProjectName(pName);
                      setProjectId(pid > 0 ? pid : null);
                      if (pName && !usageLocation.trim()) {
                        setUsageLocation(`Proyek ${pName}`);
                      }
                    }}
                  />
                </FormField>
              </View>
            </View>

            <View className="flex-row flex-wrap gap-3">
              <View className="flex-1 min-w-[160px]">
                <FormField label="Tanggal Pinjam (YYYY-MM-DD) *">
                  <Input value={loanDate} onChangeText={setLoanDate} placeholder="2026-12-22" />
                </FormField>
              </View>
              <View className="flex-1 min-w-[160px]">
                <FormField label="Jatuh Tempo Kembali *">
                  <Input value={dueDate} onChangeText={setDueDate} placeholder="2026-12-29" />
                </FormField>
              </View>
            </View>

            <FormField label="Lokasi Penggunaan *">
              <Input value={usageLocation} onChangeText={setUsageLocation} placeholder="mis. Site Proyek Cikarang / Kantor Klien" />
            </FormField>

            <FormField label="Tujuan Peminjaman *">
              <Textarea value={purpose} onChangeText={setPurpose} placeholder="Jelaskan keperluan peminjaman barang..." numberOfLines={2} />
            </FormField>

            {/* Daftar Barang — menggunakan SerialItemPickerModal (sama seperti Surat Jalan) */}
            <View className="border border-border rounded-xl p-3.5 gap-3 bg-card">
              <View className="flex-row flex-wrap items-center justify-between gap-2">
                <View>
                  <Text className="text-sm font-bold text-foreground">Daftar Barang Dipinjam ({lines.length})</Text>
                  <Text className="text-[11px] text-muted-foreground">
                    Barang ber-SN bisa scan/pilih SN; barang non-SN bisa atur jumlah (qty) per gudang.
                  </Text>
                </View>
                <Button
                  size="sm"
                  onPress={() => setPickerOpen(true)}
                  className="flex-row items-center gap-1.5"
                >
                  <Plus size={14} color="#ffffff" />
                  <Text className="text-xs font-semibold text-primary-foreground">Pilih Barang & SN</Text>
                </Button>
              </View>

              {lines.length === 0 ? (
                <Pressable
                  onPress={() => setPickerOpen(true)}
                  className="border border-dashed border-border rounded-xl py-6 px-4 items-center gap-1.5 bg-panel/40"
                >
                  <Package size={20} color={colors.muted} />
                  <Text className="text-xs font-semibold text-foreground">Belum ada barang dipilih</Text>
                  <Text className="text-[11px] text-muted-foreground">
                    Klik untuk memilih barang &amp; Serial Number dari gudang
                  </Text>
                </Pressable>
              ) : (
                <View className="gap-2">
                  {lines.map((line, idx) => (
                    <View key={line.key} className="border border-border rounded-xl p-3 gap-2 bg-panel/40">
                      <View className="flex-row items-start justify-between gap-2">
                        <View className="flex-1 min-w-0">
                          <Text className="text-xs font-bold text-foreground">
                            #{idx + 1} · {line.productName}
                          </Text>
                          <Text className="text-[11px] text-muted-foreground">
                            {line.sku ? `SKU: ${line.sku} · ` : ""}
                            Gudang: {line.warehouseName || warehouses.find((w) => w.id === line.warehouseId)?.name || "-"}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => setLines((prev) => prev.filter((x) => x.key !== line.key))}
                          className="p-1"
                        >
                          <Trash2 size={14} color="#dc2626" />
                        </Pressable>
                      </View>

                      {line.serialNumbers.length > 0 ? (
                        <View className="flex-row flex-wrap gap-1.5">
                          {line.serialNumbers.map((sn) => (
                            <View
                              key={sn}
                              className="px-2 py-0.5 rounded-md bg-primary/10 border border-primary/30"
                            >
                              <Text className="text-[11px] font-mono font-semibold text-primary">SN: {sn}</Text>
                            </View>
                          ))}
                        </View>
                      ) : (
                        <View className="flex-row items-center gap-2">
                          <Text className="text-xs text-muted-foreground">Qty:</Text>
                          <View className="w-24">
                            <Input
                              value={String(line.qty)}
                              onChangeText={(v) => {
                                const num = Math.max(1, Number(v.replace(/\D/g, "")) || 1);
                                setLines((prev) =>
                                  prev.map((x) => (x.key === line.key ? { ...x, qty: num } : x)),
                                );
                              }}
                              keyboardType="numeric"
                            />
                          </View>
                          <Text className="text-xs text-muted-foreground">{line.unit}</Text>
                        </View>
                      )}

                      <Input
                        value={line.notes}
                        onChangeText={(v) =>
                          setLines((prev) => prev.map((x) => (x.key === line.key ? { ...x, notes: v } : x)))
                        }
                        placeholder="Catatan item (opsional)"
                      />
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Dokumen Pendukung */}
            <FormField label="Dokumen Pendukung / Surat Permohonan (Opsional)">
              <FileUploader
                label={
                  supportingDocIds.length > 0
                    ? `${supportingDocIds.length} dokumen terlampir — tambah lagi`
                    : "Unggah foto / PDF pendukung"
                }
                kind="dokumen"
                autoFlush
                onUploaded={(fileId) => {
                  setSupportingDocIds((prev) => [...prev, fileId]);
                  toast("Dokumen pendukung berhasil diunggah.");
                }}
              />
            </FormField>
          </View>
        </ScrollView>

        <DialogFooter className="flex-row flex-wrap justify-end gap-2 pt-3 border-t border-border">
          <Button variant="ghost" size="sm" onPress={() => onOpenChange(false)}>
            <Text className="text-xs">Batal</Text>
          </Button>
          <Button variant="outline" size="sm" disabled={saving} onPress={() => void handleSubmit(false)}>
            <Text className="text-xs font-semibold">Simpan Draf</Text>
          </Button>
          <Button size="sm" disabled={saving} onPress={() => void handleSubmit(true)}>
            <Text className="text-xs font-semibold text-primary-foreground">
              {saving ? "Memproses..." : "Simpan & Ajukan Persetujuan"}
            </Text>
          </Button>
        </DialogFooter>

        {/* Item Picker yang sama persis dengan Surat Jalan (support SN & Non-SN + scan) */}
        <SerialItemPickerModal
          open={pickerOpen}
          mode="serial"
          onClose={() => setPickerOpen(false)}
          currentProjectId={projectId}
          existingItems={existingForPicker}
          onAddItems={handlePickedItems}
        />
      </DialogContent>
    </Dialog>
  );
}
