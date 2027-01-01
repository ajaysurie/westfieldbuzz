"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { validateSearchIntent, type SearchIntent } from "@/lib/search/event-intent";

const HANDOFF_KEY = "westfieldbuzz:search-handoff";
const SAVED_HANDOFF_KEY = "westfieldbuzz:saved-search-handoff";

export function storeSearchHandoff(query: string): void {
  const value = query.trim().slice(0, 400);
  // The latest request wins; one left by an interrupted navigation must not.
  window.sessionStorage.removeItem(SAVED_HANDOFF_KEY);
  if (value) window.sessionStorage.setItem(HANDOFF_KEY, value);
}

export function consumeSearchHandoff(): string {
  const value = window.sessionStorage.getItem(HANDOFF_KEY) ?? "";
  window.sessionStorage.removeItem(HANDOFF_KEY);
  return value;
}

/** Carry a saved search's filters to /search; its label alone is too short to search for. */
export function storeSavedSearchHandoff(saved: { label: string; intent: SearchIntent }): void {
  window.sessionStorage.removeItem(HANDOFF_KEY);
  window.sessionStorage.setItem(SAVED_HANDOFF_KEY, JSON.stringify(saved));
}

export function consumeSavedSearchHandoff(): { label: string; intent: SearchIntent } | null {
  const raw = window.sessionStorage.getItem(SAVED_HANDOFF_KEY);
  window.sessionStorage.removeItem(SAVED_HANDOFF_KEY);
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as { label?: unknown; intent?: unknown };
    const intent = validateSearchIntent(saved.intent);
    return intent && typeof saved.label === "string" ? { label: saved.label, intent } : null;
  } catch {
    return null;
  }
}

export default function HomeSearch({ starters }: { starters: string[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const go = (value: string) => {
    storeSearchHandoff(value);
    router.push("/search");
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    go(query);
  };
  return <>
    <form onSubmit={submit} className="event-search-form">
      <label htmlFor="home-search" className="sr-only">Search local events</label>
      <svg className="event-search-form__icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m15.5 15.5 5 5" />
      </svg>
      <input id="home-search" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="What can we do Saturday?" minLength={2} required />
      <button type="submit" aria-label="Search local events"><span aria-hidden="true">→</span></button>
    </form>
    <div className="search-starters" aria-label="Suggested searches">
      {starters.map((starter) => <button key={starter} type="button" onClick={() => go(starter)}>{starter}</button>)}
    </div>
  </>;
}
