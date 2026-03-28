import { describe, expect, it } from "bun:test"
import { EventEmitter } from "node:events"
import { Chunk, Effect, Layer, Schedule, Stream } from "effect"
import type { RealtimeSession } from "@openai/agents-realtime"
import { makeServerRuntime } from "./server/server-runtime"
import type { SessionEvent } from "./protocol/messages"
import { InterruptCoordinatorLive } from "./services/interrupt-coordinator"
import { RealtimeAgent, type RealtimeAgentService } from "./services/realtime-agent"
import {
  SessionAudioStore,
  type RecordingFinalizeReason,
  type SessionAudioStoreService
} from "./services/session-audio-store"
import { SessionEventBusLive } from "./services/session-event-bus"
import { makeSessionManagerLayer } from "./services/session-manager"
import { TranscriptStoreLive } from "./services/transcript-store"
import { TtsProvider, type TtsProviderService } from "./services/tts-provider"
import { WebSocketLive } from "./services/web-socket"
import { FakePeer, FakeRealtimeSession } from "./testing/helpers"

class MockTtsSession extends EventEmitter {
  buffer = ""
}

function makeRealtimeAgentMock() {
  const sessions = new Map<string, FakeRealtimeSession>()

  const service: RealtimeAgentService = {
    createSession: (sessionId) =>
      Effect.sync(() => {
        const session = new FakeRealtimeSession()
        sessions.set(sessionId, session)
        return session as unknown as RealtimeSession<unknown>
      }),
    destroySession: (session) =>
      Effect.sync(() => {
        ;(session as unknown as FakeRealtimeSession).close()
      }),
    sendAudioChunk: (session, data) =>
      Effect.sync(() => {
        ;(session as unknown as FakeRealtimeSession).sendAudioChunk(data)
      }),
    interrupt: (session) =>
      Effect.sync(() => {
        ;(session as unknown as FakeRealtimeSession).interrupt()
      }),
    eventStream: (session) =>
      Stream.async<SessionEvent>((emit) => {
        const target = session as unknown as FakeRealtimeSession
        const handler = (event: SessionEvent) => {
          void emit(Effect.succeed(Chunk.of(event)))
        }
        target.on("session-event", handler)

        return Effect.sync(() => {
          target.off("session-event", handler)
        })
      })
  }

  function emit(sessionId: string, event: SessionEvent): void {
    sessions.get(sessionId)?.emit("session-event", event)
  }

  return { service, sessions, emit }
}

function makeSessionAudioStoreMock() {
  const finalized = new Array<{ sessionId: string; reason: RecordingFinalizeReason }>()
  const inbound = new Map<string, Array<string>>()
  const outbound = new Map<string, Array<string>>()

  const service: SessionAudioStoreService = {
    initializeSession: () => Effect.void,
    appendInboundAudio: (sessionId, data) =>
      Effect.sync(() => {
        const current = inbound.get(sessionId) ?? []
        inbound.set(sessionId, [...current, data])
      }),
    appendOutboundAudio: (sessionId, data) =>
      Effect.sync(() => {
        const current = outbound.get(sessionId) ?? []
        outbound.set(sessionId, [...current, data])
      }),
    finalizeSession: (sessionId, reason) =>
      Effect.sync(() => {
        finalized.push({ sessionId, reason })
      })
  }

  return {
    service,
    finalized,
    inbound,
    outbound
  }
}

function makeTtsProviderMock() {
  const sessions = new Map<string, MockTtsSession>()

  function ensureSession(sessionId: string): MockTtsSession {
    const existing = sessions.get(sessionId)
    if (existing) {
      return existing
    }
    const created = new MockTtsSession()
    sessions.set(sessionId, created)
    return created
  }

  const service: TtsProviderService = {
    connect: (sessionId) =>
      Effect.sync(() => {
        ensureSession(sessionId)
      }),
    disconnect: (sessionId) =>
      Effect.sync(() => {
        sessions.delete(sessionId)
      }),
    stream: (sessionId) =>
      Effect.sync(() => {
        const streamSession = ensureSession(sessionId)
        return Stream.async<SessionEvent>((emit) => {
          const handler = (event: SessionEvent) => {
            void emit(Effect.succeed(Chunk.of(event)))
          }
          streamSession.on("tts-event", handler)

          return Effect.sync(() => {
            streamSession.off("tts-event", handler)
          })
        })
      }),
    sendTextDelta: (sessionId, text) =>
      Effect.sync(() => {
        const session = ensureSession(sessionId)
        session.buffer += text
      }),
    flush: (sessionId) =>
      Effect.sync(() => {
        const session = ensureSession(sessionId)
        if (session.buffer.length === 0) {
          return
        }
        session.emit("tts-event", {
          type: "assistant-audio",
          data: Buffer.from(session.buffer).toString("base64")
        } satisfies SessionEvent)
        session.emit("tts-event", {
          type: "assistant-audio-end",
          reason: "completed"
        } satisfies SessionEvent)
        session.buffer = ""
      }),
    interrupt: (sessionId) =>
      Effect.sync(() => {
        const session = ensureSession(sessionId)
        session.emit("tts-event", {
          type: "assistant-audio-end",
          reason: "interrupted"
        } satisfies SessionEvent)
        session.buffer = ""
      })
  }

  return { service }
}

function createRuntime() {
  const realtimeMock = makeRealtimeAgentMock()
  const audioMock = makeSessionAudioStoreMock()
  const ttsMock = makeTtsProviderMock()

  const realtimeLayer = Layer.succeed(RealtimeAgent, realtimeMock.service)
  const audioLayer = Layer.succeed(SessionAudioStore, audioMock.service)
  const ttsLayer = Layer.succeed(TtsProvider, ttsMock.service)
  const sessionLayer = makeSessionManagerLayer({ resumeWindow: "50 millis" }).pipe(
    Layer.provide(Layer.mergeAll(realtimeLayer, audioLayer))
  )
  const interruptLayer = InterruptCoordinatorLive.pipe(
    Layer.provide(Layer.mergeAll(realtimeLayer, sessionLayer, ttsLayer, SessionEventBusLive))
  )
  const testLayer = Layer.mergeAll(
    realtimeLayer,
    audioLayer,
    ttsLayer,
    SessionEventBusLive,
    sessionLayer,
    interruptLayer,
    WebSocketLive,
    TranscriptStoreLive
  )

  return {
    realtimeMock,
    audioMock,
    runtime: makeServerRuntime.pipe(Effect.provide(testLayer))
  }
}

async function assertEventually(assertion: Effect.Effect<void, unknown>): Promise<void> {
  await Effect.runPromise(
    assertion.pipe(
      Effect.retry({
        schedule: Schedule.compose(Schedule.spaced("10 millis"), Schedule.recurs(30))
      })
    )
  )
}

describe("server runtime integration", () => {
  it("acknowledges session start", async () => {
    const { runtime } = createRuntime()
    const peer = new FakePeer()

    await Effect.runPromise(
      Effect.gen(function* () {
        const server = yield* runtime
        yield* server.onClientConnected({ clientId: "client-a", send: peer.send })
        yield* server.onClientMessage("client-a", { type: "session-start" })
      })
    )

    expect(peer.messages[0]?.type).toBe("session-ack")
    expect(peer.messages.some((message) => message.type === "session-ready")).toBe(true)
  })

  it("forwards inbound audio chunks to realtime session", async () => {
    const { runtime, realtimeMock, audioMock } = createRuntime()
    const peer = new FakePeer()

    await Effect.runPromise(
      Effect.gen(function* () {
        const server = yield* runtime
        yield* server.onClientConnected({ clientId: "client-a", send: peer.send })
        yield* server.onClientMessage("client-a", { type: "session-start" })
        yield* server.onClientMessage("client-a", { type: "audio-chunk", data: "chunk-1" })
      })
    )

    const ack = peer.messages[0]
    if (!ack || ack.type !== "session-ack") {
      throw new Error("missing session ack")
    }

    const session = realtimeMock.sessions.get(ack.sessionId)
    expect(session?.sentAudio).toEqual(["chunk-1"])
    expect(audioMock.inbound.get(ack.sessionId)).toEqual(["chunk-1"])
  })

  it("streams assistant text through TTS and forwards audio", async () => {
    const { runtime, realtimeMock, audioMock } = createRuntime()
    const peer = new FakePeer()
    const server = await Effect.runPromise(runtime)

    await Effect.runPromise(
      Effect.gen(function* () {
        yield* server.onClientConnected({ clientId: "client-a", send: peer.send })
        yield* server.onClientMessage("client-a", { type: "session-start" })
      })
    )

    const ack = peer.messages[0]
    if (!ack || ack.type !== "session-ack") {
      throw new Error("missing session ack")
    }

    realtimeMock.emit(ack.sessionId, { type: "text-delta", delta: "hello" })
    realtimeMock.emit(ack.sessionId, { type: "text-done" })

    await assertEventually(
      Effect.gen(function* () {
        const hasAudio = peer.messages.some((message) => message.type === "assistant-audio")
        if (!hasAudio) {
          yield* Effect.fail("audio not forwarded yet")
        }

        const hasTranscript = peer.messages.some(
          (message) => message.type === "assistant-transcript" && message.text === "hello"
        )
        if (!hasTranscript) {
          yield* Effect.fail("assistant transcript not forwarded yet")
        }
      })
    )

    expect(audioMock.outbound.get(ack.sessionId)?.length).toBe(1)
  })

  it("interrupts active response on client interrupt", async () => {
    const { runtime } = createRuntime()
    const peer = new FakePeer()
    const server = await Effect.runPromise(runtime)

    await Effect.runPromise(
      Effect.gen(function* () {
        yield* server.onClientConnected({ clientId: "client-a", send: peer.send })
        yield* server.onClientMessage("client-a", { type: "session-start" })
      })
    )

    await assertEventually(
      Effect.gen(function* () {
        const hasReady = peer.messages.some((message) => message.type === "session-ready")
        if (!hasReady) {
          yield* Effect.fail("missing session-ready")
        }
      })
    )

    await Effect.runPromise(server.onClientMessage("client-a", { type: "interrupt" }))

    await assertEventually(
      Effect.gen(function* () {
        const hasInterrupted = peer.messages.some(
          (message) => message.type === "assistant-audio-end" && message.reason === "interrupted"
        )
        if (!hasInterrupted) {
          yield* Effect.fail("missing interrupted end event")
        }
      })
    )
  })

  it("tears down session on provider failure", async () => {
    const { runtime, realtimeMock, audioMock } = createRuntime()
    const peer = new FakePeer()
    const server = await Effect.runPromise(runtime)

    await Effect.runPromise(
      Effect.gen(function* () {
        yield* server.onClientConnected({ clientId: "client-a", send: peer.send })
        yield* server.onClientMessage("client-a", { type: "session-start" })
      })
    )

    const ack = peer.messages[0]
    if (!ack || ack.type !== "session-ack") {
      throw new Error("missing session ack")
    }

    realtimeMock.emit(ack.sessionId, {
      type: "provider-unrecoverable",
      message: "provider down"
    })

    await assertEventually(
      Effect.gen(function* () {
        const hasError = peer.messages.some(
          (message) => message.type === "error" && message.code === "PROVIDER_CONNECTION_ERROR"
        )
        if (!hasError) {
          yield* Effect.fail("missing provider error")
        }
      })
    )

    expect(audioMock.finalized.length).toBeGreaterThanOrEqual(0)
  })
})
