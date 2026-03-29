import { describe, expect, it } from "bun:test"
import { Either, Effect, Schema } from "effect"
import {
  AssistantAudioEndMessage,
  AssistantAudioMessage,
  AssistantTranscriptMessage,
  AudioChunkMessage,
  ClientMessage,
  ErrorMessage,
  InterruptMessage,
  ServerMessage,
  SessionAckMessage,
  SessionEndMessage,
  SessionExpiredMessage,
  SessionReadyMessage,
  SessionResumedMessage,
  SessionStartMessage,
  UserTranscriptMessage,
  validateClientMessage
} from "./messages"

describe("protocol messages", () => {
  describe("client-to-server schemas", () => {
    it("decodes valid session-start payload", () => {
      const decoded = Schema.decodeUnknownSync(SessionStartMessage)({
        type: "session-start",
        sessionId: "session-1"
      })

      expect(decoded).toEqual({ type: "session-start", sessionId: "session-1" })
    })

    it("rejects invalid session-start payload", () => {
      expect(() =>
        Schema.decodeUnknownSync(SessionStartMessage)({
          type: "session-start",
          sessionId: 1
        })
      ).toThrow()
    })

    it("decodes valid audio-chunk payload", () => {
      const decoded = Schema.decodeUnknownSync(AudioChunkMessage)({
        type: "audio-chunk",
        data: "YmFzZTY0"
      })

      expect(decoded).toEqual({ type: "audio-chunk", data: "YmFzZTY0" })
    })

    it("rejects invalid audio-chunk payload", () => {
      expect(() =>
        Schema.decodeUnknownSync(AudioChunkMessage)({
          type: "audio-chunk"
        })
      ).toThrow()
    })

    it("decodes valid interrupt payload", () => {
      const decoded = Schema.decodeUnknownSync(InterruptMessage)({
        type: "interrupt"
      })

      expect(decoded).toEqual({ type: "interrupt" })
    })

    it("rejects invalid interrupt payload", () => {
      expect(() => Schema.decodeUnknownSync(InterruptMessage)({ type: "session-end" })).toThrow()
    })

    it("decodes valid session-end payload", () => {
      const decoded = Schema.decodeUnknownSync(SessionEndMessage)({
        type: "session-end"
      })

      expect(decoded).toEqual({ type: "session-end" })
    })

    it("rejects invalid session-end payload", () => {
      expect(() => Schema.decodeUnknownSync(SessionEndMessage)({ type: "session-start" })).toThrow()
    })
  })

  describe("server-to-client schemas", () => {
    it("round-trips session-ack payload", () => {
      const value = { type: "session-ack", sessionId: "session-1" } as const
      const decoded = Schema.decodeUnknownSync(SessionAckMessage)(value)
      const encoded = Schema.encodeSync(SessionAckMessage)(decoded)

      expect(encoded).toEqual(value)
    })

    it("round-trips user-transcript payload", () => {
      const value = { type: "user-transcript", text: "hello", isFinal: true } as const
      const decoded = Schema.decodeUnknownSync(UserTranscriptMessage)(value)
      const encoded = Schema.encodeSync(UserTranscriptMessage)(decoded)

      expect(encoded).toEqual(value)
    })

    it("round-trips assistant-transcript payload", () => {
      const value = { type: "assistant-transcript", text: "hi" } as const
      const decoded = Schema.decodeUnknownSync(AssistantTranscriptMessage)(value)
      const encoded = Schema.encodeSync(AssistantTranscriptMessage)(decoded)

      expect(encoded).toEqual(value)
    })

    it("round-trips assistant-audio payload", () => {
      const value = { type: "assistant-audio", data: "YmFzZTY0" } as const
      const decoded = Schema.decodeUnknownSync(AssistantAudioMessage)(value)
      const encoded = Schema.encodeSync(AssistantAudioMessage)(decoded)

      expect(encoded).toEqual(value)
    })

    it("round-trips assistant-audio-end payload", () => {
      const value = { type: "assistant-audio-end" } as const
      const decoded = Schema.decodeUnknownSync(AssistantAudioEndMessage)(value)
      const encoded = Schema.encodeSync(AssistantAudioEndMessage)(decoded)

      expect(encoded).toEqual(value)
    })

    it("round-trips error payload", () => {
      const value = { type: "error", code: "INVALID_MESSAGE", message: "invalid" } as const
      const decoded = Schema.decodeUnknownSync(ErrorMessage)(value)
      const encoded = Schema.encodeSync(ErrorMessage)(decoded)

      expect(encoded).toEqual(value)
    })

    it("round-trips session-resumed payload", () => {
      const value = { type: "session-resumed", sessionId: "session-1" } as const
      const decoded = Schema.decodeUnknownSync(SessionResumedMessage)(value)
      const encoded = Schema.encodeSync(SessionResumedMessage)(decoded)

      expect(encoded).toEqual(value)
    })

    it("round-trips session-ready payload", () => {
      const value = { type: "session-ready", sessionId: "session-1" } as const
      const decoded = Schema.decodeUnknownSync(SessionReadyMessage)(value)
      const encoded = Schema.encodeSync(SessionReadyMessage)(decoded)

      expect(encoded).toEqual(value)
    })

    it("round-trips session-expired payload", () => {
      const value = { type: "session-expired", reason: "timeout" } as const
      const decoded = Schema.decodeUnknownSync(SessionExpiredMessage)(value)
      const encoded = Schema.encodeSync(SessionExpiredMessage)(decoded)

      expect(encoded).toEqual(value)
    })

    it("rejects recording-specific server message types to preserve protocol compatibility", () => {
      expect(() =>
        Schema.decodeUnknownSync(ServerMessage)({
          type: "recording-ready",
          sessionId: "session-1"
        })
      ).toThrow()
    })
  })

  describe("client message union decode", () => {
    it("routes each valid client message to the correct schema", () => {
      const sessionStart = Schema.decodeUnknownSync(ClientMessage)({
        type: "session-start",
        sessionId: "session-1"
      })
      const audioChunk = Schema.decodeUnknownSync(ClientMessage)({
        type: "audio-chunk",
        data: "YmFzZTY0"
      })
      const interrupt = Schema.decodeUnknownSync(ClientMessage)({
        type: "interrupt"
      })
      const sessionEnd = Schema.decodeUnknownSync(ClientMessage)({
        type: "session-end"
      })

      expect(sessionStart.type).toBe("session-start")
      expect(audioChunk.type).toBe("audio-chunk")
      expect(interrupt.type).toBe("interrupt")
      expect(sessionEnd.type).toBe("session-end")
    })

    it("fails for malformed JSON-like input", () => {
      expect(() => Schema.decodeUnknownSync(ClientMessage)("{bad json")).toThrow()
    })

    it("fails for unknown type", () => {
      expect(() =>
        Schema.decodeUnknownSync(ClientMessage)({
          type: "unknown"
        })
      ).toThrow()
    })

    it("round-trips server message union", () => {
      const decoded = Schema.decodeUnknownSync(ServerMessage)({
        type: "assistant-transcript",
        text: "hello"
      })

      expect(decoded.type).toBe("assistant-transcript")
    })
  })

  describe("validateClientMessage", () => {
    it("returns decoded message for valid input", async () => {
      const result = await Effect.runPromise(
        validateClientMessage({ type: "session-start", sessionId: "session-1" })
      )

      expect(result.type).toBe("session-start")
      if (result.type === "session-start") {
        expect(result.sessionId).toBe("session-1")
      }
    })

    it("returns ProtocolError for invalid payload", async () => {
      const result = await Effect.runPromise(
        Effect.either(validateClientMessage({ type: "audio-chunk" }))
      )

      Either.match(result, {
        onLeft: (error) => {
          expect(error._tag).toBe("ProtocolError")
        },
        onRight: () => expect.unreachable("expected ProtocolError")
      })
    })

    it("returns ProtocolError for non-JSON string input", async () => {
      const result = await Effect.runPromise(Effect.either(validateClientMessage("{bad json")))

      Either.match(result, {
        onLeft: (error) => {
          expect(error._tag).toBe("ProtocolError")
        },
        onRight: () => expect.unreachable("expected ProtocolError")
      })
    })

    it("returns ProtocolError for unknown message type", async () => {
      const result = await Effect.runPromise(
        Effect.either(validateClientMessage({ type: "unknown" }))
      )

      Either.match(result, {
        onLeft: (error) => {
          expect(error._tag).toBe("ProtocolError")
        },
        onRight: () => expect.unreachable("expected ProtocolError")
      })
    })
  })
})
