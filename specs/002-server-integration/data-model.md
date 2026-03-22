# Data Model: Phase 2 - Server Integration

**Feature**: 002-server-integration
**Date**: 2026-03-22

## Entities

### 1. ClientConnection

Represents one live browser websocket connection handled by the server.

| Field          | Type                | Required | Description                                   |
| -------------- | ------------------- | -------- | --------------------------------------------- |
| `clientId`     | `string`            | Yes      | Server-generated connection identifier        |
| `socket`       | `ServerWebSocket`   | Yes      | Underlying Bun websocket handle               |
| `sessionId`    | `string \| null`    | No       | Bound active session, if acknowledged/resumed |
| `connectedAt`  | `number` (epoch ms) | Yes      | Connection start timestamp                    |
| `disconnected` | `boolean`           | Yes      | Connection state flag                         |

**Validation rules**:

- `sessionId` remains `null` until `session-ack` or `session-resumed` is sent.
- `audio-chunk`, `interrupt`, and `session-end` require non-null `sessionId`; otherwise server returns protocol `error` and keeps socket alive.

---

### 2. ConnectionRegistry

In-memory mapping from session to active client connection.

| Field       | Type                                 | Description                                   |
| ----------- | ------------------------------------ | --------------------------------------------- |
| `bySession` | `Ref<Map<string, ClientConnection>>` | Ensures one active client binding per session |
| `byClient`  | `Ref<Map<string, ClientConnection>>` | Fast lookup for raw websocket callbacks       |

**Invariants**:

- A session routes outbound server events to exactly one connection at a time.
- Resume replaces stale disconnected binding atomically.
- Concurrent sessions must never share connection entries (FR-013).

---

### 3. TranscriptEntry

Finalized transcript line retained per session.

| Field        | Type                    | Required | Description                            |
| ------------ | ----------------------- | -------- | -------------------------------------- |
| `sessionId`  | `string`                | Yes      | Session owner                          |
| `speaker`    | `"user" \| "assistant"` | Yes      | Transcript source                      |
| `text`       | `string`                | Yes      | Final text only                        |
| `createdAt`  | `number` (epoch ms)     | Yes      | Append timestamp                       |
| `responseId` | `string \| null`        | No       | Optional provider response correlation |

**Validation rules**:

- Empty/whitespace-only transcript entries are not stored.
- Partial transcript deltas are never stored.
- Entries are append-only and ordered by arrival time per session.

---

### 4. TranscriptStore

Effect service for finalized transcript persistence.

| Field         | Type                                               | Description                  |
| ------------- | -------------------------------------------------- | ---------------------------- |
| `transcripts` | `Ref<Map<string, ReadonlyArray<TranscriptEntry>>>` | In-memory history by session |

**Operations**:

- `append(entry)` -> appends one finalized user/assistant transcript.
- `list(sessionId)` -> returns ordered entries for session (empty array if none).
- `clear(sessionId)` -> optional cleanup when session is destroyed.

---

### 5. RoutingState

Per-session runtime state needed for deterministic audio signaling.

| Field                | Type             | Required | Description                                  |
| -------------------- | ---------------- | -------- | -------------------------------------------- |
| `sessionId`          | `string`         | Yes      | Session identifier                           |
| `assistantStreaming` | `boolean`        | Yes      | True while assistant audio is in progress    |
| `lastTurnStartedAt`  | `number \| null` | No       | Metrics/logging aid for latency and barge-in |

**State transitions**:

```text
idle -> streaming (first assistant-audio)
streaming -> idle (assistant-audio-end completion)
streaming -> idle (assistant-audio-end interruption)
idle -> streaming (new response after interruption)
```

---

## Relationships

```text
ClientConnection <-> ConnectionRegistry
        |
        | bound to one active
        v
SessionManager SessionEntry
        |
        | emits final transcript events
        v
TranscriptStore (append/list by sessionId)
        |
        v
ServerMessage (validated protocol payloads)
```

## Notes for Implementation

- Protocol schemas remain defined in `src/protocol/messages.ts`; data model constrains runtime ownership and transitions.
- Session lifecycle ownership stays in `SessionManager`; websocket and transcript services consume that lifecycle rather than duplicating it.
- On unrecoverable provider failure, routing clears connection binding and destroys session to prevent stale state reuse.
