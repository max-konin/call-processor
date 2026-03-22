import { describe, expect, it } from "bun:test"
import { ConfigProvider, Effect, Either } from "effect"
import { AppConfigLive, AppConfigService } from "./app-config"

describe("AppConfig", () => {
  it("loads OPENAI_API_KEY and PORT from config provider", async () => {
    const provider = ConfigProvider.fromMap(
      new Map([
        ["OPENAI_API_KEY", "test-key"],
        ["PORT", "9000"]
      ])
    )

    const program = Effect.gen(function* () {
      return yield* AppConfigService
    }).pipe(Effect.provide(AppConfigLive), Effect.withConfigProvider(provider))

    const config = await Effect.runPromise(program)

    expect(config.openAiApiKey).toBe("test-key")
    expect(config.port).toBe(9000)
  })

  it("fails when OPENAI_API_KEY is missing", async () => {
    const provider = ConfigProvider.fromMap(new Map([["PORT", "9000"]]))

    const program = Effect.gen(function* () {
      return yield* AppConfigService
    }).pipe(Effect.provide(AppConfigLive), Effect.withConfigProvider(provider))

    const result = await Effect.runPromise(Effect.either(program))

    expect(Either.isLeft(result)).toBe(true)
  })

  it("defaults PORT to 8080 when not set", async () => {
    const provider = ConfigProvider.fromMap(new Map([["OPENAI_API_KEY", "test-key"]]))

    const program = Effect.gen(function* () {
      return yield* AppConfigService
    }).pipe(Effect.provide(AppConfigLive), Effect.withConfigProvider(provider))

    const config = await Effect.runPromise(program)

    expect(config.port).toBe(8080)
  })
})
