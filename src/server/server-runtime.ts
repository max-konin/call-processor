import { Effect, Ref } from "effect"
import { LiveLayer } from "../layers/live"
import { logDebugEvent, logErrorEvent, ServiceId } from "../observability/logging"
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

export const makeServerRuntime = Effect.gen(function* () {
  const sessionManager = yield* SessionManager
  const realtimeAgent = yield* RealtimeAgent
  const transport = yield* WebSocketTransport
  const transcriptStore = yield* TranscriptStore
  const subscriptionsRef = yield* Ref.make<Map<string, () => void>>(new Map())

  const detachSubscription = (sessionId: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      const subscription = yield* Ref.modify(subscriptionsRef, (subscriptions) => {
        const current = subscriptions.get(sessionId)
        if (!current) {
          return [null, subscriptions] as const
        }

        const next = new Map(subscriptions)
        next.delete(sessionId)
        return [current, next] as const
      })

      subscription?.()
    })

  const sendProtocolError = (clientId: string, error: unknown): Effect.Effect<void> =>
    Effect.gen(function* () {
      const payload = toProtocolErrorPayload(error)

      yield* logErrorEvent(ServiceId.ServerRuntime, "client.error.sent", {
        clientId,
        code: payload.code,
        message: payload.message,
        errorTag: describeErrorTag(error),
        errorMessage: describeErrorMessage(error)
      })

      yield* transport.sendToClient(clientId, {
        type: "error",
        code: payload.code,
        message: payload.message
      })
    })

  function appendTranscript(sessionId: string, speaker: "assistant" | "user", text: string) {
    return transcriptStore.append({
      sessionId,
      speaker,
      text,
      createdAt: Date.now()
    })
  }

  const withBoundSession = (
    clientId: string,
    effectForSession: (sessionId: string) => Effect.Effect<void, unknown>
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

      const result = yield* Effect.either(effectForSession(sessionId))
      if (result._tag === "Left") {
        yield* sendProtocolError(clientId, result.left)
      }
    })

  const handleProviderFailure = (sessionId: string, message: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      yield* transport.send(sessionId, {
        type: "error",
        code: "PROVIDER_CONNECTION_ERROR",
        message
      })
      yield* transport.send(sessionId, { type: "assistant-audio-end", reason: "interrupted" })
      yield* detachSubscription(sessionId)
      yield* transport.unbindSession(sessionId)
      yield* sessionManager.destroy(sessionId)
      yield* logErrorEvent(ServiceId.ServerRuntime, "provider.unrecoverable", { sessionId })
    })

  const forwardRealtimeEvent = (sessionId: string, event: SessionEvent): Effect.Effect<void> =>
    Effect.gen(function* () {
      switch (event.type) {
        case "assistant-audio":
          yield* transport.send(sessionId, { type: "assistant-audio", data: event.data })
          return

        case "assistant-audio-end":
          yield* transport.send(sessionId, { type: "assistant-audio-end", reason: event.reason })
          return

        case "assistant-transcript-final":
          yield* transport.send(sessionId, { type: "assistant-transcript", text: event.text })
          yield* appendTranscript(sessionId, "assistant", event.text)
          yield* logDebugEvent(ServiceId.ServerRuntime, "transcript.assistant.final", { sessionId })
          return

        case "user-transcript-final":
          yield* transport.send(sessionId, {
            type: "user-transcript",
            text: event.text,
            isFinal: true
          })
          yield* appendTranscript(sessionId, "user", event.text)
          yield* logDebugEvent(ServiceId.ServerRuntime, "transcript.user.final", { sessionId })
          return

        case "provider-unrecoverable":
          yield* handleProviderFailure(sessionId, event.message)
      }
    })

  function ensureRealtimeSubscription(sessionId: string) {
    return Effect.gen(function* () {
      const subscriptions = yield* Ref.get(subscriptionsRef)
      if (subscriptions.has(sessionId)) {
        return
      }

      const realtimeSession = yield* sessionManager.getRealtimeSession(sessionId)
      const unsubscribe = yield* realtimeAgent.subscribe(realtimeSession, (event) =>
        forwardRealtimeEvent(sessionId, event)
      )

      yield* Ref.update(subscriptionsRef, (current) => {
        const next = new Map(current)
        next.set(sessionId, unsubscribe)
        return next
      })
    })
  }

  const handleSessionStart = (
    clientId: string,
    message: Extract<ClientMessage, { type: "session-start" }>
  ) =>
    Effect.gen(function* () {
      const resumeSessionId = message.sessionId
      if (typeof resumeSessionId === "string") {
        const resumed = yield* Effect.either(sessionManager.resume(resumeSessionId))
        if (resumed._tag === "Left") {
          yield* transport.sendToClient(clientId, { type: "session-expired", reason: "timeout" })
          return
        }

        yield* sessionManager.bindClient(resumeSessionId, clientId)
        yield* transport.bindSession(clientId, resumeSessionId)
        yield* ensureRealtimeSubscription(resumeSessionId)
        yield* transport.sendToClient(clientId, {
          type: "session-resumed",
          sessionId: resumeSessionId
        })
        return
      }

      const session = yield* sessionManager.create(clientId)
      yield* transport.bindSession(clientId, session.sessionId)
      yield* ensureRealtimeSubscription(session.sessionId)
      yield* transport.sendToClient(clientId, {
        type: "session-ack",
        sessionId: session.sessionId
      })
    })

  function processClientMessage(clientId: string, message: ClientMessage) {
    return Effect.gen(function* () {
      yield* logClientMessage(clientId, message)

      switch (message.type) {
        case "session-start":
          yield* handleSessionStart(clientId, message)
          return

        case "audio-chunk":
          yield* withBoundSession(clientId, (sessionId) =>
            Effect.gen(function* () {
              const session = yield* sessionManager.getRealtimeSession(sessionId)
              yield* realtimeAgent.sendAudioChunk(session, message.data)
            })
          )
          return

        case "interrupt":
          yield* withBoundSession(clientId, (sessionId) =>
            Effect.gen(function* () {
              const session = yield* sessionManager.getRealtimeSession(sessionId)
              yield* realtimeAgent.interrupt(session)
              yield* transport.send(sessionId, {
                type: "assistant-audio-end",
                reason: "interrupted"
              })
            })
          )
          return

        case "session-end":
          yield* withBoundSession(clientId, (sessionId) =>
            Effect.gen(function* () {
              yield* detachSubscription(sessionId)
              yield* transport.unbindSession(sessionId)
              yield* sessionManager.destroy(sessionId)
            })
          )
      }
    })
  }

  const onClientConnected: ServerRuntime["onClientConnected"] = (client) =>
    transport.registerClient({
      clientId: client.clientId,
      send: client.send
    })

  const onClientMessage: ServerRuntime["onClientMessage"] = (clientId, raw) =>
    Effect.gen(function* () {
      const payload = parseIncomingPayload(raw)
      const decoded = yield* Effect.either(validateClientMessage(payload))
      if (decoded._tag === "Left") {
        yield* sendProtocolError(clientId, decoded.left)
        return
      }

      yield* processClientMessage(clientId, decoded.right).pipe(
        Effect.catchAll((error) => sendProtocolError(clientId, error))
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

function parseIncomingPayload(raw: unknown): unknown {
  if (typeof raw !== "string") {
    return raw
  }

  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

function describeErrorMessage(error: unknown, depth = 0): string {
  if (depth > 4) {
    return "Unknown error"
  }

  if (typeof error === "string" && error.length > 0) {
    return error
  }

  if (typeof error === "object" && error !== null) {
    const message = (error as { message?: unknown }).message
    if (typeof message === "string" && message.length > 0) {
      return message
    }

    const cause = (error as { cause?: unknown }).cause
    if (cause !== undefined) {
      return describeErrorMessage(cause, depth + 1)
    }
  }

  return "Unknown error"
}

function describeErrorTag(error: unknown): string {
  if (typeof error !== "object" || error === null) {
    return "UnknownError"
  }

  const tag = (error as { _tag?: unknown })._tag
  return typeof tag === "string" && tag.length > 0 ? tag : "UnknownError"
}

function logClientMessage(clientId: string, message: ClientMessage): Effect.Effect<void> {
  if (message.type === "audio-chunk") {
    return logDebugEvent(ServiceId.ServerRuntime, "client.message.received", {
      clientId,
      type: message.type,
      chunkLength: message.data.length
    })
  }

  if (message.type === "session-start") {
    return logDebugEvent(ServiceId.ServerRuntime, "client.message.received", {
      clientId,
      type: message.type,
      hasSessionId: typeof message.sessionId === "string"
    })
  }

  return logDebugEvent(ServiceId.ServerRuntime, "client.message.received", {
    clientId,
    type: message.type
  })
}
