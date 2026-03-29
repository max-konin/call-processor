import { Context, Effect, Layer, PubSub, Stream, SynchronizedRef } from "effect"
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

export const SessionEventBusLive = Layer.scoped(
  SessionEventBus,
  Effect.gen(function* () {
    const busesRef = yield* SynchronizedRef.make(new Map<string, PubSub.PubSub<SessionEvent>>())

    yield* Effect.addFinalizer(() =>
      SynchronizedRef.getAndSet(busesRef, new Map()).pipe(
        Effect.flatMap((buses) =>
          Effect.forEach(
            buses.values(),
            (bus: PubSub.PubSub<SessionEvent>) => PubSub.shutdown(bus),
            { discard: true }
          )
        )
      )
    )

    function ensureBus(sessionId: string): Effect.Effect<PubSub.PubSub<SessionEvent>> {
      return SynchronizedRef.modifyEffect(busesRef, (buses) => {
        const existing = buses.get(sessionId)
        if (existing) {
          return Effect.succeed<
            [PubSub.PubSub<SessionEvent>, Map<string, PubSub.PubSub<SessionEvent>>]
          >([existing, buses])
        }

        return PubSub.unbounded<SessionEvent>().pipe(
          Effect.map((created) => {
            const next = new Map(buses)
            next.set(sessionId, created)
            return [created, next] as const
          })
        )
      })
    }

    const publish: SessionEventBusService["publish"] = (sessionId, event) =>
      ensureBus(sessionId).pipe(Effect.flatMap((bus) => PubSub.publish(bus, event)))

    const stream: SessionEventBusService["stream"] = (sessionId) =>
      ensureBus(sessionId).pipe(Effect.map((bus) => Stream.fromPubSub(bus)))

    const removeSession: SessionEventBusService["removeSession"] = (sessionId) =>
      Effect.gen(function* () {
        const removed = yield* SynchronizedRef.modify(busesRef, (buses) => {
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
