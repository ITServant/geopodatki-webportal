import { execFile } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { promisify } from "node:util"

import { OPN_12_MESTNE_OBCINE } from "./lib/opn-12-catalog.mjs"
import { splitDecreeIntoArticles } from "./lib/opn-decree-parser.mjs"

const execFileAsync = promisify(execFile)

function loadEnvIfNeeded() {
  if (process.env.DATABASE_URL_GEO) return
  const envPath = path.resolve(process.cwd(), ".env")
  if (!fs.existsSync(envPath)) return
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/)
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue
    const eq = trimmed.indexOf("=")
    const key = trimmed.slice(0, eq).trim()
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "")
    if (!process.env[key]) {
      process.env[key] = val
    }
  }
}

function stripHtmlToText(html) {
  return html
    .replaceAll(/<script[\s\S]*?<\/script>/gi, "\n")
    .replaceAll(/<style[\s\S]*?<\/style>/gi, "\n")
    .replaceAll(/<\/(?:p|div|li|h[1-6]|tr|br\s*\/?)>/gi, "\n")
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll(/[ \t]+/g, " ")
    .replaceAll(/\n{3,}/g, "\n\n")
    .trim()
}

function extractPisrsId(sourceUrl) {
  const queryMatch = /pisrs\.si\/pregledPredpisa\?id=([A-Za-z0-9_]+)/i.exec(
    sourceUrl
  )
  if (queryMatch?.[1]) return queryMatch[1]
  const apiMatch = /pisrs\.si\/api\/rezultat\/zbirka\/id\/([A-Za-z0-9_]+)/i.exec(
    sourceUrl
  )

  return apiMatch?.[1] ?? null
}

function extractPisrsBesediloText(rawBesedilo) {
  const html = Array.isArray(rawBesedilo)
    ? rawBesedilo
        .map((item) =>
          typeof item === "string" ? item : String(item?.vsebina ?? "")
        )
        .join("\n")
    : typeof rawBesedilo === "string"
      ? rawBesedilo
      : ""

  return html ? stripHtmlToText(html) : ""
}

async function fetchPisrsDecreeText(pisrsId) {
  const metaUrl = `https://pisrs.si/api/rezultat/zbirka/id/${pisrsId}`
  const metaRes = await fetch(metaUrl, {
    headers: {
      "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)",
      accept: "application/json",
    },
    signal: AbortSignal.timeout(25_000),
  })
  if (!metaRes.ok) {
    throw new Error(`HTTP ${String(metaRes.status)} fetching ${metaUrl}`)
  }
  const metaJson = await metaRes.json()
  const data = metaJson?.data ?? metaJson
  const npbId = data?.datoteke?.[0]?.npbVerzija?.id
  if (npbId) {
    const detailsUrl = `https://pisrs.si/api/rezultat/neuradno-precisceno-besedilo/${String(npbId)}/details`
    const detailsRes = await fetch(detailsUrl, {
      headers: {
        "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)",
        accept: "application/json",
      },
      signal: AbortSignal.timeout(25_000),
    })
    if (!detailsRes.ok) {
      throw new Error(
        `HTTP ${String(detailsRes.status)} fetching ${detailsUrl}`
      )
    }
    const detailsJson = await detailsRes.json()
    const rawBesedilo = detailsJson?.data?.besedilo ?? detailsJson?.besedilo
    const parsedText = extractPisrsBesediloText(rawBesedilo)
    if (parsedText) {
      return parsedText
    }
  }

  const externalUrl =
    data?.virPovezaveOblike ?? data?.besedilo?.besediloZunanjiUrl
  if (typeof externalUrl === "string" && externalUrl.startsWith("http")) {
    return fetchDecreePlainText(externalUrl)
  }

  throw new Error(`PISRS ${pisrsId} returned no NPB text or gazette PDF URL`)
}

export async function fetchDecreePlainText(sourceUrl) {
  const pisrsId = extractPisrsId(sourceUrl)
  if (pisrsId) {
    return fetchPisrsDecreeText(pisrsId)
  }

  const res = await fetch(sourceUrl, {
    headers: {
      "user-agent": "geopodatki.si/1.0 (+https://geopodatki.si)",
      accept: "application/pdf,text/html,application/json;q=0.9,*/*;q=0.8",
    },
    signal: AbortSignal.timeout(25_000),
  })
  if (!res.ok) {
    throw new Error(`HTTP ${String(res.status)} fetching ${sourceUrl}`)
  }

  const ct = (res.headers.get("content-type") ?? "").toLowerCase()
  if (ct.includes("application/json")) {
    const json = await res.json()
    const rawBesedilo = json?.data?.besedilo ?? json?.besedilo
    const parsedText = extractPisrsBesediloText(rawBesedilo)
    if (parsedText) {
      return parsedText
    }
  }
  if (ct.includes("application/pdf") || sourceUrl.toLowerCase().endsWith(".pdf")) {
    const tmpPdf = path.join(
      os.tmpdir(),
      `gp-opn-${String(Date.now())}-${String(Math.random()).slice(2, 8)}.pdf`
    )
    try {
      const buf = Buffer.from(await res.arrayBuffer())
      fs.writeFileSync(tmpPdf, buf)
      const { stdout } = await execFileAsync("pdftotext", ["-layout", tmpPdf, "-"], {
        maxBuffer: 25 * 1024 * 1024,
      })

      return stdout
    } finally {
      if (fs.existsSync(tmpPdf)) fs.unlinkSync(tmpPdf)
    }
  }

  const html = await res.text()
  return stripHtmlToText(html)
}

export async function upsertDecreeArticles(client, city, articles) {
  let upserted = 0
  for (const art of articles) {
    await client.query(
      `INSERT INTO cadastre.opn_decree_articles (
         municipality_code, eup_code, nrp_code, article_no, paragraph_no,
         topic, title_sl, verbatim_text, parameters_json,
         citation_locator, uradni_list_ref, source_url, confidence, updated_at
       )
       VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9::jsonb,
         $10, $11, $12, 'verbatim', now()
       )
       ON CONFLICT (
         municipality_code,
         COALESCE(eup_code, '*'),
         COALESCE(nrp_code, '*'),
         article_no,
         COALESCE(paragraph_no, '*')
       )
       DO UPDATE SET
         topic = EXCLUDED.topic,
         title_sl = EXCLUDED.title_sl,
         verbatim_text = EXCLUDED.verbatim_text,
         parameters_json = EXCLUDED.parameters_json,
         citation_locator = EXCLUDED.citation_locator,
         uradni_list_ref = EXCLUDED.uradni_list_ref,
         source_url = EXCLUDED.source_url,
         confidence = 'verbatim',
         updated_at = now()`,
      [
        city.code,
        art.eupCode,
        art.nrpCode,
        art.articleNo,
        art.paragraphNo,
        art.topic,
        art.titleSl,
        art.verbatimText,
        JSON.stringify(art.parameters ?? {}),
        art.citationLocator,
        city.uradniListRef,
        city.sourceUrl,
      ]
    )
    upserted += 1
  }

  return upserted
}

async function main() {
  loadEnvIfNeeded()
  const geoUrl = process.env.DATABASE_URL_GEO?.trim()
  if (!geoUrl) {
    throw new Error("DATABASE_URL_GEO is required for OPN decree ingestion.")
  }

  const { default: pg } = await import("pg")
  const pool = new pg.Pool({ connectionString: geoUrl })
  try {
    for (const city of OPN_12_MESTNE_OBCINE) {
      try {
        const text = await fetchDecreePlainText(city.sourceUrl)
        const articles = splitDecreeIntoArticles(text)
        const count = await upsertDecreeArticles(pool, city, articles)
        console.log(
          JSON.stringify({
            city: city.shortName,
            code: city.code,
            parsedArticles: articles.length,
            upserted: count,
          })
        )
      } catch (err) {
        console.warn(
          JSON.stringify({
            city: city.shortName,
            code: city.code,
            error: err instanceof Error ? err.message : String(err),
          })
        )
      }
    }
  } finally {
    await pool.end()
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  await main()
}
