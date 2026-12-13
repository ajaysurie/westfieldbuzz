import type { Metadata } from "next";
import { Instrument_Serif, DM_Sans } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import Nav from "@/components/Nav";
import Footer from "@/components/Footer";
import Providers from "@/components/Providers";
import "./globals.css";
import { SITE_ORIGIN } from "@/lib/site";

const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

const dmSans = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: {
    default: "Westfield Buzz — What's on around Westfield",
    template: "%s | Westfield Buzz",
  },
  description:
    "Local events in Westfield, Scotch Plains, Cranford, Summit, Garwood, Fanwood, and nearby NJ towns.",
  openGraph: {
    title: "Westfield Buzz",
    description:
      "Local events in Westfield, Scotch Plains, Cranford, Summit, Garwood, Fanwood, and nearby NJ towns.",
    type: "website",
    locale: "en_US",
    siteName: "Westfield Buzz",
  },
  twitter: {
    card: "summary_large_image",
    title: "Westfield Buzz",
    description:
      "Local events in Westfield, Scotch Plains, Cranford, Summit, Garwood, Fanwood, and nearby NJ towns.",
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: "Westfield Buzz",
      url: SITE_ORIGIN,
      description:
        "Local events in Westfield, Scotch Plains, Cranford, Summit, Garwood, Fanwood, and nearby NJ towns.",
    },
    {
      "@type": "Organization",
      name: "Westfield Buzz",
      url: SITE_ORIGIN,
      areaServed: [
        "Westfield",
        "Scotch Plains",
        "Cranford",
        "Summit",
        "Garwood",
        "Fanwood",
        "Rahway",
        "Mountainside",
      ].map((name) => ({
        "@type": "City",
        name,
        addressRegion: "NJ",
        addressCountry: "US",
      })),
    },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${instrumentSerif.variable} ${dmSans.variable}`}>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body>
        <Providers>
          <Nav />
          <main className="site-main">{children}</main>
          <Footer />
        </Providers>
        <Analytics />
      </body>
    </html>
  );
}
