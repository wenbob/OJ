export const learningLevels = ["一级", "二级", "三级", "四级", "五级", "六级", "七级", "八级"] as const;
export const labelBatchLimit = 100;

export type LearningStage = {
  id: number;
  level: number;
  startDate: string;
  endDate: string | null;
  revision: number;
  canEdit: boolean;
  creator: string | null;
};

export type StageSuggestion = {
  startDate: string;
  endDate: string;
  level: number;
  count: number;
  total: number;
};

export type LearningStageData = {
  stages: LearningStage[];
  suggestions: StageSuggestion[];
  today: string;
  unmarkedDays: number;
};

export type LearningLabelDraft = {
  problemId: number;
  itemNumber: number;
  level: number | null;
  topics: string[];
  revision: number;
  fingerprint: string;
};

export type LabelReviewRow = LearningLabelDraft & {
  title: string;
  category: string;
  preview: string;
  kind: "programming" | "objective" | "choice" | "judge";
  state: "new" | "reviewed" | "stale";
  suggestedLevel: number | null;
  suggestedTopics: string[];
};

