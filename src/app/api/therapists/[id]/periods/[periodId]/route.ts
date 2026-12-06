import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth/getCurrentUserId";
import { getCurrentUserRole } from "@/lib/auth/getCurrentUserRole";
import { listPeriods, PeriodError, periodData, readPeriodInput } from "@/lib/therapists/periods";

// One work period of a therapist (src/lib/therapists/periods.ts). Admins only.

type Context = { params: Promise<{ id: string; periodId: string }> };

async function findPeriod(therapistId: string, periodId: string) {
  return prisma.therapist_periods.findFirst({
    where: { id: periodId, therapist_id: therapistId, deleted_at: null },
    select: { id: true },
  });
}

// PATCH /api/therapists/[id]/periods/[periodId]  { kind, starts_on, ends_on?, notes? } → { periods }
export async function PATCH(req: NextRequest, context: Context) {
  if ((await getCurrentUserRole()) !== "admin") {
    return NextResponse.json({ error: "ADMIN_ONLY" }, { status: 403 });
  }
  const { id, periodId } = await context.params;
  try {
    const input = readPeriodInput(await req.json());
    if (!(await findPeriod(id, periodId))) throw new PeriodError("PERIOD_NOT_FOUND");

    const performed_by = await getCurrentUserId();
    const periods = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      await tx.therapist_periods.update({
        where: { id: periodId },
        data: { ...periodData(input), updated_at: new Date() },
      });
      return listPeriods(tx, id);
    });
    return NextResponse.json({ periods });
  } catch (error) {
    if (error instanceof PeriodError) {
      return NextResponse.json({ error: error.code }, { status: error.code === "PERIOD_NOT_FOUND" ? 404 : 400 });
    }
    console.error(error);
    return NextResponse.json({ error: "Error saving the work period" }, { status: 500 });
  }
}

// DELETE /api/therapists/[id]/periods/[periodId] → { periods } (soft delete)
export async function DELETE(_req: NextRequest, context: Context) {
  if ((await getCurrentUserRole()) !== "admin") {
    return NextResponse.json({ error: "ADMIN_ONLY" }, { status: 403 });
  }
  const { id, periodId } = await context.params;
  try {
    if (!(await findPeriod(id, periodId))) {
      return NextResponse.json({ error: "PERIOD_NOT_FOUND" }, { status: 404 });
    }
    const performed_by = await getCurrentUserId();
    const periods = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      await tx.therapist_periods.update({ where: { id: periodId }, data: { deleted_at: new Date() } });
      return listPeriods(tx, id);
    });
    return NextResponse.json({ periods });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Error deleting the work period" }, { status: 500 });
  }
}
