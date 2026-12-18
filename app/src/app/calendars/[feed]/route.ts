import { createFirestoreEventRepository } from "@/lib/server/event-query/firestore-event-repository";
import { handleCollectionFeed } from "./handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ feed: string }> }) {
  return handleCollectionFeed((await params).feed, { repository: createFirestoreEventRepository() });
}
