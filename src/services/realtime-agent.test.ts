import { describe, expect, it } from "bun:test"
import { EventEmitter } from "node:events"
import { Effect, Either, Fiber, Stream } from "effect"
import type {
  RealtimeClientMessage,
  RealtimeItem,
  RealtimeSession,
  RealtimeSessionConfig,
  RealtimeSessionConnectOptions,
  RealtimeTransportLayer,
  RealtimeTransportLayerConnectOptions,
  TransportToolCallEvent
} from "@openai/agents-realtime"
import { makeRealtimeAgentService } from "./realtime-agent"

class MockTransport extends EventEmitter {
  status: "connected" | "disconnected" | "connecting" | "disconnecting" = "disconnected"
  readonly muted = false
  connectCalls = 0
  closeCalls = 0

  constructor(private readonly failOnConnect = false) {
    super()
  }

  connect(options: RealtimeTransportLayerConnectOptions): Promise<void> {
    void options
    this.connectCalls += 1
    if (this.failOnConnect) {
      return Promise.reject(new Error("connect failed"))
    }
    this.status = "connected"
    return Promise.resolve()
  }

  sendEvent(event: RealtimeClientMessage): void {
    void event
  }
  sendMessage(message: unknown, otherEventData: Record<string, unknown>): void {
    void message
    void otherEventData
  }
  addImage(image: string): void {
    void image
  }
  sendAudio(audio: ArrayBuffer, options: { commit?: boolean }): void {
    void audio
    void options
  }
  updateSessionConfig(config: Partial<RealtimeSessionConfig>): void {
    void config
  }
  close(): void {
    this.closeCalls += 1
    this.status = "disconnected"
  }
  mute(muted: boolean): void {
    void muted
  }
  sendFunctionCallOutput(
    toolCall: TransportToolCallEvent,
    output: string,
    startResponse: boolean
  ): void {
    void toolCall
    void output
    void startResponse
  }
  interrupt(): void {}
  resetHistory(oldHistory: RealtimeItem[], newHistory: RealtimeItem[]): void {
    void oldHistory
    void newHistory
  }
  sendMcpResponse(approvalRequest: unknown, approved: boolean, reason?: string): void {
    void approvalRequest
    void approved
    void reason
  }
}

class MockSession extends EventEmitter {
  sentAudio: Array<string> = []
  interruptCalls = 0

  constructor(private readonly transport: MockTransport) {
    super()
  }

  connect(options: RealtimeSessionConnectOptions): Promise<void> {
    void options
    return this.transport.connect({ apiKey: "test-key" })
  }

  close(): void {
    this.transport.close()
  }

  sendAudioChunk(data: string): void {
    this.sentAudio.push(data)
  }

  interrupt(): void {
    this.interruptCalls += 1
  }
}

describe("RealtimeAgentService", () => {
  it("creates and connects realtime sessions", async () => {
    const transport = new MockTransport()
    const service = makeRealtimeAgentService({
      openAiApiKey: "test-key",
      transportFactory: () => transport as unknown as RealtimeTransportLayer,
      sessionFactory: () => new MockSession(transport) as unknown as RealtimeSession<unknown>
    })

    const session = await Effect.runPromise(service.createSession("session-1"))
    expect(session).toBeDefined()
    expect(transport.connectCalls).toBe(1)
  })

  it("maps connect failures to ConnectionError", async () => {
    const transport = new MockTransport(true)
    const service = makeRealtimeAgentService({
      openAiApiKey: "test-key",
      transportFactory: () => transport as unknown as RealtimeTransportLayer,
      sessionFactory: () => new MockSession(transport) as unknown as RealtimeSession<unknown>
    })

    const result = await Effect.runPromise(Effect.either(service.createSession("session-1")))
    Either.match(result, {
      onLeft: (error) => {
        expect(error._tag).toBe("ConnectionError")
        expect(error.sessionId).toBe("session-1")
      },
      onRight: () => expect.unreachable("expected ConnectionError")
    })
  })

  it("sends audio and interrupts through session methods", async () => {
    const transport = new MockTransport()
    const session = new MockSession(transport)
    const service = makeRealtimeAgentService({
      openAiApiKey: "test-key",
      transportFactory: () => transport as unknown as RealtimeTransportLayer,
      sessionFactory: () => session as unknown as RealtimeSession<unknown>
    })

    const connected = await Effect.runPromise(service.createSession("session-1"))
    await Effect.runPromise(service.sendAudioChunk(connected, "chunk-a"))
    await Effect.runPromise(service.interrupt(connected))

    expect(session.sentAudio).toEqual(["chunk-a"])
    expect(session.interruptCalls).toBe(1)
  })

  it("emits text and transcript events from stream", async () => {
    const transport = new MockTransport()
    const session = new MockSession(transport)
    const service = makeRealtimeAgentService({
      openAiApiKey: "test-key",
      transportFactory: () => transport as unknown as RealtimeTransportLayer,
      sessionFactory: () => session as unknown as RealtimeSession<unknown>
    })

    const connected = await Effect.runPromise(service.createSession("session-1"))

    const eventsRef = await Effect.runPromise(
      Effect.gen(function* () {
        const collected: Array<string> = []
        const fiber = yield* service.eventStream(connected).pipe(
          Stream.tap((event) =>
            Effect.sync(() => {
              collected.push(event.type)
            })
          ),
          Stream.take(4),
          Stream.runDrain,
          Effect.fork
        )

        yield* Effect.yieldNow()

        yield* Effect.sync(() => {
          session.emit("transport_event", { type: "response.text.delta", delta: "hello" })
          session.emit("transport_event", {
            type: "conversation.item.input_audio_transcription.completed",
            transcript: "hi there"
          })
          session.emit("transport_event", { type: "response.text.done", text: "done" })
          session.emit("assistant_transcript_final", { text: "done" })
        })

        yield* Fiber.join(fiber)

        return collected
      })
    )

    expect(eventsRef).toEqual([
      "text-delta",
      "user-transcript-final",
      "text-done",
      "assistant-transcript-final"
    ])
  })
})
