import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth/getCurrentUserId";
import { getCurrentUserRole } from "@/lib/auth/getCurrentUserRole";
import { checkDayFree, listPayTerms, PayTermError, payTermData, readPayTermInput } from "@/lib/therapists/payTerms";

// One pay arrangement of a therapist (src/lib/therapists/payTerms.ts). Admins only.

type Context = { params: Promise<{ id: string; termId: string }> };

const exists = async (therapistId: string, termId: string) =>
  (await prisma.therapist_pay_terms.count({ where: { id: termId, therapist_id: therapistId, deleted_at: null } })) > 0;

// PATCH /api/therapists/[id]/pay-terms/[termId] → { payTerms }
export async function PATCH(req: NextRequest, context: Context) {
  if ((await getCurrentUserRole()) !== "admin") {
    return NextResponse.json({ error: "ADMIN_ONLY" }, { status: 403 });
  }
  const { id, termId } = await context.params;
  try {
    const input = readPayTermInput(await req.json());
    if (!(await exists(id, termId))) throw new PayTermError("PAY_TERM_NOT_FOUND");
    const performed_by = await getCurrentUserId();
    const payTerms = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      await checkDayFree(tx, id, input.valid_from, termId);
      await tx.therapist_pay_terms.update({ where: { id: termId }, data: { ...payTermData(input), updated_at: new Date() } });
      return listPayTerms(tx, id);
    });
    return NextResponse.json({ payTerms });
  } catch (error) {
    if (error instanceof PayTermError) {
      return NextResponse.json({ error: error.code }, { status: error.code === "PAY_TERM_NOT_FOUND" ? 404 : 400 });
    }
    console.error(error);
    return NextResponse.json({ error: "Error saving the pay terms" }, { status: 500 });
  }
}

// DELETE /api/therapists/[id]/pay-terms/[termId] → { payTerms } (soft delete)
export async function DELETE(_req: NextRequest, context: Context) {
  if ((await getCurrentUserRole()) !== "admin") {
    return NextResponse.json({ error: "ADMIN_ONLY" }, { status: 403 });
  }
  const { id, termId } = await context.params;
  try {
    if (!(await exists(id, termId))) return NextResponse.json({ error: "PAY_TERM_NOT_FOUND" }, { status: 404 });
    const performed_by = await getCurrentUserId();
    const payTerms = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      await tx.therapist_pay_terms.update({ where: { id: termId }, data: { deleted_at: new Date() } });
      return listPayTerms(tx, id);
    });
    return NextResponse.json({ payTerms });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Error deleting the pay terms" }, { status: 500 });
  }
}
