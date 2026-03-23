import { describe, expect, it } from "bun:test"
import { Effect } from "effect"
import { WebSocketLive, WebSocketTransport } from "./web-socket"

describe("web-socket transport", () => {
  it("sends validated server messages to client session", async () => {
    const received: Array<unknown> = []
    const program = Effect.gen(function* () {
      const ws = yield* WebSocketTransport
      yield* ws.registerClient({
        clientId: "client-a",
        send: (message) => {
          received.push(message)
        }
      })
      yield* ws.bindSession("client-a", "session-a")
      yield* ws.send("session-a", { type: "session-ack", sessionId: "session-a" })
    }).pipe(Effect.provide(WebSocketLive))

    await Effect.runPromise(program)

    expect(received).toEqual([{ type: "session-ack", sessionId: "session-a" }])
  })

  it("handles session disconnect and reconnect", async () => {
    const firstPeer: Array<unknown> = []
    const secondPeer: Array<unknown> = []

    const program = Effect.gen(function* () {
      const ws = yield* WebSocketTransport

      yield* ws.registerClient({
        clientId: "client-a",
        send: (message) => {
          firstPeer.push(message)
        }
      })
      yield* ws.bindSession("client-a", "session-a")
      yield* ws.send("session-a", { type: "assistant-audio-end" })

      const removed = yield* ws.removeClient("client-a")
      expect(removed).toBe("session-a")

      yield* ws.registerClient({
        clientId: "client-b",
        send: (message) => {
          secondPeer.push(message)
        }
      })
      yield* ws.bindSession("client-b", "session-a")
      yield* ws.send("session-a", { type: "session-resumed", sessionId: "session-a" })
    }).pipe(Effect.provide(WebSocketLive))

    await Effect.runPromise(program)

    expect(firstPeer).toEqual([{ type: "assistant-audio-end" }])
    expect(secondPeer).toEqual([{ type: "session-resumed", sessionId: "session-a" }])
  })

  it("keeps session isolation between concurrent clients", async () => {
    const firstPeer: Array<unknown> = []
    const secondPeer: Array<unknown> = []

    const program = Effect.gen(function* () {
      const ws = yield* WebSocketTransport
      yield* ws.registerClient({
        clientId: "client-a",
        send: (message) => {
          firstPeer.push(message)
        }
      })
      yield* ws.registerClient({
        clientId: "client-b",
        send: (message) => {
          secondPeer.push(message)
        }
      })

      yield* ws.bindSession("client-a", "session-a")
      yield* ws.bindSession("client-b", "session-b")

      yield* ws.send("session-a", { type: "assistant-transcript", text: "a" })
      yield* ws.send("session-b", { type: "assistant-transcript", text: "b" })
    }).pipe(Effect.provide(WebSocketLive))

    await Effect.runPromise(program)

    expect(firstPeer).toEqual([{ type: "assistant-transcript", text: "a" }])
    expect(secondPeer).toEqual([{ type: "assistant-transcript", text: "b" }])
  })
})
