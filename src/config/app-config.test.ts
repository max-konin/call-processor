import { describe, expect, it } from "bun:test"
import { ConfigProvider, Effect, Either } from "effect"
import { AppConfigLive, AppConfigService } from "./app-config"

describe("AppConfig", () => {
  it("loads OPENAI_API_KEY and PORT from config provider", async () => {
    const provider = ConfigProvider.fromMap(
      new Map([
        ["OPENAI_API_KEY", "test-key"],
        ["ELEVENLABS_API_KEY", "eleven-key"],
        ["ELEVENLABS_VOICE_ID", "voice-123"],
        ["PORT", "9000"],
        ["SESSION_RECORDINGS_ROOT", "/tmp/recordings"]
      ])
    )

    const program = Effect.gen(function* () {
      return yield* AppConfigService
    }).pipe(Effect.provide(AppConfigLive), Effect.withConfigProvider(provider))

    const config = await Effect.runPromise(program)

    expect(config.openAiApiKey).toBe("test-key")
    expect(config.elevenLabsApiKey).toBe("eleven-key")
    expect(config.elevenLabsVoiceId).toBe("voice-123")
    expect(config.elevenLabsModelId).toBe("eleven_turbo_v2_5")
    expect(config.port).toBe(9000)
    expect(config.recordingsRoot).toBe("/tmp/recordings")
  })

  it("fails when OPENAI_API_KEY is missing", async () => {
    const provider = ConfigProvider.fromMap(
      new Map([
        ["PORT", "9000"],
        ["ELEVENLABS_API_KEY", "eleven-key"],
        ["ELEVENLABS_VOICE_ID", "voice-123"]
      ])
    )

    const program = Effect.gen(function* () {
      return yield* AppConfigService
    }).pipe(Effect.provide(AppConfigLive), Effect.withConfigProvider(provider))

    const result = await Effect.runPromise(Effect.either(program))

    expect(Either.isLeft(result)).toBe(true)
  })

  it("defaults PORT to 8080 when not set", async () => {
    const provider = ConfigProvider.fromMap(
      new Map([
        ["OPENAI_API_KEY", "test-key"],
        ["ELEVENLABS_API_KEY", "eleven-key"],
        ["ELEVENLABS_VOICE_ID", "voice-123"]
      ])
    )

    const program = Effect.gen(function* () {
      return yield* AppConfigService
    }).pipe(Effect.provide(AppConfigLive), Effect.withConfigProvider(provider))

    const config = await Effect.runPromise(program)

    expect(config.port).toBe(8080)
    expect(config.recordingsRoot).toBe(".data/session-audio")
  })

  it("uses configured SESSION_RECORDINGS_ROOT when provided", async () => {
    const provider = ConfigProvider.fromMap(
      new Map([
        ["OPENAI_API_KEY", "test-key"],
        ["ELEVENLABS_API_KEY", "eleven-key"],
        ["ELEVENLABS_VOICE_ID", "voice-123"],
        ["SESSION_RECORDINGS_ROOT", "./fixtures/recordings"]
      ])
    )

    const program = Effect.gen(function* () {
      return yield* AppConfigService
    }).pipe(Effect.provide(AppConfigLive), Effect.withConfigProvider(provider))

    const config = await Effect.runPromise(program)

    expect(config.recordingsRoot).toBe("./fixtures/recordings")
  })
})
