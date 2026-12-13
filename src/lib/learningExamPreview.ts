export type LearningExamPreview = {
  revision: string;
  problems: { problemId: number; title: string; itemCount: number; score: number }[];
  totalItems: number;
  totalScore: number;
  students: { id: number; username: string }[];
};
