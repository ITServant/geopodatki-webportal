import { z } from "zod"

export const NrpSegmentSchema = z.object({
  code: z.string().min(1),
  label: z.string().min(1),
  pct: z.number().min(0).max(100),
  tone: z.enum(["residential", "agri", "forest", "road"]),
})

export const ParcelSummaryV1Schema = z.object({
  schemaVersion: z.literal("1.0"),
  eid: z.string().min(1),
  koId: z.number().int().positive(),
  koName: z.string().min(1),
  parcelNumber: z.string().min(1),
  municipality: z.string().min(1),
  areaOfficialM2: z.number().positive(),
  centroidD96TM: z.tuple([z.number(), z.number()]),
  boundaryStatus: z.enum(["UREJENA", "NEUREJENA", "DELNO_UREJENA", "UNKNOWN"]),
  hasUnregisteredExtension: z.boolean(),
  extensionDeltaPct: z.number().nullable(),
  dofEpoch: z.string().min(1),
  snapshotDate: z.string().min(1),
  nrpSplit: z.array(NrpSegmentSchema).min(1),
})

export type ParcelSummaryV1 = z.infer<typeof ParcelSummaryV1Schema>
