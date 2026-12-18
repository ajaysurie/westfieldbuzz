"use client";

import { useCallback, useEffect, useState } from "react";
import AdminGate from "@/components/AdminGate";
import VenueKitsView from "@/components/VenueKitsView";
import { useAuth } from "@/lib/auth";
import type { VenueKitBatch } from "@/lib/venue-kits";

function VenueKits() {
  const { user } = useAuth();
  const [data, setData] = useState<VenueKitBatch | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!user) return;
    setError("");
    try {
      const response = await fetch("/api/admin/venue-kits", {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message ?? "Could not load the venue kits.");
      setData(body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load the venue kits.");
    }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  if (error) return <p className="text-[0.85rem]" style={{ color: "#a33" }}>{error}</p>;
  if (!data) return <p className="text-[0.85rem] text-ink-muted">Loading venue kits…</p>;
  return <VenueKitsView batch={data} />;
}

export default function AdminVenuesPage() {
  return (
    <AdminGate>
      <div className="mx-auto max-w-[720px] px-12 py-12 max-md:px-6">
        <div className="mb-3 text-[0.7rem] font-bold uppercase tracking-[0.15em]" style={{ color: "var(--accent)" }}>
          Admin
        </div>
        <h1 className="mb-6" style={{ fontFamily: "var(--font-display)", fontSize: "2rem", fontWeight: 400, color: "var(--ink)" }}>
          Venue share kits
        </h1>
        <VenueKits />
      </div>
    </AdminGate>
  );
}
