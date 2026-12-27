import * as React from "react";
import { View, Pressable } from "react-native";
import { useRouter } from "expo-router";
import {
  Building2,
  Boxes,
  Layers,
  Radio,
  Truck,
  Warehouse,
  ChevronRight,
  FileSpreadsheet,
  Settings,
  HelpCircle,
  Receipt,
  PieChart,
  Handshake,
  Briefcase,
  FolderKanban,
  MapPin,
} from "lucide-react-native";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/text";
import { PageHeader } from "@/components/akuntra/basics";
import { isPackageEnabled, type PackageKey } from "@/lib/entitlements";
import { useApp } from "@/store/app-store";
import { colors } from "@/tokens";
import type { MasterKey } from "../types";

interface MasterCategoriesGridProps {
  data: any;
  user: any;
  onSelectCategory: (cat: MasterKey) => void;
  onOpenImport: () => void;
}

export function MasterCategoriesGrid({
  data,
  user,
  onSelectCategory,
  onOpenImport,
}: MasterCategoriesGridProps) {
  const router = useRouter();
  const { can } = useApp();

  const ALL_MASTER_CARDS: {
    id: MasterKey;
    pkg: PackageKey;
    title: string;
    desc: string;
    count: string;
    icon: any;
    tag: string;
    canView: boolean;
    onPress: () => void;
  }[] = [
    {
      id: "customer" as MasterKey,
      pkg: "core",
      title: "Master Pelanggan",
      desc: "Data klien, perusahaan, kontak PIC, dan status keaktifan",
      count: `${data.customers?.length || 0} Klien`,
      icon: Building2,
      tag: "Dikelola Sales",
      canView: can("customers", "M") || can("customers", "C") || can("customers", "U"),
      onPress: () => router.push("/customers"),
    },
    {
      id: "sumber-lead" as MasterKey,
      pkg: "crm",
      title: "Sumber Prospek",
      desc: "Kanal rujukan prospek (Website, Referral, Event, Distributor)",
      count: `${data.leadSources?.length || 0} Kanal`,
      icon: Radio,
      tag: "Dikelola Sales",
      canView: can("leads", "C") || can("leads", "U"),
      onPress: () => onSelectCategory("sumber-lead"),
    },
    {
      id: "alasan-lost" as MasterKey,
      pkg: "crm",
      title: "Alasan Lost (Gagal Deal)",
      desc: "Daftar alasan wajib saat prospek ditandai Kalah (Harga, Kompetitor, Batal)",
      count: `${data.lostReasons?.length || 0} Alasan`,
      icon: HelpCircle,
      tag: "Dikelola Sales",
      canView: can("leads", "C") || can("leads", "U"),
      onPress: () => onSelectCategory("alasan-lost"),
    },
    {
      id: "jenis-transaksi" as MasterKey,
      pkg: "crm",
      title: "Jenis Transaksi / Peluang",
      desc: "Kategori tipe kesepakatan lead (Proyek, Pengadaan Barang, AMC, dll.)",
      count: `${data.dealTypes?.length || 0} Jenis`,
      icon: Briefcase,
      tag: "Dikelola Sales",
      canView: can("leads", "C") || can("leads", "U"),
      onPress: () => onSelectCategory("jenis-transaksi"),
    },
    {
      id: "jenis-kunjungan" as MasterKey,
      pkg: "crm",
      title: "Jenis Aktivitas Kunjungan",
      desc: "Kategori kunjungan & meeting (Demo, Negosiasi, Koordinasi, MoM)",
      count: `${(data["visit-activity-types"]?.length || 0)} Jenis`,
      icon: Handshake,
      tag: "Dikelola Sales & PM",
      canView: can("leads", "C") || can("visit-reports", "C") || can("projects", "C"),
      onPress: () => onSelectCategory("jenis-kunjungan"),
    },
    {
      id: "supplier" as MasterKey,
      pkg: "core",
      title: "Master Pemasok",
      desc: "Daftar vendor penyedia barang, syarat pembayaran & tempo",
      count: `${data.suppliers?.length || 0} Supplier`,
      icon: Truck,
      tag: "Dikelola Procurement",
      canView: can("suppliers", "M") || can("suppliers", "C") || can("suppliers", "U"),
      onPress: () => router.push("/suppliers"),
    },
    {
      id: "gudang" as MasterKey,
      pkg: "supply_chain",
      title: "Daftar Gudang",
      desc: "Lokasi gudang fisik, kota, dan penanggung jawab inventori",
      count: `${data.warehouses?.length || 0} Gudang`,
      icon: Warehouse,
      tag: "Dikelola Procurement",
      canView: can("warehouses", "C") || can("warehouses", "U"),
      onPress: () => onSelectCategory("gudang"),
    },
    {
      id: "barang" as MasterKey,
      pkg: "supply_chain",
      title: "Master Barang & Produk",
      desc: "Katalog master SKU, kategori, unit satuan, garansi & tipe SN",
      count: `${data.products?.length || 0} Barang`,
      icon: Boxes,
      tag: "Dikelola Gudang",
      canView: can("products", "M") || can("products", "C") || can("products", "U"),
      onPress: () => onSelectCategory("barang"),
    },
    {
      id: "paket-produk" as MasterKey,
      pkg: "supply_chain",
      title: "Master Paket Produk (Bundle)",
      desc: "Kumpulan barang/jasa dalam 1 paket untuk dipilih otomatis di Penawaran, SO, & Invoice",
      count: "Paket / Bundle",
      icon: FolderKanban,
      tag: "Dikelola Sales & Gudang",
      canView: can("products", "M") || can("products", "C") || can("products", "U"),
      onPress: () => onSelectCategory("paket-produk"),
    },
    {
      id: "kategori-barang" as MasterKey,
      pkg: "supply_chain",
      title: "Master Kategori Produk",
      desc: "Klasifikasi kelompok produk, SKU prefix, dan deskripsi kategori",
      count: `${data.productCategories?.length || 0} Kategori`,
      icon: Layers,
      tag: "Dikelola Gudang",
      canView: can("products", "M") || can("products", "C") || can("products", "U"),
      onPress: () => onSelectCategory("kategori-barang"),
    },
    {
      id: "kategori-pengeluaran" as MasterKey,
      pkg: "finance",
      title: "Kategori Pengeluaran & Biaya",
      desc: "Pos klasifikasi biaya operasional (Bensin, Makan, Perlengkapan)",
      count: `${data.expenseCategories?.length || 0} Pos Biaya`,
      icon: Receipt,
      tag: "Dikelola Finance",
      canView: can("accounting", "L"),
      onPress: () => onSelectCategory("kategori-pengeluaran"),
    },
    {
      id: "cost-center" as MasterKey,
      pkg: "finance",
      title: "Cost Center (Pusat Biaya)",
      desc: "Klasifikasi alokasi anggaran departemen dan proyek",
      count: `${data.costCenters?.length || 0} Cost Center`,
      icon: PieChart,
      tag: "Dikelola Finance",
      canView: can("accounting", "L"),
      onPress: () => onSelectCategory("cost-center"),
    },
    {
      id: "kategori-aset" as MasterKey,
      pkg: "fixed_assets",
      title: "Kategori Aset Tetap",
      desc: "Masa manfaat default, metode depresiasi & pemetaan akun COA aset tetap",
      count: "Aset Tetap",
      icon: FolderKanban,
      tag: "Dikelola Finance",
      canView: can("fixed-assets", "C") || can("fixed-assets", "U"),
      onPress: () => onSelectCategory("kategori-aset"),
    },
    {
      id: "lokasi-aset" as MasterKey,
      pkg: "fixed_assets",
      title: "Lokasi Penempatan Aset",
      desc: "Daftar gedung, lantai, dan ruangan penempatan inventaris aset tetap",
      count: "Aset Tetap",
      icon: MapPin,
      tag: "Dikelola Operasional & GA",
      canView: can("fixed-assets", "C") || can("fixed-assets", "U"),
      onPress: () => onSelectCategory("lokasi-aset"),
    },
    {
      id: "pengaturan-sistem" as MasterKey,
      pkg: "core",
      title: "Pengaturan Kebijakan ERP",
      desc: "Profil & kop surat perusahaan, ambang persetujuan, format penomoran",
      count: "Sistem",
      icon: Settings,
      tag: "Dikelola Admin / Bos",
      canView: can("users", "U"),
      onPress: () => onSelectCategory("pengaturan-sistem"),
    },
  ];

  const visibleCards = ALL_MASTER_CARDS.filter(
    (card) =>
      isPackageEnabled(card.pkg) &&
      (user ? user.role === "super_admin" || card.canView : false),
  );

  return (
    <View className="gap-6 w-full">
      <PageHeader
        title="Master Data"
        subtitle="Pilih kategori master data untuk melihat dan mengelola tabel rujukan sistem"
        action={
          <Button
            variant="outline"
            size="sm"
            onPress={onOpenImport}
            className="flex-row items-center gap-1.5"
          >
            <FileSpreadsheet size={15} color={colors.success} />
            <Text className="text-xs">Import Excel / CSV</Text>
          </Button>
        }
      />

      <View className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 w-full">
        {visibleCards.map((card) => {
          const Icon = card.icon;
          return (
            <Pressable
              key={card.id}
              onPress={card.onPress}
              className="bg-card hover:bg-panel border-border/80 active:bg-panel flex-col justify-between rounded-2xl border p-5 transition-colors shadow-sm min-h-[160px] gap-4"
            >
              <View className="flex-row items-start justify-between gap-3">
                <View className="bg-panel border-border/60 size-11 items-center justify-center rounded-xl border">
                  <Icon size={22} color={colors.primary} />
                </View>
                <View className="bg-panel rounded-full px-2.5 py-1 border border-border/60">
                  <Text className="text-[11px] font-semibold text-muted-foreground">{card.count}</Text>
                </View>
              </View>

              <View className="gap-1 flex-1">
                <Text className="text-base font-bold text-foreground">{card.title}</Text>
                <Text className="text-muted-foreground text-xs leading-relaxed">{card.desc}</Text>
              </View>

              <View className="flex-row items-center justify-between border-t border-border/40 pt-3">
                <Text className="text-[11px] font-medium text-text-secondary">{card.tag}</Text>
                <View className="flex-row items-center gap-1">
                  <Text className="text-primary text-xs font-semibold">Buka Tabel</Text>
                  <ChevronRight size={14} color={colors.primary} />
                </View>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

