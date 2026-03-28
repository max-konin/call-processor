import { describe, expect, it } from "bun:test"
import { Effect, Fiber, Stream } from "effect"
import { SessionEventBus, SessionEventBusLive } from "./session-event-bus"

describe("SessionEventBus", () => {
  it("publishes and streams events per session", async () => {
    const result = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const bus = yield* SessionEventBus
          const stream = yield* bus.stream("session-1")

          const consumer = yield* stream.pipe(Stream.take(2), Stream.runCollect, Effect.fork)

          yield* Effect.forEach([0, 1, 2], () =>
            Effect.gen(function* () {
              yield* Effect.yieldNow()
              yield* bus.publish("session-1", { type: "text-delta", delta: "hello" })
              yield* bus.publish("session-1", { type: "text-delta", delta: " world" })
            })
          )

          return yield* Fiber.join(consumer)
        }).pipe(Effect.provide(SessionEventBusLive))
      )
    )

    const events = Array.from(result)
    expect(events).toEqual([
      { type: "text-delta", delta: "hello" },
      { type: "text-delta", delta: " world" }
    ])
  })

  it("isolates events across session streams", async () => {
    const count = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const bus = yield* SessionEventBus
          const stream = yield* bus.stream("session-a")

          const consumer = yield* stream.pipe(Stream.take(1), Stream.runCount, Effect.fork)

          yield* Effect.forEach([0, 1, 2], () =>
            Effect.gen(function* () {
              yield* Effect.yieldNow()
              yield* bus.publish("session-b", { type: "text-delta", delta: "ignore" })
              yield* bus.publish("session-a", { type: "text-delta", delta: "consume" })
            })
          )

          return yield* Fiber.join(consumer)
        }).pipe(Effect.provide(SessionEventBusLive))
      )
    )

    expect(Number(count)).toBe(1)
  })
})
