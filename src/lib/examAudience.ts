import type { Prisma } from "@prisma/client";

export const EXAM_AUDIENCE_LIMIT = 100;

// Exams created before the audience feature have no row. An empty restricted
// roster (for example after account deletion) must stay closed.
export function studentExamAccess(studentId: number) {
  return {
    OR: [
      { audience: null },
      { audience: { is: { restricted: false } } },
      { audience: { is: { restricted: true, members: { some: { studentId } } } } },
    ],
  } satisfies Prisma.ExamWhereInput;
}

// Keep non-exam submissions and historical entries without an exam relation.
export function studentSubmissionAccess(userId: number) {
  return {
    userId,
    OR: [{ examId: null }, { exam: studentExamAccess(userId) }],
  } satisfies Prisma.SubmissionWhereInput;
}

export const audienceSummary = {
  select: {
    restricted: true,
    revision: true,
    _count: { select: { members: { where: { student: { role: "student" } } } } },
  },
} satisfies Prisma.Exam$audienceArgs;

export const audienceDetails = {
  select: {
    restricted: true,
    revision: true,
    members: {
      where: { student: { role: "student" } },
      select: { student: { select: { id: true, username: true } } },
      orderBy: { studentId: "asc" },
    },
  },
} satisfies Prisma.Exam$audienceArgs;

export const audienceForUpdate = {
  select: {
    restricted: true,
    revision: true,
    members: { select: { studentId: true } },
  },
} satisfies Prisma.Exam$audienceArgs;

type CurrentAudience = Prisma.ExamAudienceGetPayload<typeof audienceForUpdate> | null;

export class ExamAudienceError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
  }
}

export function requireDistinctIds(value: unknown, label: string, max: number) {
  if (!Array.isArray(value) || value.length === 0 || value.length > max ||
      value.some((id) => !Number.isSafeInteger(id) || id <= 0 || id > 2147483647) ||
      new Set(value).size !== value.length) {
    throw new ExamAudienceError(`请选择 1–${max} ${label}，不能重复`);
  }
  return value as number[];
}

export function readExamAudience(body: unknown) {
  if (!body || typeof body !== "object") return null;
  if (!("audience" in body)) {
    if ("studentIds" in body || "audienceMode" in body) {
      throw new ExamAudienceError("请在考试范围中设置指定学生");
    }
    return null;
  }
  const { audience } = body;
  if (!audience || typeof audience !== "object") throw new ExamAudienceError("请设置考试范围");
  const { mode, studentIds, revision = 0 } = audience as Record<string, unknown>;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) {
    throw new ExamAudienceError("考试范围版本无效，请刷新后重试");
  }
  if (mode === "all" && Array.isArray(studentIds) && studentIds.length === 0) {
    return { restricted: false, studentIds: [] as number[], revision };
  }
  if (mode !== "selected") throw new ExamAudienceError("考试范围和学生名单不一致");
  return {
    restricted: true,
    studentIds: requireDistinctIds(studentIds, "名学生", EXAM_AUDIENCE_LIMIT),
    revision,
  };
}

export async function validateExamStudents(tx: Prisma.TransactionClient, studentIds: number[]) {
  const ids = requireDistinctIds(studentIds, "名学生", EXAM_AUDIENCE_LIMIT);
  const count = await tx.user.count({ where: { id: { in: ids }, role: "student" } });
  if (count !== ids.length) throw new ExamAudienceError("名单中有无效学生，请重新选择");
}

export async function validatePublishAudience(tx: Prisma.TransactionClient, current: CurrentAudience) {
  if (current?.restricted) await validateExamStudents(tx, current.members.map((m) => m.studentId));
}

export async function saveExamAudience(
  tx: Prisma.TransactionClient,
  examId: number,
  current: CurrentAudience,
  next: NonNullable<ReturnType<typeof readExamAudience>>,
) {
  if ((current?.revision ?? 0) !== next.revision) {
    throw new ExamAudienceError("考试范围已变化，请刷新后重新确认", 409);
  }
  if (next.restricted) await validateExamStudents(tx, next.studentIds);
  if (!current && !next.restricted) return;
  if (current) {
    const changed = await tx.examAudience.updateMany({
      where: { examId, revision: next.revision },
      data: { restricted: next.restricted, revision: { increment: 1 } },
    });
    if (changed.count !== 1) throw new ExamAudienceError("考试范围已变化，请刷新后重试", 409);
    await tx.examAudienceMember.deleteMany({ where: { examId } });
  } else {
    await tx.examAudience.create({ data: { examId, restricted: true } });
  }
  if (next.restricted) {
    await tx.examAudienceMember.createMany({
      data: next.studentIds.map((studentId) => ({ examId, studentId })),
    });
  }
}
