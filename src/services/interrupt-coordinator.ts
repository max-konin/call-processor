import { Context, Effect, Layer } from "effect"
import { SessionManager } from "./session-manager"
import { SessionEventBus } from "./session-event-bus"
import { RealtimeAgent } from "./realtime-agent"
import { TtsProvider, type TtsProviderConnectError } from "./tts-provider"

export interface InterruptCoordinatorService {
  readonly interrupt: (sessionId: string) => Effect.Effect<void, TtsProviderConnectError>
}

export class InterruptCoordinator extends Context.Tag("InterruptCoordinator")<
  InterruptCoordinator,
  InterruptCoordinatorService
>() {}

export const InterruptCoordinatorLive = Layer.effect(
  InterruptCoordinator,
  Effect.gen(function* () {
    const sessionManager = yield* SessionManager
    const realtimeAgent = yield* RealtimeAgent
    const ttsProvider = yield* TtsProvider
    const eventBus = yield* SessionEventBus

    const interrupt: InterruptCoordinatorService["interrupt"] = (sessionId) =>
      Effect.gen(function* () {
        yield* eventBus.publish(sessionId, { type: "interrupt-requested" })

        yield* sessionManager.getRealtimeSession(sessionId).pipe(
          Effect.matchEffect({
            onFailure: () => Effect.void,
            onSuccess: (session) => realtimeAgent.interrupt(session)
          })
        )
        yield* ttsProvider.interrupt(sessionId)

        yield* eventBus.publish(sessionId, {
          type: "assistant-audio-end",
          reason: "interrupted"
        })
      })

    return {
      interrupt
    }
  })
)
