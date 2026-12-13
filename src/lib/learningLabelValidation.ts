import { NextResponse } from "next/server";
import { PayloadTooLargeError, REQUEST_LIMITS, readJsonWithLimit } from "./requestLimits";

export class LearningLabelError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function labelJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function labelFailure(error: unknown) {
  if (error instanceof LearningLabelError) return labelJson({ error: error.message }, error.status);
  if (error instanceof PayloadTooLargeError) return labelJson({ error: error.message }, 413);
  if (error instanceof Error && error.message.includes("LEARNING_STAGE_OVERLAP")) {
    return labelJson({ error: "时间与已有阶段重叠，请调整起止日期。" }, 409);
  }
  return labelJson({ error: "暂时无法处理，请刷新后再试。" }, 500);
}

export async function labelBody(request: Request) {
  try {
    return asRecord(await readJsonWithLimit(request, REQUEST_LIMITS.smallJsonBytes));
  } catch (error) {
    if (error instanceof PayloadTooLargeError) throw error;
    throw new LearningLabelError("请求格式不合法");
  }
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new LearningLabelError("请求格式不合法");
  return value as Record<string, unknown>;
}

export function integer(value: unknown, name: string, min = 1, max = 2_147_483_647) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new LearningLabelError(name + "不合法");
  }
  return value;
}

