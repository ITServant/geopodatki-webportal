export type OpnDecreeTopic =
  | "namembnost"
  | "fz_fi"
  | "visina_etaznost"
  | "odmiki"
  | "oblikovanje"
  | "zelene_povrsine"
  | "parkiranje"
  | "komunalna_oprema"
  | "varstvo"
  | "splosno"

export interface ParsedOpnArticle {
  articleNo: string
  paragraphNo: string | null
  titleSl: string
  verbatimText: string
  topic: OpnDecreeTopic
  parameters: Record<string, unknown>
  nrpCode: string | null
  eupCode: string | null
  citationLocator: string
}

export declare function classifyOpnTopic(text: string): OpnDecreeTopic
export declare function extractOpnParameters(
  text: string
): Record<string, unknown>
export declare function detectNrpAndEupTags(text: string): {
  nrpCode: string | null
  eupCode: string | null
}
export declare function splitDecreeIntoArticles(
  rawText: string
): ParsedOpnArticle[]
