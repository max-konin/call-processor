# WebSocket Protocol Contract: Phase 1 — Core Services

**Feature**: 001-core-services
**Date**: 2026-03-22
**Transport**: WebSocket (JSON text frames)

## Overview

All client-server communication uses JSON messages over a single WebSocket connection per client. Each message is a JSON object with a `type` field that acts as the discriminator.

Phase 1 defines and validates all schemas. Handler wiring (routing messages to services) is Phase 2.

---

## Client → Server Messages

### `session-start`

Initiate a new session or resume a disconnected one.

```json
{
  "type": "session-start",
  "sessionId": "optional-uuid-for-resume"
}
```

| Field       | Type              | Required | Description                                |
| ----------- | ----------------- | -------- | ------------------------------------------ |
| `type`      | `"session-start"` | Yes      | Message discriminator                      |
| `sessionId` | `string`          | No       | If present, attempt to resume this session |

**Behavior**:

- Without `sessionId`: server creates a new session and responds with `session-ack`.
- With `sessionId`: server attempts resume. Responds with `session-resumed` (success) or `session-expired` (failure).

---

### `audio-chunk`

Stream microphone audio to the server.

```json
{
  "type": "audio-chunk",
  "data": "base64-encoded-audio-bytes"
}
```

| Field  | Type            | Required | Description                                       |
| ------ | --------------- | -------- | ------------------------------------------------- |
| `type` | `"audio-chunk"` | Yes      | Message discriminator                             |
| `data` | `string`        | Yes      | Base64-encoded raw audio (PCM 16-bit, 24kHz mono) |

**Behavior**: Server forwards audio to `RealtimeSession.sendAudio()`. Audio received before `session-ack` is discarded.

---

### `interrupt`

User explicitly requests to interrupt the assistant.

```json
{
  "type": "interrupt"
}
```

| Field  | Type          | Required | Description           |
| ------ | ------------- | -------- | --------------------- |
| `type` | `"interrupt"` | Yes      | Message discriminator |

**Behavior**: Server calls `RealtimeSession.interrupt()`. Note: barge-in also happens automatically via server-side VAD.

---

### `session-end`

Gracefully terminate the session.

```json
{
  "type": "session-end"
}
```

| Field  | Type            | Required | Description           |
| ------ | --------------- | -------- | --------------------- |
| `type` | `"session-end"` | Yes      | Message discriminator |

**Behavior**: Server closes the `RealtimeSession`, frees all resources, and removes the session from the registry.

---

## Server → Client Messages

### `session-ack`

Confirms a new session has been created.

```json
{
  "type": "session-ack",
  "sessionId": "uuid"
}
```

| Field       | Type            | Required | Description                   |
| ----------- | --------------- | -------- | ----------------------------- |
| `type`      | `"session-ack"` | Yes      | Message discriminator         |
| `sessionId` | `string`        | Yes      | Server-generated session UUID |

---

### `session-resumed`

Confirms a disconnected session has been successfully resumed.

```json
{
  "type": "session-resumed",
  "sessionId": "uuid"
}
```

| Field       | Type                | Required | Description              |
| ----------- | ------------------- | -------- | ------------------------ |
| `type`      | `"session-resumed"` | Yes      | Message discriminator    |
| `sessionId` | `string`            | Yes      | The resumed session UUID |

---

### `session-expired`

Indicates a resume attempt failed because the session was cleaned up.

```json
{
  "type": "session-expired",
  "reason": "timeout"
}
```

| Field    | Type                | Required | Description                                 |
| -------- | ------------------- | -------- | ------------------------------------------- |
| `type`   | `"session-expired"` | Yes      | Message discriminator                       |
| `reason` | `string`            | Yes      | Why the session expired (e.g., `"timeout"`) |

---

### `user-transcript`

Finalized transcription of user speech.

```json
{
  "type": "user-transcript",
  "text": "Hello, how are you?",
  "isFinal": true
}
```

| Field     | Type                | Required | Description                                       |
| --------- | ------------------- | -------- | ------------------------------------------------- |
| `type`    | `"user-transcript"` | Yes      | Message discriminator                             |
| `text`    | `string`            | Yes      | Transcribed text                                  |
| `isFinal` | `boolean`           | Yes      | Always `true` per transcript policy (finals only) |

---

### `assistant-transcript`

Final text of assistant's response.

```json
{
  "type": "assistant-transcript",
  "text": "I'm doing well, thank you!"
}
```

| Field  | Type                     | Required | Description               |
| ------ | ------------------------ | -------- | ------------------------- |
| `type` | `"assistant-transcript"` | Yes      | Message discriminator     |
| `text` | `string`                 | Yes      | Assistant's response text |

---

### `assistant-audio`

TTS audio chunk for client playback.

```json
{
  "type": "assistant-audio",
  "data": "base64-encoded-audio-bytes"
}
```

| Field  | Type                | Required | Description                |
| ------ | ------------------- | -------- | -------------------------- |
| `type` | `"assistant-audio"` | Yes      | Message discriminator      |
| `data` | `string`            | Yes      | Base64-encoded audio chunk |

---

### `assistant-audio-end`

Marks the end of the current audio response.

```json
{
  "type": "assistant-audio-end"
}
```

| Field  | Type                    | Required | Description           |
| ------ | ----------------------- | -------- | --------------------- |
| `type` | `"assistant-audio-end"` | Yes      | Message discriminator |

**Behavior**: Client should stop waiting for more audio chunks for the current response. Also sent on barge-in to signal playback stop.

---

### `error`

Server-side error notification.

```json
{
  "type": "error",
  "code": "INVALID_MESSAGE",
  "message": "Missing required field: type"
}
```

| Field     | Type      | Required | Description                      |
| --------- | --------- | -------- | -------------------------------- |
| `type`    | `"error"` | Yes      | Message discriminator            |
| `code`    | `string`  | Yes      | Machine-readable error code      |
| `message` | `string`  | Yes      | Human-readable error description |

**Error Codes** (Phase 1 definitions):
| Code | When |
|------|------|
| `INVALID_MESSAGE` | Client message fails schema validation |
| `SESSION_NOT_FOUND` | Operation on unknown session ID |
| `SESSION_EXPIRED` | Resume attempt after 30s cleanup |
| `CONNECTION_FAILED` | Voice provider connection failed |
| `INTERNAL_ERROR` | Unexpected server error |

---

## Validation Rules

1. All incoming messages MUST be valid JSON. Non-JSON payloads receive an `error` response with code `INVALID_MESSAGE`.
2. All incoming messages MUST match the `ClientMessage` schema union. Unknown `type` values receive an `error` response.
3. Missing required fields receive an `error` response identifying the missing field.
4. Extra fields are silently ignored (schema strips unknown properties).
5. Validation errors do NOT terminate the WebSocket connection.

---

## Sequence Diagrams

### New Session

```
Client                     Server
  │  session-start {}  ──►  │
  │                         │── create session
  │                         │── connect RealtimeSession
  │  ◄── session-ack {id}   │
  │                         │
  │  audio-chunk {data} ──► │── forward to OpenAI (Phase 2)
```

### Session Resume (Success)

```
Client                     Server
  │  (disconnect)           │── start 30s timer
  │                         │
  │  (reconnect)            │
  │  session-start {id} ──► │── cancel timer
  │  ◄── session-resumed    │
```

### Session Resume (Expired)

```
Client                     Server
  │  (disconnect)           │── start 30s timer
  │                         │── 30s elapsed → cleanup
  │  (reconnect)            │
  │  session-start {id} ──► │── session not found
  │  ◄── session-expired    │
```

### Invalid Message

```
Client                     Server
  │  {"type":"unknown"} ──► │── schema validation fails
  │  ◄── error {code, msg}  │── session stays active
```
