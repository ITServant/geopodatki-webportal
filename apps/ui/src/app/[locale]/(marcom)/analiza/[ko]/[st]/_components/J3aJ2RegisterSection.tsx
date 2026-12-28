import {
  J2_ZMVN1_DISCLAIMER_SL,
  type ParcelJ3aJ2Extras,
} from "@/lib/parcel-j3a-j2"

interface J3aJ2RegisterSectionProps {
  data: ParcelJ3aJ2Extras
  canViewJ3aFull: boolean
  canViewJ2Full: boolean
}

const EUR_FORMATTER = new Intl.NumberFormat("sl-SI", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
})

function formatEur(val: number): string {
  return `${EUR_FORMATTER.format(val)} €`
}

export function J3aJ2RegisterSection({
  data,
  canViewJ3aFull,
  canViewJ2Full,
}: J3aJ2RegisterSectionProps) {
  const { j3a, j2 } = data
  const j3aCount =
    j3a.consentZones.length + j3a.regimeZones.length + j3a.bonitete.length
  const hasJ2 = j2.ev.matchMethod !== "none" || j2.emvZones.length > 0

  if (j3aCount === 0 && !hasJ2) {
    return null
  }

  return (
    <section className="mt-6 space-y-4">
      {j3aCount > 0 ? (
        <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--gp-ink)]">
              Dejanski vnosi evidenc KN 155, KN 156 in KN 124
            </h3>
            <span className="rounded-full border border-[var(--gp-line)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--gp-ink-muted)]">
              {j3aCount}{" "}
              {j3aCount === 1
                ? "evidentiran vnos"
                : j3aCount === 2
                  ? "evidentirana vnosa"
                  : j3aCount === 3 || j3aCount === 4
                    ? "evidentirani vnosi"
                    : "evidentiranih vnosov"}
            </span>
          </div>

          {canViewJ3aFull ? (
            <div className="mt-3 space-y-2 text-xs text-[var(--gp-ink-muted)]">
              {j3a.consentZones.map((zone) => (
                <p key={zone.eidOmejit}>
                  <span className="font-semibold text-[var(--gp-ink)]">
                    KN 155:
                  </span>{" "}
                  {zone.statementSl}
                </p>
              ))}
              {j3a.regimeZones.map((zone) => (
                <p key={zone.posebniReId}>
                  <span className="font-semibold text-[var(--gp-ink)]">
                    KN 156:
                  </span>{" "}
                  {zone.statementSl}
                </p>
              ))}
              {j3a.bonitete.map((item) => (
                <p key={item.eidBonite}>
                  <span className="font-semibold text-[var(--gp-ink)]">
                    KN 124:
                  </span>{" "}
                  {item.statementSl}
                </p>
              ))}
              <p className="pt-1 text-[11px] text-[var(--gp-ink-muted)]">
                Vir in datum stanja: KN 155 ({j3a.provenance.kn155.datumStanja}
                ), KN 156 ({j3a.provenance.kn156.datumStanja}), KN 124 (
                {j3a.provenance.kn124.datumStanja}). Prikaz navaja izključno
                dejansko stanje evidenc GURS in ne predstavlja pravnega mnenja.
              </p>
            </div>
          ) : (
            <p className="mt-2 text-xs text-[var(--gp-ink-muted)]">
              V javnih evidencah GURS (KN 155 / KN 156 / KN 124) so za parcelo
              evidentirani dejanski vnosi. Podroben seznam in akti so na voljo v
              odklenjenem poročilu.
            </p>
          )}
        </div>
      ) : null}

      {hasJ2 ? (
        <div className="rounded-2xl border border-[var(--gp-line)] bg-[var(--gp-surface)] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--gp-ink)]">
              Množično vrednotenje GURS (EV 361 in EMV 128)
            </h3>
            <span className="rounded-full border border-[var(--gp-line)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--gp-ink-muted)]">
              Ref. datum: 1. 1. 2025
            </span>
          </div>

          {canViewJ2Full ? (
            <div className="mt-3 space-y-3 text-xs text-[var(--gp-ink-muted)]">
              {j2.ev.matchMethod !== "none" ? (
                <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                  <p className="font-semibold text-[var(--gp-ink)]">
                    Evidenca vrednotenja (EV 361
                    {j2.ev.subjectType === "parcel"
                      ? " · samo zemljišče / parcela"
                      : ""}
                    )
                  </p>
                  <p className="gp-num mt-1">
                    Posplošena vrednost:{" "}
                    <strong className="text-[var(--gp-ink)]">
                      {j2.ev.generalizedValueEur !== null
                        ? formatEur(j2.ev.generalizedValueEur)
                        : "—"}
                    </strong>
                    {j2.ev.modelCode ? ` · Model: ${j2.ev.modelCode}` : ""}
                    {j2.ev.valueLevel ? ` · Raven: ${j2.ev.valueLevel}` : ""}
                  </p>
                  <p className="mt-1 text-[11px]">
                    {j2.ev.subjectType === "parcel"
                      ? "Vrednost se nanaša izključno na zemljišče / parcelo (brez stavb in delov stavb). "
                      : ""}
                    {j2.ev.parcelNo ? `Parcela: ${j2.ev.parcelNo}` : ""}
                    {j2.ev.eid ? ` (EID ${j2.ev.eid})` : ""}
                    {j2.ev.parcelNo || j2.ev.eid ? " · " : ""}
                    Povezava: {j2.ev.matchMethod} · Stanje:{" "}
                    {j2.ev.provenance.datumStanja}
                  </p>
                </div>
              ) : null}

              {j2.evBuildings && j2.evBuildings.length > 0 ? (
                <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                  <p className="font-semibold text-[var(--gp-ink)]">
                    Stavbe / deli stavb (EV 361 — DEL_STAVBE_ENOTA)
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {j2.evBuildings.map((b) => (
                      <li key={b.stavbaEid} className="gp-num">
                        Stavba št.{" "}
                        <strong className="text-[var(--gp-ink)]">
                          {b.buildingNumber ?? b.stavbaEid}
                        </strong>
                        {b.unitsCount > 0
                          ? ` (${String(b.unitsCount)} ${b.unitsCount === 1 ? "del" : "deli"})`
                          : ""}
                        :{" "}
                        <strong className="text-[var(--gp-ink)]">
                          {b.generalizedValueEur !== null
                            ? formatEur(b.generalizedValueEur)
                            : "—"}
                        </strong>
                        {b.yearBuilt
                          ? ` · zgrajena ${String(b.yearBuilt)}`
                          : ""}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1 text-[11px]">
                    Prikazano ločeno od vrednosti zemljišča / parcele (ZMVN-1:
                    brez seštevanja v ocenjeno skupno tržno vrednost).
                  </p>
                </div>
              ) : null}

              {j2.emvZones.length > 0 ? (
                <div className="rounded-xl border border-[var(--gp-line)] bg-[var(--gp-bg)] p-3">
                  <p className="font-semibold text-[var(--gp-ink)]">
                    Vrednostne cone (EMV 128)
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {j2.emvZones.map((zone) => (
                      <span
                        key={`${zone.modelCode}-${zone.zoneId}-${zone.refDate}`}
                        className="rounded border border-[var(--gp-line)] px-2 py-0.5 text-[11px] text-[var(--gp-ink)]"
                      >
                        {zone.modelCode}: raven {zone.valueLevel} (
                        {zone.zoneName})
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              <p className="text-[11px] text-[var(--gp-ink-muted)]">
                {J2_ZMVN1_DISCLAIMER_SL}
              </p>
            </div>
          ) : (
            <p className="mt-2 text-xs text-[var(--gp-ink-muted)]">
              Podatki evidence vrednotenja (EV 361) in vrednostnih con (EMV 128,
              ref. datum 1. 1. 2025) so na voljo v odklenjenem poročilu.{" "}
              {J2_ZMVN1_DISCLAIMER_SL}
            </p>
          )}
        </div>
      ) : null}
    </section>
  )
}
