import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { describe, expect, it } from "bun:test"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Effect, Either, Layer } from "effect"
import { AppConfigService, type AppConfig } from "../config/app-config"
import { createTempDirectory, encodePcm16Samples, removeDirectory } from "../testing/helpers"
import { SessionAudioStore, SessionAudioStoreLive } from "./session-audio-store"
import type { SessionAudioStoreService } from "./session-audio-store"

function withSessionAudioStore(
  recordingsRoot: string,
  run: (service: SessionAudioStoreService) => Effect.Effect<unknown, unknown>
) {
  const appConfig: AppConfig = {
    port: 8080,
    openAiApiKey: "test-key",
    elevenLabsApiKey: "test-eleven-key",
    elevenLabsVoiceId: "test-voice",
    elevenLabsModelId: "eleven_turbo_v2_5",
    recordingsRoot
  }

  const layer = SessionAudioStoreLive.pipe(
    Layer.provide(Layer.mergeAll(Layer.succeed(AppConfigService, appConfig), BunFileSystem.layer))
  )

  return Effect.gen(function* () {
    const store = yield* SessionAudioStore
    return yield* run(store)
  }).pipe(Effect.provide(layer))
}

describe("SessionAudioStore", () => {
  it("creates per-session folder and metadata on initialization", async () => {
    const root = createTempDirectory("session-audio-store-")

    try {
      const sessionId = "session/needs:safe?mapping"

      await Effect.runPromise(
        withSessionAudioStore(root, (store) => store.initializeSession(sessionId))
      )

      const safeSessionKey = encodeURIComponent(sessionId)
      const sessionDir = join(root, safeSessionKey)
      expect(existsSync(sessionDir)).toBe(true)
      expect(existsSync(join(sessionDir, "metadata.json"))).toBe(true)
    } finally {
      removeDirectory(root)
    }
  })

  it("persists inbound and outbound PCM files when audio exists", async () => {
    const root = createTempDirectory("session-audio-store-")

    try {
      const sessionId = "session-a"
      const inbound = encodePcm16Samples([0, 1200, -1200])
      const outbound = encodePcm16Samples([300, -300, 0, 600])

      await Effect.runPromise(
        withSessionAudioStore(root, (store) =>
          Effect.gen(function* () {
            yield* store.initializeSession(sessionId)
            yield* store.appendInboundAudio(sessionId, inbound)
            yield* store.appendOutboundAudio(sessionId, outbound)
            yield* store.finalizeSession(sessionId, "session-end")
          })
        )
      )

      const sessionDir = join(root, encodeURIComponent(sessionId))
      const inboundPcm = join(sessionDir, "inbound.pcm")
      const outboundPcm = join(sessionDir, "outbound.pcm")
      expect(existsSync(inboundPcm)).toBe(true)
      expect(existsSync(outboundPcm)).toBe(true)

      const inboundFile = readFileSync(inboundPcm)
      expect(inboundFile.byteLength).toBe(6)
    } finally {
      removeDirectory(root)
    }
  })

  it("does not emit zero-byte PCM files for empty directions", async () => {
    const root = createTempDirectory("session-audio-store-")

    try {
      const sessionId = "session-empty-outbound"
      const inbound = encodePcm16Samples([200, -200])

      await Effect.runPromise(
        withSessionAudioStore(root, (store) =>
          Effect.gen(function* () {
            yield* store.initializeSession(sessionId)
            yield* store.appendInboundAudio(sessionId, inbound)
            yield* store.finalizeSession(sessionId, "session-end")
          })
        )
      )

      const sessionDir = join(root, encodeURIComponent(sessionId))
      expect(existsSync(join(sessionDir, "inbound.pcm"))).toBe(true)
      expect(existsSync(join(sessionDir, "outbound.pcm"))).toBe(false)
    } finally {
      removeDirectory(root)
    }
  })

  it("writes deterministic metadata mapping and finalization reason", async () => {
    const root = createTempDirectory("session-audio-store-")

    try {
      const sessionId = "session:deterministic?"
      const inbound = encodePcm16Samples([100, 200])

      await Effect.runPromise(
        withSessionAudioStore(root, (store) =>
          Effect.gen(function* () {
            yield* store.initializeSession(sessionId)
            yield* store.appendInboundAudio(sessionId, inbound)
            yield* store.finalizeSession(sessionId, "provider-failure")
          })
        )
      )

      const safeSessionKey = encodeURIComponent(sessionId)
      const metadataPath = join(root, safeSessionKey, "metadata.json")
      const metadata = JSON.parse(readFileSync(metadataPath, "utf8")) as {
        sessionId: string
        safeSessionKey: string
        finalizationReason: string | null
      }

      expect(metadata.sessionId).toBe(sessionId)
      expect(metadata.safeSessionKey).toBe(safeSessionKey)
      expect(metadata.finalizationReason).toBe("provider-failure")
    } finally {
      removeDirectory(root)
    }
  })

  it("rejects recording roots under public directory", async () => {
    const root = join(process.cwd(), "public", "recordings")

    const result = await Effect.runPromise(
      Effect.either(
        withSessionAudioStore(root, (store) => store.initializeSession("session-under-public"))
      )
    )

    expect(Either.isLeft(result)).toBe(true)
  })
})
