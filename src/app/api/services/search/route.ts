import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { catalogSelect, withPrices } from "@/lib/services/catalog";
import { businessTodayIso } from "@/utils/businessTime";

export async function POST(req: NextRequest) {
  try {
    const { page, limit, searchTerm, sort } = await req.json();

    const where = {
      deleted_at: null,
      ...(searchTerm && {
        OR: [
          { name: { contains: searchTerm, mode: "insensitive" } },
          { short_name: { contains: searchTerm, mode: "insensitive" } },
          { notes: { contains: searchTerm, mode: "insensitive" } },
        ],
      }),
    };

    const [services, total] = await Promise.all([
      prisma.services_names.findMany({
        where,
        skip: page * limit,
        take: limit,
        orderBy: {
          [sort?.field ?? "name"]: sort?.sort ?? "desc",
        },
        select: catalogSelect,
      }),
      prisma.services_names.count({ where }),
    ]);

    // Today's prices, from the price history.
    const rows = await withPrices(prisma, services, businessTodayIso());

    return NextResponse.json({ rows, total });
  } catch (error) {
    console.error("Error fetching services catalog:", error);
    return NextResponse.json(
      { error: "Error fetching services" },
      { status: 500 }
    );
  }
}
