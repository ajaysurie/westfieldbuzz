import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SearchNotice from "../SearchNotice";
import type { EventSearchSuccess } from "@/lib/search/search-contract";

afterEach(cleanup);

const result = (fallbackUsed: boolean) => ({ fallbackUsed, ambiguities: [] }) as unknown as EventSearchSuccess;

describe("SearchNotice", () => {
  // The post-deploy smoke test finds keyword fallback by this marker.
  it("marks keyword fallback in plain words", () => {
    const { container } = render(<SearchNotice result={result(true)} onRefine={vi.fn()} loading={false} />);
    expect(container.querySelector("[data-search-fallback]")).not.toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("These are simple keyword matches for now.");
    expect(container.textContent).not.toMatch(/parser/i);
  });

  it("stays quiet when the model understood the search", () => {
    const { container } = render(<SearchNotice result={result(false)} onRefine={vi.fn()} loading={false} />);
    expect(container.querySelector("[data-search-fallback]")).toBeNull();
  });
});
