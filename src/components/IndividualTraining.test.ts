import { afterEach, expect, it, vi } from "vitest";
import type { Pick } from "@/lib/archiveShared";
import { individualRows } from "./IndividualTraining";

const choice: Pick = {
  kind: "choice", problemId: 10, caseIndex: 2, submissionId: 9, practiceId: 4, position: 2,
  title: "单选", reason: "曾经答错", category: "表达式", difficulty: "基础", level: 1, topics: [],
};
const judge: Pick = { ...choice, kind: "judge", caseIndex: 3, title: "判断" };
const rules = { operator: "teacher-9", filters: { type: "judge" }, locks: ["10-2"] };
const generate = () => individualRows(1, [choice, judge], [{ id: 2, username: "小明" }], rules,
  vi.fn(), new AbortController().signal);

afterEach(() => { vi.unstubAllGlobals(); });

it("preserves the selected kind for unlocked slots in a mixed objective paper", async () => {
  const next = { ...judge, problemId: 18, submissionId: 22 };
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    const query = new URL(url, "http://localhost").searchParams;
    expect(Object.fromEntries(query)).toMatchObject({ type: "judge", size: "1", studentId: "2", omit: '["10-2"]' });
    expect(new Headers(init.headers).get("X-OJ-Staff")).toBe("teacher-9");
    return Response.json({ suggested: [next] });
  });
  vi.stubGlobal("fetch", fetcher);
  const [first, second] = await generate();
  expect(first.items).toEqual([choice, judge]);
  expect(second.items).toEqual([
    { ...choice, submissionId: 0, practiceId: undefined, position: undefined, reason: "统一锁定" }, next,
  ]);
  expect(fetcher).toHaveBeenCalledOnce();
});

it("names the recipient and stops the batch when the pool is too small", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ suggested: [] }));
  await expect(generate()).rejects.toThrow("小明 只有 1 道可用题，目标 2 道");
});
