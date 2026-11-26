import { promises as fs } from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getCurrentUserRole } from "@/lib/auth/getCurrentUserRole";

// One scanned agenda sheet for the review page, read from the local folder in AGENDA_SCANS_DIR
// (Documents/Relaxzy/Historico Agenda Papel). The scans hold client data, so they are never copied
// into the repository or the database: this only works while the app runs on that computer.
// Admin-only.

const FILE = /^\d{4}_\d{2}\/[A-Za-z0-9_-]+\.jpe?g$/;

export async function GET(request: Request) {
  const role = await getCurrentUserRole();
  if (role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const dir = process.env.AGENDA_SCANS_DIR;
  if (!dir) return NextResponse.json({ error: "NOT_CONFIGURED" }, { status: 404 });

  const file = new URL(request.url).searchParams.get("file") ?? "";
  if (!FILE.test(file)) return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });

  const root = path.resolve(dir);
  const full = path.resolve(root, file);
  if (!full.startsWith(root + path.sep)) return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });

  try {
    const data = await fs.readFile(full);
    return new NextResponse(new Uint8Array(data), {
      headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600" },
    });
  } catch {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }
}
