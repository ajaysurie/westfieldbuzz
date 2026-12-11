import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import NotFound from "../not-found";
import SubscriptionConfirmedPage from "../subscribe/confirmed/page";
import { UnsubscribeForm } from "@/components/UnsubscribeForm";

afterEach(cleanup);

async function confirmedPage(status?: string) {
  render(await SubscriptionConfirmedPage({ searchParams: Promise.resolve(status ? { status } : {}) }));
}

describe("Friday email landing pages", () => {
  it.each(["confirmed", "already-confirmed"])("welcomes a %s subscriber and points to this week", async (status) => {
    await confirmedPage(status);
    expect(screen.getByRole("heading", { level: 1, name: "You're on the list." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See what's on this week" })).toHaveAttribute("href", "/");
  });

  it("offers a fresh signup for any other confirmation status", async () => {
    await confirmedPage("expired");
    expect(screen.getByRole("heading", { level: 1, name: "That link didn't work." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign up again" })).toHaveAttribute("href", "/subscribe");
  });

  it("explains an unsubscribe link without a token", () => {
    render(<UnsubscribeForm token="" />);
    expect(screen.getByRole("heading", { level: 1, name: "That link didn't work." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Westfield Buzz" })).toHaveAttribute("href", "/");
  });
});

describe("404 page", () => {
  it("sends people back to this week or the calendar", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1, name: "That page isn't here." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See what's on this week" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "browse the calendar" })).toHaveAttribute("href", "/events");
  });
});
