import Link from "next/link";
import { EVENT_COLLECTIONS } from "@/lib/events/collections";
import { CONTACT_EMAIL } from "@/lib/site";

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div>
          <p className="site-footer__brand">Westfield Buzz</p>
          <p>Local events in Westfield, Scotch Plains, Cranford, Summit, Garwood, Fanwood &amp; nearby NJ towns.</p>
          <p className="site-footer__credit">
            Built by <a href="https://www.ajaysurie.com" target="_blank" rel="noopener noreferrer">Ajay Surie</a>, Westfield dad &amp; resident.
          </p>
          <p className="site-footer__credit">
            Say hello: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
        </div>
        <nav aria-label="Footer navigation">
          <div>
            <Link href="/">This week</Link>
            <Link href="/events">Calendar</Link>
            <Link href="/calendars">Subscribe in your calendar</Link>
            <Link href="/subscribe">Get the Friday list</Link>
            <Link href="/sources">Sources</Link>
            <Link href="/feedback">Suggest an event or fix</Link>
          </div>
          <div>
            <Link href="/weekend">This weekend</Link>
            {EVENT_COLLECTIONS.map(({ slug, heading }) => <Link key={slug} href={`/${slug}`}>{heading}</Link>)}
          </div>
          <div>
            <Link href="/agents">For agents</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/data-deletion">Data deletion</Link>
          </div>
        </nav>
      </div>
      <p className="site-footer__copyright">© {new Date().getFullYear()} Westfield Buzz</p>
    </footer>
  );
}
