import { Effect, Ref } from "effect"
import { LiveLayer } from "../layers/live"
import { toProtocolErrorPayload } from "../protocol/errors"
import { type ClientMessage, type ServerMessage, validateClientMessage } from "../protocol/messages"
import { RealtimeAgent, type SessionEvent } from "../services/realtime-agent"
import { SessionManager } from "../services/session-manager"
import { TranscriptStore } from "../services/transcript-store"
import { WebSocketTransport } from "../services/web-socket"

export interface RuntimeClient {
  readonly clientId: string
  readonly send: (message: ServerMessage) => void
}

export interface ServerRuntime {
  readonly onClientConnected: (client: RuntimeClient) => Effect.Effect<void>
  readonly onClientMessage: (clientId: string, raw: unknown) => Effect.Effect<void>
  readonly onClientDisconnected: (clientId: string) => Effect.Effect<void>
}

const toRawPayload = (raw: unknown): unknown => {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw)
    } catch {
      return raw
    }
  }

  return raw
}

export const makeServerRuntime = Effect.gen(function* () {
  const sessionManager = yield* SessionManager
  const realtimeAgent = yield* RealtimeAgent
  const transport = yield* WebSocketTransport
  const transcriptStore = yield* TranscriptStore
  const subscriptionsRef = yield* Ref.make(new Map<string, () => void>())

  const detachSubscription = (sessionId: string) =>
    Effect.gen(function* () {
      const subscription = yield* Ref.modify(subscriptionsRef, (subscriptions) => {
        const existing = subscriptions.get(sessionId)
        if (!existing) {
          return [null, subscriptions] as const
        }
        const next = new Map(subscriptions)
        next.delete(sessionId)
        return [existing, next] as const
      })

      subscription?.()
    })

  const handleProviderFailure = (sessionId: string, message: string) =>
    Effect.gen(function* () {
      yield* transport.send(sessionId, {
        type: "error",
        code: "PROVIDER_CONNECTION_ERROR",
        message
      })
      yield* transport.send(sessionId, { type: "assistant-audio-end" })
      yield* detachSubscription(sessionId)
      yield* transport.unbindSession(sessionId)
      yield* sessionManager.destroy(sessionId)
      yield* Effect.logError({ event: "provider.unrecoverable", sessionId }).pipe(
        Effect.annotateLogs("service", "ServerRuntime"),
        Effect.annotateLogs("sessionId", sessionId)
      )
    })

  const onRealtimeEvent = (sessionId: string, event: SessionEvent) =>
    Effect.gen(function* () {
      switch (event.type) {
        case "assistant-audio": {
          yield* transport.send(sessionId, {
            type: "assistant-audio",
            data: event.data
          })
          return
        }
        case "assistant-audio-end": {
          yield* transport.send(sessionId, {
            type: "assistant-audio-end"
          })
          return
        }
        case "assistant-transcript-final": {
          yield* transport.send(sessionId, {
            type: "assistant-transcript",
            text: event.text
          })
          yield* transcriptStore.append({
            sessionId,
            speaker: "assistant",
            text: event.text,
            createdAt: Date.now()
          })
          yield* Effect.logDebug({ event: "transcript.assistant.final", sessionId }).pipe(
            Effect.annotateLogs("service", "ServerRuntime"),
            Effect.annotateLogs("sessionId", sessionId)
          )
          return
        }
        case "user-transcript-final": {
          yield* transport.send(sessionId, {
            type: "user-transcript",
            text: event.text,
            isFinal: true
          })
          yield* transcriptStore.append({
            sessionId,
            speaker: "user",
            text: event.text,
            createdAt: Date.now()
          })
          yield* Effect.logDebug({ event: "transcript.user.final", sessionId }).pipe(
            Effect.annotateLogs("service", "ServerRuntime"),
            Effect.annotateLogs("sessionId", sessionId)
          )
          return
        }
        case "provider-unrecoverable": {
          yield* handleProviderFailure(sessionId, event.message)
          return
        }
      }
    })

  const ensureSubscription = (sessionId: string) =>
    Effect.gen(function* () {
      const subscriptions = yield* Ref.get(subscriptionsRef)
      if (subscriptions.has(sessionId)) {
        return
      }

      const realtimeSession = yield* sessionManager.getRealtimeSession(sessionId)
      const unsubscribe = yield* realtimeAgent.subscribe(realtimeSession, (event) =>
        onRealtimeEvent(sessionId, event)
      )
      yield* Ref.update(subscriptionsRef, (current) => {
        const next = new Map(current)
        next.set(sessionId, unsubscribe)
        return next
      })
    })

  const handleSessionStart = (
    clientId: string,
    message: Extract<ClientMessage, { type: "session-start" }>
  ) =>
    Effect.gen(function* () {
      if (message.sessionId) {
        const resumed = yield* Effect.either(sessionManager.resume(message.sessionId))
        if (resumed._tag === "Left") {
          yield* transport.sendToClient(clientId, {
            type: "session-expired",
            reason: "timeout"
          })
          return
        }

        yield* sessionManager.bindClient(message.sessionId, clientId)
        yield* transport.bindSession(clientId, message.sessionId)
        yield* ensureSubscription(message.sessionId)
        yield* transport.sendToClient(clientId, {
          type: "session-resumed",
          sessionId: message.sessionId
        })
        return
      }

      const session = yield* sessionManager.create(clientId)
      yield* transport.bindSession(clientId, session.sessionId)
      yield* ensureSubscription(session.sessionId)
      yield* transport.sendToClient(clientId, {
        type: "session-ack",
        sessionId: session.sessionId
      })
    })

  const sendErrorToClient = (clientId: string, error: unknown) => {
    const payload = toProtocolErrorPayload(error)
    return transport.sendToClient(clientId, {
      type: "error",
      code: payload.code,
      message: payload.message
    })
  }

  const withClientSession = (
    clientId: string,
    f: (sessionId: string) => Effect.Effect<void, unknown>
  ): Effect.Effect<void> =>
    Effect.gen(function* () {
      const sessionId = yield* transport.getSessionForClient(clientId)
      if (!sessionId) {
        yield* transport.sendToClient(clientId, {
          type: "error",
          code: "SESSION_NOT_FOUND",
          message: "No active session for client"
        })
        return
      }

      const result = yield* Effect.either(f(sessionId))
      if (result._tag === "Left") {
        yield* sendErrorToClient(clientId, result.left)
      }
    })

  const handleMessage = (clientId: string, message: ClientMessage) =>
    Effect.gen(function* () {
      switch (message.type) {
        case "session-start":
          yield* handleSessionStart(clientId, message)
          return
        case "audio-chunk":
          yield* withClientSession(clientId, (sessionId) =>
            Effect.gen(function* () {
              const session = yield* sessionManager.getRealtimeSession(sessionId)
              yield* realtimeAgent.sendAudioChunk(session, message.data)
            })
          )
          return
        case "interrupt":
          yield* withClientSession(clientId, (sessionId) =>
            Effect.gen(function* () {
              const session = yield* sessionManager.getRealtimeSession(sessionId)
              yield* realtimeAgent.interrupt(session)
              yield* transport.send(sessionId, { type: "assistant-audio-end" })
            })
          )
          return
        case "session-end":
          yield* withClientSession(clientId, (sessionId) =>
            Effect.gen(function* () {
              yield* detachSubscription(sessionId)
              yield* transport.unbindSession(sessionId)
              yield* sessionManager.destroy(sessionId)
            })
          )
      }
    })

  const onClientConnected: ServerRuntime["onClientConnected"] = (client) =>
    transport.registerClient({
      clientId: client.clientId,
      send: client.send
    })

  const onClientMessage: ServerRuntime["onClientMessage"] = (clientId, raw) =>
    Effect.gen(function* () {
      const payload = toRawPayload(raw)
      const decoded = yield* Effect.either(validateClientMessage(payload))
      if (decoded._tag === "Left") {
        yield* sendErrorToClient(clientId, decoded.left)
        return
      }

      yield* Effect.catchAll(handleMessage(clientId, decoded.right), (error) =>
        sendErrorToClient(clientId, error)
      )
    })

  const onClientDisconnected: ServerRuntime["onClientDisconnected"] = (clientId) =>
    Effect.gen(function* () {
      const sessionId = yield* transport.removeClient(clientId)
      if (!sessionId) {
        return
      }

      yield* sessionManager.onClientDisconnect(sessionId)
    })

  return {
    onClientConnected,
    onClientMessage,
    onClientDisconnected
  }
})

export const makeServerRuntimeLive = makeServerRuntime.pipe(Effect.provide(LiveLayer))
