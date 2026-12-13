import type { NextRequest } from "next/server";
import { objectivePracticeApi } from "@/lib/objectivePracticeApi";

export function GET(request: NextRequest) {
  return objectivePracticeApi(request, "student");
}
