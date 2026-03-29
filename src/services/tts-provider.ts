import {
  Chunk,
  Context,
  Data,
  Effect,
  Layer,
  Option,
  Ref,
  Scope,
  Stream,
  SynchronizedRef
} from "effect"
import { AppConfigService } from "../config/app-config"
import { logErrorEvent, ServiceId } from "../observability/logging"
import { isRecord } from "../protocol/helpers"
import type { SessionEvent } from "../protocol/messages"

export interface TtsProviderService {
  readonly connect: (sessionId: string) => Effect.Effect<void, TtsProviderConnectError>
  readonly disconnect: (sessionId: string) => Effect.Effect<void>
  readonly stream: (
    sessionId: string
  ) => Effect.Effect<Stream.Stream<SessionEvent>, TtsProviderConnectError>
  readonly sendTextDelta: (
    sessionId: string,
    text: string
  ) => Effect.Effect<void, TtsProviderConnectError>
  readonly flush: (sessionId: string) => Effect.Effect<void, TtsProviderConnectError>
  readonly interrupt: (sessionId: string) => Effect.Effect<void, TtsProviderConnectError>
}

export class TtsProvider extends Context.Tag("TtsProvider")<TtsProvider, TtsProviderService>() {}

interface TtsProviderOptions {
  readonly apiKey: string
  readonly voiceId: string
  readonly modelId: string
  readonly wsFactory?: (url: string) => WebSocket
}

interface SessionSocketState {
  readonly socket: WebSocket
  readonly contextIdRef: Ref.Ref<string | null>
}

export class TtsProviderConnectError extends Data.TaggedError("TtsProviderConnectError")<{
  readonly message: string
}> {}

const LOW_LATENCY_CHUNK_SCHEDULE = [50, 50, 50, 50] as const

export function makeTtsProviderService(
  options: TtsProviderOptions
): Effect.Effect<TtsProviderService, never, Scope.Scope> {
  const wsFactory =
    options.wsFactory ??
    ((url: string) =>
      new WebSocket(url, {
        headers: {
          "xi-api-key": options.apiKey
        }
      } as unknown as string | string[]))

  return Effect.gen(function* () {
    const sessionsRef = yield* SynchronizedRef.make(new Map<string, SessionSocketState>())

    yield* Effect.addFinalizer(() =>
      SynchronizedRef.get(sessionsRef).pipe(
        Effect.tap((sessions) =>
          Effect.forEach(sessions.values(), (state) => Effect.sync(() => state.socket.close()), {
            discard: true
          })
        ),
        Effect.tap(() => SynchronizedRef.set(sessionsRef, new Map()))
      )
    )

    function websocketUrl(): string {
      const url = new URL(
        `wss://api.elevenlabs.io/v1/text-to-speech/${options.voiceId}/multi-stream-input`
      )
      url.searchParams.set("output_format", "pcm_24000")
      url.searchParams.set("model_id", options.modelId)
      return url.toString()
    }

    function ensureConnected(
      sessionId: string
    ): Effect.Effect<SessionSocketState, TtsProviderConnectError> {
      return SynchronizedRef.modifyEffect(sessionsRef, (sessions) => {
        const existing = sessions.get(sessionId)
        if (existing) {
          return Effect.succeed<[SessionSocketState, Map<string, SessionSocketState>]>([
            existing,
            sessions
          ])
        }

        return connectSocket(websocketUrl(), wsFactory).pipe(
          Effect.flatMap((socket) =>
            Ref.make<string | null>(null).pipe(
              Effect.map((contextIdRef) => ({ socket, contextIdRef }))
            )
          ),
          Effect.map((created) => {
            const next = new Map(sessions)
            next.set(sessionId, created)
            return [created, next] as const
          })
        )
      })
    }

    const connect: TtsProviderService["connect"] = (sessionId) =>
      ensureConnected(sessionId).pipe(
        Effect.timeoutFail({
          duration: "5 seconds",
          onTimeout: () =>
            new TtsProviderConnectError({ message: "ElevenLabs websocket connect timeout" })
        }),
        Effect.tapError((error) =>
          logErrorEvent(ServiceId.TtsProvider, "websocket.connect.failed", {
            sessionId,
            errorMessage: String(error)
          })
        ),
        Effect.asVoid
      )

    const disconnect: TtsProviderService["disconnect"] = (sessionId) =>
      Effect.gen(function* () {
        const removed = yield* SynchronizedRef.modify(sessionsRef, (sessions) => {
          const existing = sessions.get(sessionId)
          if (!existing) {
            return [null, sessions] as const
          }

          const next = new Map(sessions)
          next.delete(sessionId)
          return [existing, next] as const
        })

        if (removed) {
          removed.socket.close()
        }
      })

    const stream: TtsProviderService["stream"] = (sessionId) =>
      ensureConnected(sessionId).pipe(
        Effect.map((state) =>
          Stream.async<SessionEvent>((emit) => {
            function onMessage(event: MessageEvent<unknown>): void {
              const parsed = parseTtsMessage(event.data)
              if (!parsed) {
                return
              }

              void emit(Effect.succeed(Chunk.of(parsed)))
            }

            function onError(): void {
              void emit(
                Effect.succeed(
                  Chunk.of({
                    type: "provider-unrecoverable",
                    message: "ElevenLabs websocket error"
                  } satisfies SessionEvent)
                )
              )
            }

            function onClose(event: CloseEvent): void {
              if (event.code === 1000) {
                void emit(Effect.fail(Option.none()))
                return
              }

              const reason = event.reason && event.reason.length > 0 ? event.reason : "ws closed"
              void emit(
                Effect.succeed(
                  Chunk.of({
                    type: "provider-unrecoverable",
                    message: `ElevenLabs websocket closed (${event.code}): ${reason}`
                  } satisfies SessionEvent)
                )
              )
            }

            state.socket.addEventListener("message", onMessage)
            state.socket.addEventListener("error", onError)
            state.socket.addEventListener("close", onClose)

            return Effect.sync(() => {
              state.socket.removeEventListener("message", onMessage)
              state.socket.removeEventListener("error", onError)
              state.socket.removeEventListener("close", onClose)
            })
          })
        )
      )

    const sendTextDelta: TtsProviderService["sendTextDelta"] = (sessionId, text) =>
      Effect.gen(function* () {
        if (text.length === 0) {
          return
        }

        const state = yield* ensureConnected(sessionId)
        const contextId = yield* ensureContextId(state.contextIdRef)
        yield* sendJson(state.socket, {
          context_id: contextId,
          text,
          generation_config: {
            chunk_length_schedule: LOW_LATENCY_CHUNK_SCHEDULE
          }
        })
      })

    const flush: TtsProviderService["flush"] = (sessionId) =>
      Effect.gen(function* () {
        const state = yield* ensureConnected(sessionId)
        const contextId = yield* Ref.get(state.contextIdRef)
        if (!contextId) {
          return
        }

        yield* sendJson(state.socket, {
          context_id: contextId,
          text: " ",
          flush: true
        })
      })

    const interrupt: TtsProviderService["interrupt"] = (sessionId) =>
      Effect.gen(function* () {
        const state = yield* ensureConnected(sessionId)
        const contextId = yield* Ref.get(state.contextIdRef)
        if (!contextId) {
          return
        }

        yield* sendJson(state.socket, {
          context_id: contextId,
          close_context: true
        })
        yield* Ref.set(state.contextIdRef, null)
      })

    return {
      connect,
      disconnect,
      stream,
      sendTextDelta,
      flush,
      interrupt
    }
  })
}

export const TtsProviderLive = Layer.scoped(
  TtsProvider,
  Effect.gen(function* () {
    const config = yield* AppConfigService
    return yield* makeTtsProviderService({
      apiKey: config.elevenLabsApiKey,
      voiceId: config.elevenLabsVoiceId,
      modelId: config.elevenLabsModelId
    })
  })
)

function connectSocket(
  url: string,
  wsFactory: (url: string) => WebSocket
): Effect.Effect<WebSocket, TtsProviderConnectError> {
  return Effect.async<WebSocket, TtsProviderConnectError>((resume) => {
    const socket = wsFactory(url)

    if (socket.readyState === WebSocket.OPEN) {
      resume(Effect.succeed(socket))
      return
    }

    function onOpen(): void {
      cleanup()
      resume(Effect.succeed(socket))
    }

    function onError(): void {
      cleanup()
      resume(
        Effect.fail(
          new TtsProviderConnectError({ message: "ElevenLabs websocket connection failed" })
        )
      )
    }

    function cleanup(): void {
      socket.removeEventListener("open", onOpen)
      socket.removeEventListener("error", onError)
    }

    socket.addEventListener("open", onOpen)
    socket.addEventListener("error", onError)

    return Effect.sync(cleanup)
  })
}

function sendJson(
  socket: WebSocket,
  payload: unknown
): Effect.Effect<void, TtsProviderConnectError> {
  return Effect.try({
    try: () => socket.send(JSON.stringify(payload)),
    catch: (error) =>
      new TtsProviderConnectError({
        message: `ElevenLabs websocket send failed: ${String(error)}`
      })
  })
}

function ensureContextId(contextIdRef: Ref.Ref<string | null>): Effect.Effect<string> {
  return Ref.modify(contextIdRef, (current) => {
    if (current) {
      return [current, current] as const
    }

    const created = crypto.randomUUID()
    return [created, created] as const
  })
}

function parseTtsMessage(data: unknown): SessionEvent | null {
  const payload = parsePayload(data)
  if (!payload) {
    return null
  }

  if (typeof payload.audio === "string" && payload.audio.length > 0) {
    return { type: "assistant-audio", data: payload.audio }
  }

  if (payload.isFinal === true) {
    return { type: "assistant-audio-end", reason: "completed" }
  }

  return null
}

function parsePayload(data: unknown): Record<string, unknown> | null {
  if (typeof data === "string") {
    try {
      const parsed: unknown = JSON.parse(data)
      return isRecord(parsed) ? parsed : null
    } catch {
      return null
    }
  }

  if (data instanceof ArrayBuffer) {
    try {
      const text = Buffer.from(data).toString("utf8")
      const parsed: unknown = JSON.parse(text)
      return isRecord(parsed) ? parsed : null
    } catch {
      return null
    }
  }

  return null
}
