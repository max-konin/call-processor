import { Data } from "effect"

export class ConfigMissingError extends Data.TaggedError("ConfigMissingError")<{
  readonly key: string
}> {}

export class ConnectionError extends Data.TaggedError("ConnectionError")<{
  readonly sessionId: string
  readonly cause: unknown
}> {}

export class SessionNotFoundError extends Data.TaggedError("SessionNotFoundError")<{
  readonly sessionId: string
}> {}

export class SessionExpiredError extends Data.TaggedError("SessionExpiredError")<{
  readonly sessionId: string
}> {}

export class SessionCreateError extends Data.TaggedError("SessionCreateError")<{
  readonly cause: unknown
}> {}

export class ProtocolError extends Data.TaggedError("ProtocolError")<{
  readonly message: string
  readonly raw: unknown
}> {}

export interface ProtocolErrorPayload {
  readonly code: string
  readonly message: string
}

const unknownErrorPayload: ProtocolErrorPayload = {
  code: "INTERNAL_ERROR",
  message: "Unexpected server error"
}

export const toProtocolErrorPayload = (error: unknown): ProtocolErrorPayload => {
  if (error instanceof ProtocolError) {
    return {
      code: "INVALID_MESSAGE",
      message: error.message
    }
  }

  if (error instanceof SessionNotFoundError) {
    return {
      code: "SESSION_NOT_FOUND",
      message: `Session not found: ${error.sessionId}`
    }
  }

  if (error instanceof SessionExpiredError) {
    return {
      code: "SESSION_EXPIRED",
      message: `Session expired: ${error.sessionId}`
    }
  }

  if (error instanceof SessionCreateError) {
    return {
      code: "SESSION_CREATE_FAILED",
      message: "Unable to create realtime session"
    }
  }

  if (error instanceof ConnectionError) {
    return {
      code: "PROVIDER_CONNECTION_ERROR",
      message: `Realtime provider connection failed for session ${error.sessionId}`
    }
  }

  return unknownErrorPayload
}
