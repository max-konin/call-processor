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
