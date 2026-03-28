import { Deferred, Effect, Fiber, Ref, Stream } from "effect"
import { LiveLayer } from "../layers/live"
import { logDebugEvent, logErrorEvent, logInfoEvent, ServiceId } from "../observability/logging"
import { isBenignProviderError } from "../protocol/benign-errors"
import { describeErrorMessage, toProtocolErrorPayload } from "../protocol/errors"
import {
  type ClientMessage,
  type ServerMessage,
  type SessionEvent,
  validateClientMessage
} from "../protocol/messages"
import { InterruptCoordinator } from "../services/interrupt-coordinator"
import { RealtimeAgent } from "../services/realtime-agent"
import { SessionAudioStore } from "../services/session-audio-store"
import { SessionEventBus } from "../services/session-event-bus"
import { SessionManager } from "../services/session-manager"
import { TranscriptStore } from "../services/transcript-store"
import { TtsProvider } from "../services/tts-provider"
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

interface SessionRuntimeState {
  readonly eventFiber: Fiber.RuntimeFiber<void, unknown>
  readonly ttsFiber: Fiber.RuntimeFiber<void, unknown>
  readonly consumerFiber: Fiber.RuntimeFiber<void, unknown>
}

export const makeServerRuntime = Effect.gen(function* () {
  const sessionManager = yield* SessionManager
  const realtimeAgent = yield* RealtimeAgent
  const sessionAudioStore = yield* SessionAudioStore
  const transport = yield* WebSocketTransport
  const transcriptStore = yield* TranscriptStore
  const eventBus = yield* SessionEventBus
  const ttsProvider = yield* TtsProvider
  const interruptCoordinator = yield* InterruptCoordinator
  const runtimesRef = yield* Ref.make(new Map<string, SessionRuntimeState>())
  const assistantTextBufferRef = yield* Ref.make(new Map<string, string>())

  const sendProtocolError = (clientId: string, error: unknown): Effect.Effect<void> =>
    Effect.gen(function* () {
      const payload = toProtocolErrorPayload(error)

      yield* logErrorEvent(ServiceId.ServerRuntime, "client.error.sent", {
        clientId,
        code: payload.code,
        message: payload.message,
        errorTag: describeErrorTag(error),
        errorMessage: describeErrorMessage(error) ?? "Unknown error"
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

  function cleanupSessionRuntime(sessionId: string): Effect.Effect<void> {
    return Effect.gen(function* () {
      const state = yield* Ref.modify(runtimesRef, (runtimes) => {
        const existing = runtimes.get(sessionId)
        if (!existing) {
          return [null, runtimes] as const
        }

        const next = new Map(runtimes)
        next.delete(sessionId)
        return [existing, next] as const
      })

      if (!state) {
        return
      }

      yield* Fiber.interrupt(state.eventFiber)
      yield* Fiber.interrupt(state.ttsFiber)
      yield* Fiber.interrupt(state.consumerFiber)
      yield* ttsProvider.disconnect(sessionId)
      yield* eventBus.removeSession(sessionId)
      yield* Ref.update(assistantTextBufferRef, (buffers) => {
        const next = new Map(buffers)
        next.delete(sessionId)
        return next
      })
    })
  }

  function appendAssistantDelta(sessionId: string, delta: string): Effect.Effect<void> {
    return Ref.update(assistantTextBufferRef, (buffers) => {
      const next = new Map(buffers)
      const existing = next.get(sessionId) ?? ""
      next.set(sessionId, `${existing}${delta}`)
      return next
    })
  }

  function consumeAssistantText(sessionId: string): Effect.Effect<string> {
    return Ref.modify(assistantTextBufferRef, (buffers) => {
      const next = new Map(buffers)
      const text = (next.get(sessionId) ?? "").trim()
      next.delete(sessionId)
      return [text, next] as const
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

      yield* effectForSession(sessionId).pipe(
        Effect.matchEffect({
          onFailure: (error) => sendProtocolError(clientId, error),
          onSuccess: () => Effect.void
        })
      )
    })

  const handleProviderFailure = (sessionId: string, message: string): Effect.Effect<void> =>
    Effect.gen(function* () {
      yield* transport.send(sessionId, {
        type: "error",
        code: "PROVIDER_CONNECTION_ERROR",
        message
      })
      yield* transport.send(sessionId, { type: "assistant-audio-end", reason: "interrupted" })
      yield* cleanupSessionRuntime(sessionId)
      yield* transport.unbindSession(sessionId)
      yield* sessionManager.destroy(sessionId, "provider-failure")
      yield* logErrorEvent(ServiceId.ServerRuntime, "provider.unrecoverable", {
        sessionId,
        message
      })
    })

  const handleSessionEvent = (
    sessionId: string,
    event: SessionEvent
  ): Effect.Effect<void, unknown> =>
    Effect.gen(function* () {
      switch (event.type) {
        case "text-delta":
          yield* appendAssistantDelta(sessionId, event.delta)
          yield* ttsProvider.sendTextDelta(sessionId, event.delta)
          return

        case "text-done": {
          const finalized = yield* consumeAssistantText(sessionId)
          if (finalized.length > 0) {
            yield* transport.send(sessionId, { type: "assistant-transcript", text: finalized })
            yield* appendTranscript(sessionId, "assistant", finalized)
          }
          yield* ttsProvider.flush(sessionId)
          return
        }

        case "vad-speech-started":
          yield* interruptCoordinator.interrupt(sessionId)
          return

        case "assistant-audio":
          yield* sessionAudioStore.appendOutboundAudio(sessionId, event.data).pipe(
            Effect.catchAll((error) =>
              logErrorEvent(ServiceId.ServerRuntime, "recording.append.failed", {
                sessionId,
                direction: "outbound",
                errorMessage: describeErrorMessage(error) ?? "Unknown error"
              })
            )
          )
          yield* transport.send(sessionId, { type: "assistant-audio", data: event.data })
          return

        case "assistant-audio-end":
          yield* transport.send(sessionId, { type: "assistant-audio-end", reason: event.reason })
          return

        case "assistant-transcript-final":
          yield* Ref.update(assistantTextBufferRef, (buffers) => {
            const next = new Map(buffers)
            next.delete(sessionId)
            return next
          })
          yield* transport.send(sessionId, { type: "assistant-transcript", text: event.text })
          yield* appendTranscript(sessionId, "assistant", event.text)
          return

        case "user-transcript-final":
          yield* transport.send(sessionId, {
            type: "user-transcript",
            text: event.text,
            isFinal: true
          })
          yield* appendTranscript(sessionId, "user", event.text)
          return

        case "provider-unrecoverable":
          yield* handleProviderFailure(sessionId, event.message)
          return

        case "provider-error":
          if (isBenignProviderError(undefined, event.message)) {
            yield* logDebugEvent(ServiceId.ServerRuntime, "provider.error.ignored", {
              sessionId,
              message: event.message
            })
            return
          }

          yield* logErrorEvent(ServiceId.ServerRuntime, "provider.error", {
            sessionId,
            message: event.message
          })
          yield* transport.send(sessionId, {
            type: "error",
            code: "PROVIDER_CONNECTION_ERROR",
            message: event.message
          })
          return

        case "interrupt-requested":
          return
      }
    })

  function ensureSessionRuntime(sessionId: string): Effect.Effect<void, unknown> {
    return Effect.gen(function* () {
      const exists = yield* Ref.get(runtimesRef).pipe(
        Effect.map((runtimes) => runtimes.has(sessionId))
      )
      if (exists) {
        return
      }

      const realtimeSession = yield* sessionManager.getRealtimeSession(sessionId)
      yield* ttsProvider.connect(sessionId)
      const consumerReady = yield* Deferred.make<void>()

      const consumerFiber = yield* eventBus.stream(sessionId).pipe(
        Effect.flatMap((sessionStream) =>
          Deferred.succeed(consumerReady, void 0).pipe(
            Effect.zipRight(
              sessionStream.pipe(Stream.runForEach((event) => handleSessionEvent(sessionId, event)))
            )
          )
        ),
        // These fibers intentionally outlive the caller and are explicitly interrupted in cleanupSessionRuntime.
        Effect.forkDaemon
      )

      yield* Deferred.await(consumerReady)

      const ttsFiber = yield* ttsProvider.stream(sessionId).pipe(
        Effect.flatMap((ttsStream) =>
          ttsStream.pipe(Stream.runForEach((event) => eventBus.publish(sessionId, event)))
        ),
        Effect.forkDaemon
      )

      const eventFiber = yield* realtimeAgent.eventStream(realtimeSession).pipe(
        Stream.runForEach((event) => eventBus.publish(sessionId, event)),
        Effect.forkDaemon
      )

      yield* Ref.update(runtimesRef, (runtimes) => {
        const next = new Map(runtimes)
        next.set(sessionId, {
          eventFiber,
          ttsFiber,
          consumerFiber
        })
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
        const resumed = yield* sessionManager.resume(resumeSessionId).pipe(
          Effect.matchEffect({
            onFailure: () =>
              transport
                .sendToClient(clientId, { type: "session-expired", reason: "timeout" })
                .pipe(Effect.as<boolean | null>(null)),
            onSuccess: () => Effect.succeed<boolean | null>(true)
          })
        )
        if (resumed === null) {
          return
        }

        yield* sessionManager.bindClient(resumeSessionId, clientId)
        yield* transport.bindSession(clientId, resumeSessionId)
        yield* transport.sendToClient(clientId, {
          type: "session-resumed",
          sessionId: resumeSessionId
        })
        yield* logInfoEvent(ServiceId.ServerRuntime, "session.resumed.sent", {
          clientId,
          sessionId: resumeSessionId
        })
        yield* ensureSessionRuntime(resumeSessionId).pipe(
          Effect.matchEffect({
            onFailure: (error) => sendProtocolError(clientId, error),
            onSuccess: () =>
              transport.sendToClient(clientId, {
                type: "session-ready",
                sessionId: resumeSessionId
              })
          })
        )
        return
      }

      const session = yield* sessionManager.create(clientId)
      yield* transport.bindSession(clientId, session.sessionId)
      yield* transport.sendToClient(clientId, {
        type: "session-ack",
        sessionId: session.sessionId
      })
      yield* logInfoEvent(ServiceId.ServerRuntime, "session.ack.sent", {
        clientId,
        sessionId: session.sessionId
      })
      yield* ensureSessionRuntime(session.sessionId).pipe(
        Effect.matchEffect({
          onFailure: (error) => sendProtocolError(clientId, error),
          onSuccess: () =>
            transport.sendToClient(clientId, {
              type: "session-ready",
              sessionId: session.sessionId
            })
        })
      )
    })

  function processClientMessage(
    clientId: string,
    message: ClientMessage
  ): Effect.Effect<void, unknown> {
    return Effect.gen(function* () {
      yield* logClientMessage(clientId, message)

      switch (message.type) {
        case "session-start":
          yield* handleSessionStart(clientId, message)
          return

        case "audio-chunk":
          yield* withBoundSession(clientId, (sessionId) =>
            Effect.gen(function* () {
              yield* sessionAudioStore.appendInboundAudio(sessionId, message.data).pipe(
                Effect.catchAll((error) =>
                  logErrorEvent(ServiceId.ServerRuntime, "recording.append.failed", {
                    sessionId,
                    direction: "inbound",
                    errorMessage: describeErrorMessage(error) ?? "Unknown error"
                  })
                )
              )
              const session = yield* sessionManager.getRealtimeSession(sessionId)
              yield* realtimeAgent.sendAudioChunk(session, message.data)
            })
          )
          return

        case "interrupt":
          yield* withBoundSession(clientId, (sessionId) =>
            interruptCoordinator.interrupt(sessionId)
          )
          return

        case "session-end":
          yield* withBoundSession(clientId, (sessionId) =>
            Effect.gen(function* () {
              yield* cleanupSessionRuntime(sessionId)
              yield* transport.unbindSession(sessionId)
              yield* sessionManager.destroy(sessionId, "session-end")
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
      const validated = yield* validateClientMessage(payload).pipe(
        Effect.matchEffect({
          onFailure: (error) =>
            sendProtocolError(clientId, error).pipe(Effect.as<ClientMessage | null>(null)),
          onSuccess: (message) => Effect.succeed<ClientMessage | null>(message)
        })
      )
      if (validated === null) {
        return
      }

      yield* processClientMessage(clientId, validated).pipe(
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
