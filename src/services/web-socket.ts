import { Context, Effect, Layer, Ref } from "effect"
import { logInfoEvent, ServiceId } from "../observability/logging"
import type { ServerMessage } from "../protocol/messages"

export interface ClientConnection {
  readonly clientId: string
  readonly sessionId: string | null
  readonly connectedAt: number
  readonly disconnected: boolean
}

export interface RegisterClientOptions {
  readonly clientId: string
  readonly send: (message: ServerMessage) => void
}

export interface WebSocketService {
  readonly registerClient: (options: RegisterClientOptions) => Effect.Effect<void>
  readonly removeClient: (clientId: string) => Effect.Effect<string | null>
  readonly bindSession: (clientId: string, sessionId: string) => Effect.Effect<void>
  readonly unbindSession: (sessionId: string) => Effect.Effect<void>
  readonly getSessionForClient: (clientId: string) => Effect.Effect<string | null>
  readonly getClientForSession: (sessionId: string) => Effect.Effect<ClientConnection | null>
  readonly sendToClient: (clientId: string, message: ServerMessage) => Effect.Effect<void>
  readonly send: (sessionId: string, message: ServerMessage) => Effect.Effect<void>
}

export class WebSocketTransport extends Context.Tag("WebSocketTransport")<
  WebSocketTransport,
  WebSocketService
>() {}

export const WebSocketLive = Layer.effect(
  WebSocketTransport,
  Effect.gen(function* () {
    const stateRef = yield* Ref.make<ConnectionState>({
      byClient: new Map(),
      bySession: new Map()
    })

    const registerClient: WebSocketService["registerClient"] = (options) =>
      Ref.update(stateRef, (state) => registerClientInState(state, options)).pipe(
        Effect.zipRight(logEvent("client.connected", { clientId: options.clientId }))
      )

    const removeClient: WebSocketService["removeClient"] = (clientId) =>
      Effect.gen(function* () {
        const removedSession = yield* Ref.modify(stateRef, (state) =>
          removeClientFromState(state, clientId)
        )
        yield* logEvent("client.disconnected", { clientId, hadSession: removedSession !== null })
        return removedSession
      })

    const bindSession: WebSocketService["bindSession"] = (clientId, sessionId) =>
      Ref.update(stateRef, (state) => bindSessionInState(state, clientId, sessionId)).pipe(
        Effect.zipRight(logEvent("client.session.bound", { clientId, sessionId }))
      )

    const unbindSession: WebSocketService["unbindSession"] = (sessionId) =>
      Ref.update(stateRef, (state) => unbindSessionInState(state, sessionId)).pipe(
        Effect.zipRight(logEvent("client.session.unbound", { sessionId }))
      )

    const getSessionForClient: WebSocketService["getSessionForClient"] = (clientId) =>
      Ref.get(stateRef).pipe(
        Effect.map((state) => state.byClient.get(clientId)?.connection.sessionId ?? null)
      )

    const getClientForSession: WebSocketService["getClientForSession"] = (sessionId) =>
      Ref.get(stateRef).pipe(Effect.map((state) => getClientForSessionFromState(state, sessionId)))

    const sendToClient: WebSocketService["sendToClient"] = (clientId, message) =>
      Ref.get(stateRef).pipe(
        Effect.flatMap((state) =>
          Effect.sync(() => {
            state.byClient.get(clientId)?.send(message)
          })
        )
      )

    const send: WebSocketService["send"] = (sessionId, message) =>
      Ref.get(stateRef).pipe(
        Effect.flatMap((state) =>
          Effect.sync(() => {
            const clientId = state.bySession.get(sessionId)
            if (!clientId) {
              return
            }

            state.byClient.get(clientId)?.send(message)
          })
        )
      )

    return {
      registerClient,
      removeClient,
      bindSession,
      unbindSession,
      getSessionForClient,
      getClientForSession,
      sendToClient,
      send
    }
  })
)

interface ConnectionState {
  readonly byClient: Map<string, ClientRecord>
  readonly bySession: Map<string, string>
}

interface ClientRecord {
  readonly connection: ClientConnection
  readonly send: (message: ServerMessage) => void
}

function registerClientInState(
  state: ConnectionState,
  options: RegisterClientOptions
): ConnectionState {
  const nextByClient = new Map(state.byClient)
  const nextBySession = new Map(state.bySession)

  const existing = nextByClient.get(options.clientId)
  if (existing?.connection.sessionId) {
    nextBySession.delete(existing.connection.sessionId)
  }

  nextByClient.set(options.clientId, {
    connection: {
      clientId: options.clientId,
      sessionId: null,
      connectedAt: Date.now(),
      disconnected: false
    },
    send: options.send
  })

  return {
    byClient: nextByClient,
    bySession: nextBySession
  }
}

function removeClientFromState(
  state: ConnectionState,
  clientId: string
): readonly [string | null, ConnectionState] {
  const existing = state.byClient.get(clientId)
  if (!existing) {
    return [null, state]
  }

  const nextByClient = new Map(state.byClient)
  nextByClient.delete(clientId)

  const nextBySession = new Map(state.bySession)
  if (existing.connection.sessionId) {
    nextBySession.delete(existing.connection.sessionId)
  }

  return [
    existing.connection.sessionId,
    {
      byClient: nextByClient,
      bySession: nextBySession
    }
  ]
}

function bindSessionInState(
  state: ConnectionState,
  clientId: string,
  sessionId: string
): ConnectionState {
  const record = state.byClient.get(clientId)
  if (!record) {
    return state
  }

  const nextByClient = new Map(state.byClient)
  const nextBySession = new Map(state.bySession)

  const previousClientForSession = nextBySession.get(sessionId)
  if (previousClientForSession && previousClientForSession !== clientId) {
    const previousRecord = nextByClient.get(previousClientForSession)
    if (previousRecord) {
      nextByClient.set(previousClientForSession, {
        ...previousRecord,
        connection: {
          ...previousRecord.connection,
          sessionId: null
        }
      })
    }
  }

  if (record.connection.sessionId && record.connection.sessionId !== sessionId) {
    nextBySession.delete(record.connection.sessionId)
  }

  nextByClient.set(clientId, {
    ...record,
    connection: {
      ...record.connection,
      sessionId
    }
  })
  nextBySession.set(sessionId, clientId)

  return {
    byClient: nextByClient,
    bySession: nextBySession
  }
}

function unbindSessionInState(state: ConnectionState, sessionId: string): ConnectionState {
  const clientId = state.bySession.get(sessionId)
  if (!clientId) {
    return state
  }

  const record = state.byClient.get(clientId)
  if (!record) {
    const nextBySession = new Map(state.bySession)
    nextBySession.delete(sessionId)

    return {
      byClient: state.byClient,
      bySession: nextBySession
    }
  }

  const nextByClient = new Map(state.byClient)
  nextByClient.set(clientId, {
    ...record,
    connection: {
      ...record.connection,
      sessionId: null
    }
  })

  const nextBySession = new Map(state.bySession)
  nextBySession.delete(sessionId)

  return {
    byClient: nextByClient,
    bySession: nextBySession
  }
}

function getClientForSessionFromState(
  state: ConnectionState,
  sessionId: string
): ClientConnection | null {
  const clientId = state.bySession.get(sessionId)
  if (!clientId) {
    return null
  }

  return state.byClient.get(clientId)?.connection ?? null
}

function logEvent(event: string, details: Readonly<Record<string, unknown>>): Effect.Effect<void> {
  return logInfoEvent(ServiceId.WebSocketTransport, event, details)
}
