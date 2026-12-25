import {
  DEFAULT_LEGALIZATION_REGIMES,
  evaluateBuildingAgainstRegimes,
  type LegalizationRegimeRule,
} from "./legalization-regime-engine.js"
import {
  AUTHORITY_LABELS,
  resolveRegimesAndMnenjedajalci,
  type ProtectionRegimeRecord,
  type ProtectionRegimeSeverity,
  type ProtectionRegimeSource,
} from "./protection-regimes.js"

export type LegalizationEra =
  | "pre_1995"
  | "1995_2005"
  | "2006_2017"
  | "post_2017"
  | "unknown"

export interface LegalizationPrecheckAnswers {
  era?: LegalizationEra
  finished?: boolean | null
  inspectionActive?: boolean | null
}

export interface LegalizationPrecheckBuildingInput {
  stavbaEid: string
  stStavbe: string | null
  yearBuilt: number | null
  floors: number | null
  footprintAreaM2: number | null
  partsCount: number
  registeredInKn: boolean
}

export interface LegalizationPrecheckInput {
  koId: number
  koName: string
  parcelNumber: string
  municipality: string | null
  areaOfficialM2: number | null
  buildings: readonly LegalizationPrecheckBuildingInput[]
  protectionRegimes: readonly ProtectionRegimeRecord[]
  answers?: LegalizationPrecheckAnswers
  regimes?: readonly LegalizationRegimeRule[]
  gz1cNoticeSl?: string
}

export interface PrecheckBuildingTriage {
  stavbaEid: string
  stStavbe: string | null
  yearBuilt: number | null
  floors: number | null
  footprintAreaM2: number | null
  partsCount: number
  registrationStatus:
    | "REGISTERED"
    | "REGISTERED_NO_PARTS"
    | "UNREGISTERED_LIKELY"
  registrationLabelSl: string
  gz1Outcome: "PASS_LIKELY" | "FAIL_LIKELY" | "UNCERTAIN" | "NOT_APPLICABLE"
  gz1bOutcome: "PASS_LIKELY" | "FAIL_LIKELY" | "UNCERTAIN" | "NOT_APPLICABLE"
}

export interface PrecheckMnenjedajalec {
  authorityCode: ProtectionRegimeSource
  authorityNameSl: string
  highestSeverity: ProtectionRegimeSeverity
  regimeCount: number
  reasonSl: string
}

export interface PrecheckChecklistItem {
  role: "lastnik" | "geodet" | "projektant"
  titleSl: string
  detailSl: string
}

export interface LegalizationPrecheckResult {
  parcelRef: {
    koId: number
    koName: string
    parcelNumber: string
    municipality: string | null
    areaOfficialM2: number | null
  }
  cadastreStatus: {
    registeredBuildingCount: number
    totalPartsCount: number
    statusCode:
      | "REGISTERED_WITH_PARTS"
      | "REGISTERED_NO_PARTS"
      | "NO_REGISTERED_BUILDING"
    statusLabelSl: string
    katasterDisclaimerSl: string
    buildings: PrecheckBuildingTriage[]
  }
  mnenjedajalci: PrecheckMnenjedajalec[]
  hazardFlags: {
    hasFloodOrWater: boolean
    hasHeritageSpomenik: boolean
    hasHeritageVplivno: boolean
    hasLandslideOrNature: boolean
    hasForestOrAgri: boolean
    hasRoadCorridor: boolean
    labelsSl: string[]
  }
  activeTrack: {
    trackCode:
      | "GZ1_ART_150_LIKELY"
      | "GZ1_VERIFICATION_NEEDED"
      | "REGULAR_PERMIT_LIKELY"
      | "INSPECTION_PRIORITY"
    titleSl: string
    summarySl: string
    filingDeadlineSl: string
    effectiveRuleSet: "GZ-1 / GZ-1B"
  }
  gz1cInformationalNoteSl: string
  nextStepChecklist: PrecheckChecklistItem[]
  answersEcho: {
    era: LegalizationEra
    finished: boolean | null
    inspectionActive: boolean | null
  }
}

export const KAT_DISCLAIMER_SL =
  "Vpis stavbe v kataster nepremičnin še ne pomeni legalizacije ali izdanega gradbenega oziroma uporabnega dovoljenja."

export const DEFAULT_GZ1C_STATUS_NOTICE_SL =
  "Stanje zakonodaje (22. 12. 2026): Državni zbor je 22. 12. 2026 potrdil novelo Gradbenega zakona (GZ-1C) za ureditev starejših objektov (starejših od 20 let / pred 1. 1. 2006) in 30-dnevne roke mnenjedajalcev. Novela še čaka na objavo v Uradnem listu RS in sprejem uredbe o nadomestilu (osnutek predvideva okvir 500–25.000 €, delitev 60 % država / 40 % občina). Do takrat veljajo pravila GZ-1 / GZ-1B (rok 31. 12. 2030)."

const GZ1_DEADLINE_SL = "31. 12. 2030"

function inferEffectiveYearFromEra(era: LegalizationEra): number | null {
  switch (era) {
    case "pre_1995":
      return 1994
    case "1995_2005":
      return 2000
    case "2006_2017":
      return 2012
    case "post_2017":
      return 2020
    case "unknown":
      return null
  }
}

function formatRegistrationLabelSl(
  status: PrecheckBuildingTriage["registrationStatus"]
): string {
  switch (status) {
    case "REGISTERED":
      return "Vpisana v kataster nepremičnin (z vpisanimi deli stavb)"
    case "REGISTERED_NO_PARTS":
      return "Vpisana v kataster nepremičnin (brez vpisanih delov stavb)"
    case "UNREGISTERED_LIKELY":
      return "Ni potrjenega vpisa v kataster nepremičnin"
  }
}

function getOutcome(
  evals: readonly {
    act: string
    outcome: PrecheckBuildingTriage["gz1Outcome"]
  }[],
  act: string
): PrecheckBuildingTriage["gz1Outcome"] {
  return evals.find((e) => e.act === act)?.outcome ?? "UNCERTAIN"
}

export function buildLegalizationPrecheck(
  input: LegalizationPrecheckInput
): LegalizationPrecheckResult {
  const era: LegalizationEra = input.answers?.era ?? "unknown"
  const finished =
    input.answers?.finished === undefined ? null : input.answers.finished
  const inspectionActive =
    input.answers?.inspectionActive === undefined
      ? null
      : input.answers.inspectionActive

  const regimes = input.regimes ?? DEFAULT_LEGALIZATION_REGIMES
  const unified = resolveRegimesAndMnenjedajalci(input.protectionRegimes)

  const mnenjedajalci: PrecheckMnenjedajalec[] = unified.mnenjedajalci
    .map((m) => ({
      authorityCode: m.authorityCode,
      authorityNameSl: (AUTHORITY_LABELS[m.authorityCode] ?? "").trim(),
      highestSeverity: m.highestSeverity,
      regimeCount: m.regimeCount,
      reasonSl: m.reasonSl.trim(),
    }))
    .filter((m) => m.authorityNameSl.length > 0)

  const hasFloodOrWater = unified.regimes.some((r) => r.source === "DRSV")
  const hasHeritageSpomenik = unified.hasZvkdSpomenik
  const hasHeritageVplivno = unified.hasZvkdVplivnoObmocje
  const hasLandslideOrNature = unified.regimes.some((r) => r.source === "ARSO")
  const hasForestOrAgri = unified.regimes.some(
    (r) => r.source === "ZGS" || r.source === "MKGP"
  )
  const hasRoadCorridor = unified.regimes.some(
    (r) => r.source === "DRSI" || r.source === "DARS"
  )

  const hazardLabelsSl: string[] = []
  if (hasFloodOrWater) {
    hazardLabelsSl.push("Vodni / poplavni ali vodovarstveni režim (DRSV)")
  }
  if (hasHeritageSpomenik) {
    hazardLabelsSl.push("Kulturni spomenik (ZVKD)")
  } else if (hasHeritageVplivno) {
    hazardLabelsSl.push("Vplivno območje kulturne dediščine (ZVKD)")
  }
  if (hasLandslideOrNature) {
    hazardLabelsSl.push("Naravovarstveni ali plazoviti režim (ARSO / ZRSVN)")
  }
  if (hasForestOrAgri) {
    hazardLabelsSl.push("Gozdni ali kmetijski varovalni režim (ZGS / MKGP)")
  }
  if (hasRoadCorridor) {
    hazardLabelsSl.push("Varovalni pas prometne infrastrukture (DRSI / DARS)")
  }

  const buildingTriages: PrecheckBuildingTriage[] = input.buildings.map((b) => {
    // Hard zero-evidence safety: only count verifiable register evidence.
    const availableEvidenceCount =
      b.registeredInKn && b.yearBuilt !== null ? 1 : 0
    const evidenceClass = availableEvidenceCount > 0 ? "B" : ("D" as "B" | "D")

    const evalResult = evaluateBuildingAgainstRegimes(
      {
        stavbaEid: b.stavbaEid,
        stStavbe: b.stStavbe,
        registeredInKn: b.registeredInKn,
        yearBuilt: b.yearBuilt,
        floors: b.floors,
        typeLabel: null,
        partsCount: b.partsCount,
        footprintAreaM2: b.footprintAreaM2,
        cadastreFootprintAreaM2: b.footprintAreaM2,
      },
      regimes,
      {
        evidenceClass,
        availableEvidenceCount,
        extensionSuspected: false,
      }
    )

    return {
      stavbaEid: evalResult.stavbaEid,
      stStavbe: evalResult.stStavbe,
      yearBuilt: evalResult.yearBuilt,
      floors: evalResult.floors,
      footprintAreaM2: evalResult.footprintAreaM2,
      partsCount: b.partsCount,
      registrationStatus: evalResult.registrationStatus,
      registrationLabelSl: formatRegistrationLabelSl(
        evalResult.registrationStatus
      ),
      gz1Outcome: getOutcome(evalResult.regimeEvaluations, "GZ-1"),
      gz1bOutcome: getOutcome(evalResult.regimeEvaluations, "GZ-1B"),
    }
  })

  const registeredBuildingCount = input.buildings.filter(
    (b) => b.registeredInKn
  ).length
  const totalPartsCount = input.buildings.reduce(
    (sum, b) => sum + Math.max(0, b.partsCount),
    0
  )

  const statusCode: LegalizationPrecheckResult["cadastreStatus"]["statusCode"] =
    registeredBuildingCount === 0
      ? "NO_REGISTERED_BUILDING"
      : totalPartsCount > 0
        ? "REGISTERED_WITH_PARTS"
        : "REGISTERED_NO_PARTS"

  const statusLabelSl =
    statusCode === "NO_REGISTERED_BUILDING"
      ? "Na izbranem zemljišču ni evidentiranih stavb v katastru nepremičnin."
      : statusCode === "REGISTERED_NO_PARTS"
        ? `Evidentiranih stavb: ${registeredBuildingCount} (brez vpisanih delov stavb).`
        : `Evidentiranih stavb: ${registeredBuildingCount}, skupaj delov stavb: ${totalPartsCount}.`

  const inferredYear = inferEffectiveYearFromEra(era)
  const oldestRegisteredYear = input.buildings
    .map((b) => b.yearBuilt)
    .filter((y): y is number => y !== null)
    .sort((a, b) => a - b)[0]

  const effectiveYear = oldestRegisteredYear ?? inferredYear
  const anyGz1Pass = buildingTriages.some((b) => b.gz1Outcome === "PASS_LIKELY")

  let activeTrack: LegalizationPrecheckResult["activeTrack"]
  if (inspectionActive === true) {
    activeTrack = {
      trackCode: "INSPECTION_PRIORITY",
      titleSl: "Prednostna obravnava zaradi odprtega inšpekcijskega postopka",
      summarySl:
        "Ker teče inšpekcijski postopek, je priporočljivo takojšnje sodelovanje z geodetom in projektantom za pregled roka odločbe ter izbiro najhitrejše poti (legalizacija po GZ-1 / GZ-1B ali uskladitev z gradbenim dovoljenjem).",
      filingDeadlineSl: GZ1_DEADLINE_SL,
      effectiveRuleSet: "GZ-1 / GZ-1B",
    }
  } else if (
    era === "post_2017" ||
    (effectiveYear !== null && effectiveYear > 2017)
  ) {
    activeTrack = {
      trackCode: "REGULAR_PERMIT_LIKELY",
      titleSl: "Verjetna pot: redna legalizacija ali novo gradbeno dovoljenje",
      summarySl:
        "Za posege po 17. 11. 2017 postopek za objekt daljšega obstoja (150. člen GZ-1) praviloma ne velja; predviden je redni postopek po veljavnih pravilih GZ-1 / GZ-1B ob uskladitvi s prostorskimi pogoji občine.",
      filingDeadlineSl: GZ1_DEADLINE_SL,
      effectiveRuleSet: "GZ-1 / GZ-1B",
    }
  } else if (
    (anyGz1Pass || era === "pre_1995" || era === "1995_2005") &&
    finished !== false
  ) {
    activeTrack = {
      trackCode: "GZ1_ART_150_LIKELY",
      titleSl: "Preverite pogoje za objekt daljšega obstoja (GZ-1 / GZ-1B)",
      summarySl:
        registeredBuildingCount === 0
          ? "Po izbranem obdobju gradnje bi lahko prišel v poštev 150. člen GZ-1, vendar na zemljišču ni evidentirane stavbe v katastru nepremičnin. Brez uradnih dokazil o obstoju in geodetskega posnetka pozitivne presoje ni mogoče podati."
          : "Objekt glede na obdobje gradnje potencialno sodi v okvir veljavnega postopka GZ-1 / GZ-1B (150. člen). Potrebna so dokazila o nespremenjenosti, vpis v kataster ter preverjanje pogojev morebitnih mnenjedajalcev.",
      filingDeadlineSl: GZ1_DEADLINE_SL,
      effectiveRuleSet: "GZ-1 / GZ-1B",
    }
  } else {
    activeTrack = {
      trackCode: "GZ1_VERIFICATION_NEEDED",
      titleSl: "Potrebno je dodatno preverjanje dokazil in letnice gradnje",
      summarySl:
        "Za zanesljivo izbiro pravnega postopka po GZ-1 / GZ-1B (rok 31. 12. 2030) je treba najprej zbrati dokazila o dejanskem letu izgradnje oziroma rekonstrukcije (DOF arhiv, gradbena dokumentacija, podatki katastra).",
      filingDeadlineSl: GZ1_DEADLINE_SL,
      effectiveRuleSet: "GZ-1 / GZ-1B",
    }
  }

  const nextStepChecklist: PrecheckChecklistItem[] = [
    {
      role: "lastnik",
      titleSl: "Zberite arhivska dokazila in preverite eZK",
      detailSl:
        "Pripravite obstoječa dovoljenja, račune, fotografije ali starejše posnetke ter preverite aktualni izpisek iz zemljiške knjige (eZK) za parcelno številko.",
    },
    {
      role: "geodet",
      titleSl:
        registeredBuildingCount === 0
          ? "Naročite geodetski posnetek in vpis stavbe v kataster"
          : "Preverite skladnost tlorisa in mej z dejanskim stanjem",
      detailSl:
        "Geodet izmeri dejansko stanje objekta na zemljišču, po potrebi uredi mejo ter pripravi elaborat za vpis ali spremembo stavbe in delov stavb v katastru nepremičnin.",
    },
    {
      role: "projektant",
      titleSl:
        mnenjedajalci.length > 0
          ? `Pripravite vlogo in pridobite mnenja (${mnenjedajalci.map((m) => m.authorityCode).join(", ")})`
          : "Pripravite dokumentacijo za upravno enoto in lokacijsko informacijo",
      detailSl:
        "Projektant preveri skladnost z občinskim prostorskim aktom (OPN), komunalnimi priključki in veljavnim postopkom GZ-1 / GZ-1B ter vodi oddajo na upravno enoto.",
    },
  ]

  return {
    parcelRef: {
      koId: input.koId,
      koName: input.koName,
      parcelNumber: input.parcelNumber,
      municipality: input.municipality,
      areaOfficialM2: input.areaOfficialM2,
    },
    cadastreStatus: {
      registeredBuildingCount,
      totalPartsCount,
      statusCode,
      statusLabelSl,
      katasterDisclaimerSl: KAT_DISCLAIMER_SL,
      buildings: buildingTriages,
    },
    mnenjedajalci,
    hazardFlags: {
      hasFloodOrWater,
      hasHeritageSpomenik,
      hasHeritageVplivno,
      hasLandslideOrNature,
      hasForestOrAgri,
      hasRoadCorridor,
      labelsSl: hazardLabelsSl,
    },
    activeTrack,
    gz1cInformationalNoteSl:
      input.gz1cNoticeSl ?? DEFAULT_GZ1C_STATUS_NOTICE_SL,
    nextStepChecklist,
    answersEcho: {
      era,
      finished,
      inspectionActive,
    },
  }
}
