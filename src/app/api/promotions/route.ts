import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth/getCurrentUserId";
import { getCurrentUserRole } from "@/lib/auth/getCurrentUserRole";
import {
  canEditPromotions,
  canUsePromotions,
  guidelineOptions,
  listPromotions,
  priceChangeDays,
  PromotionError,
  promotionData,
  readPromotionInput,
} from "@/lib/promotions/promotions";

// The promotions chronology (src/lib/promotions/promotions.ts). Admins and receptionists read it;
// only admins add to it.

// GET /api/promotions → { promotions, priceChanges, guidelines }
export async function GET() {
  if (!canUsePromotions(await getCurrentUserRole())) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }
  try {
    const [promotions, priceChanges, guidelines] = await Promise.all([
      listPromotions(prisma),
      priceChangeDays(prisma),
      guidelineOptions(prisma),
    ]);
    return NextResponse.json({ promotions, priceChanges, guidelines });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Error loading the promotions" }, { status: 500 });
  }
}

// POST /api/promotions  { name, applies_to, starts_on, ends_on?, detail?, guideline_id? } → { promotions }
export async function POST(req: NextRequest) {
  if (!canEditPromotions(await getCurrentUserRole())) {
    return NextResponse.json({ error: "ADMIN_ONLY" }, { status: 403 });
  }
  try {
    const input = await readPromotionInput(prisma, await req.json());
    const performed_by = await getCurrentUserId();
    const promotions = await prisma.$transaction(async (tx) => {
      // Attribute the history row the trigger writes in this transaction.
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      await tx.promotions.create({ data: promotionData(input) });
      return listPromotions(tx);
    });
    return NextResponse.json({ promotions }, { status: 201 });
  } catch (error) {
    if (error instanceof PromotionError) return NextResponse.json({ error: error.code }, { status: 400 });
    console.error(error);
    return NextResponse.json({ error: "Error saving the promotion" }, { status: 500 });
  }
}
