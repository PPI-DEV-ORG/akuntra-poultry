export type LendingBorrowerType = "INTERNAL" | "EXTERNAL";
export type LendingCondition = "BAIK" | "RUSAK_RINGAN" | "RUSAK_BERAT" | "HILANG";
export type LendingStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "ON_LOAN"
  | "OVERDUE"
  | "PARTIALLY_RETURNED"
  | "RETURNED"
  | "LOST_DAMAGED"
  | "CANCELLED";

export interface LendingItemRecord {
  id: number;
  productId: number;
  warehouseId: number;
  serialUnitId?: number | null;
  serialNumber?: string | null;
  qtyBorrowed: number;
  qtyReturned: number;
  qtyLostDamaged: number;
  conditionOut: LendingCondition;
  conditionIn?: LendingCondition | null;
  notes?: string | null;
  product?: { id: number; sku: string; name: string; brand?: string | null; unit: string; hasSerial: boolean };
  warehouse?: { id: number; name: string };
  serialUnit?: { id: number; sn: string; status: string; warehouseId?: number | null } | null;
}

export interface LendingReturnRecord {
  id: number;
  returnNumber: string;
  returnDate: string;
  remarks?: string | null;
  attachmentFileIds?: number[] | null;
  receivedBy?: { id: number; name: string };
  items: Array<{
    id: number;
    lendingItemId: number;
    qtyReturned: number;
    conditionStatus: LendingCondition;
    damageNotes?: string | null;
    photoFileIds?: number[] | null;
    lendingItem?: { product?: { name: string; sku: string; unit: string } };
  }>;
  createdAt: string;
}

export interface LendingExtensionRecord {
  id: number;
  previousDueDate: string;
  requestedDueDate: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  requestedBy?: { id: number; name: string };
  approvedBy?: { id: number; name: string } | null;
  decisionNote?: string | null;
  createdAt: string;
}

export interface LendingAuditRecord {
  id: number;
  action: string;
  note?: string | null;
  performedBy?: { id: number; name: string; role: string } | null;
  createdAt: string;
}

export interface LendingTransactionRecord {
  id: number;
  loanNumber: string;
  borrowerType: LendingBorrowerType;
  borrowerUserId?: number | null;
  borrowerCustomerId?: number | null;
  borrowerSupplierId?: number | null;
  borrowerName: string;
  borrowerOrg?: string | null;
  picName?: string | null;
  picContact: string;
  picIdentity?: string | null;
  warehouseId: number;
  warehouse?: { id: number; name: string; city?: string | null };
  usageLocation: string;
  purpose: string;
  loanDate: string;
  dueDate: string;
  originalDueDate: string;
  status: LendingStatus;
  handoverNotes?: string | null;
  handoverAt?: string | null;
  handoverPhotoIds?: number[] | null;
  supportingDocIds?: number[] | null;
  rejectionReason?: string | null;
  createdById: number;
  createdBy?: { id: number; name: string; role?: string };
  approvedBy?: { id: number; name: string; role?: string } | null;
  handoverBy?: { id: number; name: string; role?: string } | null;
  items: LendingItemRecord[];
  returns?: LendingReturnRecord[];
  extensions?: LendingExtensionRecord[];
  auditLogs?: LendingAuditRecord[];
  createdAt: string;
}

export interface LendingDashboardSummary {
  onLoanCount: number;
  dueSoonCount: number;
  overdueCount: number;
  pendingApprovalCount: number;
  lostDamagedCount: number;
}

export const LENDING_STATUS_META: Record<LendingStatus, { label: string; tone: string }> = {
  DRAFT: { label: "Draf", tone: "bg-slate-100 text-slate-700" },
  PENDING_APPROVAL: { label: "Menunggu Persetujuan", tone: "bg-amber-100 text-amber-800" },
  APPROVED: { label: "Disetujui (Siap Ambil)", tone: "bg-sky-100 text-sky-800" },
  REJECTED: { label: "Ditolak", tone: "bg-rose-100 text-rose-800" },
  ON_LOAN: { label: "Dipinjam", tone: "bg-indigo-100 text-indigo-800" },
  OVERDUE: { label: "Terlambat", tone: "bg-red-100 text-red-800" },
  PARTIALLY_RETURNED: { label: "Kembali Sebagian", tone: "bg-teal-100 text-teal-800" },
  RETURNED: { label: "Selesai / Kembali", tone: "bg-emerald-100 text-emerald-800" },
  LOST_DAMAGED: { label: "Hilang / Rusak", tone: "bg-rose-200 text-rose-900" },
  CANCELLED: { label: "Dibatalkan", tone: "bg-slate-200 text-slate-600" },
};

export const LENDING_CONDITION_META: Record<LendingCondition, { label: string; color: string }> = {
  BAIK: { label: "Baik", color: "#059669" },
  RUSAK_RINGAN: { label: "Rusak Ringan", color: "#d97706" },
  RUSAK_BERAT: { label: "Rusak Berat", color: "#dc2626" },
  HILANG: { label: "Hilang", color: "#7f1d1d" },
};
