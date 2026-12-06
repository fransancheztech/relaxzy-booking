import { NextResponse, NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { BaseServiceSchema } from "@/schemas/service.schema";
import { getCurrentUserId } from "@/lib/auth/getCurrentUserId";
import { catalogSelect, withPrices } from "@/lib/services/catalog";
import { isIsoDay, PriceChangeError, setPriceFrom } from "@/lib/services/prices";
import { businessTodayIso } from "@/utils/businessTime";

// GET /api/services[?date=YYYY-MM-DD]
// Service names with their available durations and their prices on that business day (default:
// today). A past date gives that day's price list, e.g. for a voucher sold back then.
export async function GET(req: NextRequest) {
  try {
    const date = req.nextUrl.searchParams.get("date");
    const day = isIsoDay(date) ? date : businessTodayIso();

    const services = await prisma.services_names.findMany({
      where: { deleted_at: null },
      orderBy: { name: "asc" },
      select: catalogSelect,
    });

    return NextResponse.json(await withPrices(prisma, services, day));
  } catch (error) {
    console.error("Error fetching services catalog:", error);
    return NextResponse.json(
      { error: "Error fetching services" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = BaseServiceSchema.parse(body);

    const { name, short_name, notes, duration_prices } = parsed;
    // The day these prices apply from (today unless a past day is given).
    const validFrom: string = body.prices_valid_from ?? businessTodayIso();

    const performed_by = await getCurrentUserId();
    const result = await prisma.$transaction(async (tx) => {
      // Attribute the services history rows the triggers write in this transaction.
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;

      // 1️⃣ Create service name
      const service = await tx.services_names.create({
        data: {
          name,
          short_name: short_name || null,
          notes: notes || null,
        },
      });

      // 2️⃣ Create durations + prices
      for (const item of duration_prices) {
        const duration = await tx.services_durations.upsert({
          where: {
            duration: item.duration,
          },
          update: {
            deleted_at: null, // revive if soft-deleted
          },
          create: {
            duration: item.duration,
          },
        });

        await tx.services_details.create({
          data: {
            service_name_id: service.id,
            service_duration_id: duration.id,
            // TEMPORARY: still required until 2026-12-06-services-details-price-optional.sql is run.
            price: item.price,
          },
        });

        await setPriceFrom(tx, {
          serviceNameId: service.id,
          serviceDurationId: duration.id,
          price: item.price,
          validFrom,
        });
      }

      return service;
    });

    return NextResponse.json({ id: result.id }, { status: 201 });
  } catch (error: any) {
    if (error instanceof PriceChangeError) {
      return NextResponse.json({ error: error.code, params: error.params }, { status: 400 });
    }
    console.error("Error creating service:", error);

    return NextResponse.json(
      { error: error?.message ?? "Error creating service" },
      { status: 500 }
    );
  }
}
