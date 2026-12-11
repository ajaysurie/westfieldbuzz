import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const alt = "Westfield Buzz: what's on around Westfield, New Jersey";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The link preview for every page without its own (event pages have one). */
export default async function Image() {
  const [font, art] = await Promise.all([
    readFile(join(process.cwd(), "assets/fonts/InstrumentSerif-Regular.ttf")),
    readFile(join(process.cwd(), "public/event-cats/westfield-hero.png")),
  ]);
  const background = `data:image/png;base64,${art.toString("base64")}`;

  return new ImageResponse(
    (
      <div style={{ position: "relative", width: "100%", height: "100%", display: "flex", background: "#f7f3eb" }}>
        <img
          src={background}
          alt=""
          style={{ position: "absolute", top: 0, right: 0, width: 700, height: 630, objectFit: "cover" }}
        />
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            background: "linear-gradient(90deg, #f7f3eb 0%, #f7f3eb 46%, rgba(247,243,235,0.55) 66%, rgba(247,243,235,0) 86%)",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 72,
            top: 0,
            bottom: 0,
            width: 680,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            color: "#17212b",
          }}
        >
          <span style={{ fontSize: 24, fontWeight: 700, letterSpacing: 6, textTransform: "uppercase", color: "#1b3a5c" }}>
            Westfield Buzz
          </span>
          <span style={{ marginTop: 22, fontFamily: "InstrumentSerif", fontSize: 92, lineHeight: 0.98, letterSpacing: -2 }}>
            What&apos;s on around Westfield this week.
          </span>
          <span style={{ marginTop: 28, fontSize: 28, color: "#44525e" }}>
            Library, downtown, and nearby-town events in one list.
          </span>
          <span style={{ marginTop: 34, fontSize: 22, fontWeight: 700, color: "#1b3a5c" }}>westfieldbuzz.com</span>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [{ name: "InstrumentSerif", data: font, weight: 400, style: "normal" }],
    }
  );
}
