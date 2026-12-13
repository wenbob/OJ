import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireStaffApiUser } from "@/lib/staffAccess";

export async function GET(request: NextRequest) {
  const auth = await requireStaffApiUser(request);
  if (auth.response) return auth.response;
  const params = request.nextUrl.searchParams;
  const q = (params.get("q") ?? "").trim();
  const page = Number(params.get("page") ?? 1);
  const excludeId = params.has("excludeId") ? Number(params.get("excludeId")) : null;
  if (q.length > 100 || !Number.isSafeInteger(page) || page < 1 || page > 1000000 ||
      (excludeId !== null && (!Number.isSafeInteger(excludeId) || excludeId < 1 || excludeId > 2147483647))) {
    return NextResponse.json({ error: "学生查询条件无效" }, { status: 400 });
  }
  const pageSize = 20;
  const students = await prisma.user.findMany({
    where: {
      role: "student",
      ...(q ? { username: { contains: q } } : {}),
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    orderBy: [{ username: "asc" }, { id: "asc" }],
    select: { id: true, username: true },
    skip: (page - 1) * pageSize,
    take: pageSize + 1,
  });
  return NextResponse.json(
    { students: students.slice(0, pageSize), hasMore: students.length > pageSize },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
