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
      "Kaj dobim v paketu PDF + DXF + GPKG za projektanta in geodeta (19,90 €)?",
    answer:
      "Celovito poročilo PDF in georeferencirani datoteki DXF ter GPKG (EPSG:3794) za izbrano zemljišče, ki projektantu in geodetu olajšata pripravo elaborata, pregled prostorskih omejitev, mnenjedajalcev in podlag za vlogo.",
  },
  {
    question:
      "Koliko časa običajno traja legalizacija in kdaj potrebujem geodeta ali projektanta?",
    answer:
      "Celoten postopek legalizacije običajno traja od nekaj mesecev do enega leta, odvisno od popolnosti dokazil, vpisa v kataster in odzivnih časov mnenjedajalcev ter upravne enote. Geodeta potrebujete, ko stavba še ni vpisana v kataster stavb ali ko tloris in meje ne ustrezajo dejanskemu stanju. Projektant pa je potreben za pripravo dokumentacije za legalizacijo, preverjanje skladnosti s prostorskimi akti (OPN) in pridobivanje mnenj.",
  },
  {
    question:
      "Kako deluje predpreverjanje, če stavba še ni vpisana v kataster stavb?",
    answer:
      "Predpreverjanje najprej prikaže, da na izbranem zemljišču v katastru nepremičnin ni evidentirane stavbe, in vseeno preveri varovalne režime ter verjetne mnenjedajalce na tem zemljišču. V takem primeru orodje izrecno opozori, da brez geodetskega posnetka, vpisa stavbe in uradnih dokazil o letu izgradnje pozitivne presoje za legalizacijo ni mogoče podati.",
  },
] as const
