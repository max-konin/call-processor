import { Config, Context, Layer } from "effect"

export interface AppConfig {
  readonly port: number
  readonly openAiApiKey: string
  readonly elevenLabsApiKey: string
  readonly elevenLabsVoiceId: string
  readonly elevenLabsModelId: string
  readonly recordingsRoot: string
}

export class AppConfigService extends Context.Tag("AppConfigService")<
  AppConfigService,
  AppConfig
>() {}

export const AppConfigLive = Layer.effect(AppConfigService, appConfig())

function appConfig() {
  return Config.all({
    port: Config.withDefault(Config.integer("PORT"), 8080),
    openAiApiKey: Config.string("OPENAI_API_KEY"),
    elevenLabsApiKey: Config.string("ELEVENLABS_API_KEY"),
    elevenLabsVoiceId: Config.string("ELEVENLABS_VOICE_ID"),
    elevenLabsModelId: Config.withDefault(
      Config.string("ELEVENLABS_MODEL_ID"),
      "eleven_turbo_v2_5"
    ),
    recordingsRoot: Config.withDefault(
      Config.string("SESSION_RECORDINGS_ROOT"),
      ".data/session-audio"
    )
  })
}
