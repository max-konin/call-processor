import { Context, Effect, Layer, PubSub, Ref, Stream } from "effect"
import type { SessionEvent } from "../protocol/messages"

export interface SessionEventBusService {
  readonly publish: (sessionId: string, event: SessionEvent) => Effect.Effect<void>
  readonly stream: (sessionId: string) => Effect.Effect<Stream.Stream<SessionEvent>>
  readonly removeSession: (sessionId: string) => Effect.Effect<void>
}

export class SessionEventBus extends Context.Tag("SessionEventBus")<
  SessionEventBus,
  SessionEventBusService
>() {}

export const SessionEventBusLive = Layer.effect(
  SessionEventBus,
  Effect.gen(function* () {
    const busesRef = yield* Ref.make(new Map<string, PubSub.PubSub<SessionEvent>>())

    function ensureBus(sessionId: string): Effect.Effect<PubSub.PubSub<SessionEvent>> {
      return Effect.gen(function* () {
        const existing = yield* Ref.get(busesRef).pipe(Effect.map((buses) => buses.get(sessionId)))
        if (existing) {
          return existing
        }

        const created = yield* PubSub.unbounded<SessionEvent>()
        yield* Ref.update(busesRef, (buses) => {
          const next = new Map(buses)
          next.set(sessionId, created)
          return next
        })
        return created
      })
    }

    const publish: SessionEventBusService["publish"] = (sessionId, event) =>
      ensureBus(sessionId).pipe(Effect.flatMap((bus) => PubSub.publish(bus, event)))

    const stream: SessionEventBusService["stream"] = (sessionId) =>
      ensureBus(sessionId).pipe(Effect.map((bus) => Stream.fromPubSub(bus)))

    const removeSession: SessionEventBusService["removeSession"] = (sessionId) =>
      Effect.gen(function* () {
        const removed = yield* Ref.modify(busesRef, (buses) => {
          const bus = buses.get(sessionId)
          if (!bus) {
            return [null, buses] as const
          }

          const next = new Map(buses)
          next.delete(sessionId)
          return [bus, next] as const
        })

        if (removed) {
          yield* PubSub.shutdown(removed)
        }
      })

    return {
      publish,
      stream,
      removeSession
    }
  })
)
