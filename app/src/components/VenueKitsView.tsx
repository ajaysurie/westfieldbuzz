import CopyButton from "@/components/CopyButton";
import type { VenueKit, VenueKitBatch } from "@/lib/venue-kits";

function Contact({ contact }: { contact: VenueKit["contact"] }) {
  if (contact.status === "missing") return <span style={{ color: "#a33" }}>No contact on file</span>;
  return (
    <>
      {contact.instagram && (
        <a href={`https://www.instagram.com/${contact.instagram}/`} target="_blank" rel="noopener noreferrer">@{contact.instagram}</a>
      )}
      {contact.instagram && contact.email && " · "}
      {contact.email}
    </>
  );
}

function Draft({ label, text }: { label: string; text: string }) {
  return (
    <details className="border-t border-black/6 py-2">
      <summary className="min-h-10 cursor-pointer py-2 text-[0.85rem] font-medium text-ink">{label}</summary>
      <p className="mb-3 whitespace-pre-wrap break-words text-[0.85rem] text-ink-light">{text}</p>
      <CopyButton
        text={text}
        label="Copy"
        className="mb-2 min-h-10 cursor-pointer rounded-full border border-black/10 px-4 text-[0.8rem] font-medium text-ink"
      />
    </details>
  );
}

/** Draft notes and posts for venues. Copying is the only action; nothing is sent from here. */
export default function VenueKitsView({ batch }: { batch: VenueKitBatch }) {
  const missing = batch.kits.filter((kit) => kit.contact.status === "missing").length;
  return (
    <div>
      <p className="mb-6 text-[0.85rem] text-ink-muted">
        {batch.kits.length} venues with events in the next {batch.windowDays} days. {missing} have no contact on file.
        These are drafts, and nothing has been sent.
      </p>
      <ul className="flex flex-col gap-4">
        {batch.kits.map((kit) => (
          <li key={kit.venue.id} className="rounded-[10px] border border-black/6 bg-paper-pure px-5 pb-2 pt-5">
            <h2 className="text-[1.2rem] text-ink" style={{ fontFamily: "var(--font-display)", fontWeight: 400 }}>{kit.venue.name}</h2>
            <p className="mb-3 text-[0.8rem] text-ink-muted">
              {kit.venue.town} · {kit.eventCount} event{kit.eventCount === 1 ? "" : "s"} · <Contact contact={kit.contact} />
              {kit.venue.website && <> · <a href={kit.venue.website} target="_blank" rel="noopener noreferrer">Website</a></>}
            </p>
            <Draft label="Note to the venue" text={kit.note.body} />
            <Draft label="Instagram post" text={kit.instagramText} />
            <Draft label="Facebook post" text={kit.facebookText} />
            <Draft label="Link for a bio or story" text={kit.shareUrl} />
          </li>
        ))}
      </ul>
      {batch.unmatched.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-[1.1rem] text-ink" style={{ fontFamily: "var(--font-display)", fontWeight: 400 }}>Events with no clear venue</h2>
          <ul className="text-[0.85rem] text-ink-muted">
            {batch.unmatched.map((event) => <li key={event.id}>{event.title} · {event.location || "No location"}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
