import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { AuditService } from "../audit/audit.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { can } from "../rbac/permissions.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";
import { ProjectsService } from "./projects.service.js";
import { AssignDto, TaskDto, TaskStatusDto } from "./dto.js";

const MANAGER_ROLES = ["PM", "ADMIN", "BOS", "SUPER_ADMIN"];
const ASSIGNEE_ROLES = ["PM", "SE", "TEKNISI", "SUPER_ADMIN"];

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly projects: ProjectsService,
  ) {}

  private async projectOf(projectId: number) {
    const project = await this.prisma.main.project.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException("Project tidak ditemukan");
    return project;
  }

  /** SE/Teknisi hanya melihat task miliknya, tetapi induknya tetap ditampilkan sebagai kerangka (PRD: L tugasnya). */
  private pruneTree<T extends { id: number; parentId: number | null; assigneeId: number | null }>(
    nodes: T[],
    userId: number,
    isManager: boolean,
  ): (T & { children: (T & { children: unknown[] })[] })[] {
    const childrenOf = (parentId: number | null) => nodes.filter((n) => n.parentId === parentId);
    const walk = (parentId: number | null): (T & { children: unknown[] })[] => {
      const out: (T & { children: unknown[] })[] = [];
      for (const node of childrenOf(parentId)) {
        const kids = walk(node.id);
        if (isManager || node.assigneeId === userId || kids.length) {
          out.push({ ...node, children: kids });
        }
      }
      return out;
    };
    return walk(null) as never;
  }

  async tree(projectId: number, _user: RequestUser) {
    await this.projectOf(projectId);
    const rows = await this.prisma.main.task.findMany({
      where: { projectId },
      include: {
        project: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true, role: true } },
        parent: { select: { id: true, name: true } },
      },
      orderBy: { id: "asc" as const },
    });
    const ordered: typeof rows = [];
    const visited = new Set<number>();
    const walk = (parentId: number | null) => {
      for (const r of rows) {
        if (r.parentId === parentId && !visited.has(r.id)) {
          visited.add(r.id);
          ordered.push(r);
          walk(r.id);
        }
      }
    };
    walk(null);
    for (const r of rows) {
      if (!visited.has(r.id)) ordered.push(r);
    }
    const items = await this.hydrateImages(ordered);
    return { projectId, items, total: items.length };
  }

  async listAll(user: RequestUser) {
    const isManager = MANAGER_ROLES.includes(user.role);
    const where = isManager
      ? {}
      : {
          assigneeId: user.id,
        };
    const rows = await this.prisma.main.task.findMany({
      where,
      include: {
        project: { select: { id: true, name: true, picId: true } },
        assignee: { select: { id: true, name: true, role: true } },
        parent: { select: { id: true, name: true } },
      },
      orderBy: [{ projectId: "desc" }, { id: "asc" }],
      take: 500,
    });
    const items = await this.hydrateImages(rows);
    return { items, total: items.length };
  }

  async get(id: number, user: RequestUser) {
    const task = await this.prisma.main.task.findUnique({
      where: { id },
      include: {
        project: { select: { id: true, name: true, picId: true, status: true } },
        assignee: { select: { id: true, name: true, role: true } },
        parent: { select: { id: true, name: true } },
        children: { include: { assignee: { select: { id: true, name: true } } } },
        requirements: { include: { product: { select: { id: true, sku: true, name: true, unit: true } } } },
      },
    });
    if (!task) throw new NotFoundException("Task tidak ditemukan");
    if (
      !["SUPER_ADMIN", "ADMIN", "BOS", "PM"].includes(user.role) &&
      task.assigneeId !== user.id &&
      task.project.picId !== user.id
    ) {
      throw new ForbiddenException("Anda tidak punya akses ke task ini");
    }
    const [hydrated] = await this.hydrateImages([task]);
    return hydrated;
  }

  private async assertParent(projectId: number, parentId?: number | null, currentTaskId?: number) {
    if (!parentId) return;
    const parent = await this.prisma.main.task.findUnique({ where: { id: parentId } });
    if (!parent) throw new NotFoundException("Task induk tidak ditemukan");
    if (parent.projectId !== projectId) throw new BadRequestException("Task induk bukan milik project ini");
    if (currentTaskId !== undefined) {
      if (parentId === currentTaskId) {
        throw new BadRequestException("Task tidak bisa jadi induk dirinya sendiri");
      }
      // Cegah siklus parent-child: pastikan parentId bukan keturunan dari currentTaskId
      let cursor: number | null = parent.parentId;
      const seen = new Set<number>([parentId]);
      while (cursor !== null) {
        if (cursor === currentTaskId) {
          throw new BadRequestException("Task induk tidak boleh merupakan sub-tugas dari tugas ini");
        }
        if (seen.has(cursor)) break;
        seen.add(cursor);
        const anc = await this.prisma.main.task.findUnique({
          where: { id: cursor },
          select: { parentId: true },
        });
        cursor = anc?.parentId ?? null;
      }
    }
  }

  private async assertAssignee(userId: number) {
    const user = await this.prisma.main.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException("PIC task tidak ditemukan");
    return user;
  }

  private canManageDeadline(user: RequestUser): boolean {
    return can(user.role, "projects", "C");
  }

  async create(projectId: number, dto: TaskDto, user: RequestUser) {
    const project = await this.projectOf(projectId);
    await this.assertParent(projectId, dto.parentId);
    if (dto.assigneeId !== undefined) await this.assertAssignee(dto.assigneeId);
    if (dto.dueDate && !this.canManageDeadline(user)) {
      throw new ForbiddenException("Hanya peran yang memiliki akses buat proyek (seperti PM) yang dapat mengatur tenggat waktu tugas");
    }

    const task = await this.prisma.main.task.create({
      data: {
        projectId,
        parentId: dto.parentId,
        name: dto.name || "Tugas Baru",
        description: dto.description ?? null,
        assigneeId: dto.assigneeId ?? user.id,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        priority: dto.priority,
        status: (dto.status as any) ?? "TODO",
        progress: dto.status === "DONE" ? 100 : (dto.progress ?? 0),
        needsPurchase: dto.needsPurchase ?? false,
        bahpFileId: dto.bahpFileId,
        bastFileId: dto.bastFileId,
        doFileId: dto.doFileId,
      },
      include: {
        project: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true, role: true } },
        parent: { select: { id: true, name: true } },
      },
    });
    await this.attachFiles(task.id, dto);

    await this.audit.log({
      actor: user,
      action: "BUAT_TASK",
      entityType: "task",
      entityId: task.id,
      detail: `${project.name} — ${task.name}`,
    });
    if (task.assigneeId && task.assigneeId !== user.id) {
      await this.notifications.notify({
        userIds: [task.assigneeId],
        kind: "TUGAS",
        text: `Task baru: ${task.name} (${project.name})`,
        href: `/projects/${projectId}/tasks/${task.id}`,
      });
    }
    await this.projects.recomputeProgress(projectId);
    this.notifications.dataChange("tasks", "create", task.id);
    this.notifications.dataChange("projects", "update", projectId);
    const [hydrated] = await this.hydrateImages([task]);
    return hydrated;
  }

  async update(id: number, dto: TaskDto, user: RequestUser) {
    const task = await this.prisma.main.task.findUnique({ where: { id }, include: { project: true } });
    if (!task) throw new NotFoundException("Task tidak ditemukan");
    await this.assertParent(task.projectId, dto.parentId ?? null, id);
    if (dto.assigneeId !== undefined && dto.assigneeId !== task.assigneeId) {
      await this.assertAssignee(dto.assigneeId);
    }

    if (dto.dueDate !== undefined) {
      const oldIso = task.dueDate ? task.dueDate.toISOString().slice(0, 10) : "";
      const nextIso = dto.dueDate ? new Date(dto.dueDate).toISOString().slice(0, 10) : "";
      if (nextIso !== oldIso && !this.canManageDeadline(user)) {
        throw new ForbiddenException("Hanya peran yang memiliki akses buat proyek (seperti PM) yang dapat mengatur tenggat waktu tugas");
      }
    }

    const proofId = dto.proofFileId ?? dto.bastFileId ?? dto.fileId;
    if (dto.status === "DONE") {
      const hasProof = proofId ?? task.bastFileId;
      if (!hasProof) {
        throw new BadRequestException("Bukti selesai tugas (foto/dokumen) wajib dilampirkan sebelum status dapat diubah menjadi DONE");
      }
    }

    const nextProgress =
      dto.progress !== undefined
        ? dto.progress
        : dto.status === "DONE"
          ? 100
          : dto.status === "IN_PROGRESS" && task.progress === 100
            ? 50
            : dto.status === "TODO"
              ? 0
              : task.progress;

    const updated = await this.prisma.main.task.update({
      where: { id },
      data: {
        name: dto.name ?? task.name,
        description: dto.description !== undefined ? dto.description : task.description,
        completionNote:
          dto.completionNote !== undefined
            ? dto.completionNote.trim() || null
            : task.completionNote,
        parentId: dto.parentId !== undefined ? dto.parentId : task.parentId,
        assigneeId: dto.assigneeId !== undefined ? dto.assigneeId : task.assigneeId,
        dueDate: dto.dueDate !== undefined ? (dto.dueDate ? new Date(dto.dueDate) : null) : task.dueDate,
        priority: dto.priority ?? task.priority,
        ...(dto.status ? { status: dto.status as any } : {}),
        progress: nextProgress,
        needsPurchase: dto.needsPurchase ?? task.needsPurchase,
        bahpFileId: dto.bahpFileId ?? task.bahpFileId,
        bastFileId: proofId ?? task.bastFileId,
        doFileId: dto.doFileId ?? task.doFileId,
      },
      include: {
        project: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true, role: true } },
        parent: { select: { id: true, name: true } },
      },
    });
    await this.attachFiles(id, dto);

    await this.audit.log({
      actor: user,
      action: "UBAH_TASK",
      entityType: "task",
      entityId: id,
      detail: updated.name,
    });
    if (updated.assigneeId && updated.assigneeId !== task.assigneeId && updated.assigneeId !== user.id) {
      await this.notifications.notify({
        userIds: [updated.assigneeId],
        kind: "TUGAS",
        text: `Task ditugaskan ke Anda: ${updated.name}`,
        href: `/projects/${updated.projectId}/tasks/${id}`,
      });
    }
    await this.projects.recomputeProgress(updated.projectId);
    this.notifications.dataChange("tasks", "update", updated.id);
    this.notifications.dataChange("projects", "update", updated.projectId);
    const [hydrated] = await this.hydrateImages([updated]);
    return hydrated;
  }

  /** PRD #2 (status manual) — DONE otomatis progres 100. */
  async setStatus(id: number, dto: TaskStatusDto, user: RequestUser) {
    const task = await this.prisma.main.task.findUnique({ where: { id }, include: { project: true } });
    if (!task) throw new NotFoundException("Task tidak ditemukan");

    const proofFileId = dto.proofFileId ?? dto.bastFileId ?? dto.fileId;
    if (dto.status === "DONE") {
      const hasProof = proofFileId ?? task.bastFileId;
      if (!hasProof) {
        throw new BadRequestException("Bukti selesai tugas (foto/dokumen) wajib dilampirkan sebelum status dapat diubah menjadi DONE");
      }
    }

    if (proofFileId) {
      await this.prisma.main.file.update({
        where: { id: proofFileId },
        data: { refType: "task-proof", refId: String(id) },
      }).catch(() => {});
    }

    const nextNote =
      dto.completionNote !== undefined ? dto.completionNote : dto.note;
    const progress = dto.status === "DONE" ? 100 : (dto.progress ?? task.progress);
    const updated = await this.prisma.main.task.update({
      where: { id },
      data: {
        status: dto.status as any,
        progress,
        ...(proofFileId ? { bastFileId: proofFileId } : {}),
        ...(nextNote !== undefined
          ? { completionNote: nextNote.trim() || null }
          : {}),
      },
      include: {
        project: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true, role: true } },
      },
    });
    await this.audit.log({
      actor: user,
      action: "UBAH_STATUS_TASK",
      entityType: "task",
      entityId: id,
      detail: `${task.name}: ${task.status} → ${dto.status} (${progress}%)${dto.note ? ` — ${dto.note}` : ""}`,
    });
    if (task.project.picId !== user.id && (dto.status === "DONE" || dto.status === "BLOCKED")) {
      await this.notifications.notify({
        userIds: [task.project.picId],
        kind: "TUGAS",
        text: `Task ${dto.status}: ${task.name} (${task.project.name})`,
        href: `/projects/${task.projectId}/tasks/${id}`,
      });
    }
    await this.projects.recomputeProgress(task.projectId);
    this.notifications.dataChange("tasks", "status", updated.id);
    this.notifications.dataChange("projects", "update", task.projectId);
    return updated;
  }

  /** PRD #17: Admin memindahkan task ke orang lain. */
  async reassign(id: number, dto: AssignDto, user: RequestUser) {
    if (!["SUPER_ADMIN", "ADMIN", "BOS", "PM"].includes(user.role)) {
      throw new ForbiddenException("Hanya Admin, Bos, atau PM yang boleh memindahkan task");
    }
    const task = await this.prisma.main.task.findUnique({ where: { id } });
    if (!task) throw new NotFoundException("Task tidak ditemukan");
    const target = await this.assertAssignee(dto.userId);
    const updated = await this.prisma.main.task.update({
      where: { id },
      data: { assigneeId: dto.userId },
      include: {
        project: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true, role: true } },
      },
    });
    await this.audit.log({
      actor: user,
      action: "REASSIGN_TASK",
      entityType: "task",
      entityId: id,
      detail: `${task.name} → ${target.name}`,
    });
    if (dto.userId !== user.id) {
      await this.notifications.notify({
        userIds: [dto.userId],
        kind: "TUGAS",
        text: `Task dipindahkan ke Anda: ${task.name}`,
        href: `/projects/${task.projectId}/tasks/${id}`,
      });
    }
    this.notifications.dataChange("tasks", "update", updated.id);
    return updated;
  }

  async remove(id: number, _user: RequestUser) {
    const task = await this.prisma.main.task.findUnique({ where: { id }, include: { project: true } });
    if (!task) throw new NotFoundException("Task tidak ditemukan");
    await this.prisma.main.$transaction(async (tx) => {
      await tx.projectRequirement.updateMany({ where: { taskId: id }, data: { taskId: null } });
      await tx.task.updateMany({ where: { parentId: id }, data: { parentId: task.parentId } });
      await tx.task.delete({ where: { id } });
    });
    await this.projects.recomputeProgress(task.projectId);
    this.notifications.dataChange("tasks", "delete", id);
    this.notifications.dataChange("projects", "update", task.projectId);
    return { id, deleted: true };
  }

  private async canModify(_assigneeId: number | null, _picId: number, _user: RequestUser) {
    return true;
  }

  private async hydrateImages<T extends { id: number }>(
    tasks: T[],
  ): Promise<(T & { imageFiles: { id: number; originalName: string; mimeType: string; size: number }[]; imageFileIds: number[] })[]> {
    if (!tasks.length || !this.prisma.main.file?.findMany) {
      return tasks.map((t) => ({ ...t, imageFiles: [], imageFileIds: [] }));
    }
    const refIds = tasks.map((t) => String(t.id));
    const files = await this.prisma.main.file.findMany({
      where: { refType: "task-image", refId: { in: refIds }, deletedAt: null },
      select: { id: true, refId: true, originalName: true, mimeType: true, size: true },
      orderBy: { id: "asc" },
    });
    const byTask = new Map<string, { id: number; originalName: string; mimeType: string; size: number }[]>();
    for (const f of files) {
      if (!f.refId) continue;
      const list = byTask.get(f.refId) ?? [];
      list.push({ id: f.id, originalName: f.originalName, mimeType: f.mimeType, size: f.size });
      byTask.set(f.refId, list);
    }
    return tasks.map((t) => {
      const imageFiles = byTask.get(String(t.id)) ?? [];
      return { ...t, imageFiles, imageFileIds: imageFiles.map((f) => f.id) };
    });
  }

  private async attachFiles(taskId: number, dto: TaskDto) {
    const map: [number | undefined, string][] = [
      [dto.bahpFileId, "task-bahp"],
      [dto.bastFileId, "task-bast"],
      [dto.proofFileId ?? dto.fileId, "task-proof"],
      [dto.doFileId, "task-do"],
    ];
    for (const [fileId, refType] of map) {
      if (fileId) {
        await this.prisma.main.file.update({ where: { id: fileId }, data: { refType, refId: String(taskId) } }).catch(() => {});
      }
    }
    if (dto.imageFileIds !== undefined) {
      const uniqueIds = Array.from(new Set(dto.imageFileIds.filter((n) => Number.isInteger(n) && n > 0)));
      if (this.prisma.main.file?.updateMany) {
        // Lepas relasi gambar lama yang dihapus user saat edit tugas
        await this.prisma.main.file.updateMany({
          where: {
            refType: "task-image",
            refId: String(taskId),
            ...(uniqueIds.length ? { id: { notIn: uniqueIds } } : {}),
          },
          data: { refType: null, refId: null },
        }).catch(() => {});
        if (uniqueIds.length) {
          await this.prisma.main.file.updateMany({
            where: { id: { in: uniqueIds } },
            data: { refType: "task-image", refId: String(taskId) },
          }).catch(() => {});
        }
      }
    }
  }
}
