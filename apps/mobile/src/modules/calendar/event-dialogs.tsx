import * as React from "react";
import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { ExternalLink, MessageSquare, Pencil, Send, Trash2 } from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/text";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FormField, Panel, Timeline } from "@/components/akuntra/basics";
import { StatusBadge } from "@/components/akuntra/status-badge";
import { ConfirmDialog, DatePicker, MultiSelect, SearchableSelect, QuickAddCustomerDialog, QuickAddSupplierDialog, SupplierSelect, TimePicker } from "@/components/akuntra/dialogs";
import {
  CustomerSelect,
  LeadSelect,
  ProjectSelect,
  InvoiceSelect,
  UserSelect,
  UserMultiSelect,
} from "@/components/akuntra/document-select";
import { hasUserPermission } from "@/constants/modules";
import { useApp } from "@/store/app-store";
import { api } from "@/services/api";
import { tanggal } from "@/lib/format";
import { isPackageEnabled } from "@/lib/entitlements";
import { formatAuditAction } from "@/lib/audit-format";
import { colors } from "@/tokens";
import { cn } from "@/lib/utils";
import {
  CATEGORY_META, MANUAL_CATEGORY_KEYS, PRIORITY_LABEL, RECURRENCE_LABEL, REMINDER_OPTIONS, STATUS_LABEL,
  statusLabel, toIsoWib, wibKey, wibTime, ymd, type CalItem,
} from "./types";
import { ScrollView } from "react-native-gesture-handler";

type Person = { id: number; name: string };

function usePeople(): Person[] {
  const { data } = useApp();
  const [fetchedUsers, setFetchedUsers] = React.useState<Person[]>([]);

  React.useEffect(() => {
    let active = true;
    if (!data.users || data.users.length === 0) {
      api<any>("GET", "/users/options")
        .then((res) => {
          if (!active) return;
          const items = Array.isArray(res) ? res : res?.items ?? [];
          setFetchedUsers(
            items
              .map((u: any) => ({ id: Number(u.id), name: String(u.name || u.nama || "") }))
              .filter((u: Person) => u.name && Number.isFinite(u.id))
          );
        })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [data.users]);

  return React.useMemo(() => {
    const list = (data.users ?? [])
      .map((u: any) => ({ id: Number(u.id), name: String(u.name || u.nama || "") }))
      .filter((u: Person) => u.name && Number.isFinite(u.id));
    return list.length > 0 ? list : fetchedUsers;
  }, [data.users, fetchedUsers]);
}

const byLabel = <T extends string>(map: Record<T, string>, label?: string) =>
  (Object.keys(map) as T[]).find((k) => map[k] === label);

// ─────────────────────────────── Form ───────────────────────────────

export function EventFormDialog({
  open, onOpenChange, eventId, defaultDate, occurrenceDate, onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  eventId?: number | null;
  defaultDate?: string;
  occurrenceDate?: string;
  onSaved: () => void;
}) {
  const { toast, user, data } = useApp();
  const people = usePeople();
  const names = people.map((p) => p.name);
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState("MEETING");
  const [startDate, setStartDate] = React.useState("");
  const [startTime, setStartTime] = React.useState("09:00");
  const [endDate, setEndDate] = React.useState("");
  const [endTime, setEndTime] = React.useState("10:00");
  const [allDay, setAllDay] = React.useState(false);
  const [assignee, setAssignee] = React.useState("");
  const [assigneeId, setAssigneeId] = React.useState<number | null>(null);
  const [attendees, setAttendees] = React.useState<string[]>([]);
  const [priority, setPriority] = React.useState("MEDIUM");
  const [status, setStatus] = React.useState("NOT_STARTED");
  const [recurrence, setRecurrence] = React.useState("NONE");
  const [until, setUntil] = React.useState("");
  const [reminder, setReminder] = React.useState<number | null>(null);
  const [customReminderMin, setCustomReminderMin] = React.useState("45");
  const [remindOnCreate, setRemindOnCreate] = React.useState(true);
  const [description, setDescription] = React.useState("");
  const [completionNote, setCompletionNote] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [companyName, setCompanyName] = React.useState("");
  const [contactPerson, setContactPerson] = React.useState("");
  const [notifyWhatsapp, setNotifyWhatsapp] = React.useState(false);
  const [whatsappTargetType, setWhatsappTargetType] = React.useState<"GROUP" | "PERSONAL" | "BOTH">("GROUP");
  const [whatsappGroupJid, setWhatsappGroupJid] = React.useState("");
  const [whatsappPhone, setWhatsappPhone] = React.useState("");
  const [waGroups, setWaGroups] = React.useState<{ id: string; subject: string }[]>([]);
  const [waDefaultGroupCount, setWaDefaultGroupCount] = React.useState(0);
  const [occurrenceMode, setOccurrenceMode] = React.useState<"single" | "series">("series");
  const [customerLabel, setCustomerLabel] = React.useState("");
  const [customerId, setCustomerId] = React.useState<number | null>(null);
  const [projectLabel, setProjectLabel] = React.useState("");
  const [projectId, setProjectId] = React.useState<number | null>(null);
  const [leadLabel, setLeadLabel] = React.useState("");
  const [leadId, setLeadId] = React.useState<number | null>(null);
  const [invoiceLabel, setInvoiceLabel] = React.useState("");
  const [invoiceId, setInvoiceId] = React.useState<number | null>(null);
  const [supplierLabel, setSupplierLabel] = React.useState("");
  const [supplierId, setSupplierId] = React.useState<number | null>(null);
  const [quickCustomerOpen, setQuickCustomerOpen] = React.useState(false);
  const [quickSupplierOpen, setQuickSupplierOpen] = React.useState(false);

  const userRole = String(user?.role || "").toLowerCase().replace(/[\s-]/g, "_");
  const isSuperOrAdmin = ["super_admin", "admin", "bos"].includes(userRole);

  const canAccessCustomer = isSuperOrAdmin || hasUserPermission(user, "customers", "L");
  const canAccessProject =
    isPackageEnabled("projects") && (isSuperOrAdmin || hasUserPermission(user, "projects", "L"));
  const canAccessLead =
    isPackageEnabled("crm") && (isSuperOrAdmin || hasUserPermission(user, "leads", "L"));
  const canAccessInvoice = isSuperOrAdmin || hasUserPermission(user, "invoices", "L");
  const canAccessSupplier = isSuperOrAdmin || hasUserPermission(user, "suppliers", "L");
  const hasAnyDocAccess = canAccessCustomer || canAccessProject || canAccessLead || canAccessInvoice || canAccessSupplier;

  const customerMap = React.useMemo(
    () => canAccessCustomer ? (data.customers ?? []).map((c: any) => ({ id: Number(c.id), label: String(c.company || c.nama || c.name || "") })).filter((x: any) => x.label && Number.isFinite(x.id)) : [],
    [data.customers, canAccessCustomer],
  );
  const projectMap = React.useMemo(
    () => canAccessProject ? (data.projects ?? []).map((p: any) => ({ id: Number(p.id), label: `${p.code || `#${p.id}`} - ${p.name || p.nama || ""}` })).filter((x: any) => x.label && Number.isFinite(x.id)) : [],
    [data.projects, canAccessProject],
  );
  const leadMap = React.useMemo(
    () => canAccessLead ? (data.leads ?? []).map((l: any) => ({ id: Number(l.id), label: `${l.company || l.customer || l.nama || ""} (${l.pic || l.name || "-"})` })).filter((x: any) => x.label && Number.isFinite(x.id)) : [],
    [data.leads, canAccessLead],
  );
  const invoiceMap = React.useMemo(
    () => canAccessInvoice ? (data.invoices ?? []).map((iv: any) => ({ id: Number(iv.id), label: `${iv.number || iv.nomor || iv.no || `#${iv.id}`} - ${iv.customer || ""}` })).filter((x: any) => x.label && Number.isFinite(x.id)) : [],
    [data.invoices, canAccessInvoice],
  );
  const supplierMap = React.useMemo(
    () => canAccessSupplier ? (data.suppliers ?? []).map((s: any) => ({ id: Number(s.id), label: String(s.name || s.nama || "") })).filter((x: any) => x.label && Number.isFinite(x.id)) : [],
    [data.suppliers, canAccessSupplier],
  );

  const [prevFormKey, setPrevFormKey] = React.useState<string | null>(null);
  const currentFormKey = open ? `${eventId ?? "new"}-${defaultDate ?? ""}-${occurrenceDate ?? ""}` : null;
  if (currentFormKey !== prevFormKey) {
    setPrevFormKey(currentFormKey);
    if (open) {
      if (eventId) {
        setLoading(true);
        setOccurrenceMode("series");
      } else {
        setLoading(false);
        setTitle("");
        setCategory("MEETING");
        setStartDate(defaultDate || ymd(new Date()));
        setStartTime("09:00");
        setEndDate("");
        setEndTime("10:00");
        setAllDay(false);
        setAssignee(user?.name ?? "");
        setAssigneeId(user?.id ? Number(user.id) : null);
        setAttendees([]);
        setPriority("MEDIUM");
        setStatus("NOT_STARTED");
        setRecurrence("NONE");
        setUntil("");
        setReminder(null);
        setCustomReminderMin("45");
        setRemindOnCreate(true);
        setDescription("");
        setCompletionNote("");
        setLocation("");
        setCompanyName("");
        setContactPerson("");
        setNotifyWhatsapp(false);
        setWhatsappTargetType("GROUP");
        setWhatsappGroupJid("");
        setWhatsappPhone((user as any)?.phone ?? "");
        setOccurrenceMode("series");
        setCustomerLabel("");
        setCustomerId(null);
        setProjectLabel("");
        setProjectId(null);
        setLeadLabel("");
        setLeadId(null);
        setInvoiceLabel("");
        setInvoiceId(null);
        setSupplierLabel("");
        setSupplierId(null);
      }
    }
  }

  const lookupRef = React.useRef({
    customerMap,
    projectMap,
    leadMap,
    invoiceMap,
    supplierMap,
    toast,
  });
  React.useEffect(() => {
    lookupRef.current = { customerMap, projectMap, leadMap, invoiceMap, supplierMap, toast };
  });

  React.useEffect(() => {
    if (!open || !eventId) return;
    let active = true;
    api<any>("GET", `/calendar/events/${eventId}`)
      .then((e) => {
        if (!active) return;
        const {
          customerMap: cMap,
          projectMap: pMap,
          leadMap: lMap,
          invoiceMap: iMap,
          supplierMap: sMap,
        } = lookupRef.current;
        setTitle(e.title ?? ""); setCategory(e.category ?? "MEETING");
        setStartDate(occurrenceDate || wibKey(e.startDate)); setStartTime(wibTime(e.startDate));
        setEndDate(e.endDate ? wibKey(e.endDate) : ""); setEndTime(e.endDate ? wibTime(e.endDate) : "10:00");
        setAllDay(!!e.isAllDay);
        setAssignee(e.assignee?.name ?? "");
        setAssigneeId(e.assigneeId ? Number(e.assigneeId) : (e.assignee?.id ? Number(e.assignee.id) : null));
        setAttendees((e.attendees ?? []).map((a: any) => a.user?.name).filter(Boolean));
        setPriority(e.priority ?? "MEDIUM"); setStatus(e.status ?? "NOT_STARTED");
        setRecurrence(e.recurrence ?? "NONE"); setUntil(e.recurrenceUntil ? wibKey(e.recurrenceUntil) : "");
        const rm = e.reminderMinutes ?? null;
        const isPreset = REMINDER_OPTIONS.some((r) => r.value === rm && r.value !== -1);
        if (rm !== null && !isPreset) {
          setReminder(-1);
          setCustomReminderMin(String(rm));
        } else {
          setReminder(rm);
        }
        setDescription(e.description ?? "");
        setCompletionNote(e.completionNote ?? "");
        setLocation(e.location ?? "");
        setCompanyName(e.companyName ?? "");
        setContactPerson(e.contactPerson ?? "");
        setNotifyWhatsapp(!!e.notifyWhatsapp);
        setWhatsappTargetType(
          e.whatsappTargetType === "PERSONAL" || e.whatsappTargetType === "BOTH" ? e.whatsappTargetType : "GROUP",
        );
        setWhatsappGroupJid(e.whatsappGroupJid ?? "");
        setWhatsappPhone(e.whatsappPhone ?? "");
        setCustomerLabel(cMap.find((x) => x.id === e.customerId)?.label ?? (e.customer?.company || e.customer?.nama || e.customer?.name || ""));
        setCustomerId(e.customerId ? Number(e.customerId) : null);
        setProjectLabel(pMap.find((x) => x.id === e.projectId)?.label ?? (e.project?.name ? `${e.project.code || ""} - ${e.project.name}` : ""));
        setProjectId(e.projectId ? Number(e.projectId) : null);
        setLeadLabel(lMap.find((x) => x.id === e.leadId)?.label ?? (e.lead?.company || e.lead?.nama || ""));
        setLeadId(e.leadId ? Number(e.leadId) : null);
        setInvoiceLabel(iMap.find((x) => x.id === e.invoiceId)?.label ?? (e.invoice?.number || ""));
        setInvoiceId(e.invoiceId ? Number(e.invoiceId) : null);
        setSupplierLabel(sMap.find((x) => x.id === e.supplierId)?.label ?? (e.supplier?.name || e.supplier?.nama || ""));
        setSupplierId(e.supplierId ? Number(e.supplierId) : null);
      })
      .catch((err) => {
        if (active) lookupRef.current.toast(err?.message ?? "Gagal memuat agenda", "danger");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, eventId, occurrenceDate]);

  React.useEffect(() => {
    if (!open) return;
    let active = true;
    api<{ connected: boolean; groups: { id: string; subject: string }[] }>("GET", "/whatsapp/groups")
      .then((res) => {
        if (active) setWaGroups(res.groups ?? []);
      })
      .catch(() => {});
    api<{ groupJids?: string[] }>("GET", "/whatsapp/schedule-notification/settings")
      .then((res) => {
        if (active) setWaDefaultGroupCount(Array.isArray(res?.groupJids) ? res.groupJids.length : 0);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [open]);

  async function save() {
    if (title.trim().length < 2) return toast("Judul agenda wajib diisi", "danger");
    if (!startDate) return toast("Tanggal mulai wajib diisi", "danger");
    if (endDate && endDate < startDate) return toast("Tanggal selesai tidak boleh sebelum tanggal mulai", "danger");
    const resolvedReminder =
      reminder === -1 ? Math.max(0, Number(customReminderMin) || 0) : reminder;
    const body: any = {
      title: title.trim(),
      description: description.trim() || undefined,
      completionNote: completionNote.trim() || undefined,
      location: location.trim() || null,
      companyName: companyName.trim() || null,
      contactPerson: contactPerson.trim() || null,
      notifyWhatsapp,
      whatsappTargetType: notifyWhatsapp ? whatsappTargetType : "GROUP",
      whatsappGroupJid:
        notifyWhatsapp && (whatsappTargetType === "GROUP" || whatsappTargetType === "BOTH") && whatsappGroupJid.trim()
          ? whatsappGroupJid.trim()
          : null,
      whatsappPhone:
        notifyWhatsapp && (whatsappTargetType === "PERSONAL" || whatsappTargetType === "BOTH") && whatsappPhone.trim()
          ? whatsappPhone.trim()
          : null,
      category, priority, recurrence,
      isAllDay: allDay,
      startDate: toIsoWib(startDate, allDay ? "00:00" : startTime),
      endDate: endDate ? toIsoWib(endDate, allDay ? "23:59" : endTime) : null,
      recurrenceUntil: recurrence !== "NONE" && until ? toIsoWib(until, "23:59") : null,
      reminderMinutes: resolvedReminder,
      remindOnCreate,
      assigneeId: assigneeId ?? (people.find((p) => p.name === assignee)?.id ?? null),
      attendeeIds: attendees.map((n) => people.find((p) => p.name === n)?.id).filter((x): x is number => !!x),
      customerId: customerId ?? (customerMap.find((x) => x.label === customerLabel)?.id ?? null),
      projectId: projectId ?? (projectMap.find((x) => x.label === projectLabel)?.id ?? null),
      leadId: leadId ?? (leadMap.find((x) => x.label === leadLabel)?.id ?? null),
      invoiceId: invoiceId ?? (invoiceMap.find((x) => x.label === invoiceLabel)?.id ?? null),
      supplierId: supplierId ?? (supplierMap.find((x) => x.label === supplierLabel)?.id ?? null),
    };
    if (eventId) {
      body.status = status;
      if (recurrence !== "NONE" && occurrenceDate) {
        body.occurrenceMode = occurrenceMode;
        body.occurrenceDate = occurrenceDate;
      }
    }
    setSaving(true);
    try {
      if (eventId) await api("PATCH", `/calendar/events/${eventId}`, body);
      else await api("POST", "/calendar/events", body);
      toast(eventId ? "Agenda diperbarui" : "Agenda dibuat");
      onOpenChange(false);
      onSaved();
    } catch (e: any) {
      toast(e?.message ?? "Gagal menyimpan agenda", "danger");
    } finally {
      setSaving(false);
    }
  }

  const catOptions = MANUAL_CATEGORY_KEYS.map((k) => CATEGORY_META[k]!.label);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl md:max-w-3xl max-h-[90vh] flex flex-col p-6">
        <DialogHeader className="shrink-0 mb-1">
          <DialogTitle>{eventId ? "Edit Agenda" : "Buat Agenda"}</DialogTitle>
        </DialogHeader>
        {loading ? (
          <Text className="text-muted-foreground py-6 text-center text-sm">Memuat...</Text>
        ) : (
          <ScrollView className="flex-1 -mx-2 px-2" contentContainerClassName="gap-3 py-1 pb-4" showsVerticalScrollIndicator>
            {eventId && recurrence !== "NONE" && occurrenceDate ? (
              <View className="rounded-lg border border-border bg-panel/60 p-2.5 gap-1.5">
                <Text className="text-xs font-semibold text-foreground">Cakupan perubahan agenda berulang</Text>
                <View className="flex-row flex-wrap gap-1.5">
                  {[
                    { k: "single" as const, l: `Hanya tanggal ini (${occurrenceDate})` },
                    { k: "series" as const, l: "Seluruh rangkaian berulang" },
                  ].map((o) => (
                    <Pressable
                      key={o.k}
                      onPress={() => setOccurrenceMode(o.k)}
                      className={cn(
                        "min-h-[32px] justify-center rounded-full border px-3",
                        occurrenceMode === o.k ? "border-primary bg-primary/15" : "border-border bg-card",
                      )}
                    >
                      <Text className={cn("text-xs", occurrenceMode === o.k ? "text-primary font-semibold" : "text-text-secondary")}>
                        {o.l}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
            <FormField label="Judul Agenda" required>
              <Input value={title} onChangeText={setTitle} placeholder="Contoh: Follow-up penawaran PT Contoh" />
            </FormField>
            <FormField label="Kategori">
              <SearchableSelect
                value={CATEGORY_META[category]?.label}
                onChange={(v) => setCategory(MANUAL_CATEGORY_KEYS.find((k) => CATEGORY_META[k]!.label === v) ?? "MEETING")}
                options={catOptions}
                placeholder="Pilih kategori"
              />
            </FormField>
            <View className="flex-row gap-1.5">
              {[{ l: "Jam tertentu (WIB)", v: false }, { l: "Sepanjang hari", v: true }].map((o) => (
                <Pressable
                  key={o.l}
                  onPress={() => setAllDay(o.v)}
                  className={cn("min-h-[36px] justify-center rounded-full border px-3", allDay === o.v ? "border-primary bg-primary/15" : "border-border bg-card")}
                >
                  <Text className={cn("text-sm", allDay === o.v ? "text-primary font-medium" : "text-text-secondary")}>{o.l}</Text>
                </Pressable>
              ))}
            </View>
            <View className="flex-col gap-3 md:flex-row">
              <View className="flex-1"><FormField label="Tanggal mulai" required><DatePicker value={startDate} onChange={setStartDate} /></FormField></View>
              {!allDay ? <View className="flex-1"><FormField label="Jam mulai (WIB)"><TimePicker value={startTime} onChange={setStartTime} placeholder="09:00" /></FormField></View> : null}
            </View>
            <View className="flex-col gap-3 md:flex-row">
              <View className="flex-1"><FormField label="Tanggal selesai / deadline"><DatePicker value={endDate} onChange={setEndDate} clearable /></FormField></View>
              {!allDay ? <View className="flex-1"><FormField label="Jam selesai (WIB)"><TimePicker value={endTime} onChange={setEndTime} placeholder="10:00" /></FormField></View> : null}
            </View>
            <FormField label="Penanggung jawab">
              <UserSelect
                value={assignee}
                userId={assigneeId}
                onChange={(u) => {
                  if (u) {
                    setAssignee(u.name || u.nama || "");
                    setAssigneeId(Number(u.id));
                  } else {
                    setAssignee("");
                    setAssigneeId(null);
                  }
                }}
                placeholder="Pilih penanggung jawab"
              />
            </FormField>
            <FormField label="Peserta / pihak terkait">
              <UserMultiSelect
                values={attendees}
                onChange={setAttendees}
                placeholder="Pilih peserta / pihak terkait"
              />
            </FormField>
            <View className="flex-row gap-3">
              <View className="flex-1">
                <FormField label="Prioritas">
                  <SearchableSelect
                    value={PRIORITY_LABEL[priority]}
                    onChange={(v) => setPriority(byLabel(PRIORITY_LABEL, v) ?? "MEDIUM")}
                    options={Object.values(PRIORITY_LABEL)}
                  />
                </FormField>
              </View>
              {eventId ? (
                <View className="flex-1">
                  <FormField label="Status">
                    <SearchableSelect
                      value={STATUS_LABEL[status]}
                      onChange={(v) => setStatus(byLabel(STATUS_LABEL, v) ?? "NOT_STARTED")}
                      options={Object.values(STATUS_LABEL)}
                    />
                  </FormField>
                </View>
              ) : null}
            </View>
            <View className="flex-row gap-3">
              <View className="flex-1">
                <FormField label="Pengingat sebelum jadwal">
                  <SearchableSelect
                    value={REMINDER_OPTIONS.find((r) => r.value === reminder)?.label}
                    onChange={(v) => setReminder(REMINDER_OPTIONS.find((r) => r.label === v)?.value ?? null)}
                    options={REMINDER_OPTIONS.map((r) => r.label)}
                  />
                </FormField>
              </View>
              {reminder === -1 ? (
                <View className="w-36">
                  <FormField label="Menit sebelum">
                    <Input value={customReminderMin} onChangeText={setCustomReminderMin} keyboardType="numeric" placeholder="45" />
                  </FormField>
                </View>
              ) : null}
            </View>
            {!eventId ? (
              <Pressable
                onPress={() => setRemindOnCreate((v) => !v)}
                className={cn(
                  "self-start min-h-[32px] justify-center rounded-full border px-3",
                  remindOnCreate ? "border-primary bg-primary/15" : "border-border bg-card",
                )}
              >
                <Text className={cn("text-xs", remindOnCreate ? "text-primary font-medium" : "text-text-secondary")}>
                  Notifikasi saat agenda dibuat: {remindOnCreate ? "Aktif" : "Nonaktif"}
                </Text>
              </Pressable>
            ) : null}

            {/* Informasi Klien & Lokasi (untuk Rekap & Kunjungan Offline) */}
            <View className="border-t border-border/60 pt-2 gap-3">
              <Text className="text-xs font-semibold text-muted-foreground">Informasi Klien & Lokasi (Opsional)</Text>
              <View className="flex-col gap-3 md:flex-row">
                <View className="flex-1">
                  <FormField label="Perusahaan / Klien">
                    <Input
                      value={companyName}
                      onChangeText={setCompanyName}
                      placeholder="Contoh: PT ABC (otomatis terisi jika pilih Customer/Lead)"
                    />
                  </FormField>
                </View>
                <View className="flex-1">
                  <FormField label="Contact Person">
                    <Input
                      value={contactPerson}
                      onChangeText={setContactPerson}
                      placeholder="Contoh: Bapak Budi / Ibu Sari"
                    />
                  </FormField>
                </View>
              </View>
              <FormField label="Lokasi / Alamat Kunjungan">
                <Input
                  value={location}
                  onChangeText={setLocation}
                  placeholder="Contoh: Kantor, Bekasi, atau alamat kunjungan offline"
                />
              </FormField>
            </View>

            {/* Pengingat & Notifikasi WhatsApp Grup */}
            <View className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 gap-2">
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-row items-center gap-1.5 flex-1">
                  <MessageSquare size={15} color="#10b981" />
                  <Text className="text-xs font-semibold text-foreground">Pengingat & Notifikasi WhatsApp</Text>
                </View>
                <Pressable
                  onPress={() => setNotifyWhatsapp((v) => !v)}
                  className={cn(
                    "min-h-[30px] justify-center rounded-full border px-3",
                    notifyWhatsapp ? "border-emerald-500 bg-emerald-500/15" : "border-border bg-card",
                  )}
                >
                  <Text className={cn("text-xs font-medium", notifyWhatsapp ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground")}>
                    {notifyWhatsapp ? "Aktif" : "Nonaktif"}
                  </Text>
                </Pressable>
              </View>
              <Text className="text-[11px] text-muted-foreground">
                {notifyWhatsapp
                  ? "Agenda ini akan dikirim ke WhatsApp saat disimpan, dan otomatis diingatkan kembali sesuai waktu 'Pengingat sebelum jadwal'."
                  : "Aktifkan untuk membuat pengingat & notifikasi ke Grup WA atau chat WA Pribadi."}
              </Text>
              {notifyWhatsapp ? (
                <View className="gap-2.5 pt-1">
                  <View className="gap-1">
                    <Text className="text-[11px] font-medium text-foreground">Tujuan Pengingat WhatsApp</Text>
                    <View className="flex-row flex-wrap gap-1.5">
                      {[
                        { key: "GROUP" as const, label: "Grup WA" },
                        { key: "PERSONAL" as const, label: "WA Pribadi" },
                        { key: "BOTH" as const, label: "Grup & Pribadi" },
                      ].map((opt) => (
                        <Pressable
                          key={opt.key}
                          onPress={() => setWhatsappTargetType(opt.key)}
                          className={cn(
                            "min-h-[30px] justify-center rounded-full border px-3",
                            whatsappTargetType === opt.key
                              ? "border-emerald-500 bg-emerald-500/15"
                              : "border-border bg-card",
                          )}
                        >
                          <Text
                            className={cn(
                              "text-xs",
                              whatsappTargetType === opt.key
                                ? "font-semibold text-emerald-700 dark:text-emerald-400"
                                : "text-muted-foreground",
                            )}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>

                  {(whatsappTargetType === "GROUP" || whatsappTargetType === "BOTH") ? (
                    <FormField label="Grup WhatsApp Tujuan">
                      <SearchableSelect
                        value={
                          whatsappGroupJid
                            ? (waGroups.find((g) => g.id === whatsappGroupJid)?.subject ?? whatsappGroupJid)
                            : `Grup Default Pengaturan WA (${waDefaultGroupCount} grup)`
                        }
                        onChange={(label) => {
                          if (label.startsWith("Grup Default")) {
                            setWhatsappGroupJid("");
                          } else {
                            const found = waGroups.find((g) => g.subject === label);
                            setWhatsappGroupJid(found?.id ?? "");
                          }
                        }}
                        options={[
                          `Grup Default Pengaturan WA (${waDefaultGroupCount} grup)`,
                          ...waGroups.map((g) => g.subject),
                        ]}
                        placeholder="Pilih grup WA"
                      />
                    </FormField>
                  ) : null}

                  {(whatsappTargetType === "PERSONAL" || whatsappTargetType === "BOTH") ? (
                    <FormField label="Nomor WhatsApp Pribadi (Opsional)">
                      <Input
                        value={whatsappPhone}
                        onChangeText={setWhatsappPhone}
                        placeholder="Contoh: 081234567890 (pisahkan koma jika lebih dari 1)"
                        keyboardType="phone-pad"
                      />
                      <Text className="text-[10px] text-muted-foreground mt-1">
                        Kosongkan untuk otomatis mengirim ke nomor WA Penanggung Jawab, Pembuat, & Peserta yang terdaftar di profil user.
                      </Text>
                    </FormField>
                  ) : null}
                </View>
              ) : null}
            </View>
            <View className="flex-row gap-3">
              <View className="flex-1">
                <FormField label="Pengulangan">
                  <SearchableSelect
                    value={RECURRENCE_LABEL[recurrence]}
                    onChange={(v) => setRecurrence(byLabel(RECURRENCE_LABEL, v) ?? "NONE")}
                    options={Object.values(RECURRENCE_LABEL)}
                  />
                </FormField>
              </View>
              {recurrence !== "NONE" ? (
                <View className="flex-1"><FormField label="Berulang sampai"><DatePicker value={until} onChange={setUntil} clearable /></FormField></View>
              ) : null}
            </View>
            {hasAnyDocAccess ? (
              <View className="border-t border-border/60 pt-2 gap-3">
                <Text className="text-xs font-semibold text-muted-foreground">Relasi Dokumen ERP (Opsional)</Text>
                
                {canAccessCustomer || canAccessProject ? (
                  canAccessCustomer && canAccessProject ? (
                    <View className="flex-row gap-3">
                      <View className="flex-1">
                        <FormField label="Customer">
                          <CustomerSelect
                            value={customerLabel}
                            customerId={customerId}
                            onChange={(c) => {
                              if (c) {
                                setCustomerLabel(c.company || c.nama || c.name || "");
                                setCustomerId(Number(c.id));
                              } else {
                                setCustomerLabel("");
                                setCustomerId(null);
                              }
                            }}
                            onAddNew={() => setQuickCustomerOpen(true)}
                            placeholder="Pilih customer"
                            allowClear
                          />
                        </FormField>
                      </View>
                      <View className="flex-1">
                        <FormField label="Project">
                          <ProjectSelect
                            value={projectLabel}
                            projectId={projectId}
                            onChange={(p) => {
                              if (p) {
                                setProjectLabel(`${p.code || `#${p.id}`} - ${p.nama || p.name || ""}`);
                                setProjectId(Number(p.id));
                              } else {
                                setProjectLabel("");
                                setProjectId(null);
                              }
                            }}
                            placeholder="Pilih project"
                          />
                        </FormField>
                      </View>
                    </View>
                  ) : canAccessCustomer ? (
                    <FormField label="Customer">
                      <CustomerSelect
                        value={customerLabel}
                        customerId={customerId}
                        onChange={(c) => {
                          if (c) {
                            setCustomerLabel(c.company || c.nama || c.name || "");
                            setCustomerId(Number(c.id));
                          } else {
                            setCustomerLabel("");
                            setCustomerId(null);
                          }
                        }}
                        onAddNew={() => setQuickCustomerOpen(true)}
                        placeholder="Pilih customer"
                        allowClear
                      />
                    </FormField>
                  ) : (
                    <FormField label="Project">
                      <ProjectSelect
                        value={projectLabel}
                        projectId={projectId}
                        onChange={(p) => {
                          if (p) {
                            setProjectLabel(`${p.code || `#${p.id}`} - ${p.nama || p.name || ""}`);
                            setProjectId(Number(p.id));
                          } else {
                            setProjectLabel("");
                            setProjectId(null);
                          }
                        }}
                        placeholder="Pilih project"
                      />
                    </FormField>
                  )
                ) : null}

                {canAccessLead || canAccessInvoice ? (
                  canAccessLead && canAccessInvoice ? (
                    <View className="flex-row gap-3">
                      <View className="flex-1">
                        <FormField label="Lead / Prospek">
                          <LeadSelect
                            value={leadLabel}
                            leadId={leadId}
                            onChange={(l) => {
                              if (l) {
                                setLeadLabel(`${l.perusahaan || l.customer || l.nama || ""} (${l.pic || l.nama || "-"})`);
                                setLeadId(Number(l.id));
                              } else {
                                setLeadLabel("");
                                setLeadId(null);
                              }
                            }}
                            placeholder="Pilih lead"
                            allowClear
                          />
                        </FormField>
                      </View>
                      <View className="flex-1">
                        <FormField label="Invoice">
                          <InvoiceSelect
                            value={invoiceLabel}
                            invoiceId={invoiceId}
                            onChange={(iv) => {
                              if (iv) {
                                setInvoiceLabel(`${iv.nomor || iv.number || `#${iv.id}`} - ${iv.customer || ""}`);
                                setInvoiceId(Number(iv.id));
                              } else {
                                setInvoiceLabel("");
                                setInvoiceId(null);
                              }
                            }}
                            placeholder="Pilih invoice"
                            allowClear
                          />
                        </FormField>
                      </View>
                    </View>
                  ) : canAccessLead ? (
                    <FormField label="Lead / Prospek">
                      <LeadSelect
                        value={leadLabel}
                        leadId={leadId}
                        onChange={(l) => {
                          if (l) {
                            setLeadLabel(`${l.perusahaan || l.customer || l.nama || ""} (${l.pic || l.nama || "-"})`);
                            setLeadId(Number(l.id));
                          } else {
                            setLeadLabel("");
                            setLeadId(null);
                          }
                        }}
                        placeholder="Pilih lead"
                        allowClear
                      />
                    </FormField>
                  ) : (
                    <FormField label="Invoice">
                      <InvoiceSelect
                        value={invoiceLabel}
                        invoiceId={invoiceId}
                        onChange={(iv) => {
                          if (iv) {
                            setInvoiceLabel(`${iv.nomor || iv.number || `#${iv.id}`} - ${iv.customer || ""}`);
                            setInvoiceId(Number(iv.id));
                          } else {
                            setInvoiceLabel("");
                            setInvoiceId(null);
                          }
                        }}
                        placeholder="Pilih invoice"
                        allowClear
                      />
                    </FormField>
                  )
                ) : null}

                {canAccessSupplier ? (
                  <FormField label="Vendor / Supplier">
                    <SupplierSelect
                      value={supplierLabel}
                      supplierId={supplierId}
                      onChange={(name, supp) => {
                        setSupplierLabel(name || "");
                        setSupplierId(supp?.id ? Number(supp.id) : null);
                      }}
                      placeholder="Pilih vendor / supplier"
                      onAddNew={() => setQuickSupplierOpen(true)}
                      allowClear
                    />
                  </FormField>
                ) : null}
              </View>
            ) : null}
            <FormField label="Deskripsi / catatan">
              <Textarea value={description} onChangeText={setDescription} numberOfLines={3} />
            </FormField>
            {eventId || status === "COMPLETED" ? (
              <FormField label="Catatan penyelesaian (opsional)">
                <Textarea value={completionNote} onChangeText={setCompletionNote} numberOfLines={2} placeholder="Ringkasan hasil atau tindak lanjut..." />
              </FormField>
            ) : null}
          </ScrollView>
        )}
        <DialogFooter className="shrink-0 mt-2 pt-2">
          <Button variant="outline" onPress={() => onOpenChange(false)}><Text>Batal</Text></Button>
          <Button onPress={save} disabled={saving || loading}><Text>{saving ? "Menyimpan..." : "Simpan"}</Text></Button>
        </DialogFooter>
        <QuickAddCustomerDialog
          open={quickCustomerOpen}
          onOpenChange={setQuickCustomerOpen}
          onSuccess={(newCust) => {
            setCustomerLabel(String(newCust.company || newCust.name || newCust.nama));
            if (newCust.id) setCustomerId(Number(newCust.id));
          }}
        />
        <QuickAddSupplierDialog
          open={quickSupplierOpen}
          onOpenChange={setQuickSupplierOpen}
          onSuccess={(newSupp) => {
            setSupplierLabel(String(newSupp.name || newSupp.nama));
            if (newSupp.id) setSupplierId(Number(newSupp.id));
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

// ─────────────────────────────── Detail ───────────────────────────────

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View className="flex-row gap-3">
      <Text className="text-muted-foreground w-28 text-xs">{label}</Text>
      <View className="flex-1">{typeof children === "string" ? <Text className="text-sm">{children}</Text> : children}</View>
    </View>
  );
}

export function EventDetailDialog({
  item, onClose, onChanged, onEdit,
}: {
  item: CalItem | null; onClose: () => void; onChanged: () => void; onEdit: (id: number, occurrenceDate?: string) => void;
}) {
  const router = useRouter();
  const { toast } = useApp();
  const [detail, setDetail] = React.useState<any>(null);
  const [history, setHistory] = React.useState<{ id: string; who: string; what: string; when: string }[]>([]);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [occurrenceMode, setOccurrenceMode] = React.useState<"single" | "series">("single");
  const [noteInput, setNoteInput] = React.useState("");
  const [showCompleteInput, setShowCompleteInput] = React.useState(false);
  const [sendingWa, setSendingWa] = React.useState(false);
  const isManual = item?.sourceModule === "calendar";
  const isRecurring = !!(item?.recurrence && item.recurrence !== "NONE");

  const [prevItemKey, setPrevItemKey] = React.useState<string | null>(null);
  const currentItemKey = item?.key ?? null;
  if (currentItemKey !== prevItemKey) {
    setPrevItemKey(currentItemKey);
    setDetail(null);
    setHistory([]);
    setOccurrenceMode("single");
    setNoteInput("");
    setShowCompleteInput(false);
  }

  const sourceId = item?.sourceId;

  React.useEffect(() => {
    if (!sourceId || !isManual) return;
    let active = true;
    // Riwayat HANYA untuk agenda ini (entityType + entityId).
    api<any>("GET", `/calendar/events/${sourceId}`)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch(() => undefined);

    api<any[]>("GET", `/audit-logs/entity/calendarEvent/${sourceId}`)
      .then((rows) => {
        if (!active) return;
        setHistory(
          (rows ?? [])
            .filter((r) => String(r.entityId) === String(sourceId) && r.entityType === "calendarEvent")
            .map((r) => ({ id: `al-${r.id}`, who: r.actorName || "Sistem", what: formatAuditAction(r.action, r.detail), when: r.createdAt })),
        );
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [sourceId, isManual]);

  if (!item) return null;
  const meta = CATEGORY_META[item.category] ?? CATEGORY_META.OTHER!;
  const occDate = wibKey(item.start);

  async function setStatus(status: string, completionNote?: string) {
    try {
      await api("POST", `/calendar/events/${item!.sourceId}/status`, {
        status,
        completionNote: completionNote?.trim() || undefined,
        ...(isRecurring ? { occurrenceMode, occurrenceDate: occDate } : {}),
      });
      toast("Status agenda diperbarui");
      onChanged();
      onClose();
    } catch (e: any) {
      toast(e?.message ?? "Gagal mengubah status", "danger");
    }
  }

  async function remove() {
    try {
      const qs = isRecurring ? `?occurrenceMode=${occurrenceMode}&occurrenceDate=${encodeURIComponent(occDate)}` : "";
      await api("DELETE", `/calendar/events/${item!.sourceId}${qs}`);
      toast(isRecurring && occurrenceMode === "single" ? "Kejadian pada tanggal ini dihapus" : "Agenda dihapus");
      onChanged();
      onClose();
    } catch (e: any) {
      toast(e?.message ?? "Gagal menghapus agenda", "danger");
    }
  }

  async function sendToWaGroup() {
    if (!item || !isManual) return;
    setSendingWa(true);
    try {
      const res = await api<{ sent: number }>("POST", `/whatsapp/schedule-notification/event/${item.sourceId}`);
      if (res.sent > 0) {
        toast(`Agenda terkirim ke ${res.sent} grup WhatsApp`);
      } else {
        toast("Gagal mengirim agenda ke grup WhatsApp", "danger");
      }
    } catch (e: any) {
      toast(e?.message ?? "Gagal mengirim ke grup WhatsApp", "danger");
    } finally {
      setSendingWa(false);
    }
  }

  const when = item.isAllDay
    ? `${tanggal(item.start)}${item.end && wibKey(item.end) !== wibKey(item.start) ? ` - ${tanggal(item.end)}` : ""} (Sepanjang hari)`
    : `${tanggal(item.start)}, ${wibTime(item.start)}${item.end ? ` - ${wibTime(item.end)}` : ""} WIB`;

  return (
    <>
      <Dialog open={!!item} onOpenChange={(v) => !v && onClose()}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{item.title}</DialogTitle>
          </DialogHeader>
          <View className="gap-3 py-1">
            <View className="flex-row flex-wrap items-center gap-2">
              <View className="rounded-full px-2.5 py-0.5" style={{ backgroundColor: `${meta.color}1F` }}>
                <Text className="text-[11px] font-semibold" style={{ color: meta.color }}>{meta.label}</Text>
              </View>
              <StatusBadge status={statusLabel(item)} />
              {item.hasConflict ? (
                <View className="rounded-full bg-amber-500/15 px-2.5 py-0.5">
                  <Text className="text-[11px] font-semibold text-amber-700">
                    Bentrok jadwal{item.conflictWith ? `: ${item.conflictWith}` : ""}
                  </Text>
                </View>
              ) : null}
            </View>
            {(item.eventNumber || detail?.eventNumber) ? (
              <Row label="ID Agenda">{item.eventNumber || detail?.eventNumber}</Row>
            ) : null}
            <Row label="Jadwal">{when}</Row>
            <Row label="Penanggung jawab">{item.picName ?? "-"}</Row>
            <Row label="Prioritas">{PRIORITY_LABEL[item.priority] ?? item.priority}</Row>
            {isRecurring ? <Row label="Pengulangan">{RECURRENCE_LABEL[item.recurrence!] ?? item.recurrence}</Row> : null}
            {isManual && detail?.attendees?.length ? (
              <Row label="Peserta">{detail.attendees.map((a: any) => a.user?.name).filter(Boolean).join(", ")}</Row>
            ) : null}
            {(item.companyName || detail?.companyName || detail?.customer?.company || detail?.customer?.name || detail?.lead?.company) ? (
              <Row label="Perusahaan">
                {item.companyName || detail?.companyName || detail?.customer?.company || detail?.customer?.name || detail?.lead?.company}
              </Row>
            ) : null}
            {(item.contactPerson || detail?.contactPerson || detail?.customer?.pic || detail?.lead?.pic) ? (
              <Row label="Contact Person">
                {item.contactPerson || detail?.contactPerson || detail?.customer?.pic || detail?.lead?.pic}
              </Row>
            ) : null}
            {(item.location || detail?.location) ? (
              <Row label="Lokasi">{item.location || detail?.location}</Row>
            ) : null}
            {isManual && (item.notifyWhatsapp || detail?.notifyWhatsapp) ? (
              <Row label="Pengingat WA">
                <View className="self-start rounded-full bg-emerald-500/15 px-2.5 py-0.5">
                  <Text className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    {(() => {
                      const t = String(detail?.whatsappTargetType || item.whatsappTargetType || "GROUP").toUpperCase();
                      if (t === "PERSONAL") {
                        const phone = detail?.whatsappPhone || item.whatsappPhone;
                        return phone ? `Aktif (WA Pribadi: ${phone})` : "Aktif (WA Pribadi PIC/Peserta)";
                      }
                      if (t === "BOTH") return "Aktif (Grup WA & Pribadi)";
                      return "Aktif (Grup WA)";
                    })()}
                  </Text>
                </View>
              </Row>
            ) : null}
            {item.subtitle ? <Row label="Keterangan">{item.subtitle}</Row> : null}
            {(item.completionNote || detail?.completionNote) ? (
              <Row label="Catatan selesai">{item.completionNote || detail?.completionNote}</Row>
            ) : null}

            {item.routePath ? (
              <Button variant="outline" className="self-start" onPress={() => { onClose(); router.push(item.routePath as any); }}>
                <ExternalLink size={14} color={colors.text} />
                <Text>Buka dokumen terkait</Text>
              </Button>
            ) : null}
            {!isManual ? (
              <Text className="text-muted-foreground text-xs">
                Jadwal ini bersumber dari modul terkait. Perubahan tanggal & status dilakukan di dokumen sumber.
              </Text>
            ) : null}

            {isManual && item.editable && isRecurring ? (
              <View className="rounded-lg border border-border bg-panel/60 p-2.5 gap-1.5">
                <Text className="text-xs font-semibold text-foreground">Terapkan aksi pada agenda berulang:</Text>
                <View className="flex-row flex-wrap gap-1.5">
                  {[
                    { k: "single" as const, l: `Hanya kejadian tanggal ini (${occDate})` },
                    { k: "series" as const, l: "Seluruh rangkaian berulang" },
                  ].map((o) => (
                    <Pressable
                      key={o.k}
                      onPress={() => setOccurrenceMode(o.k)}
                      className={cn(
                        "min-h-[30px] justify-center rounded-full border px-3",
                        occurrenceMode === o.k ? "border-primary bg-primary/15" : "border-border bg-card",
                      )}
                    >
                      <Text className={cn("text-xs", occurrenceMode === o.k ? "text-primary font-semibold" : "text-text-secondary")}>
                        {o.l}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {isManual && item.editable && showCompleteInput ? (
              <View className="rounded-lg border border-border bg-card p-3 gap-2">
                <Text className="text-xs font-semibold text-foreground">Catatan Penyelesaian (Opsional)</Text>
                <Textarea
                  value={noteInput}
                  onChangeText={setNoteInput}
                  numberOfLines={2}
                  placeholder="Tulis hasil kegiatan atau catatan penyelesaian..."
                />
                <View className="flex-row gap-2">
                  <Button size="sm" onPress={() => setStatus("COMPLETED", noteInput)}>
                    <Text className="text-xs">Simpan & Selesaikan</Text>
                  </Button>
                  <Button size="sm" variant="outline" onPress={() => setShowCompleteInput(false)}>
                    <Text className="text-xs">Batal</Text>
                  </Button>
                </View>
              </View>
            ) : null}

            {isManual && item.editable ? (
              <View className="flex-row flex-wrap gap-2">
                {item.status !== "COMPLETED" ? (
                  <Button size="sm" onPress={() => setShowCompleteInput(true)}><Text className="text-xs">Tandai selesai</Text></Button>
                ) : (
                  <Button size="sm" variant="outline" onPress={() => setStatus("IN_PROGRESS")}><Text className="text-xs">Buka lagi</Text></Button>
                )}
                {item.status !== "CANCELLED" ? (
                  <Button size="sm" variant="outline" onPress={() => setStatus("CANCELLED")}><Text className="text-xs">Batalkan</Text></Button>
                ) : null}
                <Button size="sm" variant="outline" onPress={() => { onClose(); onEdit(item.sourceId, occDate); }}>
                  <Pencil size={13} color={colors.text} /><Text className="text-xs">Edit</Text>
                </Button>
                <Button size="sm" variant="outline" disabled={sendingWa} onPress={sendToWaGroup}>
                  <Send size={13} color="#10b981" />
                  <Text className="text-xs text-emerald-600">{sendingWa ? "Mengirim..." : "Kirim ke WA"}</Text>
                </Button>
                <Button size="sm" variant="outline" onPress={() => setConfirmDelete(true)}>
                  <Trash2 size={13} color={colors.danger} /><Text className="text-xs text-danger">Hapus</Text>
                </Button>
              </View>
            ) : null}

            {isManual ? (
              <Panel title="Riwayat">
                {history.length ? <Timeline items={history} /> : <Text className="text-muted-foreground text-xs">Belum ada riwayat.</Text>}
              </Panel>
            ) : null}
          </View>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Hapus agenda?"
        description={
          isRecurring && occurrenceMode === "single"
            ? `Hanya kejadian pada tanggal ${occDate} yang akan dihapus dari rangkaian.`
            : "Agenda akan dihapus permanen beserta seluruh rangkaiannya."
        }
        confirmLabel="Ya, hapus"
        destructive
        onConfirm={remove}
      />
    </>
  );
}

