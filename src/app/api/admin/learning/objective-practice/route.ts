import type { NextRequest } from "next/server";
import { objectivePracticeApi } from "@/lib/objectivePracticeApi";

export function GET(request: NextRequest) {
  return objectivePracticeApi(request, "staff");
}

export function POST(request: NextRequest) {
  return objectivePracticeApi(request, "staff");
}
