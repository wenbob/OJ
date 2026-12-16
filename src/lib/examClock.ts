export function getExamEndAt(startedAt: Date, durationMin: number | null) {
  if (!durationMin) return null;
  return new Date(startedAt.getTime() + durationMin * 60 * 1000);
}

export function isExamExpired({
  durationMin,
  now = new Date(),
  startedAt,
}: {
  durationMin: number | null;
  now?: Date;
  startedAt: Date;
}) {
  const endAt = getExamEndAt(startedAt, durationMin);
  return endAt ? now.getTime() >= endAt.getTime() : false;
}

export function isExamSubmissionOnTime({
  createdAt,
  durationMin,
  startedAt,
}: {
  createdAt: Date;
  durationMin: number | null;
  startedAt: Date;
}) {
  const endAt = getExamEndAt(startedAt, durationMin);
  return !endAt || createdAt.getTime() < endAt.getTime();
}
