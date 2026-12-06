import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth/getCurrentUserId";
import { getCurrentUserRole } from "@/lib/auth/getCurrentUserRole";
import { listPeriods, PeriodError, periodData, readPeriodInput } from "@/lib/therapists/periods";

// A therapist's work periods (src/lib/therapists/periods.ts). Admins only, reading included:
// receptionists and therapists don't use this (user, 2026-12-06).

// GET /api/therapists/[id]/periods → { periods }
export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  if ((await getCurrentUserRole()) !== "admin") {
    return NextResponse.json({ error: "ADMIN_ONLY" }, { status: 403 });
  }
  const { id } = await context.params;
  try {
    return NextResponse.json({ periods: await listPeriods(prisma, id) });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Error loading the work periods" }, { status: 500 });
  }
}

// POST /api/therapists/[id]/periods  { kind, starts_on, ends_on?, notes? } → { periods }
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  if ((await getCurrentUserRole()) !== "admin") {
    return NextResponse.json({ error: "ADMIN_ONLY" }, { status: 403 });
  }
  const { id } = await context.params;
  try {
    const input = readPeriodInput(await req.json());
    const therapist = await prisma.therapists.findUnique({ where: { id }, select: { id: true } });
    if (!therapist) return NextResponse.json({ error: "Therapist not found" }, { status: 404 });

    const performed_by = await getCurrentUserId();
    const periods = await prisma.$transaction(async (tx) => {
      // Attribute the history row the trigger writes in this transaction.
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      await tx.therapist_periods.create({ data: { therapist_id: id, ...periodData(input) } });
      return listPeriods(tx, id);
    });
    return NextResponse.json({ periods }, { status: 201 });
  } catch (error) {
    if (error instanceof PeriodError) return NextResponse.json({ error: error.code }, { status: 400 });
    console.error(error);
    return NextResponse.json({ error: "Error saving the work period" }, { status: 500 });
  }
}
