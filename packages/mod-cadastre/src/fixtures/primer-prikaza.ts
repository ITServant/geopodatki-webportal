import {
  ParcelSummaryV1Schema,
  type ParcelSummaryV1,
} from "../contracts/parcel-summary-v1.js"

const RAW_PRIMER_PRIKAZA = [
  {
    schemaVersion: "1.0" as const,
    eid: "10010000173604123",
    koId: 1736,
    koName: "Vič",
    parcelNumber: "412/3",
    municipality: "Ljubljana",
    areaOfficialM2: 648,
    centroidD96TM: [459812.4, 100342.8] as [number, number],
    boundaryStatus: "UREJENA" as const,
    hasUnregisteredExtension: false,
    extensionDeltaPct: null,
    dofEpoch: "2021–2023",
    snapshotDate: "2026-12-01",
    nrpSplit: [
      {
        code: "SSse",
        label: "Splošne stanovanjske površine",
        pct: 84,
        tone: "residential" as const,
      },
      {
        code: "CD",
        label: "Prometne površine",
        pct: 16,
        tone: "road" as const,
      },
    ],
  },
  {
    schemaVersion: "1.0" as const,
    eid: "10010000158108912",
    koId: 1581,
    koName: "Kočevje",
    parcelNumber: "891/2",
    municipality: "Kočevje",
    areaOfficialM2: 1420.5,
    centroidD96TM: [489210.2, 54118.6] as [number, number],
    boundaryStatus: "NEUREJENA" as const,
    hasUnregisteredExtension: true,
    extensionDeltaPct: 28,
    dofEpoch: "2021–2023",
    snapshotDate: "2026-12-01",
    nrpSplit: [
      {
        code: "SK",
        label: "Površine podeželskega naselja",
        pct: 42,
        tone: "residential" as const,
      },
      {
        code: "K1",
        label: "Najboljša kmetijska zemljišča",
        pct: 38,
        tone: "agri" as const,
      },
      {
        code: "GO",
        label: "Gozdna zemljišča",
        pct: 20,
        tone: "forest" as const,
      },
    ],
  },
]

export const PRIMER_PRIKAZA_PARCELS: ParcelSummaryV1[] = RAW_PRIMER_PRIKAZA.map(
  (item) => ParcelSummaryV1Schema.parse(item)
)
