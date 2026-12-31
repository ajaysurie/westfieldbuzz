import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import TownMenu from "../TownMenu";

afterEach(cleanup);

describe("TownMenu", () => {
  const options = [
    { value: "Westfield", label: "Westfield", count: 12 },
    { value: "Chatham", label: "Chatham", count: 5 },
  ];

  it("opens, selects a town, and closes on Escape", () => {
    const onChange = vi.fn();
    render(
      <TownMenu
        placeholder="All towns"
        ariaLabel="Filter by town"
        value={null}
        options={options}
        onChange={onChange}
      />
    );

    const trigger = screen.getByRole("button", { name: "Filter by town" });
    expect(trigger).toHaveTextContent("All towns");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("listbox", { name: "Filter by town" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("option", { name: /Chatham/i }));
    expect(onChange).toHaveBeenCalledWith("Chatham");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("shows the active town label and clears when re-selected or All towns is chosen", () => {
    const onChange = vi.fn();
    render(
      <TownMenu
        placeholder="All towns"
        ariaLabel="Filter by town"
        value="Chatham"
        options={options}
        onChange={onChange}
      />
    );

    const trigger = screen.getByRole("button", { name: "Filter by town" });
    expect(trigger).toHaveTextContent("Chatham");
    expect(trigger).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("option", { name: "All towns" }));
    expect(onChange).toHaveBeenCalledWith(null);
  });
});
