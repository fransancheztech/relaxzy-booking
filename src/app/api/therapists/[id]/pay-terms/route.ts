import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth/getCurrentUserId";
import { getCurrentUserRole } from "@/lib/auth/getCurrentUserRole";
import { checkDayFree, listPayTerms, PayTermError, payTermData, readPayTermInput } from "@/lib/therapists/payTerms";

// A therapist's pay terms (src/lib/therapists/payTerms.ts). Admins only, reading included.

// GET /api/therapists/[id]/pay-terms → { payTerms }
export async function GET(_req: NextRequest, context: { params: Promise<{ id: string }> }) {
  if ((await getCurrentUserRole()) !== "admin") {
    return NextResponse.json({ error: "ADMIN_ONLY" }, { status: 403 });
  }
  const { id } = await context.params;
  try {
    return NextResponse.json({ payTerms: await listPayTerms(prisma, id) });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Error loading the pay terms" }, { status: 500 });
  }
}

// POST /api/therapists/[id]/pay-terms  { valid_from, monthly_net_salary, standard_hourly_commission,
// extra_hourly_commission, notes? } → { payTerms }
export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  if ((await getCurrentUserRole()) !== "admin") {
    return NextResponse.json({ error: "ADMIN_ONLY" }, { status: 403 });
  }
  const { id } = await context.params;
  try {
    const input = readPayTermInput(await req.json());
    const therapist = await prisma.therapists.findUnique({ where: { id }, select: { id: true } });
    if (!therapist) return NextResponse.json({ error: "Therapist not found" }, { status: 404 });

    const performed_by = await getCurrentUserId();
    const payTerms = await prisma.$transaction(async (tx) => {
      // Attribute the history row the trigger writes in this transaction.
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      await checkDayFree(tx, id, input.valid_from);
      await tx.therapist_pay_terms.create({ data: { therapist_id: id, ...payTermData(input) } });
      return listPayTerms(tx, id);
    });
    return NextResponse.json({ payTerms }, { status: 201 });
  } catch (error) {
    if (error instanceof PayTermError) return NextResponse.json({ error: error.code }, { status: 400 });
    console.error(error);
    return NextResponse.json({ error: "Error saving the pay terms" }, { status: 500 });
  }
}
