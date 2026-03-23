import { describe, expect, it } from "bun:test"
import { Effect, Layer } from "effect"
import type { RealtimeSession } from "@openai/agents/realtime"
import { makeServerRuntime } from "./server/server-runtime"
import {
  RealtimeAgent,
  type RealtimeAgentService,
  type SessionEvent
} from "./services/realtime-agent"
import { makeSessionManagerLayer } from "./services/session-manager"
import { TranscriptStoreLive } from "./services/transcript-store"
import { WebSocketLive } from "./services/web-socket"
import { FakePeer, FakeRealtimeSession } from "./testing/helpers"

const makeRealtimeAgentMock = () => {
  const sessions = new Map<string, FakeRealtimeSession>()
  const subscriptions = new Map<string, Array<(event: SessionEvent) => void>>()

  const service: RealtimeAgentService = {
    createSession: (sessionId) =>
      Effect.sync(() => {
        const session = new FakeRealtimeSession()
        sessions.set(sessionId, session)
        subscriptions.set(sessionId, [])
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
    subscribe: (session, onEvent) =>
      Effect.sync(() => {
        const target = session as unknown as FakeRealtimeSession
        const record = [...sessions.entries()].find(([, value]) => value === target)
        if (!record) {
          return () => void 0
        }

        const [sessionId] = record
        const current = subscriptions.get(sessionId) ?? []
        const handler = (event: SessionEvent) => {
          Effect.runFork(onEvent(event))
        }
        subscriptions.set(sessionId, [...current, handler])

        return () => {
          const next = (subscriptions.get(sessionId) ?? []).filter((item) => item !== handler)
          subscriptions.set(sessionId, next)
        }
      })
  }

  const emit = (sessionId: string, event: SessionEvent): void => {
    const handlers = subscriptions.get(sessionId) ?? []
    handlers.forEach((handler) => handler(event))
  }

  return { service, sessions, emit }
}

const createRuntime = () => {
  const realtimeMock = makeRealtimeAgentMock()
  const realtimeLayer = Layer.succeed(RealtimeAgent, realtimeMock.service)
  const sessionLayer = makeSessionManagerLayer({ resumeWindow: "50 millis" }).pipe(
    Layer.provide(realtimeLayer)
  )
  const testLayer = Layer.mergeAll(realtimeLayer, sessionLayer, WebSocketLive, TranscriptStoreLive)

  return {
    realtimeMock,
    runtime: makeServerRuntime.pipe(Effect.provide(testLayer))
  }
}

describe("server runtime integration", () => {
  it("acknowledges a new session start", async () => {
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
  })

  it("forwards audio chunks to the bound realtime session", async () => {
    const { runtime, realtimeMock } = createRuntime()
    const peer = new FakePeer()

    await Effect.runPromise(
      Effect.gen(function* () {
        const server = yield* runtime
        yield* server.onClientConnected({ clientId: "client-a", send: peer.send })
        yield* server.onClientMessage("client-a", { type: "session-start" })
        yield* server.onClientMessage("client-a", { type: "audio-chunk", data: "chunk-1" })
        yield* server.onClientMessage("client-a", { type: "audio-chunk", data: "chunk-2" })
      })
    )

    const ack = peer.messages[0]
    if (!ack || ack.type !== "session-ack") {
      throw new Error("missing session ack")
    }
    const session = realtimeMock.sessions.get(ack.sessionId)
    expect(session?.sentAudio).toEqual(["chunk-1", "chunk-2"])
  })

  it("isolates assistant-audio between concurrent sessions", async () => {
    const { runtime, realtimeMock } = createRuntime()
    const firstPeer = new FakePeer()
    const secondPeer = new FakePeer()

    await Effect.runPromise(
      Effect.gen(function* () {
        const server = yield* runtime
        yield* server.onClientConnected({ clientId: "client-a", send: firstPeer.send })
        yield* server.onClientConnected({ clientId: "client-b", send: secondPeer.send })
        yield* server.onClientMessage("client-a", { type: "session-start" })
        yield* server.onClientMessage("client-b", { type: "session-start" })
      })
    )

    const ackA = firstPeer.messages[0]
    const ackB = secondPeer.messages[0]
    if (!ackA || ackA.type !== "session-ack") {
      throw new Error("missing session ack for first peer")
    }
    if (!ackB || ackB.type !== "session-ack") {
      throw new Error("missing session ack for second peer")
    }

    realtimeMock.emit(ackA.sessionId, { type: "assistant-audio", data: "audio-a" })
    realtimeMock.emit(ackB.sessionId, { type: "assistant-audio", data: "audio-b" })
    await Effect.runPromise(Effect.sleep("10 millis"))

    expect(
      firstPeer.messages.some(
        (message) => message.type === "assistant-audio" && message.data === "audio-a"
      )
    ).toBe(true)
    expect(
      firstPeer.messages.some(
        (message) => message.type === "assistant-audio" && message.data === "audio-b"
      )
    ).toBe(false)
    expect(
      secondPeer.messages.some(
        (message) => message.type === "assistant-audio" && message.data === "audio-b"
      )
    ).toBe(true)
  })

  it("handles interrupt by emitting assistant-audio-end", async () => {
    const { runtime } = createRuntime()
    const peer = new FakePeer()

    await Effect.runPromise(
      Effect.gen(function* () {
        const server = yield* runtime
        yield* server.onClientConnected({ clientId: "client-a", send: peer.send })
        yield* server.onClientMessage("client-a", { type: "session-start" })
        yield* server.onClientMessage("client-a", { type: "interrupt" })
      })
    )

    expect(peer.messages.some((message) => message.type === "assistant-audio-end")).toBe(true)
  })

  it("resumes within window and expires after timeout", async () => {
    const { runtime } = createRuntime()
    const firstPeer = new FakePeer()
    const secondPeer = new FakePeer()
    const thirdPeer = new FakePeer()

    await Effect.runPromise(
      Effect.gen(function* () {
        const server = yield* runtime
        yield* server.onClientConnected({ clientId: "client-a", send: firstPeer.send })
        yield* server.onClientMessage("client-a", { type: "session-start" })
        const ack = firstPeer.messages[0]
        if (!ack || ack.type !== "session-ack") {
          throw new Error("missing session ack")
        }

        yield* server.onClientDisconnected("client-a")
        yield* server.onClientConnected({ clientId: "client-b", send: secondPeer.send })
        yield* server.onClientMessage("client-b", {
          type: "session-start",
          sessionId: ack.sessionId
        })

        yield* server.onClientDisconnected("client-b")
        yield* Effect.sleep("70 millis")

        yield* server.onClientConnected({ clientId: "client-c", send: thirdPeer.send })
        yield* server.onClientMessage("client-c", {
          type: "session-start",
          sessionId: ack.sessionId
        })
      })
    )

    expect(secondPeer.messages.some((message) => message.type === "session-resumed")).toBe(true)
    expect(thirdPeer.messages.some((message) => message.type === "session-expired")).toBe(true)
  })

  it("sends error and audio-end on unrecoverable provider failure", async () => {
    const { runtime, realtimeMock } = createRuntime()
    const peer = new FakePeer()

    await Effect.runPromise(
      Effect.gen(function* () {
        const server = yield* runtime
        yield* server.onClientConnected({ clientId: "client-a", send: peer.send })
        yield* server.onClientMessage("client-a", { type: "session-start" })
        const ack = peer.messages[0]
        if (!ack || ack.type !== "session-ack") {
          throw new Error("missing session ack")
        }

        realtimeMock.emit(ack.sessionId, {
          type: "provider-unrecoverable",
          message: "provider down"
        })
      })
    )
    await Effect.runPromise(Effect.sleep("10 millis"))

    expect(
      peer.messages.some(
        (message) =>
          message.type === "error" &&
          message.code === "PROVIDER_CONNECTION_ERROR" &&
          message.message === "provider down"
      )
    ).toBe(true)
    expect(peer.messages.some((message) => message.type === "assistant-audio-end")).toBe(true)
  })
})
