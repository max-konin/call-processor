import { describe, expect, it } from "bun:test"
import { Effect } from "effect"
import { TranscriptStore, TranscriptStoreLive } from "./transcript-store"

describe("TranscriptStore", () => {
  it("stores finalized transcript entries in append order", async () => {
    const program = Effect.gen(function* () {
      const store = yield* TranscriptStore
      yield* store.append({
        sessionId: "s1",
        speaker: "user",
        text: "hello",
        createdAt: 1
      })
      yield* store.append({
        sessionId: "s1",
        speaker: "assistant",
        text: "hi there",
        createdAt: 2
      })
      return yield* store.list("s1")
    }).pipe(Effect.provide(TranscriptStoreLive))

    const entries = await Effect.runPromise(program)

    expect(entries).toHaveLength(2)
    expect(entries[0]?.speaker).toBe("user")
    expect(entries[1]?.speaker).toBe("assistant")
  })

  it("does not store empty or whitespace transcripts", async () => {
    const program = Effect.gen(function* () {
      const store = yield* TranscriptStore
      yield* store.append({
        sessionId: "s1",
        speaker: "assistant",
        text: "   ",
        createdAt: 1
      })
      return yield* store.list("s1")
    }).pipe(Effect.provide(TranscriptStoreLive))

    const entries = await Effect.runPromise(program)
    expect(entries).toHaveLength(0)
  })

  it("isolates transcript history by session", async () => {
    const program = Effect.gen(function* () {
      const store = yield* TranscriptStore
      yield* store.append({
        sessionId: "s1",
        speaker: "user",
        text: "alpha",
        createdAt: 1
      })
      yield* store.append({
        sessionId: "s2",
        speaker: "assistant",
        text: "beta",
        createdAt: 2
      })
      const s1 = yield* store.list("s1")
      const s2 = yield* store.list("s2")
      return { s1, s2 }
    }).pipe(Effect.provide(TranscriptStoreLive))

    const { s1, s2 } = await Effect.runPromise(program)
    expect(s1).toHaveLength(1)
    expect(s1[0]?.text).toBe("alpha")
    expect(s2).toHaveLength(1)
    expect(s2[0]?.text).toBe("beta")
  })

  it("clears transcript history for a session", async () => {
    const program = Effect.gen(function* () {
      const store = yield* TranscriptStore
      yield* store.append({
        sessionId: "s1",
        speaker: "user",
        text: "hello",
        createdAt: 1
      })
      yield* store.clear("s1")
      return yield* store.list("s1")
    }).pipe(Effect.provide(TranscriptStoreLive))

    const entries = await Effect.runPromise(program)
    expect(entries).toHaveLength(0)
  })
})
