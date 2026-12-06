import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { therapistHints } from "@/lib/businessRules/server";

// For the therapist dropdown of the booking forms: each active therapist's hours that day and what
// the business rules (src/lib/businessRules) would say if the booking were hers. Read-only.
// Body: { start: ISO, durationMinutes: number, bookingId?: string } (bookingId when editing).
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const start = new Date(body?.start);
    const duration = Number(body?.durationMinutes);
    if (Number.isNaN(start.getTime()) || !Number.isFinite(duration) || duration <= 0 || duration > 24 * 60) {
      return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
    }
    const end = new Date(start.getTime() + duration * 60_000);
    const bookingId = typeof body?.bookingId === "string" && body.bookingId ? body.bookingId : null;

    const hints = await prisma.$transaction(async (tx) => {
      const therapists = await tx.therapists.findMany({ where: { deleted_at: null, active: true }, select: { id: true } });
      // When editing, the booking as saved: so a therapist isn't warned about the booking itself.
      const current = bookingId
        ? await tx.bookings.findUnique({
            where: { id: bookingId, deleted_at: null },
            select: { therapist_id: true, start_time: true, end_time: true, status: true, therapist_requested: true },
          })
        : null;
      const original = current?.start_time && current.end_time
        ? {
            key: bookingId!, id: bookingId!, therapistId: current.therapist_id, start: current.start_time, end: current.end_time,
            status: current.status, clientName: null, therapistRequested: current.therapist_requested,
          }
        : null;
      return therapistHints(
        tx,
        bookingId ? "editBooking" : "createBooking",
        therapists.map((t) => t.id),
        {
          key: bookingId ?? "primary",
          id: bookingId,
          start,
          end,
          status: current?.status === "cancelled" ? "confirmed" : current?.status ?? "confirmed",
          clientName: null,
          therapistRequested: current?.therapist_requested ?? false,
        },
        original,
      );
    });

    return NextResponse.json({ hints });
  } catch (err) {
    console.error("POST /api/business-rules/therapist-hints error", err);
    return NextResponse.json({ error: "FAILED" }, { status: 500 });
  }
}
