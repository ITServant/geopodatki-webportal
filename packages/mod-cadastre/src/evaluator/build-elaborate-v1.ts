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
  stStavbe?: string | null
  registeredInKn: boolean
  yearBuilt: number | null
  floors?: number | null
  typeLabel?: string | null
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
  linkedParcels?: { parcelNumber: string; areaOfficialM2: number }[]
  cutoffStatus?: "proposed" | "enacted" | "superseded"
  filingHorizon?: string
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
    stStavbe: b.stStavbe ?? null,
    yearBuilt: b.yearBuilt,
    floors: b.floors ?? null,
    typeLabel: b.typeLabel ?? null,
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

  if (input.arsoHazards.waterProtectionVvo) {
    list.push({
      agency: "DRSV",
      basis: `Vodovarstveno območje (${input.arsoHazards.waterProtectionVvo})`,
      severity: "caution",
    })
  }

  if (input.arsoHazards.floodHazard) {
    list.push({
      agency: "DRSV",
      basis: `Poplavna nevarnost (${input.arsoHazards.floodHazard})`,
      severity: "caution",
    })
  }

  if (input.arsoHazards.natura2000) {
    list.push({
      agency: "ARSO",
      basis: "Območje Natura 2000 (presoja sprejemljivosti)",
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
  const dofArchiveEnabled = input.dofArchiveEnabled ?? false

  const hasBuildings = input.buildings.length > 0
  const knownYears = input.buildings
    .map((b) => b.yearBuilt)
    .filter((y): y is number => y !== null)
  const yearBuilt = knownYears.length > 0 ? Math.min(...knownYears) : null
  const totalPartsCount = input.buildings.reduce(
    (acc, b) => acc + Math.max(0, b.partsCount),
    0
  )
  const allHaveParts =
    hasBuildings && input.buildings.every((b) => b.partsCount > 0)
  const anyYearUnknown =
    hasBuildings && input.buildings.some((b) => b.yearBuilt === null)
  const anyAfter1967 =
    hasBuildings &&
    input.buildings.some((b) => b.yearBuilt !== null && b.yearBuilt > 1967)
  const anyAfter2005 =
    hasBuildings &&
    input.buildings.some((b) => b.yearBuilt !== null && b.yearBuilt > 2005)
  const anyAfter2006 =
    hasBuildings &&
    input.buildings.some((b) => b.yearBuilt !== null && b.yearBuilt > 2006)
  const extensionSuspected = evaluatedBuildings.some(
    (b) => b.extensionSuspected
  )

  const existenceBefore1968 = !hasBuildings
    ? "NOT_APPLICABLE"
    : anyAfter1967
      ? "FAIL_LIKELY"
      : anyYearUnknown
        ? "UNCERTAIN"
        : "PASS_LIKELY"

  const existenceTest2005 = !hasBuildings
    ? "NOT_APPLICABLE"
    : anyAfter2005
      ? "FAIL_LIKELY"
      : anyYearUnknown || extensionSuspected
        ? "UNCERTAIN"
        : "PASS_LIKELY"

  const permitPresumption2006 = !hasBuildings
    ? "NOT_APPLICABLE"
    : anyAfter2006
      ? "FAIL_LIKELY"
      : anyYearUnknown || !allHaveParts
        ? "UNCERTAIN"
        : "PASS_LIKELY"

  const evidenceClass = selectEvidenceClass({
    knYearBuilt: yearBuilt,
    cutoffYear: 2005,
    hasPartsRegistered: allHaveParts,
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

  const requiredPillars: {
    kind: "water" | "electricity" | "wastewater" | "road"
    label: string
  }[] = [
    { kind: "water", label: "vodovod" },
    { kind: "electricity", label: "elektroenergetsko omrežje" },
    { kind: "wastewater", label: "kanalizacija" },
    { kind: "road", label: "javni cestni dostop" },
  ]
  const presentPillars = new Set(
    activeUtilities
      .filter((u) => u.nearestDistanceM === null || u.nearestDistanceM <= 120)
      .map((u) => u.kind)
  )
  const missingPillars = requiredPillars
    .filter((p) => !presentPillars.has(p.kind))
    .map((p) => p.label)

  const potentialBlockers: ElaborateV1["legalizationReadiness"]["potentialBlockers"] =
    [
      {
        blocker: "NI_MINIMALNE_KOMUNALNE_OSKRBE",
        basis: missingPillars.length === 0 ? "procedural_unknown" : "observed",
        evidence:
          missingPillars.length === 0
            ? "Vsi štirje vodi ZKGJI (vodovod, elektrika, kanalizacija, dostop) so zaznani v bližini; priključitev in zmogljivost potrdi upravljavec GJI."
            : activeUtilities.length > 0
              ? `V evidenci ZKGJI manjkajo naslednji vodi ZKGJI: ${missingPillars.join(", ")}.`
              : "V evidenci ZKGJI ni zaznanih aktivnih komunalnih vodov v bližini.",
        severity: missingPillars.length === 0 ? "info" : "caution",
      },
    ]

  const recommendedNextSteps: ElaborateV1["legalizationReadiness"]["recommendedNextSteps"] =
    []

  if (existenceBefore1968 === "PASS_LIKELY") {
    recommendedNextSteps.push({
      step: "Zberite dokazila o obstoju stavbe pred 31. 12. 1967 in nespremenjeni namembnosti za uveljavljanje domneve po 150. čl. GZ-1 (npr. arhivski letalski posnetki, podatki KN/REN, računi komunalnih priključkov)",
      providerType: "projektant",
      leadHook: "gz1_150_evidence",
      legalBasis: "GZ-1, 150. čl.",
    })
  } else if (
    hasBuildings &&
    evaluatedBuildings.some(
      (b) => b.registrationStatus !== "REGISTERED" || b.extensionSuspected
    )
  ) {
    recommendedNextSteps.push({
      step: "Naročite geodetsko dokumentacijo za vpis stavbe v kataster nepremičnin in posnetek obstoječega stanja (le v primeru, če objekt nima veljavnega GD/UD)",
      providerType: "geodet",
      leadHook: "geodet_vpis_stavbe",
      legalBasis: "GZ-1C, 146.a čl.",
    })
  } else {
    recommendedNextSteps.push({
      step: "Naročite posnetek obstoječega stanja in geodetsko preveritev dejanskega obsega stavbe (le v primeru, če objekt nima veljavnega GD/UD)",
      providerType: "geodet",
      leadHook: "geodet_precheck",
      legalBasis: "GZ-1C, 146.a čl.",
    })
  }

  if (input.boundaryStatus !== "UREJENA") {
    recommendedNextSteps.push({
      step: "Izvedite geodetsko ureditev meje parcele (status meje v KN ni urejen)",
      providerType: "geodet",
      leadHook: "geodet_meja",
      legalBasis: "ZKN",
    })
  }

  recommendedNextSteps.push(
    {
      step: "Pridobite potrdila upravljavcev gospodarske javne infrastrukture (GJI) o priključenosti oziroma možnosti priključitve",
      providerType: "upravljavec_gji",
      leadHook: "gji_potrdila",
      legalBasis: "GZ-1, 46. čl.",
    },
    {
      step: "Preverite projektno skladnost in zahteve pristojnih mnenjedajalcev",
      providerType: "projektant",
      leadHook: "projektant_review",
      legalBasis: "GZ-1",
    }
  )

  const evidenceItems: ElaborateV1["legalizationReadiness"]["evidence"] = [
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
      strength: allHaveParts ? "moderate" : "weak",
      available: allHaveParts,
      note: allHaveParts
        ? `Število delov: ${String(totalPartsCount)}`
        : hasBuildings
          ? "stavba nima evidentiranih delov"
          : "ni podatka",
    },
  ]

  const availableEvidenceCount = evidenceItems.filter((e) => e.available).length
  const finalExistenceBefore1968 =
    hasBuildings && availableEvidenceCount === 0
      ? "UNCERTAIN"
      : existenceBefore1968
  const finalExistenceTest2005 =
    hasBuildings && availableEvidenceCount === 0
      ? "UNCERTAIN"
      : existenceTest2005
  const finalPermitPresumption2006 =
    hasBuildings && availableEvidenceCount === 0
      ? "UNCERTAIN"
      : permitPresumption2006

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
    linkedParcels: input.linkedParcels,
    legalizationReadiness: {
      cutoffStatus: input.cutoffStatus ?? "proposed",
      existenceBefore1968: finalExistenceBefore1968,
      existenceTest2005: finalExistenceTest2005,
      permitPresumption2006: finalPermitPresumption2006,
      filingHorizon: input.filingHorizon ?? "2030-12-31",
      evidenceClass,
      evidence: evidenceItems,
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
