import { describe, expect, it } from "bun:test"
import { Effect, Either, Fiber, Stream } from "effect"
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

class FailingSocket extends EventTarget {
  readyState: number = WebSocket.CONNECTING

  constructor() {
    super()
    queueMicrotask(() => {
      this.dispatchEvent(new Event("error"))
    })
  }

  send(): void {
    throw new Error("not connected")
  }

  close(): void {
    this.readyState = WebSocket.CLOSED
  }
}

describe("TtsProvider", () => {
  it("streams audio events from websocket messages", async () => {
    const socket = new FakeSocket()

    const events = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const service = yield* makeTtsProviderService({
            apiKey: "api-key",
            voiceId: "voice-id",
            modelId: "model-id",
            wsFactory: () => socket as unknown as WebSocket
          })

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
    )

    expect(Array.from(events)).toEqual([
      { type: "assistant-audio", data: "base64-audio" },
      { type: "assistant-audio-end", reason: "completed" }
    ])
  })

  it("closes context on interrupt", async () => {
    const socket = new FakeSocket()

    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const service = yield* makeTtsProviderService({
            apiKey: "api-key",
            voiceId: "voice-id",
            modelId: "model-id",
            wsFactory: () => socket as unknown as WebSocket
          })

          yield* service.sendTextDelta("session-1", "hello")
          yield* service.interrupt("session-1")
        })
      )
    )

    const sentPayloads = socket.sent.map((item) => JSON.parse(item) as Record<string, unknown>)
    expect(sentPayloads.some((payload) => payload.close_context === true)).toBe(true)
  })

  it("fails connect when websocket emits error", async () => {
    const service = await Effect.runPromise(
      Effect.scoped(
        makeTtsProviderService({
          apiKey: "api-key",
          voiceId: "voice-id",
          modelId: "model-id",
          wsFactory: () => new FailingSocket() as unknown as WebSocket
        })
      )
    )

    const result = await Effect.runPromise(Effect.either(service.connect("session-1")))
    expect(Either.isLeft(result)).toBe(true)
  })
})
