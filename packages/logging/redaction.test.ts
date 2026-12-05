import { Writable } from "node:stream"

import { describe, expect, it } from "vitest"

import { createLogging } from "./index"

function createTestSink() {
  let output = ""
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      output += chunk.toString()
      callback()
    },
  })

  return {
    stream,
    getOutput: () => output,
  }
}

describe("Gate S9: Mandatory GDPR PII Redaction & Canary Grep", () => {
  const CANARIES = {
    email: "canary-customer@antigravity-audit.test",
    phone: "+38640123456",
    phoneE164: "+38640999888",
    lat: "46.056946",
    lng: "14.505751",
    ip: "198.51.100.42",
    name: "Canary Jane Customer",
    street: "Stari trg 12, 1000 Ljubljana",
    cookie: "session=secret_canary_cookie_token_987654",
    auth: "Bearer canary-bearer-token-12345",
  } as const

  it("redacts 100% of PII fields from mock CheckoutPayload across logger levels", () => {
    const sink = createTestSink()
    const { logger } = createLogging({
      serviceName: "gate-s9-test",
      environment: "test",
      logLevel: "trace",
      destination: sink.stream,
    })

    const checkoutPayload = {
      customer: {
        name: CANARIES.name,
        email: CANARIES.email,
        phone: CANARIES.phone,
        phoneE164: CANARIES.phoneE164,
      },
      destination: {
        street: CANARIES.street,
        coordinates: {
          lat: Number(CANARIES.lat),
          lng: Number(CANARIES.lng),
        },
      },
      ip: CANARIES.ip,
      req: {
        headers: {
          cookie: CANARIES.cookie,
          authorization: CANARIES.auth,
        },
      },
    }

    logger.info("Processing checkout", { payload: checkoutPayload })
    logger.debug("Debug checkout context", checkoutPayload)
    logger.warn("Warning checkout retry", {
      customer: checkoutPayload.customer,
    })

    const logged = sink.getOutput()

    // Assert zero canary leaks in the emitted log sink
    for (const [key, canaryValue] of Object.entries(CANARIES)) {
      expect(
        logged.includes(canaryValue),
        `Canary leak detected for ${key}: "${canaryValue}" was found in log output!`
      ).toBe(false)
    }

    // Assert redacted fields are present as [REDACTED]
    expect(logged).toContain("[REDACTED]")
  })

  it("redacts PII when logged via error serializer (logError)", () => {
    const sink = createTestSink()
    const { logError } = createLogging({
      serviceName: "gate-s9-test",
      environment: "test",
      destination: sink.stream,
    })

    const errorContext = {
      email: CANARIES.email,
      phone: CANARIES.phone,
      customer: {
        name: CANARIES.name,
        email: CANARIES.email,
      },
      req: {
        headers: {
          cookie: CANARIES.cookie,
          authorization: CANARIES.auth,
        },
      },
    }

    const testError = new Error("Payment gateway failure")
    logError(testError, "Checkout submission failed", errorContext)

    const logged = sink.getOutput()

    for (const [key, canaryValue] of Object.entries(CANARIES)) {
      expect(
        logged.includes(canaryValue),
        `Canary leak in logError for ${key}: "${canaryValue}" was found!`
      ).toBe(false)
    }

    expect(logged).toContain("[REDACTED]")
  })
})
