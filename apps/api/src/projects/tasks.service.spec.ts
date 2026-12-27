import { describe, it, expect, vi } from "vitest";
import { TasksService } from "./tasks.service.js";
import type { RequestUser } from "../common/decorators/current-user.decorator.js";

function makeService() {
  const taskUpdate = vi.fn().mockImplementation(async ({ data }) => ({
    id: 10,
    projectId: 1,
    name: "Setup SMTP",
    status: data.status ?? "DONE",
    progress: data.progress ?? 100,
    bastFileId: data.bastFileId ?? 96,
    completionNote: data.completionNote ?? null,
    project: { id: 1, name: "Speed Retrofit" },
    assignee: { id: 5, name: "Rizky", role: "TEKNISI" },
  }));

  const prisma = {
    main: {
      task: {
        findUnique: vi.fn().mockResolvedValue({
          id: 10,
          projectId: 1,
          parentId: null,
          name: "Setup SMTP",
          description: null,
          completionNote: null,
          assigneeId: 5,
          dueDate: null,
          priority: "SEDANG",
          status: "IN_PROGRESS",
          progress: 50,
          needsPurchase: false,
          bahpFileId: null,
          bastFileId: null,
          doFileId: null,
          project: { id: 1, name: "Speed Retrofit", picId: 2 },
        }),
        update: taskUpdate,
      },
      file: {
        update: vi.fn().mockResolvedValue({}),
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
    },
  };

  const audit = { log: vi.fn().mockResolvedValue(undefined) };
  const notifications = {
    notify: vi.fn().mockResolvedValue(undefined),
    dataChange: vi.fn(),
  };
  const projects = {
    recomputeProgress: vi.fn().mockResolvedValue(undefined),
  };

  const svc = new TasksService(
    prisma as never,
    audit as never,
    notifications as never,
    projects as never,
  );
  return { svc, taskUpdate, prisma };
}

const pmUser: RequestUser = {
  id: 2,
  email: "pm@akuntra.co.id",
  name: "PM Iyan",
  role: "PM",
};

describe("TasksService completionNote", () => {
  it("menyimpan note ke completionNote saat setStatus DONE", async () => {
    const { svc, taskUpdate } = makeService();
    const res = await svc.setStatus(
      10,
      { status: "DONE", proofFileId: 96, note: "Sudah dites normal di server" },
      pmUser,
    );

    expect(taskUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 10 },
        data: expect.objectContaining({
          status: "DONE",
          progress: 100,
          bastFileId: 96,
          completionNote: "Sudah dites normal di server",
        }),
      }),
    );
    expect(res.completionNote).toBe("Sudah dites normal di server");
  });

  it("menyimpan completionNote saat update tugas", async () => {
    const { svc, taskUpdate } = makeService();
    const res = await svc.update(
      10,
      {
        status: "DONE",
        proofFileId: 96,
        completionNote: "  Dokumentasi terlampir  ",
      },
      pmUser,
    );

    expect(taskUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 10 },
        data: expect.objectContaining({
          completionNote: "Dokumentasi terlampir",
        }),
      }),
    );
    expect(res.completionNote).toBe("Dokumentasi terlampir");
  });

  it("menautkan dan menyinkronkan multiple imageFileIds saat update tugas", async () => {
    const { svc, prisma } = makeService();
    prisma.main.file.findMany.mockResolvedValueOnce([
      { id: 201, refId: "10", originalName: "foto-1.jpg", mimeType: "image/jpeg", size: 12000 },
      { id: 202, refId: "10", originalName: "foto-2.png", mimeType: "image/png", size: 24000 },
    ]);

    const res = await svc.update(10, { imageFileIds: [201, 202, 201] }, pmUser);

    expect(prisma.main.file.updateMany).toHaveBeenCalledWith({
      where: { refType: "task-image", refId: "10", id: { notIn: [201, 202] } },
      data: { refType: null, refId: null },
    });
    expect(prisma.main.file.updateMany).toHaveBeenCalledWith({
      where: { id: { in: [201, 202] } },
      data: { refType: "task-image", refId: "10" },
    });
    expect(res.imageFileIds).toEqual([201, 202]);
    expect(res.imageFiles).toHaveLength(2);
  });
});
