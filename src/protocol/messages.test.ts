import { describe, expect, it, test } from "bun:test"
import { Schema } from "effect"
import { ClientMessageSchema } from "./messages"

describe("protocol messages", () => {
  it("decodes barge-in message", () => {
    const decoded = Schema.decodeUnknownSync(ClientMessageSchema)({
      type: "barge-in",
      sessionId: "session-1"
    })

    expect(decoded.type).toBe("barge-in")
  })

  test.todo("rejects malformed payloads with schema error", () => {})
})
