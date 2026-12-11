import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Calendar",
  description: "Every upcoming event around Westfield and nearby towns, by day or by month.",
  alternates: { canonical: "/events" },
};

export default function EventsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
