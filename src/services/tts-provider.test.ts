import { describe, expect, it } from "bun:test"
import { Effect, Fiber, Stream } from "effect"
import { makeTtsProviderService } from "./tts-provider"

class FakeSocket extends EventTarget {
  readyState: number = WebSocket.OPEN
  readonly sent: Array<string> = []

  constructor() {
    super()
    queueMicrotask(() => {
      this.dispatchEvent(new Event("open"))
    })
  }

  send(data: string): void {
    this.sent.push(data)
  }

  close(): void {
    this.readyState = WebSocket.CLOSED
  }

  emitJson(payload: unknown): void {
    this.dispatchEvent(
      new MessageEvent("message", {
        data: JSON.stringify(payload)
      })
    )
  }
}

describe("TtsProvider", () => {
  it("streams audio events from websocket messages", async () => {
    const socket = new FakeSocket()
    const service = makeTtsProviderService({
      apiKey: "api-key",
      voiceId: "voice-id",
      modelId: "model-id",
      wsFactory: () => socket as unknown as WebSocket
    })

    const events = await Effect.runPromise(
      Effect.gen(function* () {
        const audioStream = yield* service.stream("session-1")
        const fiber = yield* audioStream.pipe(Stream.take(2), Stream.runCollect, Effect.fork)

        yield* Effect.forEach([0, 1, 2], () =>
          Effect.sync(() => {
            void 0
          }).pipe(
            Effect.zipRight(Effect.yieldNow()),
            Effect.zipRight(
              Effect.sync(() => {
                socket.emitJson({ audio: "base64-audio" })
                socket.emitJson({ isFinal: true })
              })
            )
          )
        )

        return yield* Fiber.join(fiber)
      })
    )

    expect(Array.from(events)).toEqual([
      { type: "assistant-audio", data: "base64-audio" },
      { type: "assistant-audio-end", reason: "completed" }
    ])
  })

  it("closes context on interrupt", async () => {
    const socket = new FakeSocket()
    const service = makeTtsProviderService({
      apiKey: "api-key",
      voiceId: "voice-id",
      modelId: "model-id",
      wsFactory: () => socket as unknown as WebSocket
    })

    await Effect.runPromise(
      Effect.gen(function* () {
        yield* service.sendTextDelta("session-1", "hello")
        yield* service.interrupt("session-1")
      })
    )

    const sentPayloads = socket.sent.map((item) => JSON.parse(item) as Record<string, unknown>)
    expect(sentPayloads.some((payload) => payload.close_context === true)).toBe(true)
  })
})
