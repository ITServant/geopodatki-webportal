"use client"

import "maplibre-gl/dist/maplibre-gl.css"

import { addProtocol, Map, Marker, setWorkerUrl } from "maplibre-gl"
import { Protocol } from "pmtiles"
import { useEffect } from "react"

export interface MapLibreRuntime {
  Map: typeof Map
  Marker: typeof Marker
  addProtocol: typeof addProtocol
  setWorkerUrl: typeof setWorkerUrl
  Protocol: typeof Protocol
}

export function MapLibreLoader({
  onReady,
}: {
  onReady: (runtime: MapLibreRuntime) => void
}) {
  useEffect(() => {
    onReady({ Map, Marker, addProtocol, setWorkerUrl, Protocol })
  }, [onReady])

  return null
}
