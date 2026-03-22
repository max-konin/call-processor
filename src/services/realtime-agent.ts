import type {
  RealtimeAgent as OpenAIRealtimeAgent,
  RealtimeSession,
  RealtimeSessionConnectOptions,
  RealtimeSessionOptions,
  RealtimeTransportLayer
} from "@openai/agents/realtime"
import { Context, Effect, Layer } from "effect"
import { AppConfigService } from "../config/app-config"
import { ConnectionError } from "../protocol/errors"

export interface RealtimeAgentService {
  readonly createSession: (
    sessionId: string
  ) => Effect.Effect<RealtimeSession<unknown>, ConnectionError>
  readonly destroySession: (session: RealtimeSession<unknown>) => Effect.Effect<void>
}

export class RealtimeAgent extends Context.Tag("RealtimeAgent")<
  RealtimeAgent,
  RealtimeAgentService
>() {}

interface RealtimeAgentServiceOptions {
  readonly openAiApiKey: string
  readonly transportFactory?: () => RealtimeTransportLayer
  readonly sessionFactory?: (
    options: Partial<RealtimeSessionOptions<unknown>>
  ) => RealtimeSession<unknown>
}

export const makeRealtimeAgentService = (
  options: RealtimeAgentServiceOptions
): RealtimeAgentService => {
  let cachedAgent: OpenAIRealtimeAgent<unknown> | null = null

  const getDefaultSession = async (): Promise<RealtimeSession<unknown>> => {
    const realtime = await import("@openai/agents/realtime")

    if (!cachedAgent) {
      cachedAgent = new realtime.RealtimeAgent({
        name: "upfirst-assistant",
        instructions: "You are a helpful voice assistant."
      })
    }

    return new realtime.RealtimeSession(cachedAgent, {
      apiKey: options.openAiApiKey,
      transport: options.transportFactory ? options.transportFactory() : "websocket"
    })
  }

  return {
    createSession: (sessionId) =>
      Effect.tryPromise({
        try: async () => {
          const session = options.sessionFactory
            ? options.sessionFactory({
                apiKey: options.openAiApiKey,
                transport: options.transportFactory ? options.transportFactory() : "websocket"
              })
            : await getDefaultSession()

          const connectOptions: RealtimeSessionConnectOptions = {
            apiKey: options.openAiApiKey
          }
          await session.connect(connectOptions)
          return session
        },
        catch: (cause) => new ConnectionError({ sessionId, cause })
      }).pipe(
        Effect.annotateLogs("service", "RealtimeAgent"),
        Effect.annotateLogs("sessionId", sessionId)
      ),
    destroySession: (session) =>
      Effect.sync(() => session.close()).pipe(Effect.annotateLogs("service", "RealtimeAgent"))
  }
}

export const RealtimeAgentLive = Layer.effect(
  RealtimeAgent,
  Effect.gen(function* () {
    const config = yield* AppConfigService
    return makeRealtimeAgentService({ openAiApiKey: config.openAiApiKey })
  })
)
