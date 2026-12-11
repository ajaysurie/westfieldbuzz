import type { Metadata } from "next";
import EventsClient from "./EventsClient";

// Metadata lives on the page, not a layout: a layout title would also replace
// the site title template on every /events/[id] page below it.
export const metadata: Metadata = {
  title: "Calendar",
  description: "Every upcoming event around Westfield and nearby towns, by day or by month.",
  alternates: { canonical: "/events" },
};

export default function EventsPage() {
  return <EventsClient />;
}
