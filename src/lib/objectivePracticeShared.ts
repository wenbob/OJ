import type { PublicObjectiveItem } from "./objectiveProblem";

export type PracticeSource = {
  submissionId: number;
  problemId?: number;
  caseIndex: number;
  practiceId?: number;
  position?: number;
  title?: string;
};

export type PracticeMode = "review" | "quiz";
export type PracticeStudent = { id: number; username: string };

export type PracticeDraft = {
  studentId: number;
  studentIds: number[];
  title: string;
  note: string;
  mode: PracticeMode;
  dueAt: string | null;
  items: PracticeSource[];
};

export type IndividualPracticeDraft = Omit<PracticeDraft, "items"> & {
  individual: { studentId: number; items: PracticeSource[] }[];
};

export type PracticePreview = {
  revision: string;
  students: PracticeStudent[];
  items: Array<PublicObjectiveItem & { problemTitle: string; itemNumber: number }>;
  totalScore: number;
  duplicateCount: number;
};

export type PracticeInfo = {
  id: number;
  title: string;
  mode: PracticeMode;
  itemCount: number;
  totalScore: number;
  createdAt: string;
  dueAt: string | null;
};

export type PracticeProgress = {
  attemptCount: number;
  correctCount: number;
  score: number;
  completedAt: string | null;
  lastSubmittedAt: string | null;
};

export type PracticeAttempt = {
  attemptNumber: number;
  answers: string[];
  correct: boolean[];
  score: number;
  correctCount: number;
  createdAt: string;
};

export type PracticeDetail = PracticeInfo & PracticeProgress & {
  note: string;
  items: PublicObjectiveItem[];
  attempts: PracticeAttempt[];
  paused: boolean;
  overdue: boolean;
};

export type PracticeReport = PracticeInfo & {
  students: Array<PracticeStudent & PracticeProgress & { latest: PracticeAttempt | null }>;
  items: PracticePreview["items"];
};

export const practiceLabels = { review: "客观题复习单", quiz: "客观题小测" } as const;

export function practiceDate(iso: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(new Date(iso));
}
