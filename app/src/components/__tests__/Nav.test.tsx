import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import Nav from "../Nav";

const pathname = vi.hoisted(() => ({ value: "/" }));

vi.mock("next/navigation", () => ({ usePathname: () => pathname.value }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: null, photoURL: null, logout: vi.fn() }),
}));
vi.mock("@/lib/admin", () => ({ isUserAdmin: vi.fn(async () => false) }));

afterEach(cleanup);

describe("Nav", () => {
  it("sends Friday list to the standalone signup page on desktop and mobile", () => {
    pathname.value = "/";
    render(<Nav />);
    const links = screen.getAllByRole("link", { name: "Friday list" });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute("href", "/subscribe");
      expect(link).not.toHaveAttribute("aria-current");
    }
  });

  it("gives the call-to-action style to Friday list and nothing else in the desktop bar", () => {
    pathname.value = "/";
    const { container } = render(<Nav />);
    const ctas = Array.from(container.querySelectorAll(".site-nav__links .site-nav__cta"));
    expect(ctas.map((link) => link.textContent?.trim())).toEqual(["Friday list"]);
  });

  it("marks Friday list as current on the signup page and its confirmation steps", () => {
    for (const path of ["/subscribe", "/subscribe/confirmed"]) {
      pathname.value = path;
      render(<Nav />);
      for (const link of screen.getAllByRole("link", { name: "Friday list" })) {
        expect(link).toHaveAttribute("aria-current", "page");
      }
      cleanup();
    }
  });
});
