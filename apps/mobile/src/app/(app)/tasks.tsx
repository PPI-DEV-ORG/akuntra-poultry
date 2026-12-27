import * as React from "react";
import { View } from "react-native";
import { PageHeader, Panel } from "@/components/akuntra/basics";
import { useApp } from "@/store/app-store";
import { compareDesc } from "@/lib/format";
import { FilterBar } from "@/components/akuntra/data-table";
import { TaskDetailDialog } from "@/modules/task/task-detail-dialog";
import { CompleteTaskDialog } from "@/modules/task/complete-task-dialog";
import {
  TaskBoardView,
  TaskViewToggle,
  taskProgressForStatus,
  type TaskViewMode,
} from "@/modules/task/task-board-view";
import { type Row } from "@/constants/modules";

export default function TasksScreen() {
  const { data, user, patchRow, toast } = useApp();

  const [q, setQ] = React.useState("");
  const [filterStatus, setFilterStatus] = React.useState("");
  const [view, setView] = React.useState<TaskViewMode>("kanban");
  const [detailTask, setDetailTask] = React.useState<Row | null>(null);
  const [completeTask, setCompleteTask] = React.useState<Row | null>(null);

  const s = q.trim().toLowerCase();
  const isManager = ["super_admin", "admin", "bos", "pm"].includes(user?.role?.toLowerCase() || "");
  const tasks = data.tasks
    .filter((t) => {
      if (isManager) return true;
      const userName = (user?.name || "").toLowerCase();
      const pic = String(t.pic || "").toLowerCase();
      const assigneeId = (t as any).assigneeId || (t as any).assignee?.id;
      return (assigneeId && Number(assigneeId) === Number(user?.id)) || (pic && userName && pic.includes(userName));
    })
    .filter((t) => !filterStatus || t.status === filterStatus)
    .filter((t) => !s || `${t.nama} ${t.project} ${t.pic}`.toLowerCase().includes(s))
    .sort(compareDesc);

  async function handleChangeTaskStatus(t: Row, nextStatus: string) {
    const hasProof = Boolean((t as any).bastFileId || (t as any).proofFileId);
    if (nextStatus === "DONE" && !hasProof) {
      setCompleteTask(t);
      return;
    }
    await patchRow("tasks", t.id, { status: nextStatus, progres: taskProgressForStatus(nextStatus) });
    toast(`Status tugas diubah ke ${nextStatus}`);
  }

  return (
    <View className="gap-5">
      <PageHeader
        title="Daftar Tugas (Tasks)"
        subtitle="Pelacakan progres pekerjaan teknis dan software engineering"
        action={
          <TaskViewToggle
            view={view}
            onView={(next) => {
              setView(next);
              if (next === "kanban") setFilterStatus("");
            }}
          />
        }
      />

      <FilterBar
        search={q}
        onSearch={setQ}
        placeholder="Cari tugas, proyek, atau PIC..."
        statuses={view === "daftar" ? ["TODO", "IN PROGRESS", "PENDING", "TESTED", "DONE", "REJECTED", "BLOCKED"] : undefined}
        status={view === "daftar" ? filterStatus : undefined}
        onStatus={view === "daftar" ? setFilterStatus : undefined}
      />

      {view === "kanban" ? (
        <TaskBoardView
          tasks={tasks}
          allTasks={data.tasks}
          view="kanban"
          showProject
          onSelectTask={setDetailTask}
          onChangeStatus={handleChangeTaskStatus}
          emptyText="Belum ada tugas."
        />
      ) : (
        <Panel title={`Daftar Tugas (${tasks.length})`} subtitle="Struktur induk & sub-tugas · ketuk kartu untuk melihat atau mengubah detail">
          <TaskBoardView
            tasks={tasks}
            allTasks={data.tasks}
            view="daftar"
            showProject
            onSelectTask={setDetailTask}
            onChangeStatus={handleChangeTaskStatus}
            emptyText="Belum ada tugas."
          />
        </Panel>
      )}
      <TaskDetailDialog
        task={detailTask ? (data.tasks.find((t) => String(t.id) === String(detailTask.id)) ?? detailTask) : null}
        open={!!detailTask}
        onOpenChange={(v) => !v && setDetailTask(null)}
        onSelectTask={setDetailTask}
        onSaved={(updated) => setDetailTask(updated)}
      />
      <CompleteTaskDialog
        task={completeTask ? ((data.tasks ?? []).find((t) => String(t.id) === String(completeTask.id)) ?? completeTask) : null}
        open={!!completeTask}
        onOpenChange={(v) => !v && setCompleteTask(null)}
      />
    </View>
  );
}
