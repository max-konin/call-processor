import { Context, Effect, Layer } from "effect"

export interface ChatMessage {
  readonly role: "system" | "user" | "assistant"
  readonly content: string
}

export interface OpenAIService {
  readonly complete: (history: ReadonlyArray<ChatMessage>) => Effect.Effect<string>
}

export class OpenAI extends Context.Tag("OpenAI")<OpenAI, OpenAIService>() {}

export const OpenAILive = Layer.succeed(OpenAI, {
  complete: () => Effect.succeed("placeholder-response")
})
