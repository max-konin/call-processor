# WebSocket Session Flow Contract: Phase 2 - Server Integration

**Feature**: 002-server-integration
**Date**: 2026-03-22
**Transport**: WebSocket JSON messages (browser <-> Bun server)

## Contract Scope

This contract defines server-side behavioral guarantees for routing, interruption, transcript filtering, resume semantics, and error handling using the already-defined message schemas in `src/protocol/messages.ts`.

## Session Lifecycle

### Start

Client sends:

```json
{ "type": "session-start" }
```

Server guarantees:

1. Creates a new session via `SessionManager.create`.
2. Binds connection to the returned `sessionId`.
3. Sends exactly one `session-ack` for the new session.

### Resume

Client sends:

```json
{ "type": "session-start", "sessionId": "<existing-session-id>" }
```

Server guarantees:

1. If session is resumable (<30s disconnect): sends `session-resumed` and rebinds the session.
2. If session expired or unknown: sends `session-expired` with reason and does not bind.
3. Only one concurrent resume may succeed for a given disconnected session.

## Message Routing Rules

### Inbound (Client -> Server)

- `audio-chunk`: forwarded to the bound realtime session preserving per-session order.
- `interrupt`: cancels current response and triggers playback stop signaling.
- `session-end`: destroys the session and clears bindings.
- Unknown/malformed payload: sends `error` and keeps the socket active.

### Outbound (Server -> Client)

- `assistant-audio`: forwarded only to the client bound to the originating session.
- `assistant-audio-end`: emitted on normal response completion and on interruption.
- `user-transcript` and `assistant-transcript`: emitted only when final text is available.
- No event from one session may be delivered to another session's client.

## Final-Only Transcript Contract

1. Partial transcript fragments are not forwarded.
2. Final user transcript emits `user-transcript` with `isFinal: true`.
3. Final assistant transcript emits `assistant-transcript`.
4. Final transcript entries are appended to in-memory transcript history in chronological order.

## Error Contract

### Validation Errors

- Condition: invalid JSON, unknown message type, schema mismatch, or disallowed operation for current state.
- Server action: send `error` with descriptive code/message; keep session and socket alive when possible.

### Unrecoverable Provider Failure

- Condition: realtime provider disconnect/error classified as unrecoverable.
- Server action:
  1. Send `error` to bound client.
  2. Send `assistant-audio-end` if playback was active.
  3. Terminate and destroy the session.
  4. Require fresh `session-start` for continuation.

## Disconnect and Cleanup

1. On websocket close, server marks session disconnected and starts 30-second cleanup timer.
2. Resume within window cancels cleanup and preserves transcript history.
3. Timeout cleanup destroys session resources and removes resume eligibility.

## Observability Constraints

- Use `Effect.log` with annotations including `service` and `sessionId`.
- Do not log raw audio bytes/base64 payloads.
- Log lifecycle transitions (`session.created`, `session.resumed`, `session.expired`, `session.destroyed`, `client.message.invalid`) with structured metadata.
