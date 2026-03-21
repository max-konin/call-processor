import { Context, Effect, Layer } from "effect"

export interface DeepgramService {
  readonly startStream: (sessionId: string) => Effect.Effect<void>
  readonly sendAudioChunk: (sessionId: string, audioBase64: string) => Effect.Effect<void>
  readonly stopStream: (sessionId: string) => Effect.Effect<void>
}

export class Deepgram extends Context.Tag("Deepgram")<Deepgram, DeepgramService>() {}

export const DeepgramLive = Layer.succeed(Deepgram, {
  startStream: () => Effect.void,
  sendAudioChunk: () => Effect.void,
  stopStream: () => Effect.void
})
