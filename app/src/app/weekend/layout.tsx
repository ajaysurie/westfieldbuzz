import type { Metadata } from "next";

// Render per request. A build-time copy showed the weekend it was built in
// until the browser re-rendered it, which also failed hydration on every load.
export const dynamic = "force-dynamic";

const description = "Everything on around Westfield and nearby towns this weekend, Friday through Sunday.";

export const metadata: Metadata = {
  title: "This weekend",
  description,
  alternates: { canonical: "/weekend" },
  // Metadata merges shallowly, so the site-wide Open Graph fields are repeated.
  openGraph: {
    title: "This weekend around Westfield",
    description,
    url: "/weekend",
    siteName: "Westfield Buzz",
    locale: "en_US",
    type: "website",
  },
};

export default function WeekendLayout({ children }: { children: React.ReactNode }) {
  return children;
}
