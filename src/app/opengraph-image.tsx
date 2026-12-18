import { ImageResponse } from "next/og";
import { SITE_URL } from "@/lib/site";

export const alt = "Mitora — Training Ledger. The bar does not move on vibes.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#0b0c0a",
          color: "#edeede",
          padding: 72,
          fontFamily: "sans-serif",
          position: "relative",
        }}
      >
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: 10,
            background: "#d8ff3e",
          }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 48,
              height: 48,
              background: "#d8ff3e",
              color: "#0c0e00",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 34,
              fontWeight: 800,
            }}
          >
            M
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span
              style={{
                fontSize: 26,
                fontWeight: 700,
                letterSpacing: 8,
                textTransform: "uppercase",
              }}
            >
              Mitora
            </span>
            <span
              style={{
                fontSize: 14,
                letterSpacing: 4,
                color: "#6f766a",
                textTransform: "uppercase",
              }}
            >
              Training Ledger
            </span>
          </div>
          <span
            style={{
              marginLeft: "auto",
              fontSize: 14,
              letterSpacing: 4,
              color: "#6f766a",
              textTransform: "uppercase",
            }}
          >
            Volume · RIR · Double progression
          </span>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontSize: 116,
            fontWeight: 800,
            lineHeight: 0.9,
            letterSpacing: -1,
            textTransform: "uppercase",
          }}
        >
          <span>The bar does not</span>
          <span>
            move on <span style={{ color: "#d8ff3e" }}>vibes.</span>
          </span>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            borderTop: "1px solid #2a2e27",
            paddingTop: 28,
          }}
        >
          <span style={{ fontSize: 22, color: "#a2a897", maxWidth: 620 }}>
            Write the block down. Log the sets. The next load is already decided.
          </span>
          <span
            style={{
              fontSize: 18,
              letterSpacing: 3,
              color: "#d8ff3e",
              textTransform: "uppercase",
            }}
          >
            {SITE_URL.replace(/^https?:\/\//, "")}
          </span>
        </div>
      </div>
    ),
    size,
  );
}
