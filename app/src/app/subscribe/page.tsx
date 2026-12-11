import type { Metadata } from "next";
import Link from "next/link";
import { FridaySignup } from "@/components/FridaySignup";
import { FRIDAY_EXPECTATIONS } from "@/lib/friday";

export const metadata: Metadata = {
  title: "Get the Friday list",
  description:
    "A short email every Friday morning with what's coming up around Westfield and nearby towns. Free, no account needed.",
  alternates: { canonical: "/subscribe" },
};

export default function SubscribePage() {
  return (
    <div className="subscribe-page">
      <div className="home-shell subscribe-page__intro">
        <p className="eyebrow">Friday email</p>
        <h1>Plan your weekend.</h1>
        <p>What&apos;s coming up around Westfield and nearby towns, in one short email. Free, no account needed.</p>
      </div>

      <div className="friday-section">
        <div className="home-shell friday-strip">
          <dl className="friday-strip__facts">
            {FRIDAY_EXPECTATIONS.map((item) => (
              <div key={item.label}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
              </div>
            ))}
          </dl>
          <FridaySignup />
        </div>
      </div>

      <p className="home-shell subscribe-page__more">
        Want a look first? <Link href="/">See what&apos;s on this week</Link>, or{" "}
        <a href="webcal://www.westfieldbuzz.com/calendar.ics">add every event to your calendar app</a>.
      </p>
    </div>
  );
}
