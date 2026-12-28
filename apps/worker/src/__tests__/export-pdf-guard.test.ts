import { describe, expect, it } from "vitest"

import {
  CURRENT_PDF_RENDERER_VERSION,
  checkPdfRendererVersion,
  isValidPdfBytes,
  putCompletedPdfToS3,
} from "../export-pdf-guard.js"

describe("export-pdf worker rendererVersion guard & atomic S3 write", () => {
  it("matches current rendererVersion and allows legacy jobs without rendererVersion", () => {
    expect(CURRENT_PDF_RENDERER_VERSION).toBe("pdf-v4-3pass-2.7.0")
    expect(checkPdfRendererVersion(CURRENT_PDF_RENDERER_VERSION)).toEqual({
      ok: true,
      activeVersion: CURRENT_PDF_RENDERER_VERSION,
    })
    expect(checkPdfRendererVersion(undefined)).toEqual({
      ok: true,
      activeVersion: CURRENT_PDF_RENDERER_VERSION,
    })
  })

  it("flags rendererVersion mismatch so worker requeues cleanly during Coolify rollouts", () => {
    expect(
      checkPdfRendererVersion("pdf-v4-3pass-9.9.9", "pdf-v4-3pass-2.7.0")
    ).toEqual({
      ok: false,
      reason: "renderer_version_mismatch",
      expectedVersion: "pdf-v4-3pass-9.9.9",
      activeVersion: "pdf-v4-3pass-2.7.0",
    })
  })

  it("validates PDF bytes before atomic S3 PUT", async () => {
    const invalidBytes = Buffer.alloc(200, 0x42)
    expect(isValidPdfBytes(invalidBytes)).toBe(false)
    await expect(
      putCompletedPdfToS3(
        "pdf/v4/test.pdf",
        invalidBytes,
        "pdf-v4-3pass-2.7.0",
        null
      )
    ).rejects.toThrow("invalid or truncated PDF")

    const validPdf = Buffer.from("%PDF-1.7\nbody\n%%EOF\n", "ascii")
    expect(isValidPdfBytes(validPdf)).toBe(true)
    const res = await putCompletedPdfToS3(
      "pdf/v4/test.pdf",
      validPdf,
      "pdf-v4-3pass-2.7.0",
      null
    )
    expect(res.uploaded).toBe(false)
    expect(res.sha256).toMatch(/^[a-f0-9]{64}$/)
  })
})
