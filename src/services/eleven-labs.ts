import { Context, Effect, Layer } from "effect"

export interface ElevenLabsService {
  readonly startTts: (sessionId: string, text: string) => Effect.Effect<string>
  readonly stopTts: (sessionId: string, utteranceId: string) => Effect.Effect<void>
}

export class ElevenLabs extends Context.Tag("ElevenLabs")<ElevenLabs, ElevenLabsService>() {}

export const ElevenLabsLive = Layer.succeed(ElevenLabs, {
  startTts: () => Effect.succeed("placeholder-utterance"),
  stopTts: () => Effect.void
})
