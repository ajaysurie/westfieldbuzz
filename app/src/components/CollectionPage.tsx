import type { Metadata } from "next";
import Link from "next/link";
import CollectionLinks from "@/components/CollectionLinks";
import EventCard, { type EventCardEvent } from "@/components/EventCard";
import { FridaySignup } from "@/components/FridaySignup";
import { collectionBySlug, selectCollectionEvents, type CollectionSlug } from "@/lib/events/collections";
import { easternDateKey } from "@/lib/events/weekend";
import type { SearchableEvent } from "@/lib/search/event-retrieval";
import { buildEventListJsonLd, jsonLdScript } from "@/lib/seo/event-jsonld";
import { createFirestoreEventRepository } from "@/lib/server/event-query/firestore-event-repository";
import { loadUpcomingEvents } from "@/lib/server/event-query/upcoming-events";

export function collectionMetadata(slug: CollectionSlug): Metadata {
  const { metaTitle: title, description } = collectionBySlug(slug);
  const path = `/${slug}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    // Metadata merges shallowly, so the site-wide Open Graph fields and preview image are repeated.
    openGraph: {
      title, description, url: path, siteName: "Westfield Buzz", locale: "en_US", type: "website",
      images: ["/opengraph-image"],
    },
    twitter: { card: "summary_large_image", title, description, images: ["/opengraph-image"] },
  };
}

/** Only what the card draws crosses to the browser. */
function toCardEvent(event: SearchableEvent): EventCardEvent {
  const { id, title, description, location, town, category, status, availability, freshnessStatus, imageUrl, date, endDate } = event;
  return { id, title, description, location, town, category, status, availability, freshnessStatus, imageUrl, date, endDate };
}

function dayHeading(key: string): string {
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC", weekday: "long", month: "long", day: "numeric",
  });
}

/** The page for one themed list. Routes must be force-dynamic: what is still ahead changes by the hour. */
export default async function CollectionPage({ slug }: { slug: CollectionSlug }) {
  const collection = collectionBySlug(slug);

  // A failed read throws to the error page: an outage must not be published as "nothing on".
  const now = new Date();
  const events = selectCollectionEvents(
    collection,
    await loadUpcomingEvents(createFirestoreEventRepository(), now),
    now,
  );
  const days = Map.groupBy(events, (event) => easternDateKey(new Date(event.date)));

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdScript(buildEventListJsonLd(collection.metaTitle, `/${collection.slug}`, events)),
        }}
      />
      <header className="events-header">
        <div className="events-shell events-header__inner">
          <div>
            <p className="eyebrow">Westfield + nearby</p>
            <h1>{collection.heading} <em>around town.</em></h1>
            <p className="collection-rule">{collection.rule}</p>
          </div>
          <img className={collection.art && "collection-art"} src={collection.art ?? "/header-events.webp"} alt="" aria-hidden="true" />
        </div>
      </header>

      <div className="events-shell events-workspace">
        <section aria-labelledby="collection-heading">
          <div className="events-results__heading">
            <h2 id="collection-heading">Coming up</h2>
            <Link className="collection-calendar-link" href={`/calendars#${collection.slug}`}>Add to your calendar app</Link>
          </div>
          {events.length === 0 ? (
            <div className="state-panel">
              <span className="state-panel__mark" aria-hidden="true">◇</span>
              <h3>Nothing confirmed right now</h3>
              <p>New events are added every day.</p>
              <Link href="/events">Open the calendar</Link>
            </div>
          ) : (
            <div className="agenda-groups">
              {[...days].map(([day, dayEvents]) => (
                <section key={day} className="agenda-day" aria-labelledby={`day-${day}`}>
                  <h3 id={`day-${day}`}>{dayHeading(day)}</h3>
                  <div className="agenda-day__events">
                    {dayEvents.map((event) => <EventCard key={event.id} event={toCardEvent(event)} showDate={false} />)}
                  </div>
                </section>
              ))}
            </div>
          )}
        </section>

        <CollectionLinks current={collection.slug} />

        <section className="friday-strip weekend-signup" aria-label="Friday email signup">
          <div><p className="eyebrow">Friday email</p><h2>Plan your weekend.</h2><p>A short list of local events, every Friday morning. Free.</p></div>
          <FridaySignup />
        </section>
      </div>
    </>
  );
}
