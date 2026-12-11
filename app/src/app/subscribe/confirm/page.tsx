import type { Metadata } from "next";
import { ConfirmSubscription } from "@/components/ConfirmSubscription";

export const metadata: Metadata = {
  title: "Confirm the Friday email",
  robots: { index: false },
};

export default async function ConfirmSubscriptionPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token = "" } = await searchParams;
  return (
    <div className="notice-page">
      <p className="eyebrow">Friday email</p>
      <ConfirmSubscription token={token} />
    </div>
  );
}
