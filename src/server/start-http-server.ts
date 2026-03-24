import type { ServerWebSocket } from "bun"
import { extname, normalize, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { Effect, Runtime } from "effect"
import { logInfoEvent, ServiceId } from "../observability/logging"
import { makeServerRuntimeLive } from "./server-runtime"

export const startHttpServer = Effect.scoped(
  Effect.gen(function* () {
    const runtime = yield* makeServerRuntimeLive
    const effectRuntime = yield* Effect.runtime<never>()
    const port = Number(Bun.env.PORT ?? 8080)

    const server = Bun.serve<{ clientId: string }>({
      port,
      async fetch(request, serverInstance) {
        const pathname = new URL(request.url).pathname

        if (pathname === "/ws") {
          const clientId = crypto.randomUUID()
          const upgraded = serverInstance.upgrade(request, { data: { clientId } })
          if (upgraded) {
            return undefined
          }
          return new Response("WebSocket upgrade failed", { status: 500 })
        }

        if (pathname === "/health") {
          return new Response("ok")
        }

        return serveStaticAsset(pathname)
      },
      websocket: {
        open(ws: ServerWebSocket<{ clientId: string }>) {
          Runtime.runFork(
            effectRuntime,
            runtime.onClientConnected({
              clientId: ws.data.clientId,
              send: (message) => ws.send(JSON.stringify(message))
            })
          )
        },
        message(ws: ServerWebSocket<{ clientId: string }>, message: string | Buffer) {
          Runtime.runFork(
            effectRuntime,
            runtime.onClientMessage(ws.data.clientId, websocketDataToRaw(message))
          )
        },
        close(ws: ServerWebSocket<{ clientId: string }>) {
          Runtime.runFork(effectRuntime, runtime.onClientDisconnected(ws.data.clientId))
        }
      }
    })

    yield* logInfoEvent(ServiceId.ServerRuntime, "server.started", { port })

    yield* Effect.addFinalizer(() => Effect.sync(() => server.stop()))
    yield* Effect.never
  })
)

export function resolveStaticAssetPath(
  pathname: string,
  publicDirectory: string = PUBLIC_DIRECTORY
): { status: 200; filePath: string } | { status: 403 } {
  const mappedPath = pathname === "/" ? "/index.html" : pathname
  const normalizedPath = normalize(mappedPath.replace(/^\/+/, ""))
  const filePath = resolve(publicDirectory, normalizedPath)
  const publicRootWithSeparator = publicDirectory.endsWith(sep)
    ? publicDirectory
    : `${publicDirectory}${sep}`

  if (filePath !== publicDirectory && !filePath.startsWith(publicRootWithSeparator)) {
    return { status: 403 }
  }

  return { status: 200, filePath }
}

export async function serveStaticAsset(
  pathname: string,
  publicDirectory: string = PUBLIC_DIRECTORY
): Promise<Response> {
  const resolved = resolveStaticAssetPath(pathname, publicDirectory)
  if (resolved.status === 403) {
    return new Response("Forbidden", { status: 403 })
  }

  const file = Bun.file(resolved.filePath)
  if (!(await file.exists())) {
    return new Response("Not Found", { status: 404 })
  }

  return new Response(file, {
    status: 200,
    headers: {
      "content-type": getStaticContentType(resolved.filePath)
    }
  })
}

const STATIC_CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
}

const PUBLIC_DIRECTORY = resolve(fileURLToPath(new URL("../../public", import.meta.url)))

function websocketDataToRaw(message: string | Buffer): unknown {
  if (typeof message === "string") {
    return message
  }

  return message.toString("utf8")
}

function getStaticContentType(filePath: string): string {
  return (
    STATIC_CONTENT_TYPE_BY_EXTENSION[extname(filePath).toLowerCase()] ?? "application/octet-stream"
  )
}
