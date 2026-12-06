import type { ArsoHazardLookup } from "../adapters/arso-hazards.js"
import { selectEvidenceClass } from "../adapters/dof-epochs.js"
import type { UrszrHazardLookup } from "../adapters/urszr-hazards.js"
import {
  ElaborateV1Schema,
  type ElaborateV1,
} from "../contracts/elaborate-v1.js"
import {
  filterActiveUtilities,
  type RawUtilityProximity,
} from "../etl/derive-metrics.js"

export interface ElaborateBuildingInput {
  stavbaEid: string
  registeredInKn: boolean
  yearBuilt: number | null
  partsCount: number
  footprintAreaM2: number | null
  cadastreFootprintAreaM2: number | null
}

export interface ElaborateOpnRuleInput {
  ruleId: string
  parameter: string
  value: string
  sourceAct: string
  citationText: string | null
  citationLocator: string | null
  confidence: "verbatim" | "derived" | "curated" | "unverified"
  sourceUrl: string | null
  validFrom: string | null
  validTo: string | null
}

export interface ElaborateV1Input {
  generatedAt?: string
  snapshotId: string
  eid: string
  koId: number
  koName: string
  parcelNumber: string
  municipality: string
  areaOfficialM2: number
  areaGeomM2: number
  centroidD96TM: [number, number]
  boundaryStatus: "UREJENA" | "NEUREJENA" | "DELNO_UREJENA" | "UNKNOWN" | null
  geometry: ElaborateV1["geometry"]
  terrain: ElaborateV1["terrain"]
  utilities: RawUtilityProximity[]
  nrpCode: string | null
  nrpLabel: string | null
  eupCode: string | null
  opnRules: ElaborateOpnRuleInput[]
  buildings: ElaborateBuildingInput[]
  cutoffStatus?: "proposed" | "enacted" | "superseded"
  dofArchiveEnabled?: boolean
  preCutoffDofVisible?: boolean
  arsoHazards: ArsoHazardLookup
  urszrHazards: UrszrHazardLookup
  evrdHeritage: string[]
  roadCorridor: string | null
  zgsForestZone?: string | null
  mkgpAgriClass?: "K1" | "K2" | null
  sources?: string[]
}

const SAFE_HARBOR_NOTICE_SL =
  "Ta dokument je izključno informativni prostorski predpregled in ne nadomešča uradne geodetske izmere, pravnega mnenja ali upravne odločbe pristojnega organa."

function evaluateBuilding(b: ElaborateBuildingInput) {
  let registrationStatus:
    | "REGISTERED"
    | "REGISTERED_NO_PARTS"
    | "UNREGISTERED_LIKELY"
  if (!b.registeredInKn) {
    registrationStatus = "UNREGISTERED_LIKELY"
  } else if (b.partsCount <= 0) {
    registrationStatus = "REGISTERED_NO_PARTS"
  } else {
    registrationStatus = "REGISTERED"
  }

  const footprintDeltaPct =
    b.footprintAreaM2 !== null &&
    b.cadastreFootprintAreaM2 !== null &&
    b.cadastreFootprintAreaM2 > 0
      ? Number(
          (
            ((b.footprintAreaM2 - b.cadastreFootprintAreaM2) /
              b.cadastreFootprintAreaM2) *
            100
          ).toFixed(2)
        )
      : null

  const extensionSuspected =
    !b.registeredInKn ||
    (footprintDeltaPct !== null && Math.abs(footprintDeltaPct) > 10)

  return {
    stavbaEid: b.stavbaEid,
    registrationStatus,
    footprintAreaM2: b.footprintAreaM2,
    footprintDeltaPct,
    extensionSuspected,
    partsCount: b.partsCount,
  }
}

function buildMnenjedajalci(input: ElaborateV1Input) {
  const list: ElaborateV1["legalizationReadiness"]["mnenjedajalci"] = [
    {
      agency: "OBCINA",
      basis: "Preveritev skladnosti z občinskim prostorskim aktom (OPN)",
      severity: "info",
    },
  ]

  if (
    input.arsoHazards.floodHazard ||
    input.arsoHazards.waterProtectionVvo ||
    input.arsoHazards.natura2000
  ) {
    list.push({
      agency: "ARSO",
      basis: "Vodni režim, poplavna nevarnost ali območje Natura 2000",
      severity: "caution",
    })
  }

  if (input.evrdHeritage.length > 0) {
    list.push({
      agency: "ZVKD",
      basis: `Varstveni režim kulturne dediščine (${input.evrdHeritage.join(", ")})`,
      severity: "caution",
    })
  }

  if (input.roadCorridor) {
    list.push({
      agency: "DRSC",
      basis: `Varovalni pas državne ceste (${input.roadCorridor})`,
      severity: "caution",
    })
  }

  if (input.urszrHazards.sevesoZone) {
    list.push({
      agency: "URSZR",
      basis: `Območje večje nesreče Seveso (${input.urszrHazards.sevesoZone})`,
      severity: "blocking",
    })
  }

  if (input.zgsForestZone) {
    list.push({
      agency: "ZGS",
      basis: `Gozdni prostor / varovalni gozd (${input.zgsForestZone})`,
      severity: "caution",
    })
  }

  if (input.mkgpAgriClass) {
    list.push({
      agency: "MKGP",
      basis: `Najboljša ali druga kmetijska zemljišča (${input.mkgpAgriClass})`,
      severity: "caution",
    })
  }

  return list
}

export function buildElaborateV1(input: ElaborateV1Input): ElaborateV1 {
  const areaDeltaPct =
    input.areaOfficialM2 > 0
      ? Number(
          (
            ((input.areaGeomM2 - input.areaOfficialM2) / input.areaOfficialM2) *
            100
          ).toFixed(2)
        )
      : 0

  const activeUtilities = filterActiveUtilities(input.utilities).map((u) => ({
    kind: u.kind,
    nearestDistanceM: u.nearestDistanceM,
    isUnderground: u.isUnderground,
    operator: u.operator,
  }))

  const evaluatedBuildings = input.buildings.map((b) => evaluateBuilding(b))
  const primaryBuilding = input.buildings[0]
  const dofArchiveEnabled = input.dofArchiveEnabled ?? false

  const hasBuildings = input.buildings.length > 0
  const yearBuilt = primaryBuilding?.yearBuilt ?? null
  const partsCount = primaryBuilding?.partsCount ?? 0
  const extensionSuspected = evaluatedBuildings.some(
    (b) => b.extensionSuspected
  )

  const existenceTest2005 = !hasBuildings
    ? "NOT_APPLICABLE"
    : yearBuilt !== null && yearBuilt <= 2005 && !extensionSuspected
      ? "PASS_LIKELY"
      : yearBuilt !== null && yearBuilt <= 2005
        ? "UNCERTAIN"
        : "FAIL_LIKELY"

  const permitPresumption2006 = !hasBuildings
    ? "NOT_APPLICABLE"
    : yearBuilt !== null && yearBuilt <= 2006 && partsCount > 0
      ? "PASS_LIKELY"
      : yearBuilt !== null && yearBuilt <= 2006
        ? "UNCERTAIN"
        : "FAIL_LIKELY"

  const evidenceClass = selectEvidenceClass({
    knYearBuilt: yearBuilt,
    cutoffYear: 2005,
    hasPartsRegistered: partsCount > 0,
    preCutoffDofAvailable: dofArchiveEnabled,
    preCutoffDofVisible: input.preCutoffDofVisible,
    extensionSuspected,
  })

  const openQuestions: ElaborateV1["openQuestions"] = []
  if (!dofArchiveEnabled) {
    openQuestions.push({
      question: "Ali je stavba v enakem obsegu obstajala pred 1. 1. 2005?",
      reason: "Arhivski ortofoto posnetki (1997–2001, 2006) niso na voljo.",
      whatWouldResolveIt:
        "Primerjava z arhivskim DOF ali uradnimi geodetskimi posnetki.",
    })
  }
  if (input.opnRules.some((r) => r.confidence === "unverified")) {
    openQuestions.push({
      question: "Ali so pogoji OPN za izbrano EUP uradno potrjeni?",
      reason: "Nekatera pravila OPN imajo oznako nepreverjeno.",
      whatWouldResolveIt:
        "Pregled pooblaščenega prostorskega načrtovalca ali lokacijska informacija.",
    })
  }

  const potentialBlockers: ElaborateV1["legalizationReadiness"]["potentialBlockers"] =
    [
      {
        blocker: "NI_MINIMALNE_KOMUNALNE_OSKRBE",
        basis: activeUtilities.length > 0 ? "procedural_unknown" : "observed",
        evidence:
          activeUtilities.length > 0
            ? "Priključitev in zmogljivost preverja upravljavec GJI v upravnem postopku."
            : "V evidenci ZKGJI ni zaznanih aktivnih komunalnih vodov v bližini.",
        severity: activeUtilities.length > 0 ? "info" : "caution",
      },
    ]

  const recommendedNextSteps: ElaborateV1["legalizationReadiness"]["recommendedNextSteps"] =
    [
      {
        step: "Naročite geodetsko preveritev meja in dejanskega obsega stavbe",
        providerType: "geodet",
        leadHook: "geodet_precheck",
        legalBasis: "GZ-1C Art. 146.a",
      },
      {
        step: "Preverite projektno skladnost in zahteve mnenjedajalcev",
        providerType: "projektant",
        leadHook: "projektant_review",
        legalBasis: "GZ-1",
      },
    ]

  const now = new Date()

  return ElaborateV1Schema.parse({
    schemaVersion: "1.0",
    generatedAt: input.generatedAt ?? now.toISOString(),
    snapshotId: input.snapshotId,
    parcel: {
      eid: input.eid,
      koId: input.koId,
      koName: input.koName,
      parcelNumber: input.parcelNumber,
      municipality: input.municipality,
      areaOfficialM2: input.areaOfficialM2,
      areaGeomM2: input.areaGeomM2,
      areaDeltaPct,
      centroidD96TM: input.centroidD96TM,
      boundaryStatus: input.boundaryStatus,
    },
    geometry: input.geometry,
    terrain: input.terrain,
    utilities: activeUtilities,
    zoning: {
      nrpCode: input.nrpCode,
      nrpLabel: input.nrpLabel,
      eupCode: input.eupCode,
      opnRules: input.opnRules,
    },
    openQuestions,
    buildings: evaluatedBuildings,
    legalizationReadiness: {
      cutoffStatus: input.cutoffStatus ?? "proposed",
      existenceTest2005,
      permitPresumption2006,
      filingHorizon: "2030-12-31",
      evidenceClass,
      evidence: [
        {
          kind: "dof_photo",
          label: "Arhivski DOF (1997–2001)",
          year: 2000,
          strength: dofArchiveEnabled ? "strong" : "none",
          available: dofArchiveEnabled,
          note: dofArchiveEnabled ? "na voljo" : "ni na voljo",
        },
        {
          kind: "kn_year_built",
          label: "Leto izgradnje v Katastru nepremičnin",
          year: yearBuilt,
          strength: yearBuilt !== null ? "moderate" : "none",
          available: yearBuilt !== null,
          note: yearBuilt !== null ? `Leto ${String(yearBuilt)}` : "ni podatka",
        },
        {
          kind: "kn_parts",
          label: "Evidentirani deli stavbe v KN",
          year: null,
          strength: partsCount > 0 ? "moderate" : "weak",
          available: partsCount > 0,
          note:
            partsCount > 0
              ? `Število delov: ${String(partsCount)}`
              : "ni podatka",
        },
      ],
      mnenjedajalci: buildMnenjedajalci(input),
      potentialBlockers,
      recommendedNextSteps,
      costWarnings: [
        "Pred izdajo odločbe ali gradbenega dovoljenja je treba poravnati komunalni prispevek občini.",
        "Pri legalizaciji nedovoljenega objekta se odmeri nadomestilo za degradacijo in uzurpacijo prostora (GZ-1, 106. člen).",
      ],
      safeHarborNoticeSl: SAFE_HARBOR_NOTICE_SL,
    },
    hazardsAndCivilProtection: {
      hazardsCompleteness: input.arsoHazards.hazardsCompleteness,
      seismicAgG: input.arsoHazards.seismicAgG,
      floodHazard: input.arsoHazards.floodHazard,
      landslideRisk: input.arsoHazards.landslideRisk,
      waterProtectionVvo: input.arsoHazards.waterProtectionVvo,
      natura2000: input.arsoHazards.natura2000,
      evrdHeritage: input.evrdHeritage,
      sevesoZone: input.urszrHazards.sevesoZone,
      roadCorridor: input.roadCorridor,
      nearestShelterDistanceM: input.urszrHazards.nearestShelterDistanceM,
      nearestSirenDistanceM: input.urszrHazards.nearestSirenDistanceM,
    },
    attribution: {
      license: "CC BY 4.0",
      sources: input.sources ?? [
        "GURS KN",
        "GURS DOF025",
        "GURS RPE",
        "MNVP PIS",
      ],
    },
  })
}
