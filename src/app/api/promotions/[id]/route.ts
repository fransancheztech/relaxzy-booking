import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth/getCurrentUserId";
import { getCurrentUserRole } from "@/lib/auth/getCurrentUserRole";
import {
  canEditPromotions,
  listPromotions,
  PromotionError,
  promotionData,
  readPromotionInput,
} from "@/lib/promotions/promotions";

// One promotion of the chronology (src/lib/promotions/promotions.ts). Changing or deleting it: admins only.

type Context = { params: Promise<{ id: string }> };

const exists = async (id: string) =>
  (await prisma.promotions.count({ where: { id, deleted_at: null } })) > 0;

// PATCH /api/promotions/[id]  { name, applies_to, starts_on, ends_on?, detail?, guideline_id? } → { promotions }
export async function PATCH(req: NextRequest, context: Context) {
  if (!canEditPromotions(await getCurrentUserRole())) {
    return NextResponse.json({ error: "ADMIN_ONLY" }, { status: 403 });
  }
  const { id } = await context.params;
  try {
    const input = await readPromotionInput(prisma, await req.json());
    if (!(await exists(id))) throw new PromotionError("PROMOTION_NOT_FOUND");
    const performed_by = await getCurrentUserId();
    const promotions = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      await tx.promotions.update({ where: { id }, data: { ...promotionData(input), updated_at: new Date() } });
      return listPromotions(tx);
    });
    return NextResponse.json({ promotions });
  } catch (error) {
    if (error instanceof PromotionError) {
      return NextResponse.json({ error: error.code }, { status: error.code === "PROMOTION_NOT_FOUND" ? 404 : 400 });
    }
    console.error(error);
    return NextResponse.json({ error: "Error saving the promotion" }, { status: 500 });
  }
}

// DELETE /api/promotions/[id] → { promotions } (soft delete)
export async function DELETE(_req: NextRequest, context: Context) {
  if (!canEditPromotions(await getCurrentUserRole())) {
    return NextResponse.json({ error: "ADMIN_ONLY" }, { status: 403 });
  }
  const { id } = await context.params;
  try {
    if (!(await exists(id))) return NextResponse.json({ error: "PROMOTION_NOT_FOUND" }, { status: 404 });
    const performed_by = await getCurrentUserId();
    const promotions = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      await tx.promotions.update({ where: { id }, data: { deleted_at: new Date() } });
      return listPromotions(tx);
    });
    return NextResponse.json({ promotions });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Error deleting the promotion" }, { status: 500 });
  }
}
