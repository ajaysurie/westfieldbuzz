import type { Metadata } from "next";
import Link from "next/link";
import CopyButton from "@/components/CopyButton";
import { collectionFeedPath, EVENT_COLLECTIONS, subscribeLinks } from "@/lib/events/collections";

export const metadata: Metadata = {
  title: "Local event calendars you can subscribe to",
  description:
    "Add Westfield-area events to Apple Calendar, Google Calendar, or Outlook: everything, or just kids, free, date night, or rainy day. Free, and it updates on its own.",
  alternates: { canonical: "/calendars" },
};

const FEEDS = [
  { slug: "all", name: "All events", rule: "Everything we list in Westfield and nearby towns.", path: "/calendar.ics" },
  ...EVENT_COLLECTIONS.map((collection) => ({ ...collection, path: collectionFeedPath(collection) })),
];

export default function CalendarsPage() {
  return (
    <div className="subscribe-page">
      <div className="home-shell subscribe-page__intro">
        <p className="eyebrow">Calendars</p>
        <h1>Local events, in your calendar.</h1>
        <p>Pick a list and new events show up on their own. Free, no account needed.</p>
      </div>

      <div className="home-shell">
        <ul className="calendar-feeds">
          {FEEDS.map(({ slug, name, rule, path }) => {
            const links = subscribeLinks(path);
            return (
              <li key={slug} id={slug} className="calendar-feed">
                <div>
                  <h2>{name}</h2>
                  <p>{rule}</p>
                </div>
                <div className="calendar-feed__actions" role="group" aria-label={`Subscribe to ${name}`}>
                  <a href={links.webcal}>Apple or Outlook</a>
                  <a href={links.google} target="_blank" rel="noopener noreferrer">Google</a>
                  <CopyButton text={links.https} label="Copy link" />
                </div>
              </li>
            );
          })}
        </ul>
        <p className="subscribe-page__more">
          Google Calendar needs a computer for this step. After that, the events show up on your phone too.
        </p>
        <p className="subscribe-page__more">
          Rather get an email? <Link href="/subscribe">Get the Friday list</Link>.
        </p>
      </div>
    </div>
  );
}
