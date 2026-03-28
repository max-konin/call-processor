import { Chunk, Context, Effect, Layer, Ref, Stream } from "effect"
import { AppConfigService } from "../config/app-config"
import { logErrorEvent, ServiceId } from "../observability/logging"
import type { SessionEvent } from "../protocol/messages"

export interface TtsProviderService {
  readonly connect: (sessionId: string) => Effect.Effect<void, unknown>
  readonly disconnect: (sessionId: string) => Effect.Effect<void>
  readonly stream: (sessionId: string) => Effect.Effect<Stream.Stream<SessionEvent>>
  readonly sendTextDelta: (sessionId: string, text: string) => Effect.Effect<void>
  readonly flush: (sessionId: string) => Effect.Effect<void>
  readonly interrupt: (sessionId: string) => Effect.Effect<void>
}

export class TtsProvider extends Context.Tag("TtsProvider")<TtsProvider, TtsProviderService>() {}

interface TtsProviderOptions {
  readonly apiKey: string
  readonly voiceId: string
  readonly modelId: string
  readonly wsFactory?: (url: string) => WebSocket
}

type MutableSessionSocketState = {
  socket: WebSocket
  activeContextId: string | null
}

const LOW_LATENCY_CHUNK_SCHEDULE = [50, 50, 50, 50] as const

export function makeTtsProviderService(options: TtsProviderOptions): TtsProviderService {
  const wsFactory =
    options.wsFactory ??
    ((url: string) =>
      new WebSocket(url, {
        headers: {
          "xi-api-key": options.apiKey
        }
      } as unknown as string | string[]))

  return Effect.runSync(
    Effect.gen(function* () {
      const sessionsRef = yield* Ref.make(new Map<string, MutableSessionSocketState>())

      function websocketUrl(): string {
        const url = new URL(
          `wss://api.elevenlabs.io/v1/text-to-speech/${options.voiceId}/multi-stream-input`
        )
        url.searchParams.set("output_format", "pcm_24000")
        url.searchParams.set("model_id", options.modelId)
        return url.toString()
      }

      function ensureConnected(sessionId: string): Effect.Effect<MutableSessionSocketState> {
        return Effect.gen(function* () {
          const existing = yield* Ref.get(sessionsRef).pipe(
            Effect.map((sessions) => sessions.get(sessionId))
          )
          if (existing) {
            return existing
          }

          const socket = yield* connectSocket(websocketUrl(), wsFactory)
          const created: MutableSessionSocketState = {
            socket,
            activeContextId: null
          }
          yield* Ref.update(sessionsRef, (sessions) => {
            const next = new Map(sessions)
            next.set(sessionId, created)
            return next
          })

          return created
        })
      }

      const connect: TtsProviderService["connect"] = (sessionId) =>
        ensureConnected(sessionId).pipe(
          Effect.timeoutFail({
            duration: "5 seconds",
            onTimeout: () => new Error("ElevenLabs websocket connect timeout")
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
          const removed = yield* Ref.modify(sessionsRef, (sessions) => {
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
                void Effect.runFork(
                  logErrorEvent(ServiceId.TtsProvider, "websocket.error", { sessionId })
                )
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
                  return
                }

                const reason = event.reason && event.reason.length > 0 ? event.reason : "ws closed"
                void Effect.runFork(
                  logErrorEvent(ServiceId.TtsProvider, "websocket.closed", {
                    sessionId,
                    code: event.code,
                    reason
                  })
                )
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
          const contextId = ensureContextId(state)
          sendJson(state.socket, {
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
          if (!state.activeContextId) {
            return
          }

          sendJson(state.socket, {
            context_id: state.activeContextId,
            text: " ",
            flush: true
          })
        })

      const interrupt: TtsProviderService["interrupt"] = (sessionId) =>
        Effect.gen(function* () {
          const state = yield* ensureConnected(sessionId)
          if (!state.activeContextId) {
            return
          }

          sendJson(state.socket, {
            context_id: state.activeContextId,
            close_context: true
          })
          state.activeContextId = null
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
  )
}

export const TtsProviderLive = Layer.effect(
  TtsProvider,
  Effect.gen(function* () {
    const config = yield* AppConfigService
    return makeTtsProviderService({
      apiKey: config.elevenLabsApiKey,
      voiceId: config.elevenLabsVoiceId,
      modelId: config.elevenLabsModelId
    })
  })
)

function connectSocket(
  url: string,
  wsFactory: (url: string) => WebSocket
): Effect.Effect<WebSocket, never> {
  return Effect.async<WebSocket>((resume) => {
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
      resume(Effect.succeed(socket))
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

function sendJson(socket: WebSocket, payload: unknown): void {
  socket.send(JSON.stringify(payload))
}

function ensureContextId(state: MutableSessionSocketState): string {
  if (!state.activeContextId) {
    state.activeContextId = crypto.randomUUID()
  }

  return state.activeContextId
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}
