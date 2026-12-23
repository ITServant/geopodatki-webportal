import { ImageResponse } from "next/og"
import type { NextRequest } from "next/server"

export const runtime = "edge"

const size = {
  width: 1200,
  height: 630,
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)

  const title = searchParams.get("title") ?? "geopodatki.si"
  const subtitle =
    searchParams.get("subtitle") ??
    "Neodvisni agregator javnih prostorskih registrov Slovenije"
  const locale = searchParams.get("locale") ?? "sl"

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
        overflow: "hidden",
        background: "#FAFAF9",
        fontFamily: '"Manrope", "Inter", sans-serif',
      }}
    >
      {/* Subtle accent top bar */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: "8px",
          background: "#C8431A",
        }}
      />

      {/* Clean card */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          justifyContent: "center",
          padding: "56px 72px",
          borderRadius: "24px",
          background: "#FFFFFF",
          border: "1px solid #E5E7EB",
          maxWidth: "86%",
          textAlign: "left",
        }}
      >
        <p
          style={{
            fontSize: "18px",
            fontWeight: 600,
            color: "#C8431A",
            marginBottom: "16px",
            letterSpacing: "2px",
            textTransform: "uppercase",
          }}
        >
          {locale.toUpperCase()} · 212 občin · GURS / OPN / DRSV / ARSO
        </p>
        <h1
          style={{
            fontSize: "64px",
            fontWeight: 700,
            color: "#14181F",
            margin: 0,
            lineHeight: 1.1,
            letterSpacing: "-0.02em",
          }}
        >
          {title}
        </h1>
        {subtitle && (
          <p
            style={{
              fontSize: "28px",
              color: "#4B5563",
              marginTop: "20px",
              marginBottom: 0,
              lineHeight: 1.35,
            }}
          >
            {subtitle}
          </p>
        )}
      </div>

      {/* Footer */}
      <p
        style={{
          position: "absolute",
          bottom: "32px",
          fontSize: "18px",
          color: "#6B7280",
          letterSpacing: "0.5px",
        }}
      >
        geopodatki.si
      </p>
    </div>,
    {
      ...size,
      // Use Inter font for better rendering
      // If you want to use a custom font, load it here
    }
  )
}
