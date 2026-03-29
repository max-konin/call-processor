import type { PlatformError } from "@effect/platform/Error"
import * as FileSystem from "@effect/platform/FileSystem"
import { join, resolve, sep } from "node:path"
import { Context, Data, Effect, Layer, Ref, Schedule } from "effect"
import { AppConfigService } from "../config/app-config"
import { describeErrorMessage } from "../protocol/errors"
import {
  logDebugEvent,
  logErrorEvent,
  logInfoEvent,
  logWarningEvent,
  ServiceId
} from "../observability/logging"

export type AudioDirection = "inbound" | "outbound"
export type RecordingFinalizeReason = "session-end" | "provider-failure" | "disconnect-timeout"

export type SessionAudioStoreServiceError = SessionAudioStoreError | PlatformError

export interface SessionAudioStoreService {
  readonly initializeSession: (
    sessionId: string
  ) => Effect.Effect<void, SessionAudioStoreServiceError>
  readonly appendInboundAudio: (
    sessionId: string,
    base64Audio: string
  ) => Effect.Effect<void, SessionAudioStoreServiceError>
  readonly appendOutboundAudio: (
    sessionId: string,
    base64Audio: string
  ) => Effect.Effect<void, SessionAudioStoreServiceError>
  readonly finalizeSession: (
    sessionId: string,
    reason: RecordingFinalizeReason
  ) => Effect.Effect<void, SessionAudioStoreServiceError>
}

export class SessionAudioStore extends Context.Tag("SessionAudioStore")<
  SessionAudioStore,
  SessionAudioStoreService
>() {}

interface DirectionState {
  readonly filePath: string
  readonly bytesWritten: number
  readonly chunkCount: number
}

interface SessionRecordingState {
  readonly sessionId: string
  readonly safeSessionKey: string
  readonly directoryPath: string
  readonly metadataPath: string
  readonly createdAtMs: number
  readonly inbound: DirectionState
  readonly outbound: DirectionState
}

export const SessionAudioStoreLive = Layer.effect(
  SessionAudioStore,
  Effect.gen(function* () {
    const config = yield* AppConfigService
    const fileSystem = yield* FileSystem.FileSystem
    const recordingsRoot = resolve(config.recordingsRoot)
    const sessionsRef = yield* Ref.make<Map<string, SessionRecordingState>>(new Map())

    const initializeSession: SessionAudioStoreService["initializeSession"] = (sessionId) =>
      Effect.gen(function* () {
        const existing = yield* Ref.get(sessionsRef).pipe(
          Effect.map((sessions) => sessions.get(sessionId))
        )
        if (existing) {
          return
        }

        const state = makeRecordingState(recordingsRoot, sessionId)
        yield* ensurePathOutsidePublic(state.directoryPath)

        yield* fileSystem.makeDirectory(state.directoryPath, { recursive: true })

        yield* writeMetadata(fileSystem, state, null)

        yield* Ref.update(sessionsRef, (sessions) => {
          const next = new Map(sessions)
          next.set(sessionId, state)
          return next
        })

        yield* logInfoEvent(ServiceId.SessionAudioStore, "recording.session.initialized", {
          sessionId,
          safeSessionKey: state.safeSessionKey,
          directoryPath: state.directoryPath
        })
      }).pipe(
        Effect.annotateLogs({
          service: ServiceId.SessionAudioStore,
          sessionId
        })
      )

    const appendInboundAudio: SessionAudioStoreService["appendInboundAudio"] = (
      sessionId,
      base64Audio
    ) => appendAudioChunk(fileSystem, sessionsRef, sessionId, "inbound", base64Audio)

    const appendOutboundAudio: SessionAudioStoreService["appendOutboundAudio"] = (
      sessionId,
      base64Audio
    ) => appendAudioChunk(fileSystem, sessionsRef, sessionId, "outbound", base64Audio)

    const finalizeSession: SessionAudioStoreService["finalizeSession"] = (sessionId, reason) =>
      Effect.gen(function* () {
        const state = yield* Ref.modify(sessionsRef, (sessions) => {
          const current = sessions.get(sessionId)
          if (!current) {
            return [null, sessions] as const
          }

          const next = new Map(sessions)
          next.delete(sessionId)
          return [current, next] as const
        })

        if (!state) {
          return
        }

        const inboundFinalized = yield* finalizeDirection(fileSystem, state, "inbound")
        const outboundFinalized = yield* finalizeDirection(fileSystem, state, "outbound")

        yield* writeMetadata(fileSystem, state, {
          reason,
          finalizedAtMs: Date.now(),
          inboundFinalized,
          outboundFinalized
        })

        yield* logInfoEvent(ServiceId.SessionAudioStore, "recording.session.finalized", {
          sessionId,
          reason,
          inboundFinalized,
          outboundFinalized
        })
      }).pipe(
        Effect.annotateLogs({
          service: ServiceId.SessionAudioStore,
          sessionId
        }),
        Effect.tapError((error) =>
          logErrorEvent(ServiceId.SessionAudioStore, "recording.session.finalize.failed", {
            sessionId,
            reason,
            errorMessage: describeErrorMessage(error) ?? "Unknown error"
          })
        )
      )

    return {
      initializeSession,
      appendInboundAudio,
      appendOutboundAudio,
      finalizeSession
    }
  })
)

function appendAudioChunk(
  fileSystem: FileSystem.FileSystem,
  sessionsRef: Ref.Ref<Map<string, SessionRecordingState>>,
  sessionId: string,
  direction: AudioDirection,
  base64Audio: string
): Effect.Effect<void, SessionAudioStoreServiceError> {
  return Effect.gen(function* () {
    const state = yield* Ref.get(sessionsRef).pipe(
      Effect.map((sessions) => sessions.get(sessionId))
    )
    if (!state) {
      return yield* Effect.fail(
        new SessionAudioStoreError({ reason: "SessionRecordingNotInitializedError" })
      )
    }

    const bytes = decodeBase64Audio(base64Audio)
    if (bytes.byteLength === 0) {
      yield* logWarningEvent(ServiceId.SessionAudioStore, "recording.chunk.empty", {
        sessionId,
        direction
      })
      return
    }

    const target = direction === "inbound" ? state.inbound : state.outbound
    yield* fileSystem
      .writeFile(target.filePath, bytes, { flag: "a" })
      .pipe(Effect.retry(Schedule.compose(Schedule.spaced("50 millis"), Schedule.recurs(2))))

    yield* Ref.update(sessionsRef, (sessions) => {
      const current = sessions.get(sessionId)
      if (!current) {
        return sessions
      }

      const next = new Map(sessions)
      const nextDirection = direction === "inbound" ? current.inbound : current.outbound
      const updatedDirection: DirectionState = {
        ...nextDirection,
        bytesWritten: nextDirection.bytesWritten + bytes.byteLength,
        chunkCount: nextDirection.chunkCount + 1
      }

      next.set(
        sessionId,
        direction === "inbound"
          ? { ...current, inbound: updatedDirection }
          : { ...current, outbound: updatedDirection }
      )

      return next
    })

    yield* logDebugEvent(ServiceId.SessionAudioStore, "recording.chunk.appended", {
      sessionId,
      direction,
      chunkByteLength: bytes.byteLength
    })
  }).pipe(
    Effect.annotateLogs({
      service: ServiceId.SessionAudioStore,
      sessionId,
      direction
    }),
    Effect.tapError((error) =>
      logErrorEvent(ServiceId.SessionAudioStore, "recording.chunk.append.failed", {
        sessionId,
        direction,
        errorMessage: describeErrorMessage(error) ?? "Unknown error"
      })
    )
  )
}

function makeRecordingState(recordingsRoot: string, sessionId: string): SessionRecordingState {
  const safeSessionKey = toSafeSessionKey(sessionId)
  const directoryPath = join(recordingsRoot, safeSessionKey)

  return {
    sessionId,
    safeSessionKey,
    directoryPath,
    metadataPath: join(directoryPath, "metadata.json"),
    createdAtMs: Date.now(),
    inbound: {
      filePath: join(directoryPath, "inbound.pcm"),
      bytesWritten: 0,
      chunkCount: 0
    },
    outbound: {
      filePath: join(directoryPath, "outbound.pcm"),
      bytesWritten: 0,
      chunkCount: 0
    }
  }
}

function toSafeSessionKey(sessionId: string): string {
  return encodeURIComponent(sessionId)
}

function decodeBase64Audio(base64Audio: string): Buffer {
  if (base64Audio.trim().length === 0) {
    return Buffer.alloc(0)
  }

  return Buffer.from(base64Audio, "base64")
}

function finalizeDirection(
  fileSystem: FileSystem.FileSystem,
  state: SessionRecordingState,
  direction: AudioDirection
): Effect.Effect<boolean, PlatformError> {
  const target = direction === "inbound" ? state.inbound : state.outbound

  return Effect.gen(function* () {
    if (target.bytesWritten === 0) {
      yield* removeFileIfPresent(fileSystem, target.filePath)
      return false
    }

    return true
  })
}

function removeFileIfPresent(
  fileSystem: FileSystem.FileSystem,
  filePath: string
): Effect.Effect<void, never> {
  return fileSystem.remove(filePath, { force: true }).pipe(
    Effect.catchTag("SystemError", () => Effect.void),
    Effect.catchTag("BadArgument", () => Effect.void)
  )
}

function ensurePathOutsidePublic(
  directoryPath: string
): Effect.Effect<void, SessionAudioStoreError> {
  const publicDirectory = resolve(process.cwd(), "public")
  const normalizedPublicPrefix = publicDirectory.endsWith(sep)
    ? publicDirectory
    : `${publicDirectory}${sep}`
  const normalizedDirectoryPath = resolve(directoryPath)

  if (
    normalizedDirectoryPath === publicDirectory ||
    normalizedDirectoryPath.startsWith(normalizedPublicPrefix)
  ) {
    return Effect.fail(new SessionAudioStoreError({ reason: "RecordingPathUnderPublicError" }))
  }

  return Effect.void
}

function writeMetadata(
  fileSystem: FileSystem.FileSystem,
  state: SessionRecordingState,
  finalization: {
    readonly reason: RecordingFinalizeReason
    readonly finalizedAtMs: number
    readonly inboundFinalized: boolean
    readonly outboundFinalized: boolean
  } | null
): Effect.Effect<void, PlatformError> {
  const payload = {
    sessionId: state.sessionId,
    safeSessionKey: state.safeSessionKey,
    createdAtMs: state.createdAtMs,
    finalizedAtMs: finalization?.finalizedAtMs ?? null,
    finalizationReason: finalization?.reason ?? null,
    inbound: {
      fileName: "inbound.pcm",
      bytesWritten: state.inbound.bytesWritten,
      chunkCount: state.inbound.chunkCount,
      finalized: finalization?.inboundFinalized ?? false
    },
    outbound: {
      fileName: "outbound.pcm",
      bytesWritten: state.outbound.bytesWritten,
      chunkCount: state.outbound.chunkCount,
      finalized: finalization?.outboundFinalized ?? false
    }
  }

  return fileSystem.writeFileString(state.metadataPath, `${JSON.stringify(payload, null, 2)}\n`)
}

export class SessionAudioStoreError extends Data.TaggedError("SessionAudioStoreError")<{
  readonly reason: string
}> {}
