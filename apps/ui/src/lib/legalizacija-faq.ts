import { GZ1C_LEGISLATIVE_STATUS_NOTICE_SL } from "@/lib/gz1c-notice"

export interface LegalizacijaFaqItem {
  readonly question: string
  readonly answer: string
}

export const LEGALIZACIJA_FAQ_ITEMS: readonly LegalizacijaFaqItem[] = [
  {
    question:
      "Ali vpis stavbe v kataster nepremičnin pomeni, da je objekt legalen?",
    answer:
      "Ne. Vpis stavbe v kataster nepremičnin je evidenčni podatek o obstoju in legi objekta ter še ne pomeni legalizacije oziroma izdanega gradbenega in uporabnega dovoljenja.",
  },
  {
    question: "Katera pravila legalizacije trenutno veljajo?",
    answer: GZ1C_LEGISLATIVE_STATUS_NOTICE_SL,
  },
  {
    question: "Kaj vključuje brezplačno predpreverjanje na tej strani?",
    answer:
      "Brezplačno predpreverjanje prikaže status vpisa stavb v kataster nepremičnin, verjetne mnenjedajalce in varovalne režime na zemljišču, okvirno aktivno pot po GZ-1 / GZ-1B ter praktični seznam korakov za lastnika, geodeta in projektanta.",
  },
  {
    question:
      "Kaj dobim v paketu PDF + DXF za projektanta in geodeta (€19,90)?",
    answer:
      "Celovito poročilo PDF in georeferencirano datoteko DXF (EPSG:3794) za izbrano zemljišče, ki projektantu in geodetu olajšata pripravo elaborata, pregled prostorskih omejitev, mnenjedajalcev in podlag za vlogo.",
  },
] as const
