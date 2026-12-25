import type { ClaimMetadata } from "./hero-and-permit-rules.js"
import type { ProtectionRegimeRecord } from "./protection-regimes.js"
import {
  NRP_CLASS_CATALOG,
  type PropertyArchetype,
} from "../classifier/archetype-classifier.js"

export interface MunicipalityPreemptionDecree {
  obcinaSifra: string
  obcinaName: string
  hasDecree: boolean
  decreeTitle: string | null
  uradniListRef: string | null
  responseDays: number
  scopeSummarySl: string
  appliesToNrpGroups: readonly string[]
  exemptsEtaznaLastnina: boolean
  reviewedBy?: string | null
  asOf?: string | null
}

export interface PreemptionRightHit {
  holderCode:
    | "OBCINA_ZUREP3"
    | "ZKZ_23"
    | "ZGS_47"
    | "ZVKD1_62"
    | "ZON_87"
    | "ZV1_16"
  holderLabelSl: string
  statuteRef: string
  responseDays: number | null
  applies: boolean
  exemptedReasonSl: string | null
  summarySl: string
}

export interface PreemptionEvaluationResult {
  hasStatutoryPreemption: boolean
  hits: PreemptionRightHit[]
  advisoryNoteSl: string
  claim: ClaimMetadata
}

export const PREEMPTION_ADVISORY_NOTE_SL =
  "Pred prodajo obvezno preverite tudi zakonito predkupno pravico solastnikov (66. čl. SPZ) ter morebitne pogodbene predkupne pravice, vpisane v zemljiški knjigi (e-ZK)."

/**
 * S54.1 Statutory Pre-Emption Rights evaluator (Zakonita predkupna pravica):
 * - Občina (ZUreP-3, 199.–201. čl.)
 * - Kmetje / sosedje / Sklad KZG (ZKZ, 23. čl.)
 * - RS / ZGS (ZG, 47. čl.)
 * - Ministrstvo za kulturo / Občina (ZVKD-1, 62. čl.)
 * - RS / MOP (ZON, 87. čl.)
 * - RS (ZV-1, 16. čl.)
 */
export function evaluatePreemptionRights(input: {
  archetype: PropertyArchetype
  nrpCodes: readonly string[]
  regimes: readonly ProtectionRegimeRecord[]
  municipalityDecree?: MunicipalityPreemptionDecree | null
  forestAreaM2?: number | null
  isProtectiveOrSpecialForest?: boolean
  isProtectedNatureArea?: boolean
  isWaterLand?: boolean
}): PreemptionEvaluationResult {
  const hits: PreemptionRightHit[] = []
  const nrpSpecs = input.nrpCodes
    .map((c) => NRP_CLASS_CATALOG[c.trim()])
    .filter((s): s is NonNullable<typeof s> => s !== undefined)
  const nrpGroups = new Set(nrpSpecs.map((s) => s.groupCode))

  // 1. Občina (ZUreP-3, 199.–201. čl.)
  if (input.municipalityDecree?.hasDecree) {
    const dec = input.municipalityDecree
    const isEtazna = input.archetype === "STANOVANJE"
    const nrpMatches =
      nrpGroups.size === 0 ||
      dec.appliesToNrpGroups.some((g) => nrpGroups.has(g))

    if (isEtazna && dec.exemptsEtaznaLastnina) {
      hits.push({
        holderCode: "OBCINA_ZUREP3",
        holderLabelSl: `Občina (${dec.obcinaName})`,
        statuteRef: "ZUreP-3, 199.–201. čl.",
        responseDays: dec.responseDays,
        applies: false,
        exemptedReasonSl:
          "Etažna lastnina (posamezni del stavbe) je po odloku oz. ZUreP-3 praviloma izvzeta iz občinske predkupne pravice.",
        summarySl: dec.decreeTitle ?? dec.scopeSummarySl,
      })
    } else if (nrpMatches) {
      hits.push({
        holderCode: "OBCINA_ZUREP3",
        holderLabelSl: `Občina (${dec.obcinaName})`,
        statuteRef: "ZUreP-3, 199.–201. čl.",
        responseDays: dec.responseDays,
        applies: true,
        exemptedReasonSl: null,
        summarySl: `${dec.decreeTitle ?? "Občinski odlok"}${dec.uradniListRef ? ` (${dec.uradniListRef})` : ""} — rok za uveljavljanje: ${String(dec.responseDays)} dni.`,
      })
    }
  }

  // 2. Kmetje / sosedje / Sklad KZG (ZKZ, 23. čl.)
  const hasAgNrp = nrpSpecs.some((s) => s.isAgricultural)
  if (hasAgNrp && input.archetype !== "STANOVANJE") {
    hits.push({
      holderCode: "ZKZ_23",
      holderLabelSl: "Kmetje / sosedje / Sklad KZG RS",
      statuteRef: "ZKZ, 23. čl.",
      responseDays: 15,
      applies: true,
      exemptedReasonSl: null,
      summarySl:
        "Kmetijsko zemljišče (K1/K2): obvezna javna objava ponudbe na upravni enoti (15-dnevni rok za sprejem ponudbe).",
    })
  }

  // 3. RS / ZGS (ZG, 47. čl.)
  const hasForestNrp = nrpSpecs.some((s) => s.isForest)
  const forestComplexOver5Ha =
    typeof input.forestAreaM2 === "number" && input.forestAreaM2 >= 50_000
  const hasZgsRegime = input.regimes.some((r) => r.source === "ZGS")
  if (
    (hasForestNrp &&
      (forestComplexOver5Ha || input.isProtectiveOrSpecialForest)) ||
    (hasZgsRegime && input.isProtectiveOrSpecialForest)
  ) {
    hits.push({
      holderCode: "ZGS_47",
      holderLabelSl: "Republika Slovenija / Zavod za gozdove (ZGS)",
      statuteRef: "ZG, 47. čl.",
      responseDays: 30,
      applies: true,
      exemptedReasonSl: null,
      summarySl:
        "Varovalni gozd, gozd s posebnim namenom ali gozdni kompleks >= 5 ha: zakonita predkupna pravica RS.",
    })
  }

  // 4. Ministrstvo za kulturo / Občina (ZVKD-1, 62. čl.)
  const hasSpomenik = input.regimes.some(
    (r) => r.source === "ZVKD" && r.tier === "spomenik"
  )
  if (hasSpomenik) {
    hits.push({
      holderCode: "ZVKD1_62",
      holderLabelSl: "Ministrstvo za kulturo / Občina",
      statuteRef: "ZVKD-1, 62. čl.",
      responseDays: 30,
      applies: true,
      exemptedReasonSl: null,
      summarySl:
        "Razglašeni kulturni spomenik v eVRD: pred prodajo je treba ponuditi odkup nosilcu varstvenega režima (državi oz. občini).",
    })
  }

  // 5. RS / MOP (ZON, 87. čl.)
  const hasNatureZone =
    input.isProtectedNatureArea ||
    input.regimes.some(
      (r) =>
        r.source === "ARSO" &&
        (r.kind.toLowerCase().includes("zavarovano") ||
          r.kind.toLowerCase().includes("natura") ||
          r.kind.toLowerCase().includes("narav"))
    )
  if (hasNatureZone) {
    hits.push({
      holderCode: "ZON_87",
      holderLabelSl: "Republika Slovenija / MOP (naravovarstvo)",
      statuteRef: "ZON, 87. čl.",
      responseDays: 30,
      applies: true,
      exemptedReasonSl: null,
      summarySl:
        "Zavarovano območje narave: možna zakonita predkupna pravica države oziroma lokalne skupnosti po 87. čl. ZON.",
    })
  }

  // 6. RS (ZV-1, 16. čl.)
  const hasWaterNrp = nrpGroups.has("V")
  if (hasWaterNrp || input.isWaterLand) {
    hits.push({
      holderCode: "ZV1_16",
      holderLabelSl: "Republika Slovenija (vodna zemljišča)",
      statuteRef: "ZV-1, 16. čl.",
      responseDays: 30,
      applies: true,
      exemptedReasonSl: null,
      summarySl:
        "Vodno zemljišče celinskih voda ali morja: zakonita predkupna pravica Republike Slovenije po 16. čl. ZV-1.",
    })
  }

  const hasStatutoryPreemption = hits.some((h) => h.applies)

  return {
    hasStatutoryPreemption,
    hits,
    advisoryNoteSl: PREEMPTION_ADVISORY_NOTE_SL,
    claim: {
      confidence: input.municipalityDecree ? "high" : "medium",
      basis:
        "Združena preverba občinskega odloka (ZUreP-3), NRP (K1/K2/G/V) in varstvenih režimov (eVRD/ZGS/ARSO/DRSV).",
      disclaimer:
        "Informativna preverba zakonite predkupne pravice; pred sklenitvijo prodajne pogodbe preverite veljavni občinski odlok in izpisek e-ZK.",
    },
  }
}
