import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { BaseServiceSchema } from "@/schemas/service.schema";
import { getCurrentUserId } from "@/lib/auth/getCurrentUserId";
import { catalogSelect, withPrices } from "@/lib/services/catalog";
import { PriceChangeError, priceHistory, setPriceFrom } from "@/lib/services/prices";
import { businessTodayIso } from "@/utils/businessTime";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const service = await prisma.services_names.findFirst({
      where: { id, deleted_at: null },
      select: catalogSelect,
    });

    if (!service) {
      return NextResponse.json({ error: "Service not found" }, { status: 404 });
    }

    const [priced] = await withPrices(prisma, [service], businessTodayIso());

    return NextResponse.json({
      name: service.name,
      short_name: service.short_name ?? "",
      notes: service.notes ?? "",
      duration_prices: priced.durations.map((d) => ({
        duration: d.duration_minutes,
        price: d.price ?? 0,
      })),
      // The day each duration's current price applies from, by minutes.
      price_since: Object.fromEntries(priced.durations.map((d) => [d.duration_minutes, d.price_since])),
      // Every price each duration has had, including durations no longer offered.
      price_history: await priceHistory(prisma, id),
    });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Error loading service" }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  try {
    const body = await req.json();
    const parsed = BaseServiceSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body", issues: parsed.error.issues }, { status: 400 });
    }

    const { name, short_name, notes, duration_prices } = parsed.data;
    // The day the changed or added prices apply from (today unless a past day is given).
    const validFrom: string = body.prices_valid_from ?? businessTodayIso();

    const performed_by = await getCurrentUserId();
    await prisma.$transaction(async (tx) => {
      // Attribute the services history rows the triggers write in this transaction.
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      await tx.services_names.update({
        where: { id },
        data: { name, short_name, notes },
      });

      // Every duration this service has had, removed ones included: a duration removed and added
      // back revives its row (a new one would break the unique treatment + duration pair).
      const allDetails = await tx.services_details.findMany({
        where: { service_name_id: id },
        select: { id: true, service_duration_id: true, deleted_at: true, services_durations: { select: { duration: true } } },
      });

      const incomingDurations = duration_prices.map((d) => d.duration);

      // Soft-delete removed
      const toDelete = allDetails.filter(
        (d) => !d.deleted_at && !incomingDurations.includes(Number(d.services_durations.duration))
      );
      if (toDelete.length) {
        await tx.services_details.updateMany({
          where: { id: { in: toDelete.map((d) => d.id) } },
          data: { deleted_at: new Date() },
        });
      }

      // Upsert durations + details; prices go to the price history.
      for (const item of duration_prices) {
        const durationRow = await tx.services_durations.upsert({
          where: { duration: item.duration },
          update: { deleted_at: null },
          create: { duration: item.duration },
        });

        const existingDetail = allDetails.find((d) => d.service_duration_id === durationRow.id);

        if (!existingDetail) {
          await tx.services_details.create({
            data: {
              service_name_id: id,
              service_duration_id: durationRow.id,
              // TEMPORARY: still required until 2026-12-06-services-details-price-optional.sql is run.
              price: item.price,
            },
          });
        } else if (existingDetail.deleted_at) {
          await tx.services_details.update({ where: { id: existingDetail.id }, data: { deleted_at: null } });
        }

        await setPriceFrom(tx, {
          serviceNameId: id,
          serviceDurationId: durationRow.id,
          price: item.price,
          validFrom,
        });
      }
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof PriceChangeError) {
      return NextResponse.json({ error: error.code, params: error.params }, { status: 400 });
    }
    console.error(error);
    return NextResponse.json({ error: "Error updating service" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;

  if (!id) {
    return NextResponse.json(
      { error: "Service id is required" },
      { status: 400 }
    );
  }

  try {
    const performed_by = await getCurrentUserId();
    await prisma.$transaction(async (tx) => {
      // Attribute the services history rows the triggers write in this transaction.
      await tx.$queryRaw`SELECT set_config('app.user_id', ${performed_by}, true)`;
      // Check service exists and is not already deleted
      const service = await tx.services_names.findFirst({
        where: { id, deleted_at: null },
      });

      if (!service) {
        throw new Error("NOT_FOUND");
      }

      const now = new Date();

      // Soft delete service
      await tx.services_names.update({
        where: { id },
        data: { deleted_at: now },
      });

      // Soft delete related service details
      await tx.services_details.updateMany({
        where: {
          service_name_id: id,
          deleted_at: null,
        },
        data: {
          deleted_at: now,
        },
      });
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error.message === "NOT_FOUND") {
      return NextResponse.json(
        { error: "Service not found" },
        { status: 404 }
      );
    }

    console.error(error);
    return NextResponse.json(
      { error: "Error deleting service" },
      { status: 500 }
    );
  }
}
