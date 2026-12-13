import type { NextRequest } from "next/server";
import { objectivePracticeApi } from "@/lib/objectivePracticeApi";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context) {
  return objectivePracticeApi(request, "student", Number((await context.params).id));
}

export async function POST(request: NextRequest, context: Context) {
  return objectivePracticeApi(request, "student", Number((await context.params).id));
}
