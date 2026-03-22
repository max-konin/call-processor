# Data Model: Phase 1 — Core Services

**Feature**: 001-core-services
**Date**: 2026-03-22

## Entities

### 1. AppConfig

Server startup configuration read from environment variables.

| Field          | Type     | Required | Default | Source                   |
| -------------- | -------- | -------- | ------- | ------------------------ |
| `openAiApiKey` | `string` | Yes      | —       | `OPENAI_API_KEY` env var |
| `port`         | `number` | No       | `8080`  | `PORT` env var           |

**Validation Rules**:

- `openAiApiKey` must be a non-empty string. Server refuses to start if missing.
- `port` must be a valid port number (1–65535). Falls back to 8080 if not set.

**Effect Implementation**: `Config.all({ ... })` → `Layer.effect(AppConfigService, ...)`.

---

### 2. SessionEntry

Represents an active voice session in the server's in-memory registry.

| Field             | Type                         | Required | Description                                               |
| ----------------- | ---------------------------- | -------- | --------------------------------------------------------- |
| `sessionId`       | `string` (UUID)              | Yes      | Server-generated unique identifier                        |
| `createdAt`       | `number` (epoch ms)          | Yes      | Timestamp when session was created                        |
| `status`          | `"active" \| "disconnected"` | Yes      | Current connection status                                 |
| `realtimeSession` | `RealtimeSession`            | Yes      | SDK session instance (OpenAI connection)                  |
| `disconnectedAt`  | `number \| null`             | No       | Timestamp when client disconnected (null if active)       |
| `cleanupFiber`    | `Fiber<void> \| null`        | No       | Reference to the 30s cleanup timer fiber (null if active) |

**State Transitions**:

```
                 session-start
                      │
                      ▼
              ┌──────────────┐
              │   active      │
              └──────┬───────┘
                     │
          client disconnect
                     │
                     ▼
              ┌──────────────┐
              │ disconnected  │──── 30s timeout ────► DESTROYED
              └──────┬───────┘                        (cleanup resources)
                     │
              client reconnect
              (within 30s)
                     │
                     ▼
              ┌──────────────┐
              │   active      │
              └──────┬───────┘
                     │
              session-end
                     │
                     ▼
                 DESTROYED
              (cleanup resources)
```

**Invariants**:

- A session in `active` status always has `disconnectedAt === null` and `cleanupFiber === null`.
- A session in `disconnected` status always has `disconnectedAt !== null` and `cleanupFiber !== null`.
- Session IDs are globally unique (UUID v4).
- Only one client can be active on a session at a time.
- `DESTROYED` is a terminal state — the entry is removed from the registry.

---

### 3. SessionRegistry

In-memory map of all active sessions, managed by `SessionManager`.

| Field      | Type                             | Description                      |
| ---------- | -------------------------------- | -------------------------------- |
| `sessions` | `Ref<Map<string, SessionEntry>>` | Mutable map keyed by `sessionId` |

**Operations**:

- `create(clientId)` → generates UUID, creates `RealtimeSession` via `RealtimeAgentService`, stores entry, returns `SessionInfo`.
- `get(sessionId)` → looks up entry, fails with `SessionNotFoundError` if absent.
- `resume(sessionId)` → checks entry exists and status is `disconnected`, cancels cleanup fiber, transitions to `active`. Fails with `SessionExpiredError` if entry absent (already cleaned up).
- `destroy(sessionId)` → calls `realtimeSession.close()`, removes entry from map.
- `onClientDisconnect(sessionId)` → transitions to `disconnected`, forks 30s cleanup fiber.

**Concurrency**: All registry mutations go through `Ref.update` which is atomic in Effect.

---

### 4. Protocol Messages

#### 4.1 Client-to-Server Messages

Discriminated union on `type` field.

| Type            | Schema                | Fields                                         |
| --------------- | --------------------- | ---------------------------------------------- |
| `session-start` | `SessionStartMessage` | `type: "session-start"`, `sessionId?: string`  |
| `audio-chunk`   | `AudioChunkMessage`   | `type: "audio-chunk"`, `data: string` (base64) |
| `interrupt`     | `InterruptMessage`    | `type: "interrupt"`                            |
| `session-end`   | `SessionEndMessage`   | `type: "session-end"`                          |

**Union**: `ClientMessage = SessionStartMessage | AudioChunkMessage | InterruptMessage | SessionEndMessage`

#### 4.2 Server-to-Client Messages

Discriminated union on `type` field.

| Type                   | Schema                       | Fields                                                        |
| ---------------------- | ---------------------------- | ------------------------------------------------------------- |
| `session-ack`          | `SessionAckMessage`          | `type: "session-ack"`, `sessionId: string`                    |
| `user-transcript`      | `UserTranscriptMessage`      | `type: "user-transcript"`, `text: string`, `isFinal: boolean` |
| `assistant-transcript` | `AssistantTranscriptMessage` | `type: "assistant-transcript"`, `text: string`                |
| `assistant-audio`      | `AssistantAudioMessage`      | `type: "assistant-audio"`, `data: string` (base64)            |
| `assistant-audio-end`  | `AssistantAudioEndMessage`   | `type: "assistant-audio-end"`                                 |
| `error`                | `ErrorMessage`               | `type: "error"`, `code: string`, `message: string`            |
| `session-resumed`      | `SessionResumedMessage`      | `type: "session-resumed"`, `sessionId: string`                |
| `session-expired`      | `SessionExpiredMessage`      | `type: "session-expired"`, `reason: string`                   |

**Union**: `ServerMessage = SessionAckMessage | UserTranscriptMessage | AssistantTranscriptMessage | AssistantAudioMessage | AssistantAudioEndMessage | ErrorMessage | SessionResumedMessage | SessionExpiredMessage`

**Validation**: All incoming client messages are decoded via `Schema.decodeUnknown(ClientMessage)`. Decode failures produce a `ParseError` with field-level detail, which is mapped to an `ErrorMessage` response.

---

### 5. Error Types

Tagged errors for Effect's typed error channel.

| Error Class            | Tag                    | Fields                                | When                                                        |
| ---------------------- | ---------------------- | ------------------------------------- | ----------------------------------------------------------- |
| `ConfigMissingError`   | `ConfigMissingError`   | `key: string`                         | Required env var missing at startup                         |
| `ConnectionError`      | `ConnectionError`      | `sessionId: string`, `cause: unknown` | RealtimeSession fails to connect                            |
| `SessionNotFoundError` | `SessionNotFoundError` | `sessionId: string`                   | `get()` with unknown session ID                             |
| `SessionExpiredError`  | `SessionExpiredError`  | `sessionId: string`                   | `resume()` after 30s cleanup                                |
| `SessionCreateError`   | `SessionCreateError`   | `cause: unknown`                      | Session creation fails (connection error or registry error) |
| `ProtocolError`        | `ProtocolError`        | `message: string`, `raw: unknown`     | Invalid client message                                      |

All errors are defined with `Data.TaggedError` from Effect.

---

## Relationships

```
AppConfig ──provides──► RealtimeAgentService (needs openAiApiKey)
                              │
                         creates/destroys
                              │
                              ▼
                       RealtimeSession (SDK)
                              │
                         referenced by
                              │
                              ▼
SessionManager ──manages──► SessionEntry ──contains──► RealtimeSession
      │
      │ validates with
      ▼
ClientMessage (Schema) ──decoded from──► raw WebSocket JSON
ServerMessage (Schema) ──encoded to──► WebSocket JSON
```
