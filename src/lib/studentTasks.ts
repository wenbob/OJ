import { getAssignmentProgress } from "./learningAssignments";
import { pendingPracticeSummary } from "./objectivePractice";
import type { PracticeMode } from "./objectivePracticeShared";
import { prisma } from "./prisma";
import { getServerNow } from "./serverTime";
import { getAssignmentPublisherLabel, type PendingAssignmentReminderItem } from "./studentAssignmentReminder";

export type StudentTask = {
  mode: "programming" | PracticeMode;
  id: number;
  title: string;
  dueAt: Date | null;
  overdue: boolean;
  itemCount: number;
  completedCount: number;
  pendingCount: number;
  correctionCount: number;
  needsCorrection: boolean;
};

function deadlineOrder(a: { dueAt: Date | null }, b: { dueAt: Date | null }, now: number) {
  if (!a.dueAt || !b.dueAt) return Number(!a.dueAt) - Number(!b.dueAt);
  const left = a.dueAt.getTime();
  const right = b.dueAt.getTime();
  // 编程专项逾期仍可补做，排在尚未到期的任务后、无期限任务前。
  return Number(left <= now) - Number(right <= now) || left - right;
}

export async function getStudentTasks(studentId: number, includeHistory = false) {
  const now = getServerNow();
  const [assignments, practices] = await Promise.all([
    prisma.learningAssignment.findMany({
      where: {
        studentId,
        ...(!includeHistory && { status: "active", problems: { some: { completedAt: null } } }),
      },
      select: {
        id: true, title: true, status: true, dueAt: true, updatedAt: true,
        createdBy: { select: { role: true, username: true } },
        problems: { select: { completedAt: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }),
    pendingPracticeSummary(studentId, new Date(now)),
  ]);
  const rows = assignments.map(assignment => ({
    ...assignment,
    progress: getAssignmentProgress(assignment.problems),
    overdue: Boolean(assignment.dueAt && assignment.dueAt.getTime() <= now),
  }));
  const active = rows
    .filter(row => row.status === "active" && row.progress.problemCount > 0 && !row.progress.completed)
    .sort((a, b) => deadlineOrder(a, b, now));
  const reminderItems: PendingAssignmentReminderItem[] = active.map(row => ({
    completedCount: row.progress.completedCount,
    dueAt: row.dueAt?.toISOString() ?? null,
    id: row.id,
    problemCount: row.progress.problemCount,
    publisherLabel: getAssignmentPublisherLabel(row.createdBy),
    title: row.title,
    updatedAt: row.updatedAt.toISOString(),
  }));

  const next: StudentTask[] = (practices ?? []).map(row => ({
    mode: row.mode, id: row.id, title: row.title, dueAt: row.dueAt, overdue: false,
    itemCount: row.itemCount, completedCount: row.correctCount, pendingCount: row.pendingCount,
    correctionCount: row.correctionCount, needsCorrection: row.attemptCount > 0,
  }));
  const first = active[0];
  if (first) {
    next.push({
      mode: "programming", id: first.id, title: first.title, dueAt: first.dueAt, overdue: first.overdue,
      itemCount: first.progress.problemCount, completedCount: first.progress.completedCount, pendingCount: active.length,
      correctionCount: 0, needsCorrection: false,
    });
  }
  next.sort((a, b) => deadlineOrder(a, b, now));
  return {
    active,
    completed: rows.filter(row => row.status === "active" && row.progress.completed),
    archived: rows.filter(row => row.status === "archived"),
    next,
    total: next.reduce((n, task) => n + task.pendingCount, 0),
    reminderItems,
    examBlocked: practices === null,
  };
}

export type StudentTasks = Awaited<ReturnType<typeof getStudentTasks>>;
