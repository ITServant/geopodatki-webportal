import { z } from "zod"

export const MunicipalityPreemptionPatchSchema = z
  .object({
    obcina_sifra: z
      .string()
      .regex(/^\d{3}$/, "Šifra občine mora imeti 3 števke."),
    has_decree: z.boolean(),
    decree_title: z.string().trim().max(240).nullable(),
    uradni_list_ref: z.string().trim().max(240).nullable(),
    response_days: z.number().int().min(1).max(90),
    scope_summary_sl: z.string().trim().min(1).max(600),
    exempts_etazna_lastnina: z.boolean(),
    reviewed_by: z.string().trim().min(1).max(80),
  })
  .superRefine((val, ctx) => {
    if (
      val.has_decree &&
      val.reviewed_by.startsWith("verified_") &&
      (!val.uradni_list_ref || val.uradni_list_ref.trim().length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["uradni_list_ref"],
        message:
          "Pri verificiranem odloku (has_decree = true, reviewed_by = verified_*) je obvezna uradna referenca (uradni_list_ref).",
      })
    }
  })
