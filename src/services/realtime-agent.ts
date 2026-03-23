import type {
  RealtimeAgent as OpenAIRealtimeAgent,
  RealtimeSession,
  RealtimeSessionConnectOptions,
  RealtimeSessionOptions,
  RealtimeTransportLayer
} from "@openai/agents/realtime"
import { Context, Effect, Layer } from "effect"
import { AppConfigService } from "../config/app-config"
import { ConnectionError } from "../protocol/errors"

export type SessionEvent =
  | { readonly type: "assistant-audio"; readonly data: string }
  | { readonly type: "assistant-audio-end"; readonly reason: "completed" | "interrupted" }
  | { readonly type: "assistant-transcript-final"; readonly text: string }
  | { readonly type: "user-transcript-final"; readonly text: string }
  | { readonly type: "provider-unrecoverable"; readonly message: string }

export interface RealtimeAgentService {
  readonly createSession: (
    sessionId: string
  ) => Effect.Effect<RealtimeSession<unknown>, ConnectionError>
  readonly destroySession: (session: RealtimeSession<unknown>) => Effect.Effect<void>
  readonly sendAudioChunk: (session: RealtimeSession<unknown>, data: string) => Effect.Effect<void>
  readonly interrupt: (session: RealtimeSession<unknown>) => Effect.Effect<void>
  readonly subscribe: (
    session: RealtimeSession<unknown>,
    onEvent: (event: SessionEvent) => Effect.Effect<void>
  ) => Effect.Effect<() => void>
}

export class RealtimeAgent extends Context.Tag("RealtimeAgent")<
  RealtimeAgent,
  RealtimeAgentService
>() {}

interface RealtimeAgentServiceOptions {
  readonly openAiApiKey: string
  readonly transportFactory?: () => RealtimeTransportLayer
  readonly sessionFactory?: (
    options: Partial<RealtimeSessionOptions<unknown>>
  ) => RealtimeSession<unknown>
}

export const makeRealtimeAgentService = (
  options: RealtimeAgentServiceOptions
): RealtimeAgentService => {
  let cachedAgent: OpenAIRealtimeAgent<unknown> | null = null

  const getDefaultSession = async (): Promise<RealtimeSession<unknown>> => {
    const realtime = await import("@openai/agents/realtime")

    if (!cachedAgent) {
      cachedAgent = new realtime.RealtimeAgent({
        name: "upfirst-assistant",
        instructions: "You are a helpful voice assistant."
      })
    }

    return new realtime.RealtimeSession(cachedAgent, {
      apiKey: options.openAiApiKey,
      transport: options.transportFactory ? options.transportFactory() : "websocket"
    })
  }

  const sessionInvoke = (
    session: RealtimeSession<unknown>,
    method: string,
    ...args: Array<unknown>
  ) =>
    Effect.sync(() => {
      const callable = (session as unknown as Record<string, unknown>)[method]
      if (typeof callable === "function") {
        ;(callable as (...params: Array<unknown>) => unknown).apply(session, args)
      }
    })

  const normalizeText = (value: unknown): string | null => {
    if (typeof value === "string") {
      const trimmed = value.trim()
      return trimmed.length > 0 ? trimmed : null
    }
    if (typeof value === "object" && value !== null) {
      const textValue = (value as { text?: unknown }).text
      if (typeof textValue === "string") {
        const trimmed = textValue.trim()
        return trimmed.length > 0 ? trimmed : null
      }
    }
    return null
  }

  const getNested = (value: unknown, path: ReadonlyArray<string>): unknown => {
    let current: unknown = value
    for (const key of path) {
      if (typeof current !== "object" || current === null) {
        return undefined
      }
      current = (current as Record<string, unknown>)[key]
    }
    return current
  }

  const normalizeAudioData = (value: unknown): string | null => {
    if (typeof value === "string") {
      return value
    }
    if (typeof value !== "object" || value === null) {
      return null
    }

    const direct = (value as { data?: unknown }).data
    if (typeof direct === "string") {
      return direct
    }

    const delta = getNested(value, ["delta"])
    if (typeof delta === "string") {
      return delta
    }

    const nestedDelta = getNested(value, ["response", "audio", "delta"])
    if (typeof nestedDelta === "string") {
      return nestedDelta
    }

    return null
  }

  const subscribe: RealtimeAgentService["subscribe"] = (session, onEvent) =>
    Effect.sync(() => {
      const eventSource = session as unknown as {
        on?: (eventName: string, listener: (payload: unknown) => void) => void
        off?: (eventName: string, listener: (payload: unknown) => void) => void
        removeListener?: (eventName: string, listener: (payload: unknown) => void) => void
      }

      const listeners: Array<{
        readonly name: string
        readonly handler: (payload: unknown) => void
      }> = []
      const add = (name: string, mapper: (payload: unknown) => SessionEvent | null) => {
        if (!eventSource.on) {
          return
        }
        const handler = (payload: unknown) => {
          const mapped = mapper(payload)
          if (mapped) {
            Effect.runFork(onEvent(mapped))
          }
        }
        listeners.push({ name, handler })
        eventSource.on(name, handler)
      }

      add("assistant_audio", (payload) => {
        const data = normalizeAudioData(payload)
        if (data) {
          return { type: "assistant-audio", data }
        }
        return null
      })
      add("response.audio.delta", (payload) => {
        const data = normalizeAudioData(payload)
        if (data) {
          return { type: "assistant-audio", data }
        }
        return null
      })
      add("assistant_audio_end", () => ({ type: "assistant-audio-end", reason: "completed" }))
      add("response.completed", () => ({ type: "assistant-audio-end", reason: "completed" }))
      add("response_cancelled", () => ({ type: "assistant-audio-end", reason: "interrupted" }))
      add("response.cancelled", () => ({ type: "assistant-audio-end", reason: "interrupted" }))
      add("assistant_transcript_final", (payload) => {
        const text = normalizeText(payload)
        return text ? { type: "assistant-transcript-final", text } : null
      })
      add("response.text.final", (payload) => {
        const text = normalizeText(payload)
        return text ? { type: "assistant-transcript-final", text } : null
      })
      add("user_transcript_final", (payload) => {
        const text = normalizeText(payload)
        return text ? { type: "user-transcript-final", text } : null
      })
      add("input_audio_transcription.final", (payload) => {
        const text = normalizeText(payload)
        return text ? { type: "user-transcript-final", text } : null
      })
      add("provider_unrecoverable", (payload) => {
        const text = normalizeText(payload) ?? "Provider connection failed"
        return { type: "provider-unrecoverable", message: text }
      })
      add("transport.error", (payload) => {
        const text = normalizeText(payload) ?? "Provider connection failed"
        return { type: "provider-unrecoverable", message: text }
      })

      return () => {
        listeners.forEach(({ name, handler }) => {
          if (eventSource.off) {
            eventSource.off(name, handler)
            return
          }
          eventSource.removeListener?.(name, handler)
        })
      }
    })

  return {
    createSession: (sessionId) =>
      Effect.tryPromise({
        try: async () => {
          const session = options.sessionFactory
            ? options.sessionFactory({
                apiKey: options.openAiApiKey,
                transport: options.transportFactory ? options.transportFactory() : "websocket"
              })
            : await getDefaultSession()

          const connectOptions: RealtimeSessionConnectOptions = {
            apiKey: options.openAiApiKey
          }
          await session.connect(connectOptions)
          return session
        },
        catch: (cause) => new ConnectionError({ sessionId, cause })
      }).pipe(
        Effect.annotateLogs("service", "RealtimeAgent"),
        Effect.annotateLogs("sessionId", sessionId)
      ),
    destroySession: (session) =>
      Effect.sync(() => session.close()).pipe(Effect.annotateLogs("service", "RealtimeAgent")),
    sendAudioChunk: (session, data) => sessionInvoke(session, "sendAudioChunk", data),
    interrupt: (session) => sessionInvoke(session, "interrupt"),
    subscribe
  }
}

export const RealtimeAgentLive = Layer.effect(
  RealtimeAgent,
  Effect.gen(function* () {
    const config = yield* AppConfigService
    return makeRealtimeAgentService({ openAiApiKey: config.openAiApiKey })
  })
)
