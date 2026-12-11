import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfirmSubscription } from "../ConfirmSubscription";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  replace.mockReset();
});

describe("ConfirmSubscription", () => {
  it("offers a fresh signup when the link has no token", () => {
    render(<ConfirmSubscription token="" />);
    expect(screen.getByRole("heading", { name: "That link didn't work." })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign up again" })).toHaveAttribute("href", "/subscribe");
  });

  it("moves to the confirmed page when the link is accepted", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({ ok: true, status: "confirmed" }), { status: 200 }));
    render(<ConfirmSubscription token="signed-token" />);
    fireEvent.click(screen.getByRole("button", { name: "Yes, confirm" }));
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/subscribe/confirmed?status=confirmed"));
  });

  it("calls an expired or rejected link expired", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify({ ok: false, status: "invalid" }), { status: 400 }));
    render(<ConfirmSubscription token="old-token" />);
    fireEvent.click(screen.getByRole("button", { name: "Yes, confirm" }));
    expect(await screen.findByRole("heading", { name: "That link didn't work." })).toBeInTheDocument();
  });

  it("keeps the link usable when the server is briefly down", async () => {
    const request = vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, status: "unavailable" }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, status: "confirmed" }), { status: 200 }));
    render(<ConfirmSubscription token="signed-token" />);
    fireEvent.click(screen.getByRole("button", { name: "Yes, confirm" }));
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/subscribe/confirmed?status=confirmed"));
    expect(request).toHaveBeenCalledTimes(2);
  });
});
