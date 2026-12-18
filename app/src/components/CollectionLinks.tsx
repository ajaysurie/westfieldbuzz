import Link from "next/link";
import { EVENT_COLLECTIONS } from "@/lib/events/collections";

const LINKS = [{ slug: "weekend", heading: "This weekend" }, ...EVENT_COLLECTIONS];

/** Links from one themed list to the others. `current` is the slug of the page showing them. */
export default function CollectionLinks({ current }: { current: string }) {
  return (
    <nav className="collection-links" aria-labelledby="collection-links-heading">
      <h2 id="collection-links-heading">More ideas</h2>
      <ul>
        {LINKS.filter(({ slug }) => slug !== current).map(({ slug, heading }) => (
          <li key={slug}><Link href={`/${slug}`}>{heading}</Link></li>
        ))}
      </ul>
    </nav>
  );
}
