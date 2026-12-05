import v8 from "node:v8"

import { NextResponse } from "next/server"

export const dynamic = "force-dynamic"

export async function GET() {
  const memory = process.memoryUsage()
  const heapStats = v8.getHeapStatistics()

  const heapLimit = heapStats.heap_size_limit
  const heapUsed = memory.heapUsed
  const utilizationPct = Number(((heapUsed / heapLimit) * 100).toFixed(2))

  const now = new Date()

  return NextResponse.json(
    {
      status: "ready",
      uptime: process.uptime(),
      heap: {
        usedBytes: heapUsed,
        totalBytes: memory.heapTotal,
        limitBytes: heapLimit,
        utilizationPct,
        rssBytes: memory.rss,
        externalBytes: memory.external,
      },
      cache: {
        routeCacheSize: 0,
      },
      timestamp: now.toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "Content-Type": "application/json",
      },
    }
  )
}
