import { Effect, Logger, LogLevel, type Layer } from "effect"

export const ServiceId = {
  RealtimeAgent: "RealtimeAgent",
  SessionAudioStore: "SessionAudioStore",
  ServerRuntime: "ServerRuntime",
  SessionManager: "SessionManager",
  TranscriptStore: "TranscriptStore",
  WebSocketTransport: "WebSocketTransport",
  SessionEventBus: "SessionEventBus",
  TtsProvider: "TtsProvider",
  InterruptCoordinator: "InterruptCoordinator"
} as const

export type ServiceId = (typeof ServiceId)[keyof typeof ServiceId]

type EventFields = Readonly<Record<string, unknown>>
type LogFormat = "pretty" | "logfmt" | "json" | "structured"

export function logInfoEvent(service: ServiceId, event: string, fields: EventFields = {}) {
  return Effect.logInfo(event).pipe(annotateEvent(service, event, fields))
}

export function logDebugEvent(service: ServiceId, event: string, fields: EventFields = {}) {
  return Effect.logDebug(event).pipe(annotateEvent(service, event, fields))
}

export function logWarningEvent(service: ServiceId, event: string, fields: EventFields = {}) {
  return Effect.logWarning(event).pipe(annotateEvent(service, event, fields))
}

export function logErrorEvent(service: ServiceId, event: string, fields: EventFields = {}) {
  return Effect.logError(event).pipe(annotateEvent(service, event, fields))
}

export function withRuntimeLogging<A, E, R>(
  effect: Effect.Effect<A, E, R>
): Effect.Effect<A, E, R> {
  return effect.pipe(
    Effect.provide(getLogLayer()),
    Logger.withMinimumLogLevel(getMinimumLogLevel())
  )
}

function annotateEvent(service: ServiceId, event: string, fields: EventFields = {}) {
  return Effect.annotateLogs({ service, event, ...fields })
}

function getLogFormat(): LogFormat {
  switch ((process.env.LOG_FORMAT ?? "pretty").toLowerCase()) {
    case "logfmt":
      return "logfmt"
    case "json":
      return "json"
    case "structured":
      return "structured"
    default:
      return "pretty"
  }
}

function getLogLayer(): Layer.Layer<never> {
  switch (getLogFormat()) {
    case "logfmt":
      return Logger.logFmt
    case "json":
      return Logger.json
    case "structured":
      return Logger.structured
    default:
      return Logger.pretty
  }
}

function getMinimumLogLevel(): LogLevel.LogLevel {
  switch ((process.env.LOG_LEVEL ?? "INFO").toUpperCase()) {
    case "ALL":
      return LogLevel.All
    case "TRACE":
      return LogLevel.Trace
    case "DEBUG":
      return LogLevel.Debug
    case "WARN":
    case "WARNING":
      return LogLevel.Warning
    case "ERROR":
      return LogLevel.Error
    case "FATAL":
      return LogLevel.Fatal
    case "OFF":
    case "NONE":
      return LogLevel.None
    default:
      return LogLevel.Info
  }
}
