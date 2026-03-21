import { Context, Effect, Layer, Ref } from "effect"
import type { ChatMessage } from "./open-ai"

export interface ConversationManagerService {
  readonly addUserMessage: (sessionId: string, content: string) => Effect.Effect<void>
  readonly addAssistantMessage: (sessionId: string, content: string) => Effect.Effect<void>
  readonly getHistory: (sessionId: string) => Effect.Effect<ReadonlyArray<ChatMessage>>
  readonly handleBargeIn: (sessionId: string) => Effect.Effect<void>
}

export class ConversationManager extends Context.Tag("ConversationManager")<
  ConversationManager,
  ConversationManagerService
>() {}

type Store = Record<string, ReadonlyArray<ChatMessage>>

const makeConversationManager = Effect.gen(function* () {
  const ref = yield* Ref.make<Store>({})

  const append = (sessionId: string, role: ChatMessage["role"], content: string) =>
    Ref.update(ref, (state) => ({
      ...state,
      [sessionId]: [...(state[sessionId] ?? []), { role, content }]
    }))

  const service: ConversationManagerService = {
    addUserMessage: (sessionId, content) => append(sessionId, "user", content),
    addAssistantMessage: (sessionId, content) => append(sessionId, "assistant", content),
    getHistory: (sessionId) =>
      Effect.map(Ref.get(ref), (state) => {
        return state[sessionId] ?? []
      }),
    handleBargeIn: () => Effect.void
  }

  return service
})

export const ConversationManagerLive = Layer.effect(ConversationManager, makeConversationManager)
