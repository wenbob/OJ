import type { NextRequest } from "next/server";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { labelBody, labelFailure, labelJson } from "@/lib/learningLabelValidation";
import { listProblemLabels, parseLabelBatch, readLabelFilter, saveProblemLabels } from "@/lib/problemLearningLabels";

export async function GET(request: NextRequest) {
  const auth = await requireApiUser(request, "admin");
  if (auth.response) return auth.response;
  try {
    return labelJson(await listProblemLabels(prisma, readLabelFilter(request.nextUrl.searchParams)));
  } catch (error) {
    return labelFailure(error);
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireApiUser(request, "admin");
  if (auth.response) return auth.response;
  try {
    const batch = parseLabelBatch((await labelBody(request)).labels);
    await prisma.$transaction((tx) => saveProblemLabels(tx, auth.user.id, batch));
    return labelJson({ saved: batch.length });
  } catch (error) {
    return labelFailure(error);
  }
}

