import { Config, Context, Layer } from "effect"

export interface AppConfig {
  readonly port: number
  readonly openAiApiKey: string
}

export class AppConfigService extends Context.Tag("AppConfigService")<
  AppConfigService,
  AppConfig
>() {}

export const AppConfigLive = Layer.effect(AppConfigService, appConfig())

function appConfig() {
  return Config.all({
    port: Config.withDefault(Config.integer("PORT"), 8080),
    openAiApiKey: Config.string("OPENAI_API_KEY")
  })
}
