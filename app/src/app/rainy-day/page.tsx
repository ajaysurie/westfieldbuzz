import CollectionPage, { collectionMetadata } from "@/components/CollectionPage";

export const dynamic = "force-dynamic";
export const metadata = collectionMetadata("rainy-day");

export default function RainyDayPage() {
  return <CollectionPage slug="rainy-day" />;
}
