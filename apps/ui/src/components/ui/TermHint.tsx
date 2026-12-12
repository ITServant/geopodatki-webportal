"use client"

import { HelpCircle } from "lucide-react"
import type { ReactNode } from "react"

import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { cn } from "@/lib/styles"

export type SpatialTermKey =
  | "FZ"
  | "FI"
  | "BTP"
  | "NRP"
  | "EUP"
  | "OPN"
  | "ZKatN"
  | "ZKGJI"
  | "Boniteta"
  | "Urejena meja"
  | "GZ-1 / GZ-1C"

interface TermGlossaryEntry {
  title: string
  summary: string
}

export const SPATIAL_TERM_GLOSSARY: Record<SpatialTermKey, TermGlossaryEntry> =
  {
    FZ: {
      title: "Faktor zazidanosti (FZ)",
      summary:
        "Razmerje med tlorisno površino vseh stavb na gradbeni parceli in celotno površino parcele. Vrednost 0,40 pomeni, da smejo stavbe pokrivati največ 40 % zemljišča.",
    },
    FI: {
      title: "Faktor izrabe (FI)",
      summary:
        "Razmerje med skupno bruto tlorisno površino (BTP) vseh etaž stavb in površino gradbene parcele. Določa skupno dopustno velikost gradnje po etažah.",
    },
    BTP: {
      title: "Bruto tlorisna površina (BTP)",
      summary:
        "Vsota tlorisnih površin vseh nadzemnih in podzemnih etaž stavbe, merjena po zunanjem obrisu obodnih sten. Osnova za izračun faktorja izrabe (FI).",
    },
    NRP: {
      title: "Namenska raba prostora (NRP)",
      summary:
        "Osnovna ali podrobnejša raba zemljišča, ki jo določa občinski prostorski načrt (npr. SSse za stanovanjsko gradnjo ali K1 za najboljša kmetijska zemljišča).",
    },
    EUP: {
      title: "Enota urejanja prostora (EUP)",
      summary:
        "Prostorsko zaokroženo območje v občinskem prostorskem načrtu, za katero veljajo enotni prostorski izvedbeni pogoji (odmiki, višina, FZ, FI).",
    },
    OPN: {
      title: "Občinski prostorski načrt (OPN)",
      summary:
        "Temeljni prostorski akt občine, ki določa namensko rabo zemljišč ter pogoje za gradnjo, urejanje prostora in posege v posamezni EUP.",
    },
    ZKatN: {
      title: "Zakon o katastru nepremičnin (ZKatN)",
      summary:
        "Zakon, ki ureja vodenje podatkov o parcelah, mejah, stavbah in delih stavb v katastru nepremičnin pri Geodetski upravi RS (GURS).",
    },
    ZKGJI: {
      title: "Zbirni kataster gospodarske javne infrastrukture (ZKGJI)",
      summary:
        "Uradna evidenca vodovoda, kanalizacije, elektrike, plinovoda, telekomunikacij in cest pri GURS. Služi za informativno oceno bližine priključkov.",
    },
    Boniteta: {
      title: "Boniteta zemljišča",
      summary:
        "Ocena proizvodne sposobnosti zemljišča na lestvici od 1 do 100. Višja boniteta pomeni kakovostnejša kmetijska tla in pogosto strožje pogoje pri spremembi namembnosti.",
    },
    "Urejena meja": {
      title: "Urejena meja parcele",
      summary:
        "Meja, katere lomne točke so bile v geodetskem postopku določene z zahtevano natančnostjo in vpisane v kataster. Neurejena meja pomeni, da je pred gradnjo pogosto potrebna ureditev meje.",
    },
    "GZ-1 / GZ-1C": {
      title: "Gradbeni zakon (GZ-1, GZ-1B in Predlog GZ-1C)",
      summary:
        "Krovni zakon za graditev objektov v Sloveniji, ki ureja gradbena dovoljenja, mnenjedajalce ter postopke legalizacije starejših objektov (150. člen GZ-1, novela GZ-1B ter Predlog GZ-1C / 146.a člen).",
    },
  }

export interface TermHintProps {
  term: SpatialTermKey
  children?: ReactNode
  description?: string
  className?: string
  showIcon?: boolean
}

export function TermHint({
  term,
  children,
  description,
  className,
  showIcon = true,
}: TermHintProps) {
  const entry = SPATIAL_TERM_GLOSSARY[term]

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Pojasnilo za pojem ${entry.title}`}
          className={cn(
            "inline-flex items-center gap-1 rounded-sm text-left underline decoration-[var(--gp-line-control)] decoration-dotted underline-offset-4 transition hover:text-[var(--gp-accent)] focus-visible:ring-2 focus-visible:ring-[var(--gp-accent)] focus-visible:outline-none",
            className
          )}
        >
          <span>{children ?? term}</span>
          {showIcon ? (
            <HelpCircle
              className="h-3.5 w-3.5 shrink-0 text-[var(--gp-ink-muted)]"
              aria-hidden="true"
            />
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-80 border-[var(--gp-line)] bg-[var(--gp-surface)] text-[var(--gp-ink)] shadow-lg"
      >
        <PopoverHeader>
          <PopoverTitle className="text-sm font-semibold text-[var(--gp-ink)]">
            {entry.title}
          </PopoverTitle>
          <PopoverDescription className="text-xs leading-relaxed text-[var(--gp-ink-muted)]">
            {description ?? entry.summary}
          </PopoverDescription>
        </PopoverHeader>
      </PopoverContent>
    </Popover>
  )
}
