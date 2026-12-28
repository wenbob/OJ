import { prisma } from "@/lib/prisma";

// Only a confirmed, currently active stage affects the wording. No student
// identity or stage number is sent to the provider.
export async function getPracticeApproach(studentId: number, now = new Date()) {
  const today = new Date(now.getTime() + 8 * 3600_000).toISOString().slice(0, 10);
  const stage = await prisma.studentLearningStage.findFirst({
    where: {
      studentId, startDate: { lte: today },
      OR: [{ endDate: null }, { endDate: { gte: today } }],
    },
    orderBy: [{ startDate: "desc" }, { id: "desc" }],
    select: { level: true },
  });
  return practiceApproachForLevel(stage?.level);
}

export function practiceApproachForLevel(level?: number | null) {
  if (level === 1) return "beginner";
  if (level === 2 || level === 3) return "walkthrough";
  if (level && level >= 4 && level <= 8) return "technical";
  return "plain";
}
