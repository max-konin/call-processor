import { Effect, Schema } from "effect"
import { ProtocolError } from "./errors"

/**
 * Internal bus events exchanged between server services.
 *
 * This type intentionally does not use Effect Schema because it is not a wire protocol boundary.
 * Client/server wire messages are defined and validated via `ClientMessage` and `ServerMessage`.
 */
export type SessionEvent =
  | { readonly type: "text-delta"; readonly delta: string }
  | { readonly type: "text-done" }
  | { readonly type: "user-transcript-final"; readonly text: string }
  | { readonly type: "assistant-transcript-final"; readonly text: string }
  | { readonly type: "vad-speech-started" }
  | { readonly type: "provider-error"; readonly message: string }
  | { readonly type: "provider-unrecoverable"; readonly message: string }
  | { readonly type: "assistant-audio"; readonly data: string }
  | { readonly type: "assistant-audio-end"; readonly reason: "completed" | "interrupted" }
  | { readonly type: "interrupt-requested" }

export const SessionStartMessage = Schema.Struct({
  type: Schema.Literal("session-start"),
  sessionId: Schema.optional(Schema.String)
})

export const AudioChunkMessage = Schema.Struct({
  type: Schema.Literal("audio-chunk"),
  data: Schema.String
})

export const InterruptMessage = Schema.Struct({
  type: Schema.Literal("interrupt")
})

export const SessionEndMessage = Schema.Struct({
  type: Schema.Literal("session-end")
})

export const SessionAckMessage = Schema.Struct({
  type: Schema.Literal("session-ack"),
  sessionId: Schema.String
})

export const UserTranscriptMessage = Schema.Struct({
  type: Schema.Literal("user-transcript"),
  text: Schema.String,
  isFinal: Schema.Boolean
})

export const AssistantTranscriptMessage = Schema.Struct({
  type: Schema.Literal("assistant-transcript"),
  text: Schema.String
})

export const AssistantAudioMessage = Schema.Struct({
  type: Schema.Literal("assistant-audio"),
  data: Schema.String
})

export const AssistantAudioEndMessage = Schema.Struct({
  type: Schema.Literal("assistant-audio-end"),
  reason: Schema.optional(Schema.Union(Schema.Literal("completed"), Schema.Literal("interrupted")))
})

export const ErrorMessage = Schema.Struct({
  type: Schema.Literal("error"),
  code: Schema.String,
  message: Schema.String
})

export const SessionResumedMessage = Schema.Struct({
  type: Schema.Literal("session-resumed"),
  sessionId: Schema.String
})

export const SessionReadyMessage = Schema.Struct({
  type: Schema.Literal("session-ready"),
  sessionId: Schema.String
})

export const SessionExpiredMessage = Schema.Struct({
  type: Schema.Literal("session-expired"),
  reason: Schema.String
})

export const ClientMessage = Schema.Union(
  SessionStartMessage,
  AudioChunkMessage,
  InterruptMessage,
  SessionEndMessage
)

export const ServerMessage = Schema.Union(
  SessionAckMessage,
  UserTranscriptMessage,
  AssistantTranscriptMessage,
  AssistantAudioMessage,
  AssistantAudioEndMessage,
  ErrorMessage,
  SessionResumedMessage,
  SessionReadyMessage,
  SessionExpiredMessage
)

export type SessionStartMessage = typeof SessionStartMessage.Type
export type AudioChunkMessage = typeof AudioChunkMessage.Type
export type InterruptMessage = typeof InterruptMessage.Type
export type SessionEndMessage = typeof SessionEndMessage.Type

export type SessionAckMessage = typeof SessionAckMessage.Type
export type UserTranscriptMessage = typeof UserTranscriptMessage.Type
export type AssistantTranscriptMessage = typeof AssistantTranscriptMessage.Type
export type AssistantAudioMessage = typeof AssistantAudioMessage.Type
export type AssistantAudioEndMessage = typeof AssistantAudioEndMessage.Type
export type ErrorMessage = typeof ErrorMessage.Type
export type SessionResumedMessage = typeof SessionResumedMessage.Type
export type SessionReadyMessage = typeof SessionReadyMessage.Type
export type SessionExpiredMessage = typeof SessionExpiredMessage.Type

export type ClientMessage = typeof ClientMessage.Type
export type ServerMessage = typeof ServerMessage.Type

export function validateClientMessage(input: unknown): Effect.Effect<ClientMessage, ProtocolError> {
  return Schema.decodeUnknown(ClientMessage)(input).pipe(
    Effect.mapError(
      (error) =>
        new ProtocolError({ message: `Invalid client message: ${String(error)}`, raw: input })
    )
  )
}
