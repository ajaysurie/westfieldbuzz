import CollectionPage, { collectionMetadata } from "@/components/CollectionPage";

export const dynamic = "force-dynamic";
export const metadata = collectionMetadata("kids-activities");

export default function KidsActivitiesPage() {
  return <CollectionPage slug="kids-activities" />;
}
