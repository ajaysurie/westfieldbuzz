import { NextResponse } from "next/server";
import { adminOperator } from "@/lib/server/admin-operator";
import { createFirestoreEventRepository } from "@/lib/server/event-query/firestore-event-repository";
import { buildVenueKits } from "@/lib/server/outreach/venue-kits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Draft share kits for the admin page. Read-only: there is no route that sends one. */
export async function GET(request: Request) {
  if (!(await adminOperator(request))) {
    return NextResponse.json({ ok: false, message: "Admin authorization required." }, { status: 403 });
  }
  try {
    const batch = await buildVenueKits({ repository: createFirestoreEventRepository() });
    return NextResponse.json({ ok: true, ...batch }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, message: "The venue kits could not be loaded." }, { status: 503 });
  }
}
