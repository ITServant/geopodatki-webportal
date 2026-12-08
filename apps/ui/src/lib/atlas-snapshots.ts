import type { GeoParcelFound } from "./analiza-export-gate"
import {
  computeParcelSnapshotBbox,
  type ParcelBboxD96,
} from "./dof-parcel-snapshot"

export interface AtlasLayerSnapshots {
  bbox: ParcelBboxD96 | null
  nrpPngBytes: Uint8Array | null
  drsvPngBytes: Uint8Array | null
  regimesPngBytes: Uint8Array | null
  zkgjiPngBytes: Uint8Array | null
}

const SNAPSHOT_TIMEOUT_MS = 2500

function isPng(buf: Uint8Array): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  )
}

async function fetchPngWithTimeout(url: string): Promise<Uint8Array | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, SNAPSHOT_TIMEOUT_MS)

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "image/png" },
    })
    if (!res.ok) return null
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (!isPng(bytes)) return null

    return bytes
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function fetchFirstAvailablePng(
  urls: string[]
): Promise<Uint8Array | null> {
  const results = await Promise.all(urls.map(fetchPngWithTimeout))

  return results.find((r) => r !== null) ?? null
}

export async function fetchAtlasLayerSnapshots(
  summary: GeoParcelFound
): Promise<AtlasLayerSnapshots> {
  const bbox = computeParcelSnapshotBbox(summary, 0.35)
  if (!bbox) {
    return {
      bbox: null,
      nrpPngBytes: null,
      drsvPngBytes: null,
      regimesPngBytes: null,
      zkgjiPngBytes: null,
    }
  }

  const bboxParam = [
    bbox.minX.toFixed(2),
    bbox.minY.toFixed(2),
    bbox.maxX.toFixed(2),
    bbox.maxY.toFixed(2),
  ].join(",")
  const encodedBbox = encodeURIComponent(bboxParam)

  const nrpUrls = [
    `https://storitve.pis.gov.si/geoserver/mnvp/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=NRP_OPN&STYLES=&FORMAT=image/png&TRANSPARENT=true&SRS=EPSG:3794&WIDTH=900&HEIGHT=640&BBOX=${encodedBbox}`,
    `https://geohub.gov.si/ags/rest/services/MDP/NRP_PIS/MapServer/export?bbox=${encodedBbox}&bboxSR=3794&imageSR=3794&size=900,640&format=png32&transparent=true&f=image`,
  ]

  const drsvUrls = [
    `https://geohub.gov.si/ags/rest/services/DRSV/Opozorilna_KP_new/MapServer/export?bbox=${encodedBbox}&bboxSR=3794&imageSR=3794&size=900,640&format=png32&transparent=true&f=image&layers=show:0,1,2,3,4`,
    `https://geohub.gov.si/ags/rest/services/DRSV/Ogrozena_obmocja/MapServer/export?bbox=${encodedBbox}&bboxSR=3794&imageSR=3794&size=900,640&format=png32&transparent=true&f=image&layers=show:0,1,2`,
  ]

  const regimesUrls = [
    `https://geohub.gov.si/ags/rest/services/MK/ISKD_EVRD/MapServer/export?bbox=${encodedBbox}&bboxSR=3794&imageSR=3794&size=900,640&format=png32&transparent=true&f=image&layers=show:3319`,
    `https://geohub.gov.si/ags/rest/services/DRSV/Varstvo_voda/MapServer/export?bbox=${encodedBbox}&bboxSR=3794&imageSR=3794&size=900,640&format=png32&transparent=true&f=image&layers=show:0,1,2`,
    `https://geohub.gov.si/ags/rest/services/DRSV/Zavarovana_in_varovana_obmocja_po_ZON/MapServer/export?bbox=${encodedBbox}&bboxSR=3794&imageSR=3794&size=900,640&format=png32&transparent=true&f=image`,
  ]

  const zkgjiUrl =
    `https://ipi.eprostor.gov.si/wms-si-gurs-zkgji/wms` +
    `?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap` +
    `&LAYERS=SI.GURS.ZKGJI:ZKGJI_VODOVOD,SI.GURS.ZKGJI:ZKGJI_KANALIZACIJA,SI.GURS.ZKGJI:ZKGJI_ELEKTRIKA` +
    `&STYLES=&FORMAT=image/png&TRANSPARENT=true` +
    `&SRS=EPSG:3794&WIDTH=900&HEIGHT=640&BBOX=${encodedBbox}`

  const [nrpPngBytes, drsvPngBytes, regimesPngBytes, zkgjiPngBytes] =
    await Promise.all([
      fetchFirstAvailablePng(nrpUrls),
      fetchFirstAvailablePng(drsvUrls),
      fetchFirstAvailablePng(regimesUrls),
      fetchPngWithTimeout(zkgjiUrl),
    ])

  return {
    bbox,
    nrpPngBytes,
    drsvPngBytes,
    regimesPngBytes,
    zkgjiPngBytes,
  }
}
