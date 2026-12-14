import type { GeoPoolLike, SubjectBundlePayload } from "./subject-bundle"

export interface S55DatasetAvailability {
  mopeEizPopulated: boolean
  zces2Populated: boolean
  arsoNoisePopulated: boolean
}

const AVAILABILITY_TTL_MS = 5 * 60 * 1000
let cachedAvailability: null | {
  expiresAt: number
  value: S55DatasetAvailability
} = null

export const S55_SYNCING_NOTICE_SL =
  "Podatkovna zbirka je v sinhronizaciji — preverite uradni register"

async function checkTableHasRows(
  pool: GeoPoolLike,
  tableName: string
): Promise<boolean> {
  try {
    const res = await pool.query<{ has_rows: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM ${tableName} LIMIT 1) AS has_rows`
    )

    return Boolean(res.rows[0]?.has_rows)
  } catch {
    return false
  }
}

export async function loadS55DatasetAvailability(
  pool: GeoPoolLike | null
): Promise<S55DatasetAvailability> {
  if (!pool) {
    return {
      mopeEizPopulated: false,
      zces2Populated: false,
      arsoNoisePopulated: false,
    }
  }
  if (cachedAvailability && cachedAvailability.expiresAt > Date.now()) {
    return cachedAvailability.value
  }

  const [mopeEizPopulated, zces2Populated, hasContours, hasCoverage] =
    await Promise.all([
      checkTableHasRows(pool, "cadastre.mope_eiz"),
      checkTableHasRows(pool, "cadastre.zces2_road_corridors"),
      checkTableHasRows(pool, "cadastre.arso_noise_contours"),
      checkTableHasRows(pool, "cadastre.arso_noise_coverage"),
    ])

  const value: S55DatasetAvailability = {
    mopeEizPopulated,
    zces2Populated,
    arsoNoisePopulated: hasContours || hasCoverage,
  }
  cachedAvailability = {
    expiresAt: Date.now() + AVAILABILITY_TTL_MS,
    value,
  }

  return value
}

export function buildHonestS55Perks(opts: {
  perks: SubjectBundlePayload["perks"] | null | undefined
  availability: S55DatasetAvailability
  roadCorridorFallback?: string | null
  pvgisFallback?: null | {
    annualKwhPerKwp: number
    optimalSlopeDeg: number | null
    optimalAzimuthDeg: number | null
    horizonUsed: boolean
  }
}) {
  const { perks, availability, roadCorridorFallback, pvgisFallback } = opts

  const eiz = perks?.eiz?.[0]
    ? {
        matched: true,
        energyClass: perks.eiz[0].energy_class,
        heatingDemandKwhM2a: perks.eiz[0].heating_demand_kwh_m2a,
        validUntil: perks.eiz[0].valid_until,
        summarySl: `Energijski razred ${perks.eiz[0].energy_class}${perks.eiz[0].heating_demand_kwh_m2a != null ? ` (${perks.eiz[0].heating_demand_kwh_m2a.toFixed(1).replace(".", ",")} kWh/m²a)` : ""}${perks.eiz[0].valid_until ? `, velja do ${perks.eiz[0].valid_until}` : ""}.`,
      }
    : availability.mopeEizPopulated
      ? {
          matched: false,
          summarySl:
            "Energetska izkaznica (MOPE EIz) v registru ni zabeležena.",
        }
      : {
          matched: false,
          summarySl: `${S55_SYNCING_NOTICE_SL} (MOPE EIz).`,
        }

  const zces2 = perks?.zces2?.length
    ? {
        affected: true,
        summarySl: `Varovalni pas državnih cest (${perks.zces2.map((z) => `${z.road_category} (${String(z.corridor_width_m)} m)`).join(", ")})`,
        operatorSl: perks.zces2.map((z) => z.operator).join(", "),
      }
    : roadCorridorFallback
      ? {
          affected: true,
          summarySl: `Varovalni pas ceste (${roadCorridorFallback})`,
        }
      : availability.zces2Populated
        ? {
            affected: false,
            summarySl:
              "Parcela ne sega v varovalni pas državnih cest (DRSI / DARS).",
          }
        : {
            affected: false,
            summarySl: `${S55_SYNCING_NOTICE_SL} (ZCes-2 / DRSI / DARS).`,
          }

  const pvgis = perks?.pvgis
    ? {
        annualKwhPerKwp: perks.pvgis.annual_kwh_per_kwp,
        optimalSlopeDeg: perks.pvgis.optimal_slope_deg,
        optimalAzimuthDeg: perks.pvgis.optimal_azimuth_deg,
        horizonUsed: perks.pvgis.horizon_used,
      }
    : (pvgisFallback ?? null)

  const arsoNoise = perks?.arso_noise
    ? perks.arso_noise.contours?.length
      ? {
          inCoverage: perks.arso_noise.in_coverage,
          summarySl: perks.arso_noise.contours
            .map(
              (c) =>
                `${c.indicator} ${String(c.db_low)}–${String(c.db_high ?? c.db_low + 5)} dB (${c.noise_source})`
            )
            .join("; "),
        }
      : perks.arso_noise.in_coverage
        ? {
            inCoverage: true,
            summarySl:
              "Znotraj kartiranega območja, brez preseženih pragov hrupa",
          }
        : availability.arsoNoisePopulated
          ? {
              inCoverage: false,
              summarySl: "Izven kartiranega območja strateških kart hrupa ARSO",
            }
          : {
              inCoverage: false,
              summarySl: `${S55_SYNCING_NOTICE_SL} (ARSO strateške karte hrupa).`,
            }
    : availability.arsoNoisePopulated
      ? {
          inCoverage: false,
          summarySl: "Izven kartiranega območja strateških kart hrupa ARSO",
        }
      : {
          inCoverage: false,
          summarySl: `${S55_SYNCING_NOTICE_SL} (ARSO strateške karte hrupa).`,
        }

  return { eiz, zces2, pvgis, arsoNoise }
}
