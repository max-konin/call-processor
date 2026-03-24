import type { RealtimeSession } from "@openai/agents-realtime"
import { Context, Duration, Effect, Fiber, Layer, Ref } from "effect"
import { logInfoEvent, ServiceId } from "../observability/logging"
import { SessionCreateError, SessionExpiredError, SessionNotFoundError } from "../protocol/errors"
import { RealtimeAgent } from "./realtime-agent"

export type SessionStatus = "active" | "disconnected"

export interface SessionInfo {
  readonly sessionId: string
  readonly clientId: string | null
  readonly createdAt: number
  readonly status: SessionStatus
}

export interface SessionEntry extends SessionInfo {
  readonly realtimeSession: RealtimeSession<unknown>
  readonly disconnectedAt: number | null
  readonly cleanupFiber: Fiber.Fiber<void, never> | null
}

export interface SessionManagerService {
  readonly create: (clientId: string) => Effect.Effect<SessionInfo, SessionCreateError>
  readonly get: (sessionId: string) => Effect.Effect<SessionInfo, SessionNotFoundError>
  readonly getRealtimeSession: (
    sessionId: string
  ) => Effect.Effect<RealtimeSession<unknown>, SessionNotFoundError>
  readonly bindClient: (
    sessionId: string,
    clientId: string
  ) => Effect.Effect<void, SessionNotFoundError>
  readonly resume: (sessionId: string) => Effect.Effect<SessionInfo, SessionExpiredError>
  readonly destroy: (sessionId: string) => Effect.Effect<void>
  readonly onClientDisconnect: (sessionId: string) => Effect.Effect<void>
}

export class SessionManager extends Context.Tag("SessionManager")<
  SessionManager,
  SessionManagerService
>() {}

export interface SessionManagerOptions {
  readonly resumeWindow: Duration.DurationInput
}

export const makeSessionManagerLayer = (
  options: Partial<SessionManagerOptions> = {}
): Layer.Layer<SessionManager, never, RealtimeAgent> =>
  Layer.effect(
    SessionManager,
    Effect.gen(function* () {
      const realtimeAgent = yield* RealtimeAgent
      const sessionsRef = yield* Ref.make(new Map<string, SessionEntry>())
      const resumeWindow = options.resumeWindow ?? "30 seconds"

      const create: SessionManagerService["create"] = (clientId) =>
        Effect.gen(function* () {
          const sessionId = crypto.randomUUID()
          const realtimeSession = yield* realtimeAgent
            .createSession(sessionId)
            .pipe(Effect.mapError((cause) => new SessionCreateError({ cause })))
          const createdAt = Date.now()
          const entry: SessionEntry = {
            sessionId,
            clientId,
            createdAt,
            status: "active",
            realtimeSession,
            disconnectedAt: null,
            cleanupFiber: null
          }

          yield* Ref.update(sessionsRef, (sessions) => {
            const next = new Map(sessions)
            next.set(sessionId, entry)
            return next
          })

          yield* logSessionEvent("session.created", sessionId, { clientId })

          return toInfo(entry)
        })

      const get: SessionManagerService["get"] = (sessionId) =>
        Effect.gen(function* () {
          const sessions = yield* Ref.get(sessionsRef)
          const entry = sessions.get(sessionId)
          if (!entry) {
            return yield* Effect.fail(new SessionNotFoundError({ sessionId }))
          }

          return toInfo(entry)
        })

      const getRealtimeSession: SessionManagerService["getRealtimeSession"] = (sessionId) =>
        Effect.gen(function* () {
          const sessions = yield* Ref.get(sessionsRef)
          const entry = sessions.get(sessionId)
          if (!entry) {
            return yield* Effect.fail(new SessionNotFoundError({ sessionId }))
          }

          return entry.realtimeSession
        })

      const bindClient: SessionManagerService["bindClient"] = (sessionId, clientId) =>
        Effect.gen(function* () {
          const updated = yield* Ref.modify(sessionsRef, (sessions) => {
            const current = sessions.get(sessionId)
            if (!current) {
              return [null, sessions] as const
            }

            const next = new Map(sessions)
            next.set(sessionId, {
              ...current,
              clientId
            })
            return [true, next] as const
          })

          if (!updated) {
            return yield* Effect.fail(new SessionNotFoundError({ sessionId }))
          }

          yield* logSessionEvent("session.client.bound", sessionId, { clientId })
        })

      const destroy: SessionManagerService["destroy"] = (sessionId) =>
        Effect.gen(function* () {
          const entry = yield* Ref.modify(sessionsRef, (sessions) => {
            const current = sessions.get(sessionId)
            if (!current) {
              return [null, sessions] as const
            }

            const next = new Map(sessions)
            next.delete(sessionId)
            return [current, next] as const
          })

          if (!entry) {
            return
          }

          if (entry.cleanupFiber) {
            yield* Fiber.interrupt(entry.cleanupFiber)
          }

          yield* realtimeAgent.destroySession(entry.realtimeSession)
          yield* logSessionEvent("session.destroyed", sessionId)
        })

      function cleanupExpired(sessionId: string): Effect.Effect<void> {
        return Effect.gen(function* () {
          const entry = yield* Ref.modify(sessionsRef, (sessions) => {
            const current = sessions.get(sessionId)
            if (!current || current.status !== "disconnected") {
              return [null, sessions] as const
            }

            const next = new Map(sessions)
            next.delete(sessionId)
            return [current, next] as const
          })

          if (!entry) {
            return
          }

          yield* realtimeAgent.destroySession(entry.realtimeSession)
          yield* logSessionEvent("session.expired", sessionId)
        })
      }

      const onClientDisconnect: SessionManagerService["onClientDisconnect"] = (sessionId) =>
        Effect.gen(function* () {
          const disconnected = yield* Ref.modify(sessionsRef, (sessions) => {
            const current = sessions.get(sessionId)
            if (!current || current.status === "disconnected") {
              return [null, sessions] as const
            }

            const nextEntry: SessionEntry = {
              ...current,
              status: "disconnected",
              disconnectedAt: Date.now(),
              cleanupFiber: null
            }
            const next = new Map(sessions)
            next.set(sessionId, nextEntry)
            return [nextEntry, next] as const
          })

          if (!disconnected) {
            return
          }

          const cleanupFiber = yield* Effect.fork(
            Effect.sleep(resumeWindow).pipe(Effect.zipRight(cleanupExpired(sessionId)))
          )

          yield* Ref.update(sessionsRef, (sessions) => {
            const current = sessions.get(sessionId)
            if (!current || current.status !== "disconnected") {
              return sessions
            }

            const next = new Map(sessions)
            next.set(sessionId, { ...current, cleanupFiber })
            return next
          })

          yield* logSessionEvent("session.disconnected", sessionId)
        })

      const resume: SessionManagerService["resume"] = (sessionId) =>
        Effect.gen(function* () {
          const result = yield* Ref.modify(sessionsRef, (sessions) => {
            const current = sessions.get(sessionId)
            if (!current || current.status !== "disconnected") {
              return [null, sessions] as const
            }

            const nextEntry: SessionEntry = {
              ...current,
              status: "active",
              disconnectedAt: null,
              cleanupFiber: null
            }
            const next = new Map(sessions)
            next.set(sessionId, nextEntry)
            return [{ nextEntry, cleanupFiber: current.cleanupFiber }, next] as const
          })

          if (!result) {
            return yield* Effect.fail(new SessionExpiredError({ sessionId }))
          }

          if (result.cleanupFiber) {
            yield* Fiber.interrupt(result.cleanupFiber)
          }

          yield* logSessionEvent("session.resumed", sessionId)
          return toInfo(result.nextEntry)
        })

      return {
        create,
        get,
        getRealtimeSession,
        bindClient,
        resume,
        destroy,
        onClientDisconnect
      }
    })
  )

export const SessionManagerLive = makeSessionManagerLayer()

function toInfo(entry: SessionEntry): SessionInfo {
  return {
    sessionId: entry.sessionId,
    clientId: entry.clientId,
    createdAt: entry.createdAt,
    status: entry.status
  }
}

function logSessionEvent(
  event: string,
  sessionId: string,
  extra: Readonly<Record<string, unknown>> = {}
): Effect.Effect<void> {
  return logInfoEvent(ServiceId.SessionManager, event, { sessionId, ...extra })
}
