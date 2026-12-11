import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FridaySignup } from "../FridaySignup";

vi.mock("@/lib/auth", () => ({ useAuth: () => ({ user: null }) }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("FridaySignup", () => {
  it("submits an anonymous email and replaces the form with confirmation", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 202 })
    );
    render(<FridaySignup />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "ajay@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Get the list" }));
    await waitFor(() => expect(screen.getByText("Check your inbox.")).toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent("ajay@example.com");
    expect(fetch).toHaveBeenCalledWith(
      "/api/subscriptions",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("lets someone fix a mistyped address after sending", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), { status: 202 })
    );
    render(<FridaySignup />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "ajay@exmaple.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Get the list" }));
    fireEvent.click(await screen.findByRole("button", { name: "use a different email" }));
    expect(screen.getByLabelText("Email address")).toHaveValue("ajay@exmaple.com");
  });

  it("shows a plain message instead of a raw network error", async () => {
    vi.spyOn(global, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    render(<FridaySignup />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "ajay@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Get the list" }));
    await waitFor(() => expect(screen.getByText("Something went wrong. Please try again in a minute.")).toBeInTheDocument());
    expect(screen.queryByText(/Failed to fetch/)).not.toBeInTheDocument();
  });

  it("keeps the form usable after a server error", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ message: "Please try again." }), { status: 503 })
    );
    render(<FridaySignup />);
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "ajay@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Get the list" }));
    await waitFor(() => expect(screen.getByText("Please try again.")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Get the list" })).toBeEnabled();
  });
});
