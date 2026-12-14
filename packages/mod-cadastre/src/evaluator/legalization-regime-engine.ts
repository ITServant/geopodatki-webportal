import { createHash } from "node:crypto"

import type { ElaborateBuildingInput } from "./build-elaborate-v1.js"
import type {
  ParcelReportBuildingLegalization,
  ParcelReportBuildingRegimeEval,
} from "../contracts/parcel-report-v1.js"

export interface LegalizationRegimeRule {
  id: string
  act: string
  article: string
  titleSl: string
  effect: string
  appliesTo: string
  cutoffDate: string
  filingDeadlineDate: string | null
  effectiveFrom: string | null
  repealedAt: string | null
  status: "enacted" | "proposed" | "repealed"
  conditionsJson: Record<string, unknown>
  evidencePriorityJson: string[]
  legalBasisUrl: string | null
  explanationTemplateSl: string
  reviewedBy: string | null
  reviewedAt: string | null
}

export const DEFAULT_LEGALIZATION_REGIMES: LegalizationRegimeRule[] = [
  {
    id: "gz1-art-150",
    act: "GZ-1",
    article: "150. člen",
    titleSl:
      "Domneva izdanega gradbenega in uporabnega dovoljenja za objekte pred 1. 1. 2005 (GZ-1, 150. člen)",
    effect:
      "Objekt daljšega obstoja s potrebnimi dokazili in komunalnimi pogoji",
    appliesTo: "Stavbe zgrajene pred 1. 1. 2005",
    cutoffDate: "2005-01-01",
    filingDeadlineDate: null,
    effectiveFrom: "2022-06-01",
    repealedAt: null,
    status: "enacted",
    conditionsJson: {
      requires_evidence: true,
      requires_non_agricultural_or_permitted: true,
    },
    evidencePriorityJson: ["GURS_STAVBE_LETO", "DOF_ARHIV", "ZKP_HISTORICAL"],
    legalBasisUrl: "https://pisrs.si/pregledPredpisa?id=ZAKO8244",
    explanationTemplateSl:
      "Po 150. členu GZ-1 je za objekte daljšega obstoja pred 1. 1. 2005 mogoče uveljavljati dovoljenje za objekt daljšega obstoja ob predložitvi ustreznih dokazil.",
    reviewedBy: null,
    reviewedAt: null,
  },
  {
    id: "gz1b-2025",
    act: "GZ-1B",
    article: "GZ-1B (novela)",
    titleSl:
      "Novela Gradbenega zakona (GZ-1B) — prilagoditev postopkov legalizacije",
    effect: "Dopolnitev dokaznih in postopkovnih pravil za obstoječe objekte",
    appliesTo: "Obstoječe stavbe v skladu z GZ-1B",
    cutoffDate: "2005-01-01",
    filingDeadlineDate: null,
    effectiveFrom: "2025-11-01",
    repealedAt: null,
    status: "enacted",
    conditionsJson: { requires_evidence: true },
    evidencePriorityJson: ["GURS_STAVBE_LETO", "DOF_ARHIV", "UPRAVNI_AKT"],
    legalBasisUrl: "https://pisrs.si/pregledPredpisa?id=ZAKO8244",
    explanationTemplateSl:
      "Novela GZ-1B dopolnjuje postopke ugotavljanja obstoja objektov in zahteva preverljiva dokazila v upravnem postopku.",
    reviewedBy: null,
    reviewedAt: null,
  },
  {
    id: "gz1c-predlog-2026-12-03",
    act: "GZ-1C",
    article: "146.a člen (Predlog GZ-1C, 3. 12. 2026)",
    titleSl:
      "Predlog GZ-1C (3. 12. 2026) — predlagana ureditev za objekte pred 1. 1. 1995",
    effect:
      "Predlagani postopek za starejše objekte (predlog zakona — še ni uveljavljen)",
    appliesTo: "Stavbe zgrajene pred 1. 1. 1995 (po predlogu GZ-1C)",
    cutoffDate: "1995-01-01",
    filingDeadlineDate: null,
    effectiveFrom: null,
    repealedAt: null,
    status: "proposed",
    conditionsJson: { requires_evidence: true, proposed_legislation: true },
    evidencePriorityJson: ["DOF_ARHIV", "GURS_STAVBE_LETO", "ZKP_HISTORICAL"],
    legalBasisUrl: "https://pisrs.si/pregledPredpisa?id=ZAKO8244",
    explanationTemplateSl:
      "Opozorilo: Predlog GZ-1C z dne 3. 12. 2026 je predlagana zakonodaja in še ni sprejet oziroma uveljavljen; predhodni 146. člen je bil razveljavljen z odločbo Ustavnega sodišča.",
    reviewedBy: null,
    reviewedAt: null,
  },
]

function canonicalizeRegime(r: LegalizationRegimeRule) {
  return {
    id: r.id,
    act: r.act,
    article: r.article,
    titleSl: r.titleSl,
    effect: r.effect,
    appliesTo: r.appliesTo,
    cutoffDate: r.cutoffDate,
    filingDeadlineDate: r.filingDeadlineDate,
    effectiveFrom: r.effectiveFrom,
    repealedAt: r.repealedAt,
    status: r.status,
    conditionsJson: r.conditionsJson,
    evidencePriorityJson: r.evidencePriorityJson,
    legalBasisUrl: r.legalBasisUrl,
    explanationTemplateSl: r.explanationTemplateSl,
    reviewedBy: r.reviewedBy,
    reviewedAt: r.reviewedAt,
  }
}

export function computeLegalRulesSha256(
  regimes: readonly LegalizationRegimeRule[]
): { fullSha256: string; shortHash: string } {
  const active = [...regimes]
    .filter((r) => r.status !== "repealed")
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(canonicalizeRegime)

  const fullSha256 = createHash("sha256")
    .update(JSON.stringify(active))
    .digest("hex")

  return {
    fullSha256,
    shortHash: fullSha256.slice(0, 8),
  }
}

export function evaluateBuildingAgainstRegimes(
  building: ElaborateBuildingInput,
  regimes: readonly LegalizationRegimeRule[],
  opts: {
    evidenceClass: "A" | "B" | "C" | "D"
    availableEvidenceCount: number
    extensionSuspected: boolean
  }
): ParcelReportBuildingLegalization {
  const registrationStatus: ParcelReportBuildingLegalization["registrationStatus"] =
    !building.registeredInKn
      ? "UNREGISTERED_LIKELY"
      : building.partsCount <= 0
        ? "REGISTERED_NO_PARTS"
        : "REGISTERED"

  const activeRegimes = regimes.filter((r) => r.status !== "repealed")

  const regimeEvaluations: ParcelReportBuildingRegimeEval[] = activeRegimes.map(
    (regime) => {
      const cutoffYear = Number(regime.cutoffDate.slice(0, 4))
      const unreviewed = !regime.reviewedBy || !regime.reviewedAt
      const unreviewedBadgeSl = unreviewed
        ? regime.status === "proposed"
          ? "Nepreverjeno pravilo — predlog v obravnavi"
          : "Nepreverjeno pravilo"
        : null

      let outcome: ParcelReportBuildingRegimeEval["outcome"]
      if (opts.availableEvidenceCount === 0) {
        // Hard invariant (#49): zero evidence items can NEVER yield PASS_LIKELY
        outcome = "UNCERTAIN"
      } else if (building.yearBuilt === null) {
        outcome = "UNCERTAIN"
      } else if (building.yearBuilt > cutoffYear) {
        outcome = "FAIL_LIKELY"
      } else if (
        opts.extensionSuspected ||
        !building.registeredInKn ||
        building.partsCount <= 0
      ) {
        outcome = "UNCERTAIN"
      } else {
        outcome = "PASS_LIKELY"
      }

      return {
        regimeId: regime.id,
        act: regime.act,
        article: regime.article,
        regimeStatus: regime.status,
        outcome,
        evidenceClass: opts.evidenceClass,
        unreviewed,
        unreviewedBadgeSl,
        explanationSl: regime.explanationTemplateSl,
      }
    }
  )

  const gz1Passes = regimeEvaluations.some(
    (ev) => ev.act === "GZ-1" && ev.outcome === "PASS_LIKELY"
  )
  if (gz1Passes) {
    for (const ev of regimeEvaluations) {
      if (ev.act === "GZ-1C" && ev.outcome === "PASS_LIKELY") {
        ev.outcome = "NOT_APPLICABLE"
        ev.explanationSl =
          "Ni potrebno (izpolnjuje pogoje za domnevo po 150. čl. GZ-1)"
      }
    }
  }

  return {
    stavbaEid: building.stavbaEid,
    stStavbe: building.stStavbe ?? null,
    yearBuilt: building.yearBuilt,
    floors: building.floors ?? null,
    registrationStatus,
    footprintAreaM2: building.footprintAreaM2,
    regimeEvaluations,
  }
}
