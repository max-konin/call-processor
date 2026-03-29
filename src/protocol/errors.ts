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

export class WeatherApiError extends Data.TaggedError("WeatherApiError")<{
  readonly message: string
  readonly cause: unknown
}> {}

export class LocationNotFoundError extends Data.TaggedError("LocationNotFoundError")<{
  readonly location: string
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

export function toProtocolErrorPayload(error: unknown): ProtocolErrorPayload {
  if (typeof error !== "object" || error === null || !("_tag" in error)) {
    return unknownErrorPayload
  }

  switch ((error as { _tag: string })._tag) {
    case "ProtocolError":
      return {
        code: "INVALID_MESSAGE",
        message: (error as ProtocolError).message
      }

    case "SessionNotFoundError":
      return {
        code: "SESSION_NOT_FOUND",
        message: `Session not found: ${(error as SessionNotFoundError).sessionId}`
      }

    case "SessionExpiredError":
      return {
        code: "SESSION_EXPIRED",
        message: `Session expired: ${(error as SessionExpiredError).sessionId}`
      }

    case "SessionCreateError": {
      const causeMessage = describeErrorMessage((error as SessionCreateError).cause)
      return {
        code: "SESSION_CREATE_FAILED",
        message:
          shouldExposeErrorDetails() && causeMessage
            ? `Unable to create realtime session: ${causeMessage}`
            : "Unable to create realtime session"
      }
    }

    case "ConnectionError":
      return {
        code: "PROVIDER_CONNECTION_ERROR",
        message: `Realtime provider connection failed for session ${(error as ConnectionError).sessionId}`
      }

    default:
      return unknownErrorPayload
  }
}

function shouldExposeErrorDetails(): boolean {
  return (process.env.NODE_ENV ?? "development").toLowerCase() !== "production"
}

export function describeErrorMessage(error: unknown, depth = 0): string | null {
  if (depth > 4) {
    return null
  }

  if (typeof error === "string") {
    const trimmed = error.trim()
    return trimmed.length > 0 ? trimmed : null
  }

  if (typeof error !== "object" || error === null) {
    return null
  }

  const directMessage = (error as { message?: unknown }).message
  if (typeof directMessage === "string") {
    const trimmed = directMessage.trim()
    if (trimmed.length > 0) {
      return trimmed
    }
  }

  const nestedCause = (error as { cause?: unknown }).cause
  if (nestedCause !== undefined) {
    const message = describeErrorMessage(nestedCause, depth + 1)
    if (message) {
      return message
    }
  }

  const nestedError = (error as { error?: unknown }).error
  if (nestedError !== undefined) {
    const message = describeErrorMessage(nestedError, depth + 1)
    if (message) {
      return message
    }
  }

  const nestedReason = (error as { reason?: unknown }).reason
  if (nestedReason !== undefined) {
    const message = describeErrorMessage(nestedReason, depth + 1)
    if (message) {
      return message
    }
  }

  return null
}
