import { describe, expect, it } from "bun:test"
import { Effect, Fiber, Stream } from "effect"
import type { RealtimeSession } from "@openai/agents-realtime"
import { RealtimeAgent, type RealtimeAgentService } from "./realtime-agent"
import { SessionManager, type SessionManagerService } from "./session-manager"
import { SessionEventBus, SessionEventBusLive } from "./session-event-bus"
import { TtsProvider, type TtsProviderService } from "./tts-provider"
import { InterruptCoordinator, InterruptCoordinatorLive } from "./interrupt-coordinator"

describe("InterruptCoordinator", () => {
  it("interrupts providers and emits interrupted audio-end", async () => {
    const fakeSession = {} as RealtimeSession<unknown>
    let interruptCalls = 0
    let ttsInterruptCalls = 0

    const realtimeAgentMock: RealtimeAgentService = {
      createSession: () => Effect.succeed(fakeSession),
      destroySession: () => Effect.void,
      sendAudioChunk: () => Effect.void,
      interrupt: () =>
        Effect.sync(() => {
          interruptCalls += 1
        }),
      eventStream: () => Stream.empty
    }

    const sessionManagerMock: SessionManagerService = {
      create: () => Effect.die("not used"),
      get: () => Effect.die("not used"),
      getRealtimeSession: () => Effect.succeed(fakeSession),
      bindClient: () => Effect.die("not used"),
      resume: () => Effect.die("not used"),
      destroy: () => Effect.die("not used"),
      onClientDisconnect: () => Effect.die("not used")
    }

    const ttsProviderMock: TtsProviderService = {
      connect: () => Effect.void,
      disconnect: () => Effect.void,
      stream: () => Effect.succeed(Stream.empty),
      sendTextDelta: () => Effect.void,
      flush: () => Effect.void,
      interrupt: () =>
        Effect.sync(() => {
          ttsInterruptCalls += 1
        })
    }

    const program = Effect.gen(function* () {
      const bus = yield* SessionEventBus
      const events = yield* bus.stream("session-1")
      const collector = yield* events.pipe(Stream.take(2), Stream.runCollect, Effect.fork)
      yield* Effect.yieldNow()

      const coordinator = yield* InterruptCoordinator
      yield* Effect.forEach([0, 1, 2], () =>
        coordinator.interrupt("session-1").pipe(Effect.zipRight(Effect.yieldNow()))
      )

      const chunk = yield* Fiber.join(collector)

      return Array.from(chunk)
    }).pipe(
      Effect.provide(InterruptCoordinatorLive),
      Effect.provideService(TtsProvider, ttsProviderMock),
      Effect.provideService(SessionManager, sessionManagerMock),
      Effect.provideService(RealtimeAgent, realtimeAgentMock),
      Effect.provide(SessionEventBusLive)
    )

    const events = await Effect.runPromise(program as Effect.Effect<Array<unknown>, never, never>)
    expect(interruptCalls).toBeGreaterThanOrEqual(1)
    expect(ttsInterruptCalls).toBeGreaterThanOrEqual(1)
    expect(events[0]).toEqual({ type: "interrupt-requested" })
    expect(events[1]).toEqual({ type: "assistant-audio-end", reason: "interrupted" })
  })
})
