import { describe, expect, it } from "bun:test"
import { EventEmitter } from "node:events"
import { Effect, Either } from "effect"
import type {
  RealtimeClientMessage,
  RealtimeItem,
  RealtimeSession,
  RealtimeSessionConfig,
  RealtimeTransportLayer,
  RealtimeTransportLayerConnectOptions,
  RealtimeSessionConnectOptions,
  TransportToolCallEvent
} from "@openai/agents/realtime"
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
  it("createSession returns a RealtimeSession and connects transport", async () => {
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

  it("createSession fails with ConnectionError when transport connect fails", async () => {
    const transport = new MockTransport(true)
    const service = makeRealtimeAgentService({
      openAiApiKey: "test-key",
      transportFactory: () => transport as unknown as RealtimeTransportLayer,
      sessionFactory: () => new MockSession(transport) as unknown as RealtimeSession<unknown>
    })

    const result = await Effect.runPromise(Effect.either(service.createSession("session-1")))

    expect(Either.isLeft(result)).toBe(true)
    if (Either.isLeft(result)) {
      expect(result.left._tag).toBe("ConnectionError")
      expect(result.left.sessionId).toBe("session-1")
    }
  })

  it("destroySession closes the session", async () => {
    const transport = new MockTransport()
    const service = makeRealtimeAgentService({
      openAiApiKey: "test-key",
      transportFactory: () => transport as unknown as RealtimeTransportLayer,
      sessionFactory: () => new MockSession(transport) as unknown as RealtimeSession<unknown>
    })

    const session = await Effect.runPromise(service.createSession("session-1"))
    await Effect.runPromise(service.destroySession(session))

    expect(transport.closeCalls).toBe(1)
  })

  it("sendAudioChunk and interrupt call session controls", async () => {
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

  it("subscribe maps provider events into server-side session events", async () => {
    const transport = new MockTransport()
    const session = new MockSession(transport)
    const service = makeRealtimeAgentService({
      openAiApiKey: "test-key",
      transportFactory: () => transport as unknown as RealtimeTransportLayer,
      sessionFactory: () => session as unknown as RealtimeSession<unknown>
    })

    const connected = await Effect.runPromise(service.createSession("session-1"))
    const events: Array<{ type: string }> = []

    const unsubscribe = await Effect.runPromise(
      service.subscribe(connected, (event) =>
        Effect.sync(() => {
          events.push(event)
        })
      )
    )

    session.emit("assistant_audio", { data: "audio-1" })
    session.emit("response.audio.delta", { delta: "audio-2" })
    session.emit("assistant_transcript_final", { text: "hello" })
    session.emit("response.text.final", { text: "hello-again" })
    session.emit("user_transcript_final", { text: "hi" })
    session.emit("input_audio_transcription.final", { text: "hi-again" })
    session.emit("response_cancelled", {})
    session.emit("response.completed", {})
    session.emit("provider_unrecoverable", { text: "down" })
    session.emit("transport.error", { text: "down-2" })

    await Effect.runPromise(Effect.sleep("10 millis"))
    unsubscribe()

    expect(events.map((event) => event.type)).toEqual([
      "assistant-audio",
      "assistant-audio",
      "assistant-transcript-final",
      "assistant-transcript-final",
      "user-transcript-final",
      "user-transcript-final",
      "assistant-audio-end",
      "assistant-audio-end",
      "provider-unrecoverable",
      "provider-unrecoverable"
    ])
  })
})
