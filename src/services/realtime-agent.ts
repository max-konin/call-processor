import {
  RealtimeAgent as OpenAIRealtimeAgent,
  RealtimeSession as OpenAIRealtimeSession,
  type RealtimeSession,
  type RealtimeSessionConnectOptions,
  type RealtimeSessionOptions,
  type RealtimeTransportLayer
} from "@openai/agents-realtime"
import { Context, Effect, Layer, Stream } from "effect"
import { AppConfigService } from "../config/app-config"
import { logDebugEvent, logErrorEvent, ServiceId } from "../observability/logging"
import { ConnectionError } from "../protocol/errors"
import type { SessionEvent } from "../protocol/messages"

export interface RealtimeAgentService {
  readonly createSession: (
    sessionId: string
  ) => Effect.Effect<RealtimeSession<unknown>, ConnectionError>
  readonly destroySession: (session: RealtimeSession<unknown>) => Effect.Effect<void>
  readonly sendAudioChunk: (session: RealtimeSession<unknown>, data: string) => Effect.Effect<void>
  readonly interrupt: (session: RealtimeSession<unknown>) => Effect.Effect<void>
  readonly eventStream: (session: RealtimeSession<unknown>) => Stream.Stream<SessionEvent>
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

type EventSource = {
  readonly on?: (eventName: string, listener: (payload: unknown) => void) => void
  readonly off?: (eventName: string, listener: (payload: unknown) => void) => void
  readonly removeListener?: (eventName: string, listener: (payload: unknown) => void) => void
}

const defaultSessionConfig: Partial<RealtimeSessionOptions<unknown>> = {
  config: {
    outputModalities: ["text"],
    audio: {
      input: {
        turnDetection: {
          type: "server_vad",
          createResponse: true,
          interruptResponse: true,
          silenceDurationMs: 500,
          prefixPaddingMs: 300
        }
      }
    }
  }
}

const subscribedEvents = [
  "transport_event",
  "assistant_transcript_final",
  "user_transcript_final",
  "response.text.delta",
  "response.text.done",
  "response.completed",
  "audio_interrupted",
  "provider_unrecoverable",
  "transport.error",
  "error"
] as const

export function makeRealtimeAgentService(
  options: RealtimeAgentServiceOptions
): RealtimeAgentService {
  let cachedAgent: OpenAIRealtimeAgent<unknown> | null = null

  function createDefaultSession(): RealtimeSession<unknown> {
    if (!cachedAgent) {
      cachedAgent = new OpenAIRealtimeAgent({
        name: "upfirst-assistant",
        instructions: "You are a helpful voice assistant."
      })
    }

    return new OpenAIRealtimeSession(cachedAgent, {
      apiKey: options.openAiApiKey,
      ...defaultSessionConfig,
      ...(options.transportFactory ? { transport: options.transportFactory() } : {})
    })
  }

  function createSession(
    sessionId: string
  ): Effect.Effect<RealtimeSession<unknown>, ConnectionError> {
    return Effect.tryPromise({
      try: async () => {
        const session = options.sessionFactory
          ? options.sessionFactory({
              apiKey: options.openAiApiKey,
              ...defaultSessionConfig,
              ...(options.transportFactory ? { transport: options.transportFactory() } : {})
            })
          : createDefaultSession()

        const connectOptions: RealtimeSessionConnectOptions = {
          apiKey: options.openAiApiKey
        }

        await session.connect(connectOptions)
        return session
      },
      catch: (cause) => new ConnectionError({ sessionId, cause })
    }).pipe(
      Effect.tapError((error) =>
        logErrorEvent(ServiceId.RealtimeAgent, "session.connect.failed", {
          sessionId,
          cause: describeUnknown(error.cause)
        })
      ),
      Effect.annotateLogs("sessionId", sessionId)
    )
  }

  function destroySession(session: RealtimeSession<unknown>): Effect.Effect<void> {
    return Effect.sync(() => {
      session.close()
    })
  }

  function sendAudioChunk(session: RealtimeSession<unknown>, data: string): Effect.Effect<void> {
    return sendAudioChunkWithFallback(session, data)
  }

  function interrupt(session: RealtimeSession<unknown>): Effect.Effect<void> {
    return Effect.sync(() => {
      const dynamicSession = session as unknown as Record<string, unknown>
      const interruptMethod = dynamicSession["interrupt"]
      if (typeof interruptMethod === "function") {
        ;(interruptMethod as () => void).call(session)
      }

      const transport = dynamicSession["transport"] as {
        sendEvent?: (event: unknown) => void
      } | null
      transport?.sendEvent?.({ type: "response.cancel" })
    })
  }

  function eventStream(session: RealtimeSession<unknown>): Stream.Stream<SessionEvent> {
    return Stream.asyncPush((emit) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const source = session as unknown as EventSource
          const listeners: Array<{
            readonly eventName: string
            readonly listener: (p: unknown) => void
          }> = []

          for (const eventName of subscribedEvents) {
            const listener = (payload: unknown): void => {
              const events = mapProviderEvent(eventName, payload)
              for (const event of events) {
                emit.single(event)
              }
            }

            source.on?.(eventName, listener)
            listeners.push({ eventName, listener })
          }

          return listeners
        }),
        (listeners) =>
          Effect.sync(() => {
            const source = session as unknown as EventSource
            listeners.forEach(({ eventName, listener }) => {
              if (source.off) {
                source.off(eventName, listener)
                return
              }

              source.removeListener?.(eventName, listener)
            })
          })
      )
    )
  }

  return {
    createSession,
    destroySession,
    sendAudioChunk,
    interrupt,
    eventStream
  }
}

export const RealtimeAgentLive = Layer.effect(
  RealtimeAgent,
  Effect.gen(function* () {
    const config = yield* AppConfigService
    return makeRealtimeAgentService({ openAiApiKey: config.openAiApiKey })
  })
)

function mapProviderEvent(eventName: string, payload: unknown): Array<SessionEvent> {
  if (eventName === "assistant_transcript_final") {
    const text = normalizeText(payload)
    return text ? [{ type: "assistant-transcript-final", text }] : []
  }

  if (eventName === "user_transcript_final") {
    const text = normalizeText(payload)
    return text ? [{ type: "user-transcript-final", text }] : []
  }

  if (eventName === "response.text.delta") {
    const delta = normalizeDelta(payload)
    return delta ? [{ type: "text-delta", delta }] : []
  }

  if (eventName === "response.text.done") {
    return [{ type: "text-done" }]
  }

  if (eventName === "audio_interrupted") {
    return [{ type: "vad-speech-started" }, { type: "assistant-audio-end", reason: "interrupted" }]
  }

  if (eventName === "provider_unrecoverable") {
    return [
      {
        type: "provider-unrecoverable",
        message: describeProviderMessage(payload)
      }
    ]
  }

  if (eventName === "transport.error" || eventName === "error") {
    const message = describeProviderMessage(payload)
    if (isBenignProviderError(payload, message)) {
      void Effect.runFork(
        logDebugEvent(ServiceId.RealtimeAgent, "provider.error.ignored", {
          eventName,
          message
        })
      )
      return []
    }

    void Effect.runFork(
      logErrorEvent(ServiceId.RealtimeAgent, "provider.error", {
        eventName,
        message,
        payload: safeJson(payload)
      })
    )

    return [
      {
        type: "provider-error",
        message
      }
    ]
  }

  if (eventName === "response.completed") {
    return [{ type: "text-done" }]
  }

  if (eventName === "transport_event") {
    return mapTransportEvent(payload)
  }

  return []
}

function mapTransportEvent(payload: unknown): Array<SessionEvent> {
  if (!isRecord(payload)) {
    return []
  }

  const type = payload["type"]
  if (typeof type !== "string") {
    return []
  }

  const events: Array<SessionEvent> = []

  if (type === "response.text.delta" || type === "response.output_text.delta") {
    const delta = normalizeDelta(payload)
    if (delta) {
      events.push({ type: "text-delta", delta })
    }
  }

  if (type === "response.text.done" || type === "response.output_text.done") {
    events.push({ type: "text-done" })
  }

  if (type === "conversation.item.input_audio_transcription.completed") {
    const transcript = payload["transcript"]
    if (typeof transcript === "string" && transcript.trim().length > 0) {
      events.push({ type: "user-transcript-final", text: transcript.trim() })
    }
  }

  if (type === "input_audio_buffer.speech_started") {
    events.push({ type: "vad-speech-started" })
  }

  if (type === "response.cancelled") {
    events.push({ type: "assistant-audio-end", reason: "interrupted" })
  }

  if (type === "response.completed") {
    events.push({ type: "text-done" })
  }

  if (type === "error") {
    const message = describeProviderMessage(payload["error"])
    if (isBenignProviderError(payload["error"], message)) {
      void Effect.runFork(
        logDebugEvent(ServiceId.RealtimeAgent, "transport.event.error.ignored", {
          message
        })
      )
      return events
    }

    void Effect.runFork(
      logErrorEvent(ServiceId.RealtimeAgent, "transport.event.error", {
        message,
        payload: safeJson(payload)
      })
    )

    events.push({
      type: "provider-error",
      message
    })
  }

  if (events.length > 0) {
    void Effect.runFork(
      logDebugEvent(ServiceId.RealtimeAgent, "session.transport.event", {
        transportEventType: type,
        mappedEvents: events.length
      })
    )
  }

  return events
}

function sendAudioChunkWithFallback(
  session: RealtimeSession<unknown>,
  data: string
): Effect.Effect<void> {
  return Effect.sync(() => {
    const dynamicSession = session as unknown as Record<string, unknown>
    const sendAudioChunkMethod = dynamicSession["sendAudioChunk"]

    if (typeof sendAudioChunkMethod === "function") {
      ;(sendAudioChunkMethod as (chunk: string) => void).call(session, data)
      return
    }

    const sendAudioMethod = dynamicSession["sendAudio"]
    if (typeof sendAudioMethod === "function") {
      const audio = decodeBase64ToArrayBuffer(data)
      ;(sendAudioMethod as (audio: ArrayBuffer, options?: { commit?: boolean }) => void).call(
        session,
        audio,
        { commit: false }
      )
    }
  })
}

function decodeBase64ToArrayBuffer(data: string): ArrayBuffer {
  const buffer = Buffer.from(data, "base64")
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
}

function normalizeDelta(value: unknown): string | null {
  if (typeof value === "string") {
    return value.length > 0 ? value : null
  }

  if (!isRecord(value)) {
    return null
  }

  const candidates = [value["delta"], value["text"], value["transcript"]]
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.length > 0) {
      return candidate
    }
  }

  return null
}

function normalizeText(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
  }

  if (!isRecord(value)) {
    return null
  }

  const text = value["text"]
  if (typeof text === "string") {
    const trimmed = text.trim()
    if (trimmed.length > 0) {
      return trimmed
    }
  }

  const transcript = value["transcript"]
  if (typeof transcript === "string") {
    const trimmed = transcript.trim()
    return trimmed.length > 0 ? trimmed : null
  }

  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function describeUnknown(cause: unknown): string {
  if (isRecord(cause)) {
    const message = cause["message"]
    if (typeof message === "string" && message.length > 0) {
      return message
    }
  }

  if (typeof cause === "string" && cause.length > 0) {
    return cause
  }

  return "Unknown provider error"
}

function describeProviderMessage(value: unknown): string {
  if (typeof value === "string") {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : "Provider connection failed"
  }

  if (!isRecord(value)) {
    return "Provider connection failed"
  }

  const directCandidates = [
    value["message"],
    value["error"],
    value["reason"],
    value["detail"],
    value["code"]
  ]
  for (const candidate of directCandidates) {
    const normalized = normalizeText(candidate)
    if (normalized) {
      return normalized
    }
    if (typeof candidate === "string" && candidate.length > 0) {
      return candidate
    }
  }

  const nestedError = value["error"]
  if (isRecord(nestedError)) {
    const nestedMessage = describeProviderMessage(nestedError)
    if (nestedMessage.length > 0) {
      return nestedMessage
    }
  }

  const errors = value["errors"]
  if (Array.isArray(errors) && errors.length > 0) {
    const first = describeProviderMessage(errors[0])
    if (first.length > 0) {
      return first
    }
  }

  const encoded = safeJson(value)
  if (encoded !== "<unserializable>") {
    return encoded
  }

  return "Provider connection failed"
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return "<unserializable>"
  }
}

function isBenignProviderError(payload: unknown, message: string): boolean {
  const normalized = message.trim().toLowerCase()
  if (normalized.includes("cancellation failed: no active response found")) {
    return true
  }

  return hasErrorCode(payload, "response_cancel_not_active")
}

function hasErrorCode(value: unknown, expectedCode: string): boolean {
  if (!isRecord(value)) {
    return false
  }

  const code = value["code"]
  if (typeof code === "string" && code === expectedCode) {
    return true
  }

  const nestedError = value["error"]
  if (hasErrorCode(nestedError, expectedCode)) {
    return true
  }

  const errors = value["errors"]
  if (Array.isArray(errors)) {
    return errors.some((item) => hasErrorCode(item, expectedCode))
  }

  return false
}
