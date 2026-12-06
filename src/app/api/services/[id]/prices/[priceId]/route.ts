import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth/getCurrentUserId";
import { getCurrentUserRole } from "@/lib/auth/getCurrentUserRole";
import { correctPriceChange, PriceChangeError } from "@/lib/services/prices";

// PATCH /api/services/[id]/prices/[priceId]  { price?, valid_from? }
// Corrects one change of a treatment's price history: its price, or the day it applied from
// (e.g. a change recorded with the wrong day). Admins only. See src/lib/services/prices.ts.
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string; priceId: string }> },
) {
  const { id, priceId } = await context.params;

  if ((await getCurrentUserRole()) !== "admin") {
    return NextResponse.json({ error: "PRICE_HISTORY_ADMIN_ONLY" }, { status: 403 });
  }

  try {
    const body = await req.json();
    const price = body.price === undefined || body.price === null || body.price === "" ? undefined : Number(body.price);
    const validFrom = typeof body.valid_from === "string" ? body.valid_from : undefined;

    const performed_by = await getCurrentUserId();
    await prisma.$transaction(async (tx) => {
      // Attribute the price history rows the trigger writes in this transaction.
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      await correctPriceChange(tx, id, priceId, { price, validFrom });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof PriceChangeError) {
      return NextResponse.json(
        { error: error.code, params: error.params },
        { status: error.code === "PRICE_NOT_FOUND" ? 404 : 400 },
      );
    }
    console.error(error);
    return NextResponse.json({ error: "Error updating the price" }, { status: 500 });
  }
}
