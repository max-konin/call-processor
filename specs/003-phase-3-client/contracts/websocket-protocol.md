# WebSocket Protocol Contract: Client ↔ Server

**Feature**: 003-phase-3-client  
**Date**: 2026-03-23  
**Source of truth**: `src/protocol/messages.ts` (Effect Schema definitions)

This contract documents the existing WebSocket protocol that the browser client must implement. No protocol changes are introduced in Phase 3.

## Transport

- **Endpoint**: `ws://localhost:{PORT}/ws`
- **Format**: JSON text frames
- **Connection**: Single WebSocket per browser tab
- **Reconnect**: Client auto-reconnects on unexpected close, sends `session-start` with previous `sessionId`

## Client → Server Messages

### `session-start`

Start a new session or resume an existing one.

```json
{
  "type": "session-start",
  "sessionId": "optional-uuid-for-resume"
}
```

| Field       | Type              | Required | Description                          |
| ----------- | ----------------- | -------- | ------------------------------------ |
| `type`      | `"session-start"` | Yes      | Message discriminator                |
| `sessionId` | `string`          | No       | If provided, attempts session resume |

### `audio-chunk`

Send captured microphone audio.

```json
{
  "type": "audio-chunk",
  "data": "base64-encoded-pcm16-24khz-mono"
}
```

| Field  | Type            | Required | Description                                      |
| ------ | --------------- | -------- | ------------------------------------------------ |
| `type` | `"audio-chunk"` | Yes      | Message discriminator                            |
| `data` | `string`        | Yes      | Base64-encoded PCM16, 24kHz, mono, little-endian |

### `interrupt`

Explicitly interrupt current assistant response.

```json
{
  "type": "interrupt"
}
```

### `session-end`

Gracefully end the current session.

```json
{
  "type": "session-end"
}
```

## Server → Client Messages

### `session-ack`

New session created successfully.

```json
{
  "type": "session-ack",
  "sessionId": "uuid"
}
```

**Client action**: Store `sessionId` in `sessionStorage`. Transition to `active` state.

### `session-resumed`

Session resume succeeded.

```json
{
  "type": "session-resumed",
  "sessionId": "uuid"
}
```

**Client action**: Confirm `sessionId` in `sessionStorage`. Transition to `active` state.

### `session-expired`

Session resume failed (past 30-second window).

```json
{
  "type": "session-expired",
  "reason": "timeout"
}
```

**Client action**: Clear `sessionStorage`. Transition to `expired` state. Show restart prompt.

### `user-transcript`

Finalized user speech transcript.

```json
{
  "type": "user-transcript",
  "text": "what the user said",
  "isFinal": true
}
```

**Client action**: If `isFinal === true`, append to transcript display. Ignore if `isFinal === false` (suppress partial fragments per FR-008).

### `assistant-transcript`

Finalized assistant text response.

```json
{
  "type": "assistant-transcript",
  "text": "what the assistant said"
}
```

**Client action**: Append to transcript display after the corresponding user entry.

### `assistant-audio`

Audio chunk of assistant speech.

```json
{
  "type": "assistant-audio",
  "data": "base64-encoded-pcm16-24khz-mono"
}
```

**Client action**: Decode PCM16, create AudioBuffer at 24kHz, schedule for gapless playback.

### `assistant-audio-end`

End of current assistant audio response.

```json
{
  "type": "assistant-audio-end"
}
```

**Client action**: Mark response boundary. UI returns to idle-listening indicator after queued audio finishes.

### `error`

Server error notification.

```json
{
  "type": "error",
  "code": "error-code",
  "message": "Human-readable description"
}
```

**Client action**: Display error message. Transition to `error` state if session-fatal.

## Message Sequence Diagrams

### Happy Path: New Session

```
Client                          Server
  |                                |
  |-- session-start {} ----------->|
  |<--------- session-ack {id} ----|
  |                                |
  |-- audio-chunk {data} -------->|  (continuous)
  |                                |
  |<-- user-transcript {final} ----|
  |<-- assistant-audio {data} -----|  (multiple chunks)
  |<-- assistant-audio-end --------|
  |<-- assistant-transcript {text} |
  |                                |
  |-- session-end --------------->|
```

### Barge-In (Interrupt)

```
Client                          Server
  |                                |
  |<-- assistant-audio {data} -----|  (playing)
  |<-- assistant-audio {data} -----|
  |                                |
  |   [user starts speaking]       |
  |                                |  (server VAD detects speech)
  |<-- assistant-audio-end --------|  (server truncates)
  |                                |
  |-- audio-chunk {data} -------->|  (user's new input)
  |                                |
  |<-- user-transcript {final} ----|
  |<-- assistant-audio {data} -----|  (new response)
```

Client stops playback on receiving `assistant-audio-end` during an active response, or can send explicit `interrupt` message.

### Reconnect Within 30s Window

```
Client                          Server
  |                                |
  |   [WebSocket drops]           |
  |                                |
  |-- [reconnect WebSocket] ----->|
  |-- session-start {sessionId} ->|
  |<-- session-resumed {id} ------|
  |                                |
  |-- audio-chunk {data} -------->|  (continue conversation)
```

### Reconnect After Expiry

```
Client                          Server
  |                                |
  |   [WebSocket drops, >30s]     |
  |                                |
  |-- [reconnect WebSocket] ----->|
  |-- session-start {sessionId} ->|
  |<-- session-expired {reason} --|
  |                                |
  |   [clear sessionStorage]      |
  |   [show "Start New Session"]  |
  |                                |
  |-- session-start {} ---------->|  (user clicks restart)
  |<-- session-ack {newId} -------|
```
