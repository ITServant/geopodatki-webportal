import { ImageResponse } from "next/og"
import type { NextRequest } from "next/server"

export const runtime = "edge"

const size = {
  width: 1200,
  height: 630,
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)

  const title = searchParams.get("title") ?? "My App"
  const subtitle = searchParams.get("subtitle") ?? "Next.js + Strapi Starter"
  const locale = searchParams.get("locale") ?? "en"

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
        background:
          "linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #1e1b4b 100%)",
        fontFamily: '"Inter", sans-serif',
      }}
    >
      {/* Ambient orbs */}
      <div
        style={{
          position: "absolute",
          top: "-20%",
          left: "-10%",
          width: "500px",
          height: "500px",
          borderRadius: "50%",
          background:
            "radial-gradient(circle, rgba(124,58,237,0.4) 0%, transparent 70%)",
          filter: "blur(60px)",
        }}
      />
      <div
        style={{
          position: "absolute",
          bottom: "-20%",
          right: "-10%",
          width: "500px",
          height: "500px",
          borderRadius: "50%",
          background:
            "radial-gradient(circle, rgba(59,130,246,0.4) 0%, transparent 70%)",
          filter: "blur(60px)",
        }}
      />

      {/* Glass card */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "48px 64px",
          borderRadius: "24px",
          background: "rgba(255,255,255,0.08)",
          backdropFilter: "blur(16px)",
          border: "1px solid rgba(255,255,255,0.15)",
          boxShadow: "0 25px 50px -12px rgba(0,0,0,0.5)",
          maxWidth: "80%",
          textAlign: "center",
        }}
      >
        <p
          style={{
            fontSize: "20px",
            color: "rgba(168,85,247,0.9)",
            marginBottom: "16px",
            letterSpacing: "2px",
            textTransform: "uppercase",
          }}
        >
          {locale.toUpperCase()}
        </p>
        <h1
          style={{
            fontSize: "64px",
            fontWeight: 700,
            color: "white",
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
              color: "rgba(255,255,255,0.7)",
              marginTop: "16px",
              marginBottom: 0,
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
          fontSize: "16px",
          color: "rgba(255,255,255,0.4)",
          letterSpacing: "1px",
        }}
      >
        example.com
      </p>
    </div>,
    {
      ...size,
      // Use Inter font for better rendering
      // If you want to use a custom font, load it here
    }
  )
}
