import CollectionPage, { collectionMetadata } from "@/components/CollectionPage";

export const dynamic = "force-dynamic";
export const metadata = collectionMetadata("free-events");

export default function FreeEventsPage() {
  return <CollectionPage slug="free-events" />;
}
