import { Context, Effect, Layer } from "effect"
import type { ServerMessage } from "../protocol/messages"

export interface WebSocketService {
  readonly send: (sessionId: string, message: ServerMessage) => Effect.Effect<void>
}

export class WebSocketTransport extends Context.Tag("WebSocketTransport")<
  WebSocketTransport,
  WebSocketService
>() {}

export const WebSocketLive = Layer.succeed(WebSocketTransport, {
  send: (sessionId) =>
    Effect.void.pipe(
      Effect.annotateLogs("service", "WebSocketTransport"),
      Effect.annotateLogs("sessionId", sessionId)
    )
})
