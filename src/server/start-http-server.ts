import type { ServerWebSocket } from "bun"
import { Effect } from "effect"
import { makeServerRuntimeLive } from "./server-runtime"

const websocketDataToRaw = (message: string | Buffer): unknown => {
  if (typeof message === "string") {
    return message
  }
  return message.toString("utf8")
}

export const startHttpServer = Effect.scoped(
  Effect.gen(function* () {
    const runtime = yield* makeServerRuntimeLive
    const port = Number(Bun.env.PORT ?? 8080)
    const server = Bun.serve<{ clientId: string }>({
      port,
      fetch(request, serverInstance) {
        if (new URL(request.url).pathname === "/ws") {
          const clientId = crypto.randomUUID()
          const upgraded = serverInstance.upgrade(request, { data: { clientId } })
          if (upgraded) {
            return undefined
          }
          return new Response("WebSocket upgrade failed", { status: 500 })
        }

        if (new URL(request.url).pathname === "/health") {
          return new Response("ok")
        }

        return new Response("Not Found", { status: 404 })
      },
      websocket: {
        open(ws: ServerWebSocket<{ clientId: string }>) {
          Effect.runFork(
            runtime.onClientConnected({
              clientId: ws.data.clientId,
              send: (message) => ws.send(JSON.stringify(message))
            })
          )
        },
        message(ws: ServerWebSocket<{ clientId: string }>, message: string | Buffer) {
          Effect.runFork(runtime.onClientMessage(ws.data.clientId, websocketDataToRaw(message)))
        },
        close(ws: ServerWebSocket<{ clientId: string }>) {
          Effect.runFork(runtime.onClientDisconnected(ws.data.clientId))
        }
      }
    })

    yield* Effect.log({ event: "server.started", port }).pipe(
      Effect.annotateLogs("service", "ServerRuntime")
    )

    yield* Effect.addFinalizer(() => Effect.sync(() => server.stop()))
    yield* Effect.never
  })
)
