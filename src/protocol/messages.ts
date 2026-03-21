import { Schema } from "effect"

export const SessionStartSchema = Schema.Struct({
  type: Schema.Literal("session-start"),
  sessionId: Schema.String
})

export const AudioChunkSchema = Schema.Struct({
  type: Schema.Literal("audio-chunk"),
  sessionId: Schema.String,
  audioBase64: Schema.String
})

export const VadStartSchema = Schema.Struct({
  type: Schema.Literal("vad-start"),
  sessionId: Schema.String
})

export const VadEndSchema = Schema.Struct({
  type: Schema.Literal("vad-end"),
  sessionId: Schema.String
})

export const BargeInSchema = Schema.Struct({
  type: Schema.Literal("barge-in"),
  sessionId: Schema.String
})

export const ClientMessageSchema = Schema.Union(
  SessionStartSchema,
  AudioChunkSchema,
  VadStartSchema,
  VadEndSchema,
  BargeInSchema
)

export type ClientMessage = typeof ClientMessageSchema.Type

export const SessionAckSchema = Schema.Struct({
  type: Schema.Literal("session-ack"),
  sessionId: Schema.String
})

export const TranscriptSchema = Schema.Struct({
  type: Schema.Literal("transcript"),
  sessionId: Schema.String,
  text: Schema.String,
  isFinal: Schema.Boolean
})

export const AssistantThinkingSchema = Schema.Struct({
  type: Schema.Literal("assistant-thinking"),
  sessionId: Schema.String
})

export const TtsStartSchema = Schema.Struct({
  type: Schema.Literal("tts-start"),
  sessionId: Schema.String,
  utteranceId: Schema.String
})

export const TtsChunkSchema = Schema.Struct({
  type: Schema.Literal("tts-chunk"),
  sessionId: Schema.String,
  utteranceId: Schema.String,
  audioBase64: Schema.String
})

export const TtsStopSchema = Schema.Struct({
  type: Schema.Literal("tts-stop"),
  sessionId: Schema.String,
  utteranceId: Schema.String
})

export const ErrorSchema = Schema.Struct({
  type: Schema.Literal("error"),
  sessionId: Schema.String,
  message: Schema.String
})

export const ServerMessageSchema = Schema.Union(
  SessionAckSchema,
  TranscriptSchema,
  AssistantThinkingSchema,
  TtsStartSchema,
  TtsChunkSchema,
  TtsStopSchema,
  ErrorSchema
)

export type ServerMessage = typeof ServerMessageSchema.Type
