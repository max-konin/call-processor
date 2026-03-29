import { describe, expect, it } from "bun:test"
import { Effect, Either, Layer, Stream } from "effect"
import type { RealtimeSession } from "@openai/agents-realtime"
import { RealtimeAgent, type RealtimeAgentService } from "./realtime-agent"
import {
  SessionAudioStore,
  type RecordingFinalizeReason,
  type SessionAudioStoreService
} from "./session-audio-store"
import { SessionManager, makeSessionManagerLayer } from "./session-manager"

function withSessionManager(
  realtimeAgentService: RealtimeAgentService,
  sessionAudioStoreService: SessionAudioStoreService
) {
  return makeSessionManagerLayer({ resumeWindow: "50 millis" }).pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.succeed(RealtimeAgent, realtimeAgentService),
        Layer.succeed(SessionAudioStore, sessionAudioStoreService)
      )
    )
  )
}

function makeRealtimeAgentMock() {
  const sessions = new Map<string, { close: () => void }>()
  let closeCalls = 0
  const service = {
    createSession: (sessionId: string) =>
      Effect.sync(() => {
        const session = { close: () => void 0 }
        sessions.set(sessionId, session)
        return session as unknown as RealtimeSession<unknown>
      }),
    destroySession: (session: { close: () => void }) =>
      Effect.sync(() => {
        session.close()
        closeCalls += 1
      }),
    sendAudioChunk: () => Effect.void,
    interrupt: () => Effect.void,
    eventStream: () => Stream.empty
  }

  return {
    sessions,
    getCloseCalls: () => closeCalls,
    service
  }
}

function makeSessionAudioStoreMock() {
  const initialized = new Array<string>()
  const finalized = new Array<{ sessionId: string; reason: RecordingFinalizeReason }>()

  const service: SessionAudioStoreService = {
    initializeSession: (sessionId) =>
      Effect.sync(() => {
        initialized.push(sessionId)
      }),
    appendInboundAudio: () => Effect.void,
    appendOutboundAudio: () => Effect.void,
    finalizeSession: (sessionId, reason) =>
      Effect.sync(() => {
        finalized.push({ sessionId, reason })
      })
  }

  return {
    service,
    initialized,
    finalized
  }
}

describe("SessionManager", () => {
  it("create produces unique session with active status", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const a = yield* manager.create("client-a")
      const b = yield* manager.create("client-b")
      return { a, b }
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const { a, b } = await Effect.runPromise(program)

    expect(a.sessionId).not.toBe(b.sessionId)
    expect(a.status).toBe("active")
    expect(b.status).toBe("active")
    expect(a.clientId).toBe("client-a")
    expect(b.clientId).toBe("client-b")
  })

  it("create stores session in registry and get returns it", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const created = yield* manager.create("client-a")
      const fetched = yield* manager.get(created.sessionId)
      return { created, fetched }
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const { created, fetched } = await Effect.runPromise(program)

    expect(fetched.sessionId).toBe(created.sessionId)
    expect(fetched.status).toBe("active")
  })

  it("get fails with SessionNotFoundError for unknown session", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      return yield* manager.get("unknown")
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const result = await Effect.runPromise(Effect.either(program))

    Either.match(result, {
      onLeft: (error) => {
        expect(error._tag).toBe("SessionNotFoundError")
        expect(error.sessionId).toBe("unknown")
      },
      onRight: () => expect.unreachable("expected SessionNotFoundError")
    })
  })

  it("concurrent create calls produce independent sessions", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      return yield* Effect.all(
        [
          manager.create("client-a"),
          manager.create("client-b"),
          manager.create("client-c"),
          manager.create("client-d")
        ],
        { concurrency: "unbounded" }
      )
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const sessions = await Effect.runPromise(program)
    const ids = new Set(sessions.map((session) => session.sessionId))

    expect(ids.size).toBe(4)
    sessions.forEach((session) => {
      expect(session.status).toBe("active")
    })
  })

  it("onClientDisconnect transitions session to disconnected", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const created = yield* manager.create("client-a")
      yield* manager.onClientDisconnect(created.sessionId)
      return yield* manager.get(created.sessionId)
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const session = await Effect.runPromise(program)

    expect(session.status).toBe("disconnected")
  })

  it("resume within window cancels cleanup and returns active session", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const created = yield* manager.create("client-a")
      yield* manager.onClientDisconnect(created.sessionId)
      yield* Effect.sleep("10 millis")
      return yield* manager.resume(created.sessionId)
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const session = await Effect.runPromise(program)

    expect(session.status).toBe("active")
  })

  it("resume after timeout returns SessionExpiredError", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const created = yield* manager.create("client-a")
      yield* manager.onClientDisconnect(created.sessionId)
      yield* Effect.sleep("80 millis")
      return yield* Effect.either(manager.resume(created.sessionId))
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const result = await Effect.runPromise(program)

    Either.match(result, {
      onLeft: (error) => {
        expect(error._tag).toBe("SessionExpiredError")
      },
      onRight: () => expect.unreachable("expected SessionExpiredError")
    })
  })

  it("cleanup removes session and closes RealtimeSession after timeout", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const created = yield* manager.create("client-a")
      yield* manager.onClientDisconnect(created.sessionId)
      yield* Effect.sleep("80 millis")
      const getResult = yield* Effect.either(manager.get(created.sessionId))
      return { getResult }
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const { getResult } = await Effect.runPromise(program)

    Either.match(getResult, {
      onLeft: (error) => {
        expect(error._tag).toBe("SessionNotFoundError")
      },
      onRight: () => expect.unreachable("expected SessionNotFoundError")
    })
    expect(mock.getCloseCalls()).toBe(1)
    expect(audioMock.finalized).toHaveLength(1)
    expect(audioMock.finalized[0]?.reason).toBe("disconnect-timeout")
  })

  it("resume on unknown session returns SessionExpiredError", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      return yield* Effect.either(manager.resume("unknown"))
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const result = await Effect.runPromise(program)

    Either.match(result, {
      onLeft: (error) => {
        expect(error._tag).toBe("SessionExpiredError")
        expect(error.sessionId).toBe("unknown")
      },
      onRight: () => expect.unreachable("expected SessionExpiredError")
    })
  })

  it("two concurrent resume calls allow only one success", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const created = yield* manager.create("client-a")
      yield* manager.onClientDisconnect(created.sessionId)

      return yield* Effect.all(
        [
          Effect.either(manager.resume(created.sessionId)),
          Effect.either(manager.resume(created.sessionId))
        ],
        { concurrency: "unbounded" }
      )
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const [first, second] = await Effect.runPromise(program)
    const successCount = [first, second].filter(Either.isRight).length
    const failureCount = [first, second].filter(Either.isLeft).length

    expect(successCount).toBe(1)
    expect(failureCount).toBe(1)
  })

  it("destroy closes RealtimeSession and removes it from registry", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const created = yield* manager.create("client-a")
      yield* manager.destroy(created.sessionId)
      return yield* Effect.either(manager.get(created.sessionId))
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const getResult = await Effect.runPromise(program)

    expect(mock.getCloseCalls()).toBe(1)
    Either.match(getResult, {
      onLeft: (error) => {
        expect(error._tag).toBe("SessionNotFoundError")
      },
      onRight: () => expect.unreachable("expected SessionNotFoundError")
    })
    expect(audioMock.finalized[0]?.reason).toBe("session-end")
  })

  it("destroy is idempotent for already-destroyed session", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const created = yield* manager.create("client-a")
      yield* manager.destroy(created.sessionId)
      yield* manager.destroy(created.sessionId)
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    await Effect.runPromise(program)

    expect(mock.getCloseCalls()).toBe(1)
    expect(audioMock.finalized).toHaveLength(1)
  })

  it("destroy on disconnected session cancels cleanup fiber", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const created = yield* manager.create("client-a")
      yield* manager.onClientDisconnect(created.sessionId)
      yield* manager.destroy(created.sessionId)
      yield* Effect.sleep("80 millis")
      return yield* Effect.either(manager.get(created.sessionId))
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const getResult = await Effect.runPromise(program)

    expect(mock.getCloseCalls()).toBe(1)
    Either.match(getResult, {
      onLeft: (error) => {
        expect(error._tag).toBe("SessionNotFoundError")
      },
      onRight: () => expect.unreachable("expected SessionNotFoundError")
    })
  })

  it("bindClient reassigns a session to a new client id", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const created = yield* manager.create("client-a")
      yield* manager.bindClient(created.sessionId, "client-b")
      return yield* manager.get(created.sessionId)
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const session = await Effect.runPromise(program)
    expect(session.clientId).toBe("client-b")
  })

  it("getRealtimeSession returns active session handle", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const created = yield* manager.create("client-a")
      return yield* manager.getRealtimeSession(created.sessionId)
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const realtimeSession = await Effect.runPromise(program)
    expect(realtimeSession).toBeDefined()
  })

  it("initializes recording context when session is created", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      return yield* manager.create("client-a")
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    const session = await Effect.runPromise(program)
    expect(audioMock.initialized).toEqual([session.sessionId])
  })

  it("uses provider-failure finalization reason when destroy is called with explicit reason", async () => {
    const mock = makeRealtimeAgentMock()
    const audioMock = makeSessionAudioStoreMock()

    const program = Effect.gen(function* () {
      const manager = yield* SessionManager
      const session = yield* manager.create("client-a")
      yield* manager.destroy(session.sessionId, "provider-failure")
    }).pipe(Effect.provide(withSessionManager(mock.service, audioMock.service)))

    await Effect.runPromise(program)
    expect(audioMock.finalized[0]?.reason).toBe("provider-failure")
  })
})
