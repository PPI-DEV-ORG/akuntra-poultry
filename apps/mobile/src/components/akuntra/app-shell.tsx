import * as React from "react";
import { Image, Platform, Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePathname, useRouter } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import {
  Bell, Boxes, Camera, CheckSquare, CheckCheck, ChevronDown, ChevronRight, Ellipsis, FileSignature, KeyRound, ListChecks, LogOut, Menu, Moon, PanelLeftClose,
  Sun, Target, Truck, WifiOff,
  Search, MessageSquare,
} from "lucide-react-native";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WhatsappDialog } from "@/components/akuntra/whatsapp-dialog";
import { AiFloatingDrawer } from "@/modules/ai-assistant/ai-floating-drawer";
import { Input } from "@/components/ui/input";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/akuntra/basics";
import { useApp } from "@/store/app-store";
import { api, apiBase, uploadFile, authFileUrl } from "@/services/api";
import { subscribeNotificationTap } from "@/services/notify";
import { getNavForUser, ROLE_LABEL, type NavItem } from "@/constants/modules";
import { useBreakpoint } from "@/hooks/use-breakpoint";
import { useKeyboardContainerOffset } from "@/hooks/use-keyboard-height";
import { colors } from "@/tokens";
import { kelompokHari, waktuRelatif } from "@/lib/format";
import { cn } from "@/lib/utils";

const NOTIF_ICON = { approval: CheckSquare, stok: Boxes, pengiriman: Truck, lead: Target, tugas: ListChecks, surat: FileSignature };

/** Menu dikelompokkan sesuai alur kerja, supaya tidak berupa daftar panjang. */
const NAV_GROUPS: { title: string; keys: string[] }[] = [
  { title: "", keys: ["dashboard", "ai-assistant", "calendar", "approvals", "reports"] },
  {
    title: "Peternakan (Layer)",
    keys: [
      "poultry-batches",
      "poultry-daily-logs",
      "poultry-sorting",
      "poultry-sales",
      "poultry-analytics",
    ],
  },
  { title: "Penjualan", keys: ["leads", "customers", "quotations", "poc-reports", "visit-reports", "po-client"] },
  { title: "Proyek", keys: ["surveys", "projects", "maintenance-reports", "tasks"] },
  { title: "Pembelian", keys: ["purchase-requests", "supplier-pos", "purchase-orders", "shipments"] },
  { title: "Gudang", keys: ["receiving", "stock", "lending", "delivery-notes", "opname", "damage-reports"] },
  { title: "Manajemen", keys: ["contracts", "subscriptions", "fixed-assets", "maintenance", "file-management", "general-files"] },
  { title: "Keuangan", keys: ["invoices", "accounting"] },
  // Milik tiap karyawan: saldo petty cash, pengeluaran & absensi sendiri
  { title: "Pribadi", keys: ["cash-advances", "expenses", "hr"] },
  { title: "Pengaturan", keys: ["master-data", "users", "archive", "audit-log"] },
];

function groupNav(items: NavItem[]): { title: string; items: NavItem[] }[] {
  const used = new Set<NavItem>();
  const groups = NAV_GROUPS.map((g) => {
    const list = g.keys.flatMap((k) => items.filter((i) => i.key === k && !used.has(i)));
    list.forEach((i) => used.add(i));
    return { title: g.title, items: list };
  });
  const rest = items.filter((i) => !used.has(i));
  if (rest.length) groups.push({ title: "Lainnya", items: rest });
  return groups.filter((g) => g.items.length > 0);
}

function useNav() {
  const { user, roles } = useApp();
  const pathname = usePathname();
  const items = React.useMemo(() => getNavForUser(user), [user, roles]);
  const activeHref = React.useMemo(() => {
    const matched = items.filter(
      (i) => pathname === i.href || pathname.startsWith(i.href + "/"),
    );
    if (matched.length === 0) return null;
    return matched.reduce((best, cur) => (cur.href.length > best.href.length ? cur : best)).href;
  }, [items, pathname]);
  const active = (i: NavItem) => i.href === activeHref;
  return { items, active, pathname };
}

let akuntraLogoSource: any;
try {
  const rawLogo = require("../../../assets/AKUNTRA.png");
  akuntraLogoSource =
    typeof rawLogo === "string"
      ? { uri: rawLogo }
      : rawLogo?.default
      ? typeof rawLogo.default === "string"
        ? { uri: rawLogo.default }
        : rawLogo.default
      : rawLogo;
} catch {
  akuntraLogoSource = null;
}

function Brand({ compact }: { compact?: boolean }) {
  const [loadError, setLoadError] = React.useState(false);

  return (
    <View className="flex-row items-center gap-3">
      {akuntraLogoSource && !loadError ? (
        <Image
          source={akuntraLogoSource}
          style={{ width: 36, height: 36, resizeMode: "contain" }}
          resizeMode="contain"
          onError={() => setLoadError(true)}
        />
      ) : (
        <View className="bg-panel border-border/80 size-9 items-center justify-center rounded-xl border shadow-sm">
          <Text className="text-primary text-base font-black">A</Text>
        </View>
      )}
      {compact ? null : (
        <View className="flex-1">
          <Text className="text-base font-bold tracking-tight text-foreground">Akuntra</Text>
          <Text className="text-muted-foreground text-[11px] leading-tight" numberOfLines={1}>
           Integrated ERP
          </Text>
        </View>
      )}
    </View>
  );
}

function Sidebar({ compact, onToggle }: { compact: boolean; onToggle?: () => void }) {
  const router = useRouter();
  const { user, logout, data } = useApp();
  const { items, active } = useNav();
  const groups = React.useMemo(() => groupNav(items), [items]);
  const activeGroup = groups.find((g) => g.title && g.items.some(active))?.title ?? null;
  const [openGroups, setOpenGroups] = React.useState<Record<string, boolean>>(() =>
    activeGroup ? { [activeGroup]: true } : {},
  );
  // Pindah halaman ke kelompok lain -> pastikan kelompok itu terbuka tanpa menutup yang lain
  const [lastActiveGroup, setLastActiveGroup] = React.useState(activeGroup);
  if (activeGroup !== lastActiveGroup) {
    setLastActiveGroup(activeGroup);
    if (activeGroup && !openGroups[activeGroup]) {
      setOpenGroups((prev) => ({ ...prev, [activeGroup]: true }));
    }
  }
  const recentProjects = React.useMemo(() => {
    return (data.projects ?? [])
      .filter((p): p is any => Boolean(p && typeof p === "object" && (p.id || p.nama || p.name)))
      .slice(0, 3);
  }, [data.projects]);
  const dotColors = [colors.primary, colors.info, colors.warning];

  return (
    <View className="bg-card border-border/70 border-r" style={{ width: compact ? 76 : 256 }}>
      <SafeAreaView edges={["top", "bottom"]} style={{ flex: 1 }}>
        <View className="h-16 flex-row items-center justify-between px-4 border-b border-border/40">
          <Brand compact={compact} />
          {onToggle && !compact ? (
            <Pressable onPress={onToggle} hitSlop={10} className="size-8 items-center justify-center rounded-lg hover:bg-panel">
              <PanelLeftClose size={18} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView className="flex-1 px-3" contentContainerClassName="gap-1 py-3" showsVerticalScrollIndicator={false}>
          {groups.map((g, gi) => {
            const isOpen = compact || !g.title || Boolean(openGroups[g.title]);
            const hasActive = g.items.some(active);
            return (
              <View key={g.title || "utama"} className={cn(gi > 0 && (compact ? "mt-1 pt-1 border-t border-border/40" : "mt-1"))}>
                {g.title && !compact ? (
                  <Pressable
                    onPress={() =>
                      setOpenGroups((cur) => ({ ...cur, [g.title]: !cur[g.title] }))
                    }
                    className="flex-row items-center justify-between rounded-lg px-3 py-2 hover:bg-panel/50"
                  >
                    <Text
                      className={cn(
                        "text-[11px] font-bold tracking-wider uppercase",
                        hasActive ? "text-primary" : "text-muted-foreground/80",
                      )}
                    >
                      {g.title}
                    </Text>
                    {isOpen ? <ChevronDown size={14} color={colors.muted} /> : <ChevronRight size={14} color={colors.muted} />}
                  </Pressable>
                ) : null}
                {isOpen
                  ? g.items.map((i) => {
                      const on = active(i);
                      const Icon = i.icon;
                      return (
                        <Pressable
                          key={i.label}
                          onPress={() => router.push(i.href as any)}
                          className={cn(
                            "min-h-[40px] flex-row items-center gap-3 rounded-xl px-3 web:transition-colors",
                            on ? "bg-primary/15 text-primary font-semibold shadow-sm" : "hover:bg-panel/70 active:bg-panel",
                            compact && "justify-center px-0 min-h-[44px]"
                          )}
                        >
                          <Icon size={18} color={on ? colors.primary : colors.textSecondary} />
                          {compact ? null : (
                            <Text className={cn("text-sm", on ? "text-primary font-semibold" : "text-text-secondary")}>
                              {i.short && i.label.length > 22 ? i.short : i.label}
                            </Text>
                          )}
                        </Pressable>
                      );
                    })
                  : null}
              </View>
            );
          })}

          {!compact && recentProjects.length > 0 ? (
            <View className="mt-4 pt-3 border-t border-border/40 gap-1">
              <Text className="text-[10px] font-bold tracking-wider text-muted-foreground/70 uppercase px-3 py-1.5">
                Recent Projects
              </Text>
              {recentProjects.map((p, idx) => {
                if (!p) return null;
                const rawId = typeof p.id === "object" && p.id !== null ? (p.id as any).id : p.id;
                const pId = rawId != null ? String(rawId) : `proj-${idx}`;
                const rawName = p.nama || p.name;
                const pName = typeof rawName === "string" ? rawName : (typeof rawName === "object" && rawName?.name ? String(rawName.name) : `Project #${pId}`);
                return (
                  <Pressable
                    key={`sidebar-proj-${pId}-${idx}`}
                    onPress={() => router.push(`/projects/${pId}` as any)}
                    className="flex-row items-center gap-2.5 px-3 py-2 rounded-lg hover:bg-panel/50 active:bg-panel"
                  >
                    <View className="size-2 rounded-full" style={{ backgroundColor: dotColors[idx] ?? colors.primary }} />
                    <Text className="text-text-secondary text-xs font-medium flex-1" numberOfLines={1}>
                      {String(pName)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </ScrollView>

        <View className="border-border/60 border-t p-3 bg-panel/20">
          {compact ? (
            <Pressable onPress={logout} className="min-h-[44px] items-center justify-center rounded-xl hover:bg-panel">
              <LogOut size={18} color={colors.muted} />
            </Pressable>
          ) : (
            <View className="flex-row items-center gap-3">
              <View className="bg-panel border border-border/80 size-9 items-center justify-center rounded-xl overflow-hidden">
                {user!.avatarUrl ? (
                  <Image source={{ uri: user!.avatarUrl }} style={{ width: 36, height: 36 }} resizeMode="cover" />
                ) : (
                  <Text className="text-sm font-bold text-foreground">{user!.name[0]}</Text>
                )}
              </View>
              <View className="flex-1">
                <Text className="text-sm font-semibold text-foreground" numberOfLines={1}>{user!.name}</Text>
                <Text className="text-muted-foreground text-[11px]" numberOfLines={1}>{ROLE_LABEL[user!.role] || user!.roleLabel || user!.role}</Text>
              </View>
              <Pressable onPress={logout} hitSlop={10} className="p-1.5 rounded-lg hover:bg-panel">
                <LogOut size={16} color={colors.muted} />
              </Pressable>
            </View>
          )}
        </View>
      </SafeAreaView>
    </View>
  );
}

function BottomTabs({ onMore }: { onMore: () => void }) {
  const router = useRouter();
  const { items, active } = useNav();
  const visible = items.length <= 5 ? items : items.slice(0, 4);
  const restActive = items.length > 5 && items.slice(4).some(active);
  return (
    <View className="bg-card border-border border-t">
      <SafeAreaView edges={["bottom"]}>
        <View className="h-16 flex-row">
          {visible.map((i) => {
            const on = active(i);
            const Icon = i.icon;
            return (
              <Pressable key={i.label} onPress={() => router.push(i.href as any)} className="flex-1 items-center justify-center gap-1">
                <Icon size={22} color={on ? colors.primary : colors.muted} />
                <Text className={cn("text-[11px]", on ? "text-primary font-semibold" : "text-muted-foreground")} numberOfLines={1}>{i.short ?? i.label}</Text>
              </Pressable>
            );
          })}
          {items.length > 5 ? (
            <Pressable onPress={onMore} className="flex-1 items-center justify-center gap-1">
              <Ellipsis size={22} color={restActive ? colors.primary : colors.muted} />
              <Text className={cn("text-[11px]", restActive ? "text-primary font-semibold" : "text-muted-foreground")}>Lainnya</Text>
            </Pressable>
          ) : null}
        </View>
      </SafeAreaView>
    </View>
  );
}

function SearchPanel({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const { data, user } = useApp();
  const [q, setQ] = React.useState("");
  const res = React.useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    const role = (user?.role || "").toLowerCase();
    const isSales = role === "sales";
    const isFinance = role === "finance";
    const out: { id: string; type: string; title: string; href: string }[] = [];
    (data.leads ?? []).forEach((r) => r?.nama && r.nama.toLowerCase().includes(s) && out.push({ id: String(r.id), type: "Prospek", title: r.nama, href: `/leads/${r.id}` }));
    (data.projects ?? []).forEach((r) => {
      const title = r?.nama || r?.name;
      if (r && title && title.toLowerCase().includes(s)) out.push({ id: String(r.id), type: "Proyek", title, href: `/projects/${r.id}` });
    });
    if (!isFinance) {
      (data.quotations ?? []).forEach((r) => r?.nomor && r.nomor.toLowerCase().includes(s) && out.push({ id: String(r.id), type: "Penawaran", title: r.nomor, href: `/quotations/${r.id}` }));
    }
    if (!isSales) {
      (data.invoices ?? []).forEach((r) => r?.nomor && r.nomor.toLowerCase().includes(s) && out.push({ id: String(r.id), type: "Faktur", title: r.nomor, href: `/invoices/${r.id}` }));
    }
    (data["delivery-notes"] ?? []).forEach((r) => r?.nomor && r.nomor.toLowerCase().includes(s) && out.push({ id: String(r.id), type: "Surat jalan", title: r.nomor, href: `/delivery-notes/${r.id}` }));
    if (!isFinance) {
      (data.serials ?? []).forEach((r) => String(r?.sn || "").toLowerCase().includes(s) && out.push({ id: String(r.id), type: "SN", title: `${r.sn} · ${r.produk}`, href: "/stock" }));
    }
    return out.slice(0, 8);
  }, [q, data, user?.role]);
  return (
    <View className="gap-3">
      <View className="bg-input border-border h-11 flex-row items-center gap-2 rounded-lg border px-3">
        <Search size={16} color={colors.muted} />
        <Input autoFocus value={q} onChangeText={setQ} placeholder="Cari prospek, proyek, dokumen, atau SN" className="h-9 flex-1 border-0 bg-transparent px-0 shadow-none sm:h-9" />
      </View>
      {q.trim().length >= 2 && res.length === 0 ? <Text className="text-muted-foreground px-1 text-sm">Tidak ada hasil untuk &quot;{q}&quot;.</Text> : null}
      {res.map((r) => (
        <Pressable key={r.type + r.id} onPress={() => { onDone(); router.push(r.href as any); }} className="hover:bg-panel active:bg-panel min-h-[44px] flex-row items-center gap-3 rounded-lg px-2">
          <View className="bg-panel rounded-md px-2 py-0.5"><Text className="text-text-secondary text-[12px]">{r.type}</Text></View>
          <Text className="flex-1 text-sm" numberOfLines={1}>{r.title}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function NotifDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const router = useRouter();
  const { notifs, markRead, markAllRead } = useApp();
  const groups = ["Hari ini", "Kemarin", "Sebelumnya"] as const;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[94vw] max-w-[94vw] sm:max-w-2xl p-4 sm:p-6">
        <DialogHeader>
          <View className="flex-row items-center justify-between pr-8">
            <DialogTitle className="text-base sm:text-lg font-bold">Notifikasi</DialogTitle>
            <Pressable
              onPress={markAllRead}
              accessibilityLabel="Tandai semua dibaca"
              className="size-8 items-center justify-center rounded-lg hover:bg-panel active:bg-panel"
              hitSlop={8}
            >
              <CheckCheck size={18} color={colors.primary} />
            </Pressable>
          </View>
        </DialogHeader>
        <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
          {notifs.length === 0 ? <Text className="text-muted-foreground py-8 text-center text-sm">Belum ada notifikasi.</Text> : null}
          {groups.map((g) => {
            const list = notifs.filter((n) => kelompokHari(n.waktu) === g);
            if (!list.length) return null;
            return (
              <View key={g} className="mb-3">
                <Text className="text-muted-foreground py-2 text-[13px] font-medium">{g}</Text>
                {list.map((n) => {
                  const Icon = NOTIF_ICON[n.jenis];
                  return (
                    <Pressable
                      key={n.id}
                      onPress={() => { markRead(n.id); onOpenChange(false); router.push(n.href as any); }}
                      className="hover:bg-panel active:bg-panel flex-row items-start gap-3.5 rounded-xl px-3 py-3"
                    >
                      <View className="bg-panel size-10 items-center justify-center rounded-xl">
                        <Icon size={18} color={colors.textSecondary} />
                      </View>
                      <View className="flex-1 gap-1">
                        <Text className={cn("text-sm leading-snug", !n.baca ? "font-semibold text-foreground" : "text-muted-foreground")}>
                          {n.teks}
                        </Text>
                        <Text className="text-muted-foreground text-xs">{waktuRelatif(n.waktu)}</Text>
                      </View>
                      {!n.baca ? <View className="bg-primary mt-2 size-2 rounded-full" /> : null}
                    </Pressable>
                  );
                })}
              </View>
            );
          })}
        </ScrollView>
      </DialogContent>
    </Dialog>
  );
}

function AccountDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { user, logout, updateProfile, toast } = useApp();
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [name, setName] = React.useState(user?.name ?? "");
  const [phone, setPhone] = React.useState(user?.phone ?? "");
  const [bankName, setBankName] = React.useState(user?.bankName ?? "");
  const [bankAccountNo, setBankAccountNo] = React.useState(user?.bankAccountNo ?? "");
  const [bankAccountName, setBankAccountName] = React.useState(user?.bankAccountName ?? "");
  const [avatarUrl, setAvatarUrl] = React.useState<string>(user?.avatarUrl ?? "");
  const [avatarFileId, setAvatarFileId] = React.useState<number | undefined>(undefined);
  const [busy, setBusy] = React.useState(false);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open && user) {
      setName(user.name ?? "");
      setPhone(user.phone ?? "");
      setBankName(user.bankName ?? "");
      setBankAccountNo(user.bankAccountNo ?? "");
      setBankAccountName(user.bankAccountName ?? "");
      setAvatarUrl(user.avatarUrl ?? "");
      setAvatarFileId(undefined);
    }
  }

  async function pickPhoto() {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/png,image/jpeg,image/webp";
      input.onchange = async () => {
        const f = input.files?.[0];
        if (!f) return;
        if (f.size > 5 * 1024 * 1024) {
          toast("Ukuran foto profil melebihi batas maksimal 5 MB", "danger");
          return;
        }
        const localUrl = URL.createObjectURL(f);
        setAvatarUrl(localUrl);
        try {
          setBusy(true);
          const uploadedId = await uploadFile(f, "foto", "foto-profil");
          if (uploadedId != null) {
            setAvatarFileId(uploadedId);
            setAvatarUrl(authFileUrl(uploadedId));
          }
        } catch (e: any) {
          toast(e?.message ?? "Gagal mengunggah foto profil", "danger");
        } finally {
          setBusy(false);
        }
      };
      input.click();
      return;
    }

    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    const asset = res.assets?.[0];
    if (!asset) return;
    if (asset.fileSize && asset.fileSize > 5 * 1024 * 1024) {
      toast("Ukuran foto profil melebihi batas maksimal 5 MB", "danger");
      return;
    }
    setAvatarUrl(asset.uri);
    try {
      setBusy(true);
      const uploadedId = await uploadFile(
        { uri: asset.uri, name: asset.fileName ?? "avatar.jpg", type: asset.mimeType ?? "image/jpeg" },
        "foto",
        "foto-profil",
      );
      if (uploadedId != null) {
        setAvatarFileId(uploadedId);
        setAvatarUrl(authFileUrl(uploadedId));
      }
    } catch (e: any) {
      toast(e?.message ?? "Gagal mengunggah foto profil", "danger");
    } finally {
      setBusy(false);
    }
  }

  const [pwdOpen, setPwdOpen] = React.useState(false);
  const [oldPassword, setOldPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [pwdBusy, setPwdBusy] = React.useState(false);

  async function handleSave() {
    if (!name.trim()) {
      toast("Nama lengkap wajib diisi", "danger");
      return;
    }
    setBusy(true);
    try {
      await updateProfile({
        name: name.trim(),
        phone: phone.trim(),
        bankName: bankName.trim(),
        bankAccountNo: bankAccountNo.trim(),
        bankAccountName: bankAccountName.trim(),
        avatarFileId,
        avatarUrl,
      });
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  }

  function openPwdModal() {
    setOldPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPwdOpen(true);
  }

  async function handleChangePassword() {
    if (!oldPassword || !newPassword || !confirmPassword) {
      toast("Semua field password wajib diisi", "danger");
      return;
    }
    if (newPassword.length < 4) {
      toast("Password baru minimal 4 karakter", "danger");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast("Konfirmasi password baru tidak cocok", "danger");
      return;
    }
    setPwdBusy(true);
    try {
      await api("POST", "/auth/change-password", {
        oldPassword,
        newPassword,
      });
      toast("Password berhasil diubah");
      setPwdOpen(false);
    } catch (e: any) {
      toast(e?.message ?? "Gagal mengubah password", "danger");
    } finally {
      setPwdBusy(false);
    }
  }

  if (!user) return null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Profil Saya</DialogTitle>
          </DialogHeader>

          <ScrollView style={{ maxHeight: 480 }} contentContainerClassName="gap-3 pb-1">
          <View className="items-center gap-3 py-2">
            <Pressable onPress={pickPhoto} className="relative">
              <View className="bg-panel border-border size-20 items-center justify-center rounded-full border overflow-hidden">
                {avatarUrl ? (
                  <Image source={{ uri: avatarUrl }} style={{ width: 80, height: 80 }} resizeMode="cover" />
                ) : (
                  <Text className="text-2xl font-bold text-foreground">{(name || user.name)[0]?.toUpperCase()}</Text>
                )}
              </View>
              <View className="bg-primary border-background absolute bottom-0 right-0 size-7 items-center justify-center rounded-full border-2">
                <Camera size={13} color={colors.background} />
              </View>
            </Pressable>
            <Pressable onPress={pickPhoto}>
              <Text className="text-primary text-xs font-semibold">Ganti Foto Profil</Text>
            </Pressable>
          </View>

          <View className="gap-3">
            <FormField label="Nama Lengkap" required>
              <Input
                value={name}
                onChangeText={setName}
                placeholder="Nama lengkap"
                returnKeyType="done"
                onSubmitEditing={handleSave}
              />
            </FormField>

            <FormField label="Nomor Telepon">
              <Input
                value={phone}
                onChangeText={setPhone}
                placeholder="Contoh: 0812-3456-7890"
                keyboardType="phone-pad"
              />
            </FormField>

            <View className="bg-panel/40 border-border rounded-lg border p-3 gap-2.5">
              <Text className="text-foreground text-xs font-semibold">Rekening Bank / E-Wallet (untuk Reimburse)</Text>
              <FormField label="Bank / E-Wallet">
                <Input
                  value={bankName}
                  onChangeText={setBankName}
                  placeholder="Contoh: BCA, Mandiri, GoPay, OVO, DANA"
                />
              </FormField>
              <FormField label="Nomor Rekening / No. HP E-Wallet">
                <Input
                  value={bankAccountNo}
                  onChangeText={setBankAccountNo}
                  placeholder="Contoh: 1234567890 / 0812xxxx"
                />
              </FormField>
              <FormField label="Atas Nama Rekening">
                <Input
                  value={bankAccountName}
                  onChangeText={setBankAccountName}
                  placeholder="Nama pemilik rekening"
                />
              </FormField>
            </View>

            <View className="bg-panel/60 border-border rounded-lg border p-3 gap-1.5">
              <View className="flex-row items-center justify-between">
                <Text className="text-muted-foreground text-xs">Email</Text>
                <Text className="text-foreground text-xs font-medium">{user.email}</Text>
              </View>
              <View className="flex-row items-center justify-between">
                <Text className="text-muted-foreground text-xs">Role / Divisi</Text>
                <Text className="text-foreground text-xs font-semibold">{ROLE_LABEL[user.role] || user.roleLabel || user.role}</Text>
              </View>
            </View>

            <Button variant="outline" onPress={openPwdModal}>
              <KeyRound size={15} color={colors.text} />
              <Text>Ganti Password</Text>
            </Button>
          </View>
          </ScrollView>

          <View className="flex-row items-center justify-between gap-2 pt-2">
            <Button
              variant="outline"
              onPress={() => {
                onOpenChange(false);
                logout();
              }}
            >
              <LogOut size={16} color={colors.danger} />
              <Text className="text-danger">Keluar</Text>
            </Button>
            <View className="flex-row gap-2">
              <Button variant="outline" onPress={() => onOpenChange(false)}>
                <Text>Batal</Text>
              </Button>
              <Button loading={busy} onPress={handleSave}>
                <Text>{busy ? "Menyimpan..." : "Simpan Profil"}</Text>
              </Button>
            </View>
          </View>
        </DialogContent>
      </Dialog>

      <Dialog open={pwdOpen} onOpenChange={setPwdOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ganti Password</DialogTitle>
          </DialogHeader>
          <View className="gap-3 py-1">
            <FormField label="Password Lama" required>
              <Input
                value={oldPassword}
                onChangeText={setOldPassword}
                secureTextEntry
                placeholder="Masukkan password lama"
                returnKeyType="next"
              />
            </FormField>
            <FormField label="Password Baru" required>
              <Input
                value={newPassword}
                onChangeText={setNewPassword}
                secureTextEntry
                placeholder="Masukkan password baru"
                returnKeyType="next"
              />
            </FormField>
            <FormField label="Konfirmasi Password Baru" required>
              <Input
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry
                placeholder="Ulangi password baru"
                returnKeyType="done"
                onSubmitEditing={handleChangePassword}
              />
            </FormField>
          </View>
          <View className="flex-row justify-end gap-2 pt-2">
            <Button variant="outline" onPress={() => setPwdOpen(false)}>
              <Text>Batal</Text>
            </Button>
            <Button loading={pwdBusy} onPress={handleChangePassword}>
              <Text>{pwdBusy ? "Menyimpan..." : "Simpan Password"}</Text>
            </Button>
          </View>
        </DialogContent>
      </Dialog>
    </>
  );
}

function MoreDialog({ open, onOpenChange, onNotif }: { open: boolean; onOpenChange: (v: boolean) => void; onNotif: () => void }) {
  const router = useRouter();
  const { isMobile } = useBreakpoint();
  const { items, active } = useNav();
  const { theme, toggleTheme } = useApp();
  const allGroups = groupNav(items);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Semua Menu</DialogTitle></DialogHeader>
        <ScrollView
          className={isMobile ? "flex-1" : "max-h-[70vh]"}
          contentContainerClassName="pb-4"
          showsVerticalScrollIndicator={false}
        >
          {allGroups.map((g) => (
            <View key={g.title || "utama"} className="mb-2">
              {g.title ? (
                <Text className="text-[11px] font-bold tracking-wider uppercase text-muted-foreground px-2 pt-2 pb-1">{g.title}</Text>
              ) : null}
              {g.items.map((i) => {
                const Icon = i.icon;
                const on = active(i);
                return (
                  <Pressable key={i.label} onPress={() => { onOpenChange(false); router.push(i.href as any); }} className={cn("min-h-[46px] flex-row items-center gap-3 rounded-lg px-2", on && "bg-primary/15")}>
                    <Icon size={20} color={on ? colors.primary : colors.textSecondary} />
                    <Text className={cn("text-base", on && "text-primary font-semibold")}>{i.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          ))}
          <View className="border-t border-border/60 mt-1 pt-1" />
          <Pressable onPress={() => { onOpenChange(false); onNotif(); }} className="min-h-[48px] flex-row items-center gap-3 rounded-lg px-2">
            <Bell size={20} color={colors.textSecondary} /><Text className="text-base">Notifikasi</Text>
          </Pressable>
          <Pressable onPress={toggleTheme} className="min-h-[48px] flex-row items-center gap-3 rounded-lg px-2">
            {theme === "dark" ? <Sun size={20} color={colors.primary} /> : <Moon size={20} color={colors.primary} />}
            <Text className="text-base">{theme === "dark" ? "Mode Terang (Light)" : "Mode Gelap (Dark)"}</Text>
          </Pressable>
        </ScrollView>
      </DialogContent>
    </Dialog>
  );
}

function Topbar({
  onMenu,
  onNotif,
  onAccount,
  onWhatsapp,
}: {
  onMenu?: () => void;
  onNotif: () => void;
  onAccount: () => void;
  onWhatsapp?: () => void;
}) {
  const { isMobile } = useBreakpoint();
  const { items, active } = useNav();
  const { unread, user, theme, toggleTheme } = useApp();
  const current = items.find(active)?.label ?? "Akuntra";
  const canManageWa = ["super_admin", "bos"].includes(user?.role || "");

  return (
    <View className="bg-card/40 border-border/70 border-b" style={{ zIndex: 20 }}>
      <SafeAreaView edges={isMobile ? ["top"] : []}>
        <View className="h-14 sm:h-16 flex-row items-center justify-between gap-2 px-3 sm:px-4 md:px-6">
          <View className="flex-1 min-w-0 flex-row items-center gap-2 sm:gap-3">
            {onMenu ? (
              <Pressable onPress={onMenu} hitSlop={10} className="shrink-0 p-2 rounded-lg hover:bg-panel">
                <Menu size={20} color={colors.textSecondary} />
              </Pressable>
            ) : null}
            {isMobile ? (
              <View className="shrink-0">
                <Brand compact />
              </View>
            ) : null}

            <Text className="flex-1 min-w-0 text-sm sm:text-base font-bold text-foreground" numberOfLines={1}>
              {current}
            </Text>
          </View>

          <View className="shrink-0 flex-row items-center gap-1 sm:gap-2">
            {/* WA Bot Connection Icon for Super Admin & Bos */}
            {canManageWa && onWhatsapp ? (
              <Pressable
                onPress={onWhatsapp}
                accessibilityLabel="Koneksi WhatsApp Bot"
                className="size-9 sm:size-10 items-center justify-center rounded-xl hover:bg-panel"
              >
                <MessageSquare size={18} color="#22c55e" />
              </Pressable>
            ) : null}

            <Pressable
              onPress={toggleTheme}
              accessibilityLabel={theme === "dark" ? "Ganti ke Light Mode" : "Ganti ke Dark Mode"}
              className="size-9 sm:size-10 items-center justify-center rounded-xl hover:bg-panel"
            >
              {theme === "dark" ? (
                <Sun size={18} color={colors.textSecondary} />
              ) : (
                <Moon size={18} color={colors.textSecondary} />
              )}
            </Pressable>

            <Pressable onPress={onNotif} className="size-9 sm:size-10 items-center justify-center rounded-xl hover:bg-panel relative">
              <Bell size={18} color={colors.textSecondary} />
              {unread > 0 ? (
                <View className="bg-primary absolute right-1 top-1 min-w-[16px] h-4 items-center justify-center rounded-full px-1">
                  <Text className="text-primary-foreground text-[10px] font-bold">{unread}</Text>
                </View>
              ) : null}
            </Pressable>

            <Pressable
              onPress={onAccount}
              className="bg-panel border border-border/80 size-9 shrink-0 items-center justify-center rounded-xl shadow-sm hover:border-primary/50 overflow-hidden"
            >
              {user!.avatarUrl ? (
                <Image source={{ uri: user!.avatarUrl }} style={{ width: 36, height: 36 }} resizeMode="cover" />
              ) : (
                <Text className="text-sm font-bold text-foreground">{user!.name[0]}</Text>
              )}
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || "";
  const { offline, pendingSyncCount, syncOfflineQueue, isPackageEnabled } = useApp();
  const { bp, isMobile } = useBreakpoint();
  const { keyboardHeight, effectiveOffset, onContainerLayout } = useKeyboardContainerOffset();
  const mainScrollRef = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [expanded, setExpanded] = React.useState(false);
  const [more, setMore] = React.useState(false);
  const [notif, setNotif] = React.useState(false);
  const [account, setAccount] = React.useState(false);
  const [whatsapp, setWhatsapp] = React.useState(false);
  const compact = bp === "tablet" && !expanded;

  React.useEffect(() => {
    if (Platform.OS === "web" || keyboardHeight <= 0) return;
    if (pathname === "/ai-assistant" || pathname.startsWith("/ai-assistant/")) {
      const timer = setTimeout(() => {
        mainScrollRef.current?.scrollToEnd({ animated: true });
      }, 100);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [keyboardHeight, pathname]);

  React.useEffect(() => {
    let cleanup: (() => void) | null = null;
    void subscribeNotificationTap((href) => {
      router.push(href as any);
    }).then((fn) => {
      cleanup = fn;
    });
    return () => {
      cleanup?.();
    };
  }, [router]);

  const hideBottomTabsForKeyboard =
    isMobile && Platform.OS !== "web" && keyboardHeight > 0;

  return (
    <View className="bg-background flex-1 flex-row">
      {!isMobile ? <Sidebar compact={compact} onToggle={bp === "tablet" ? () => setExpanded(false) : undefined} /> : null}
      <View
        className="flex-1"
        onLayout={onContainerLayout}
        style={effectiveOffset > 0 ? { paddingBottom: effectiveOffset } : undefined}
      >
        <Topbar
          onMenu={bp === "tablet" ? () => setExpanded((v) => !v) : undefined}
          onNotif={() => setNotif(true)}
          onAccount={() => setAccount(true)}
          onWhatsapp={isPackageEnabled("wa_bot") ? () => setWhatsapp(true) : undefined}
        />
        {offline || pendingSyncCount > 0 ? (
          <View className="bg-warning/15 border-warning/30 border-b flex-row items-center justify-between gap-2 px-4 py-2">
            <View className="flex-row items-center gap-2 flex-1">
              <WifiOff size={16} color={colors.warning} />
              <Text className="text-warning flex-1 text-[13px]">
                {offline
                  ? `API sedang offline. Data yang Anda input (${pendingSyncCount} antrean) disimpan di browser & otomatis dikirim saat API online.`
                  : `Menyinkronkan ${pendingSyncCount} data antrean ke server...`}
              </Text>
            </View>
            {pendingSyncCount > 0 ? (
              <Button
                size="sm"
                variant="outline"
                onPress={() => void syncOfflineQueue()}
                className="h-7 px-2.5"
              >
                <Text className="text-xs">Kirim Sekarang</Text>
              </Button>
            ) : null}
          </View>
        ) : null}
        <ScrollView
          ref={mainScrollRef}
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerClassName={cn(
            "w-full p-4 md:p-6 lg:px-8 lg:py-6",
            hideBottomTabsForKeyboard ? "pb-4" : "pb-12",
          )}
        >
          {children}
        </ScrollView>
        {isMobile && !hideBottomTabsForKeyboard ? <BottomTabs onMore={() => setMore(true)} /> : null}
      </View>
      <MoreDialog open={more} onOpenChange={setMore} onNotif={() => setNotif(true)} />
      <NotifDialog open={notif} onOpenChange={setNotif} />
      <AccountDialog open={account} onOpenChange={setAccount} />
      {isPackageEnabled("wa_bot") ? (
        <WhatsappDialog open={whatsapp} onOpenChange={setWhatsapp} />
      ) : null}
      {isPackageEnabled("ai_chatbot") ? <AiFloatingDrawer /> : null}
    </View>
  );
}
