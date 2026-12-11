import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import WeatherBanner from "../WeatherBanner";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// The shape Open-Meteo returns for `daily=precipitation_probability_max`.
const forecast = {
  latitude: 40.65,
  longitude: -74.35,
  timezone: "America/New_York",
  daily_units: { time: "iso8601", precipitation_probability_max: "%" },
  daily: {
    time: ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16"],
    precipitation_probability_max: [3, 10, 0, 5, 99, 94, 20],
  },
};

describe("WeatherBanner", () => {
  it("warns about rain from a real forecast response", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify(forecast), { status: 200 }));
    render(<WeatherBanner startKey="2026-12-10" endKey="2026-12-16" />);
    expect(await screen.findByText("Rain expected Monday and Tuesday.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Indoor ideas for Monday/ })).toHaveAttribute(
      "href",
      "/search?q=Indoors%20Monday"
    );
  });

  it("stays out of the way when no rain is likely", async () => {
    const dry = { ...forecast, daily: { ...forecast.daily, precipitation_probability_max: [0, 0, 0, 0, 0, 0, 0] } };
    const request = vi.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify(dry), { status: 200 }));
    const { container } = render(<WeatherBanner startKey="2026-12-10" endKey="2026-12-16" />);
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    // Let the response parse and any state update land before judging.
    await act(async () => {
      await request.mock.results[0]?.value;
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(container).toBeEmptyDOMElement();
  });
});
