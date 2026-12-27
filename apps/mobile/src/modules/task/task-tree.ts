import { type Row } from "@/constants/modules";

export type TaskImageFile = {
  id: number;
  originalName: string;
  mimeType: string;
  size?: number;
};

export type TaskTreeNode = {
  task: Row;
  depth: number;
  parentTask: Row | null;
  parentName: string;
  /** True jika parent ada tapi tidak tampil di daftar saat ini (mis. terfilter) */
  isOrphanInView: boolean;
  children: TaskTreeNode[];
  /** Jumlah seluruh sub-tugas (langsung + bersarang) dari `allTasks` */
  totalChildren: number;
  doneChildren: number;
};

export type ParentTreeOption = {
  id: string | null;
  label: string;
  depth: number;
  taskName: string;
};

function isTaskDone(raw?: string | null): boolean {
  const s = String(raw || "").trim().toUpperCase().replace(/_/g, " ");
  return s === "DONE" || s === "SELESAI";
}

export function getTaskParentId(t: Row): string | null {
  const raw = t.parentId ?? t.parent;
  if (raw == null || raw === "") return null;
  return String(raw);
}

export function getTaskTitle(t: Row): string {
  return String(t.nama || t.name || `Tugas #${t.id}`);
}

export function getTaskImageFiles(t: Row): TaskImageFile[] {
  if (Array.isArray(t.imageFiles)) {
    return t.imageFiles
      .filter((f: any) => f && Number(f.id) > 0)
      .map((f: any) => ({
        id: Number(f.id),
        originalName: String(f.originalName || `Gambar #${f.id}`),
        mimeType: String(f.mimeType || "image/jpeg"),
        size: typeof f.size === "number" ? f.size : undefined,
      }));
  }
  if (Array.isArray(t.imageFileIds)) {
    return t.imageFileIds
      .map((id: any) => Number(id))
      .filter((id: number) => Number.isFinite(id) && id > 0)
      .map((id: number) => ({
        id,
        originalName: `Gambar #${id}`,
        mimeType: "image/jpeg",
      }));
  }
  return [];
}

export function resolveParentName(task: Row, lookupPool: Row[]): string {
  const pid = getTaskParentId(task);
  if (!pid) return "";
  const direct = String(task.parentName || "").trim();
  if (direct) return direct;
  const found = lookupPool.find((x) => String(x.id) === pid);
  return found ? getTaskTitle(found) : `Tugas #${pid}`;
}

/** Hitung semua ID keturunan (descendants) dari sebuah task untuk mencegah siklus parent-child. */
export function getDescendantIds(taskId: string | number, allTasks: Row[]): Set<string> {
  const target = String(taskId);
  const byParent = new Map<string, string[]>();
  for (const t of allTasks) {
    const pid = getTaskParentId(t);
    if (!pid) continue;
    const arr = byParent.get(pid) ?? [];
    arr.push(String(t.id));
    byParent.set(pid, arr);
  }
  const result = new Set<string>();
  const stack = [...(byParent.get(target) ?? [])];
  while (stack.length) {
    const curr = stack.pop()!;
    if (result.has(curr)) continue;
    result.add(curr);
    for (const childId of byParent.get(curr) ?? []) {
      stack.push(childId);
    }
  }
  return result;
}

/** Hitung jumlah sub-tugas (langsung + nested) beserta yang sudah DONE untuk setiap taskId. */
export function computeSubtaskStats(allTasks: Row[]): Map<string, { total: number; done: number }> {
  const childrenMap = new Map<string, Row[]>();
  for (const t of allTasks) {
    const pid = getTaskParentId(t);
    if (!pid) continue;
    const list = childrenMap.get(pid) ?? [];
    list.push(t);
    childrenMap.set(pid, list);
  }
  const memo = new Map<string, { total: number; done: number }>();
  const count = (id: string, visiting = new Set<string>()): { total: number; done: number } => {
    const cached = memo.get(id);
    if (cached) return cached;
    if (visiting.has(id)) return { total: 0, done: 0 };
    visiting.add(id);
    let total = 0;
    let done = 0;
    for (const child of childrenMap.get(id) ?? []) {
      total += 1;
      if (isTaskDone(child.status)) done += 1;
      const sub = count(String(child.id), visiting);
      total += sub.total;
      done += sub.done;
    }
    visiting.delete(id);
    const val = { total, done };
    memo.set(id, val);
    return val;
  };
  for (const t of allTasks) {
    count(String(t.id));
  }
  return memo;
}

/**
 * Bangun struktur tree nyata dari daftar `visibleTasks`.
 * - Jika parent ada di `visibleTasks`, child bersarang tepat di bawah parent-nya.
 * - Jika parent tidak ada di `visibleTasks` (mis. terfilter), child tampil di root dengan `isOrphanInView = true`
 *   tetapi `parentName` tetap terisi dari `allTasks` agar user tahu induk aslinya.
 */
export function buildTaskTree(visibleTasks: Row[], allTasks?: Row[]): TaskTreeNode[] {
  const pool = allTasks && allTasks.length >= visibleTasks.length ? allTasks : visibleTasks;
  const stats = computeSubtaskStats(pool);
  const byId = new Map<string, Row>();
  for (const t of visibleTasks) byId.set(String(t.id), t);
  const poolById = new Map<string, Row>();
  for (const t of pool) poolById.set(String(t.id), t);

  const childrenByParent = new Map<string, Row[]>();
  const roots: Row[] = [];

  for (const t of visibleTasks) {
    const pid = getTaskParentId(t);
    if (pid && pid !== String(t.id) && byId.has(pid)) {
      const list = childrenByParent.get(pid) ?? [];
      list.push(t);
      childrenByParent.set(pid, list);
    } else {
      roots.push(t);
    }
  }

  const visited = new Set<string>();
  const makeNode = (task: Row, depth: number): TaskTreeNode => {
    const idStr = String(task.id);
    visited.add(idStr);
    const pid = getTaskParentId(task);
    const parentTask = pid ? (poolById.get(pid) ?? null) : null;
    const parentName = resolveParentName(task, pool);
    const isOrphanInView = Boolean(pid && !byId.has(pid));
    const st = stats.get(idStr) ?? { total: 0, done: 0 };
    const kids: TaskTreeNode[] = [];
    for (const child of childrenByParent.get(idStr) ?? []) {
      if (!visited.has(String(child.id))) {
        kids.push(makeNode(child, depth + 1));
      }
    }
    return {
      task,
      depth,
      parentTask,
      parentName,
      isOrphanInView,
      children: kids,
      totalChildren: st.total,
      doneChildren: st.done,
    };
  };

  const tree: TaskTreeNode[] = [];
  for (const r of roots) {
    if (!visited.has(String(r.id))) {
      tree.push(makeNode(r, 0));
    }
  }
  // Jaga-jaga bila ada cycle pada data lama
  for (const t of visibleTasks) {
    if (!visited.has(String(t.id))) {
      tree.push(makeNode(t, 0));
    }
  }
  return tree;
}

/** Opsi dropdown parent dengan tampilan visual tree dan ID unik (anti-cycle saat edit). */
export function buildParentTreeOptions(
  projectTasks: Row[],
  excludeTaskId?: string | number | null,
): ParentTreeOption[] {
  const excluded = new Set<string>();
  if (excludeTaskId != null && excludeTaskId !== "") {
    excluded.add(String(excludeTaskId));
    for (const d of getDescendantIds(excludeTaskId, projectTasks)) {
      excluded.add(d);
    }
  }

  const eligible = projectTasks.filter((t) => !excluded.has(String(t.id)));
  const tree = buildTaskTree(eligible, projectTasks);
  const options: ParentTreeOption[] = [
    { id: null, label: "(Tugas Utama — Tanpa Induk)", depth: 0, taskName: "" },
  ];

  const walk = (nodes: TaskTreeNode[]) => {
    for (const node of nodes) {
      const name = getTaskTitle(node.task);
      const indent = node.depth === 0 ? "" : `${"│  ".repeat(Math.max(0, node.depth - 1))}└─ `;
      options.push({
        id: String(node.task.id),
        label: `${indent}${name} (#${node.task.id})`,
        depth: node.depth,
        taskName: name,
      });
      walk(node.children);
    }
  };
  walk(tree);
  return options;
}
