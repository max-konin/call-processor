import { Config, Context, Layer } from "effect"

export interface AppConfig {
  readonly port: string
  readonly openAiApiKey: string
  readonly openAiModel: string
  readonly deepgramApiKey: string
  readonly deepgramModel: string
  readonly elevenLabsApiKey: string
  readonly elevenLabsModelId: string
  readonly elevenLabsVoiceId: string
}

export class AppConfigService extends Context.Tag("AppConfigService")<
  AppConfigService,
  AppConfig
>() {}

const appConfig = Config.all({
  port: Config.string("PORT"),
  openAiApiKey: Config.string("OPENAI_API_KEY"),
  openAiModel: Config.string("OPENAI_MODEL"),
  deepgramApiKey: Config.string("DEEPGRAM_API_KEY"),
  deepgramModel: Config.string("DEEPGRAM_MODEL"),
  elevenLabsApiKey: Config.string("ELEVENLABS_API_KEY"),
  elevenLabsModelId: Config.string("ELEVENLABS_MODEL_ID"),
  elevenLabsVoiceId: Config.string("ELEVENLABS_VOICE_ID")
})

export const AppConfigLive = Layer.effect(AppConfigService, appConfig)
