import CollectionPage, { collectionMetadata } from "@/components/CollectionPage";

export const dynamic = "force-dynamic";
export const metadata = collectionMetadata("date-night");

export default function DateNightPage() {
  return <CollectionPage slug="date-night" />;
}
