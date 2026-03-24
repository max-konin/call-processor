import { Context, Effect, Layer, Ref } from "effect"
import { logDebugEvent, logInfoEvent, ServiceId } from "../observability/logging"

export type TranscriptSpeaker = "user" | "assistant"

export interface TranscriptEntry {
  readonly sessionId: string
  readonly speaker: TranscriptSpeaker
  readonly text: string
  readonly createdAt: number
  readonly responseId?: string
}

export interface TranscriptStoreService {
  readonly append: (entry: TranscriptEntry) => Effect.Effect<void>
  readonly list: (sessionId: string) => Effect.Effect<ReadonlyArray<TranscriptEntry>>
  readonly clear: (sessionId: string) => Effect.Effect<void>
}

export class TranscriptStore extends Context.Tag("TranscriptStore")<
  TranscriptStore,
  TranscriptStoreService
>() {}

export const TranscriptStoreLive = Layer.effect(
  TranscriptStore,
  Effect.gen(function* () {
    const transcriptsRef = yield* Ref.make(new Map<string, ReadonlyArray<TranscriptEntry>>())

    const append: TranscriptStoreService["append"] = (entry) =>
      Effect.gen(function* () {
        const text = entry.text.trim()
        if (text.length === 0) {
          return
        }

        const normalizedEntry: TranscriptEntry = {
          ...entry,
          text
        }

        yield* Ref.update(transcriptsRef, (transcripts) => {
          const next = new Map(transcripts)
          const existing = next.get(entry.sessionId) ?? []
          next.set(entry.sessionId, [...existing, normalizedEntry])
          return next
        })

        yield* logDebugEvent(ServiceId.TranscriptStore, "transcript.final.appended", {
          sessionId: entry.sessionId,
          speaker: entry.speaker,
          textLength: text.length
        })
      })

    const list: TranscriptStoreService["list"] = (sessionId) =>
      Effect.gen(function* () {
        const transcripts = yield* Ref.get(transcriptsRef)
        return transcripts.get(sessionId) ?? []
      })

    const clear: TranscriptStoreService["clear"] = (sessionId) =>
      Effect.gen(function* () {
        yield* Ref.update(transcriptsRef, (transcripts) => {
          if (!transcripts.has(sessionId)) {
            return transcripts
          }
          const next = new Map(transcripts)
          next.delete(sessionId)
          return next
        })

        yield* logEvent("transcript.cleared", sessionId)
      })

    return {
      append,
      list,
      clear
    }
  })
)

function logEvent(
  event: string,
  sessionId: string,
  extra: Readonly<Record<string, unknown>> = {}
): Effect.Effect<void> {
  return logInfoEvent(ServiceId.TranscriptStore, event, { sessionId, ...extra })
}
