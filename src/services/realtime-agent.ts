import {
  RealtimeAgent as OpenAIRealtimeAgent,
  RealtimeSession as OpenAIRealtimeSession,
  type RealtimeSession,
  type RealtimeSessionConnectOptions,
  type RealtimeSessionOptions,
  type RealtimeTransportLayer
} from "@openai/agents-realtime"
import { Context, Effect, Layer, Ref, Runtime } from "effect"
import { AppConfigService } from "../config/app-config"
import { logDebugEvent, logErrorEvent, logWarningEvent, ServiceId } from "../observability/logging"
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

type EventSource = {
  readonly on?: (eventName: string, listener: (payload: unknown) => void) => void
  readonly off?: (eventName: string, listener: (payload: unknown) => void) => void
  readonly removeListener?: (eventName: string, listener: (payload: unknown) => void) => void
}

type Listener = {
  readonly name: string
  readonly handler: (payload: unknown) => void
}

type EventMapper = {
  readonly name: string
  readonly map: (payload: unknown) => SessionEvent | null
}

type FinalTranscriptEvent = Extract<
  SessionEvent,
  {
    readonly type: "assistant-transcript-final" | "user-transcript-final"
  }
>

type FinalTranscriptMemo = {
  readonly type: FinalTranscriptEvent["type"]
  readonly text: string
  readonly emittedAtMs: number
}

const FINAL_TRANSCRIPT_DEDUPE_WINDOW_MS = 1_500

const defaultSessionConfig: Partial<RealtimeSessionOptions<unknown>> = {
  config: {
    outputModalities: ["audio"],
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

export function makeRealtimeAgentService(
  options: RealtimeAgentServiceOptions
): RealtimeAgentService {
  let cachedAgent: OpenAIRealtimeAgent<unknown> | null = null

  function getDefaultSession(): RealtimeSession<unknown> {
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
          : getDefaultSession()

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
          cause: describeCause(error.cause)
        })
      ),
      Effect.annotateLogs("sessionId", sessionId)
    )
  }

  function subscribe(
    session: RealtimeSession<unknown>,
    onEvent: (event: SessionEvent) => Effect.Effect<void>
  ): Effect.Effect<() => void> {
    return Effect.gen(function* () {
      const runtime = yield* Effect.runtime<never>()
      const dedupeRef = yield* Ref.make<FinalTranscriptMemo | undefined>(undefined)

      return yield* attachEventListeners({
        session,
        runtime,
        dedupeRef,
        onEvent
      })
    })
  }

  function destroySession(session: RealtimeSession<unknown>): Effect.Effect<void> {
    return Effect.sync(() => session.close())
  }

  function sendAudioChunk(session: RealtimeSession<unknown>, data: string): Effect.Effect<void> {
    return sendAudioChunkWithFallback(session, data)
  }

  function interrupt(session: RealtimeSession<unknown>): Effect.Effect<void> {
    return sessionInvoke(session, "interrupt")
  }

  return {
    createSession,
    destroySession,
    sendAudioChunk,
    interrupt,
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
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
    return trimmed.length > 0 ? trimmed : null
  }

  return null
}

function getNested(value: unknown, path: ReadonlyArray<string>): unknown {
  let current: unknown = value
  for (const key of path) {
    if (!isRecord(current)) {
      return undefined
    }
    current = current[key]
  }
  return current
}

function normalizeAudioData(value: unknown): string | null {
  if (value instanceof ArrayBuffer) {
    return Buffer.from(value).toString("base64")
  }

  if (typeof value === "string") {
    return value
  }

  if (!isRecord(value)) {
    return null
  }

  const directData = value["data"]
  if (typeof directData === "string") {
    return directData
  }
  if (directData instanceof ArrayBuffer) {
    return Buffer.from(directData).toString("base64")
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

function getRoleContentTranscript(item: unknown, role: "user" | "assistant"): string | null {
  if (!isRecord(item)) {
    return null
  }

  if (item["role"] !== role) {
    return null
  }

  const content = item["content"]
  if (!Array.isArray(content)) {
    return null
  }

  for (const part of content) {
    if (!isRecord(part)) {
      continue
    }

    const transcript = part["transcript"]
    if (typeof transcript === "string" && transcript.trim().length > 0) {
      return transcript.trim()
    }

    if (role === "assistant") {
      const text = part["text"]
      if (typeof text === "string" && text.trim().length > 0) {
        return text.trim()
      }
    }
  }

  return null
}

function extractProviderErrorMessage(payload: unknown): string | null {
  const direct = normalizeText(payload)
  if (direct) {
    return direct
  }

  if (!isRecord(payload)) {
    return null
  }

  const errorLayer1 = payload["error"]
  if (!isRecord(errorLayer1)) {
    return null
  }

  const level1Message = normalizeText(errorLayer1)
  if (level1Message) {
    return level1Message
  }

  const errorLayer2 = errorLayer1["error"]
  if (!isRecord(errorLayer2)) {
    return null
  }

  return normalizeText(errorLayer2)
}

function extractAssistantTranscriptFromTransportEvent(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null
  }

  const type = payload["type"]
  if (type === "response.output_audio_transcript.done") {
    const transcript = payload["transcript"]
    if (typeof transcript === "string" && transcript.trim().length > 0) {
      return transcript.trim()
    }
  }

  if (type === "response.content_part.done") {
    const part = payload["part"]
    if (!isRecord(part)) {
      return null
    }

    const transcript = part["transcript"]
    if (typeof transcript === "string" && transcript.trim().length > 0) {
      return transcript.trim()
    }

    const text = part["text"]
    if (typeof text === "string" && text.trim().length > 0) {
      return text.trim()
    }
  }

  return null
}

function describeCause(cause: unknown): string {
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

function decodeBase64ToArrayBuffer(data: string): ArrayBuffer {
  const buffer = Buffer.from(data, "base64")
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
}

function mapAudioEvent(payload: unknown): SessionEvent | null {
  const data = normalizeAudioData(payload)
  return data ? { type: "assistant-audio", data } : null
}

function mapUserTranscriptFromHistory(payload: unknown): SessionEvent | null {
  const text = getRoleContentTranscript(payload, "user")
  return text ? { type: "user-transcript-final", text } : null
}

function mapAssistantTranscriptFromHistory(payload: unknown): SessionEvent | null {
  const text = getRoleContentTranscript(payload, "assistant")
  return text ? { type: "assistant-transcript-final", text } : null
}

function mapTransportEvent(payload: unknown): SessionEvent | null {
  if (!isRecord(payload)) {
    return null
  }

  const type = payload["type"]
  if (type === "conversation.item.input_audio_transcription.completed") {
    const transcript = payload["transcript"]
    if (typeof transcript === "string" && transcript.trim().length > 0) {
      return { type: "user-transcript-final", text: transcript.trim() }
    }
  }

  const assistantTranscript = extractAssistantTranscriptFromTransportEvent(payload)
  if (assistantTranscript) {
    return { type: "assistant-transcript-final", text: assistantTranscript }
  }

  return null
}

function mapProviderError(payload: unknown): SessionEvent {
  return {
    type: "provider-unrecoverable",
    message: extractProviderErrorMessage(payload) ?? "Provider connection failed"
  }
}

function mapAssistantAudioEndCompleted(): SessionEvent {
  return { type: "assistant-audio-end", reason: "completed" }
}

function mapAssistantAudioEndInterrupted(): SessionEvent {
  return { type: "assistant-audio-end", reason: "interrupted" }
}

function mapAssistantTranscriptFromPayload(payload: unknown): SessionEvent | null {
  const text = normalizeText(payload)
  return text ? { type: "assistant-transcript-final", text } : null
}

function mapAssistantTranscriptFromAgentEnd(payload: unknown): SessionEvent | null {
  if (!Array.isArray(payload)) {
    return null
  }

  const output = payload[2] as unknown
  const text = normalizeText(output)
  return text ? { type: "assistant-transcript-final", text } : null
}

function mapUserTranscriptFromPayload(payload: unknown): SessionEvent | null {
  const text = normalizeText(payload)
  return text ? { type: "user-transcript-final", text } : null
}

function mapTranscriptFromHistory(payload: unknown): SessionEvent | null {
  return mapUserTranscriptFromHistory(payload) ?? mapAssistantTranscriptFromHistory(payload)
}

const sessionEventMappers: ReadonlyArray<EventMapper> = [
  { name: "assistant_audio", map: mapAudioEvent },
  { name: "audio", map: mapAudioEvent },
  { name: "response.audio.delta", map: mapAudioEvent },
  { name: "assistant_audio_end", map: mapAssistantAudioEndCompleted },
  { name: "audio_done", map: mapAssistantAudioEndCompleted },
  { name: "audio_stopped", map: mapAssistantAudioEndCompleted },
  { name: "audio_interrupted", map: mapAssistantAudioEndInterrupted },
  { name: "response.completed", map: mapAssistantAudioEndCompleted },
  { name: "response_cancelled", map: mapAssistantAudioEndInterrupted },
  { name: "response.cancelled", map: mapAssistantAudioEndInterrupted },
  { name: "assistant_transcript_final", map: mapAssistantTranscriptFromPayload },
  { name: "agent_end", map: mapAssistantTranscriptFromAgentEnd },
  { name: "response.text.final", map: mapAssistantTranscriptFromPayload },
  { name: "user_transcript_final", map: mapUserTranscriptFromPayload },
  { name: "input_audio_transcription.final", map: mapUserTranscriptFromPayload },
  { name: "history_added", map: mapTranscriptFromHistory },
  { name: "item_update", map: mapTranscriptFromHistory },
  { name: "transport_event", map: mapTransportEvent },
  { name: "provider_unrecoverable", map: mapProviderError },
  { name: "transport.error", map: mapProviderError },
  { name: "error", map: mapProviderError }
]

function isFinalTranscriptEvent(event: SessionEvent): event is FinalTranscriptEvent {
  return event.type === "assistant-transcript-final" || event.type === "user-transcript-final"
}

function shouldEmitFinalTranscript(
  memoRef: Ref.Ref<FinalTranscriptMemo | undefined>,
  event: FinalTranscriptEvent
): Effect.Effect<boolean> {
  return Effect.sync(() => Date.now()).pipe(
    Effect.flatMap((now) =>
      Ref.modify(memoRef, (previous) => {
        if (
          previous &&
          previous.type === event.type &&
          previous.text === event.text &&
          now - previous.emittedAtMs <= FINAL_TRANSCRIPT_DEDUPE_WINDOW_MS
        ) {
          return [false, previous] as const
        }

        return [
          true,
          {
            type: event.type,
            text: event.text,
            emittedAtMs: now
          }
        ] as const
      })
    )
  )
}

function emitMappedEvent(params: {
  readonly runtime: Runtime.Runtime<never>
  readonly sourceEvent: string
  readonly event: SessionEvent
  readonly dedupeRef: Ref.Ref<FinalTranscriptMemo | undefined>
  readonly onEvent: (event: SessionEvent) => Effect.Effect<void>
}): void {
  const effect = Effect.gen(function* () {
    if (isFinalTranscriptEvent(params.event)) {
      const shouldEmit = yield* shouldEmitFinalTranscript(params.dedupeRef, params.event)
      if (!shouldEmit) {
        return
      }
    }

    yield* logDebugEvent(ServiceId.RealtimeAgent, "session.event.forwarded", {
      sourceEvent: params.sourceEvent,
      mappedType: params.event.type
    })

    yield* params.onEvent(params.event).pipe(
      Effect.catchAll((error) =>
        logErrorEvent(ServiceId.RealtimeAgent, "session.event.forward.failed", {
          sourceEvent: params.sourceEvent,
          mappedType: params.event.type,
          error: describeCause(error)
        })
      )
    )
  })

  Runtime.runFork(params.runtime, effect)
}

function emitTransportEventDebug(runtime: Runtime.Runtime<never>, payload: unknown): void {
  if (!isRecord(payload)) {
    return
  }

  const type = payload["type"]
  if (typeof type !== "string") {
    return
  }

  Runtime.runFork(
    runtime,
    logDebugEvent(ServiceId.RealtimeAgent, "session.transport.event", {
      transportEventType: type
    })
  )
}

function attachEventListeners(params: {
  readonly session: RealtimeSession<unknown>
  readonly runtime: Runtime.Runtime<never>
  readonly dedupeRef: Ref.Ref<FinalTranscriptMemo | undefined>
  readonly onEvent: (event: SessionEvent) => Effect.Effect<void>
}): Effect.Effect<() => void> {
  return Effect.sync(() => {
    const eventSource = params.session as unknown as EventSource
    const listeners: Array<Listener> = []

    for (const mapper of sessionEventMappers) {
      if (!eventSource.on) {
        continue
      }

      function handler(payload: unknown): void {
        if (mapper.name === "transport_event") {
          emitTransportEventDebug(params.runtime, payload)
        }

        const event = mapper.map(payload)
        if (!event) {
          return
        }

        emitMappedEvent({
          runtime: params.runtime,
          sourceEvent: mapper.name,
          event,
          dedupeRef: params.dedupeRef,
          onEvent: params.onEvent
        })
      }

      listeners.push({ name: mapper.name, handler })
      eventSource.on(mapper.name, handler)
    }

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
}

function sessionInvoke(
  session: RealtimeSession<unknown>,
  method: string,
  ...args: Array<unknown>
): Effect.Effect<void> {
  return Effect.sync(() => {
    const callable = (session as unknown as Record<string, unknown>)[method]
    if (typeof callable === "function") {
      ;(callable as (...params: Array<unknown>) => unknown).apply(session, args)
    }
  })
}

function sendAudioChunkWithFallback(
  session: RealtimeSession<unknown>,
  data: string
): Effect.Effect<void> {
  return Effect.gen(function* () {
    const dynamicSession = session as unknown as Record<string, unknown>
    const sendAudioChunkMethod = dynamicSession["sendAudioChunk"]

    if (typeof sendAudioChunkMethod === "function") {
      ;(sendAudioChunkMethod as (chunk: string) => void).call(session, data)
      yield* logDebugEvent(ServiceId.RealtimeAgent, "session.audio.sent", {
        transportMethod: "sendAudioChunk",
        base64Length: data.length
      })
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

      yield* logDebugEvent(ServiceId.RealtimeAgent, "session.audio.sent", {
        transportMethod: "sendAudio",
        byteLength: audio.byteLength
      })
      return
    }

    yield* logWarningEvent(ServiceId.RealtimeAgent, "session.audio.send.unavailable")
  })
}
