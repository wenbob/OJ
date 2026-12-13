import type { NextRequest } from "next/server";
import { changeLearningStage, getLearningStages } from "@/lib/learningStages";
import { labelBody, labelFailure, labelJson } from "@/lib/learningLabelValidation";
import { prisma } from "@/lib/prisma";
import { requireStaffApiUser } from "@/lib/staffAccess";

export async function GET(request: NextRequest) {
  const auth = await requireStaffApiUser(request);
  if (auth.response) return auth.response;
  try {
    const studentId = Number(request.nextUrl.searchParams.get("studentId"));
    return labelJson(await getLearningStages(prisma, auth.user, studentId));
  } catch (error) {
    return labelFailure(error);
  }
}

async function change(request: NextRequest, remove: boolean) {
  const auth = await requireStaffApiUser(request);
  if (auth.response) return auth.response;
  try {
    const body = await labelBody(request);
    await prisma.$transaction((tx) => changeLearningStage(tx, auth.user, body, remove));
    return labelJson({ ok: true });
  } catch (error) {
    return labelFailure(error);
  }
}

export function POST(request: NextRequest) {
  return change(request, false);
}

export function DELETE(request: NextRequest) {
  return change(request, true);
}

