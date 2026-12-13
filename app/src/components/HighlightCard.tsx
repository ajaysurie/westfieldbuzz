"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import type { Event } from "@/lib/firestore";
import { formatEventTime } from "@/components/EventCard";
import { formatTimeRange, townSuffix } from "@/lib/events/display-text";
import { costAndAgeLabel } from "@/lib/events/doc-facts";

interface CategoryVisual {
  bg: string;
  accent: string;
  soft: string;
}

const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  "Family & Kids": { bg: "#f7ead3", accent: "#b85c38", soft: "#e2a94c" },
  Music: { bg: "#faeae4", accent: "#8c3b3b", soft: "#d9826c" },
  Entertainment: { bg: "#faeae4", accent: "#8c3b3b", soft: "#d9826c" },
  "Arts & Culture": { bg: "#e0eeeb", accent: "#235c55", soft: "#6aa199" },
  "Food & Drink": { bg: "#f5e7dc", accent: "#8f4a27", soft: "#d18f5c" },
  "Sports & Recreation": { bg: "#e7f0e4", accent: "#39623b", soft: "#7ca37a" },
  "Health & Wellness": { bg: "#e7f0e4", accent: "#39623b", soft: "#7ca37a" },
  Community: { bg: "#e6edf4", accent: "#1b3a5c", soft: "#668ab0" },
  History: { bg: "#eee8dc", accent: "#5c4a30", soft: "#b59b6d" },
  Markets: { bg: "#efe9f4", accent: "#5a3d73", soft: "#9b7eb5" },
};

function CategoryEmblem({ category, visual }: { category?: string; visual: CategoryVisual }) {
  switch (category) {
    case "Family & Kids":
      return (
        <svg viewBox="0 0 96 64" width="84" height="56" fill="none" aria-hidden="true">
          <rect x="18" y="34" width="40" height="18" rx="4" fill={visual.soft} stroke={visual.accent} strokeWidth="2" />
          <rect x="24" y="28" width="10" height="6" rx="2" fill={visual.soft} stroke={visual.accent} strokeWidth="2" />
          <rect x="42" y="28" width="10" height="6" rx="2" fill={visual.soft} stroke={visual.accent} strokeWidth="2" />
          <rect x="38" y="20" width="40" height="18" rx="4" fill="#d96b43" stroke={visual.accent} strokeWidth="2" />
          <rect x="44" y="14" width="10" height="6" rx="2" fill="#d96b43" stroke={visual.accent} strokeWidth="2" />
          <rect x="62" y="14" width="10" height="6" rx="2" fill="#d96b43" stroke={visual.accent} strokeWidth="2" />
          <path d="M16 18l2 4 4 2-4 2-2 4-2-4-4-2 4-2 2-4z" fill={visual.soft} />
          <path d="M84 42l1.5 3 3 1.5-3 1.5-1.5 3-1.5-3-3-1.5 3-1.5 1.5-3z" fill={visual.soft} />
        </svg>
      );
    case "Music":
    case "Entertainment":
      return (
        <svg viewBox="0 0 96 64" width="84" height="56" fill="none" aria-hidden="true">
          <circle cx="48" cy="32" r="22" fill="#1b3a5c" stroke="#17212b" strokeWidth="2" />
          <circle cx="48" cy="32" r="14" stroke="rgba(255,255,255,0.22)" strokeWidth="1.5" />
          <circle cx="48" cy="32" r="8" fill={visual.soft} />
          <circle cx="48" cy="32" r="2.5" fill="#fffefa" />
          <path d="M72 16v15a4 4 0 1 1-2-3.4V19l10-3v12a4 4 0 1 1-2-3.4V14l-6 2z" fill={visual.accent} />
        </svg>
      );
    case "Food & Drink":
      return (
        <svg viewBox="0 0 96 64" width="84" height="56" fill="none" aria-hidden="true">
          <path d="M32 16v14a8 8 0 0 0 16 0V16H32z" fill={visual.soft} stroke={visual.accent} strokeWidth="2" strokeLinejoin="round" />
          <path d="M40 38v12M33 50h14" stroke={visual.accent} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M60 16v34M56 16v10a4 4 0 0 0 8 0V16" stroke={visual.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "Arts & Culture":
      return (
        <svg viewBox="0 0 96 64" width="84" height="56" fill="none" aria-hidden="true">
          <path d="M48 12c-16 0-28 9.5-28 21s11 19 23 19c4 0 7-2.5 7-5.5 0-2-1.5-3.5-1.5-5.5 0-2.5 2-4 5-4h6c9 0 16-6 16-14 0-6.5-12-11-27.5-11z" fill="#fffefa" stroke={visual.accent} strokeWidth="2" />
          <circle cx="34" cy="27" r="3.5" fill="#d96b43" />
          <circle cx="45" cy="21" r="3.5" fill="#e2a94c" />
          <circle cx="58" cy="23" r="3.5" fill={visual.soft} />
          <circle cx="33" cy="38" r="3.5" fill="#1b3a5c" />
        </svg>
      );
    case "Sports & Recreation":
    case "Health & Wellness":
      return (
        <svg viewBox="0 0 96 64" width="84" height="56" fill="none" aria-hidden="true">
          <circle cx="64" cy="20" r="8" fill="#e2a94c" />
          <path d="M18 48l18-24 14 16 10-12 18 20H18z" fill={visual.soft} stroke={visual.accent} strokeWidth="2" strokeLinejoin="round" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 96 64" width="84" height="56" fill="none" aria-hidden="true">
          <rect x="24" y="16" width="48" height="36" rx="7" fill="#fffefa" stroke={visual.accent} strokeWidth="2" />
          <path d="M24 27h48" stroke={visual.accent} strokeWidth="2" />
          <path d="M36 11v9M60 11v9" stroke={visual.accent} strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="38" cy="36" r="3" fill={visual.soft} />
          <circle cx="48" cy="36" r="3" fill="#e2a94c" />
          <circle cx="58" cy="36" r="3" fill={visual.soft} />
        </svg>
      );
  }
}

function easternKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function shortDayTag(date: Date, todayKey: string): string {
  if (easternKey(date) === todayKey) return "Today";
  return date.toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function highlightNote(event: Event): string {
  const costAge = costAndAgeLabel({
    isFree: event.isFree ?? null,
    costAmount: event.costAmount ?? null,
    minAge: event.minAge ?? null,
    maxAge: event.maxAge ?? null,
  });
  if (costAge) return costAge;
  if (event.availability === "registration-required") return "Registration required";
  if (event.category) return event.category;
  return "";
}

export default function HighlightCard({ event, todayKey }: { event: Event; todayKey: string }) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const photoRef = useCallback((el: HTMLImageElement | null) => {
    if (el?.complete && el.naturalWidth === 0) setPhotoFailed(true);
  }, []);

  const startDate = event.date.toDate();
  const dayTag = shortDayTag(startDate, todayKey);
  const timeRange = formatTimeRange(formatEventTime(event.date), formatEventTime(event.endDate));
  const town = townSuffix(event.location, event.town);
  const where = town ? `${event.location} · ${town}` : event.location || event.town || "";
  const note = highlightNote(event);
  const visual = CATEGORY_VISUALS[event.category ?? ""] ?? CATEGORY_VISUALS.Community;
  const photo = typeof event.imageUrl === "string" && /^https?:\/\//i.test(event.imageUrl) ? event.imageUrl : null;

  return (
    <Link href={`/events/${encodeURIComponent(event.id)}`} className="pick-card">
      <div className="pick-card__art" style={{ background: visual.bg }} aria-hidden="true">
        {photo && !photoFailed ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={photoRef}
            src={photo}
            alt=""
            loading="eager"
            className="pick-card__photo"
            onError={() => setPhotoFailed(true)}
          />
        ) : (
          <CategoryEmblem category={event.category} visual={visual} />
        )}
      </div>
      <div className="pick-card__body">
        <p className="pick-card__tag">
          <span>{dayTag}</span>
          {timeRange && (
            <>
              <span className="pick-card__sep" aria-hidden="true">·</span>
              <span>{timeRange}</span>
            </>
          )}
        </p>
        <h3 className="pick-card__title">{event.title}</h3>
        {where && <p className="pick-card__where">{where}</p>}
        {note && <p className="pick-card__note">{note}</p>}
      </div>
    </Link>
  );
}
