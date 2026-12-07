export function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replaceAll("<", String.raw`\u003c`)
}
