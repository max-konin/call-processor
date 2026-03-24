# Data Model: Phase 3 - Client

**Feature**: 003-phase-3-client  
**Date**: 2026-03-23

## Entities

### ClientState

The top-level state machine governing the browser client lifecycle.

| Field       | Type                                        | Description                             |
| ----------- | ------------------------------------------- | --------------------------------------- |
| `status`    | `ClientStatus` (enum)                       | Current lifecycle phase                 |
| `sessionId` | `string \| null`                            | Active or last-known session identifier |
| `error`     | `{ code: string, message: string } \| null` | Most recent error context, if any       |

**ClientStatus enum values**:

| Value          | Description                                        | Transitions To                  |
| -------------- | -------------------------------------------------- | ------------------------------- |
| `idle`         | Initial state; no session active                   | `connecting`                    |
| `connecting`   | WebSocket opening / session-start sent             | `active`, `error`               |
| `active`       | Session acknowledged; mic streaming, audio playing | `reconnecting`, `idle`, `error` |
| `reconnecting` | Disconnected; auto-resume in progress (up to 30s)  | `active`, `expired`             |
| `expired`      | Resume window exhausted; session unrecoverable     | `connecting`, `idle`            |
| `error`        | Unrecoverable error during session                 | `connecting`, `idle`            |

**State transition triggers**:

```
idle → connecting          : User clicks "Start Session"
connecting → active        : Receive session-ack or session-resumed
connecting → error         : WebSocket error or timeout
active → reconnecting      : WebSocket close (unexpected)
active → idle              : User clicks "End Session" / session-end sent
active → error             : Receive error message from server
reconnecting → active      : Receive session-resumed
reconnecting → expired     : 30s timeout or receive session-expired
expired → connecting       : User clicks "Start New Session"
error → connecting         : User clicks retry action
```

### TranscriptEntry

A single finalized utterance in the conversation history.

| Field       | Type                    | Description                                           |
| ----------- | ----------------------- | ----------------------------------------------------- |
| `role`      | `"user" \| "assistant"` | Speaker identity                                      |
| `text`      | `string`                | Finalized transcript text (non-empty, non-whitespace) |
| `timestamp` | `number`                | `Date.now()` at time of receipt                       |

**Validation rules**:

- `text` must be non-empty after trimming. Empty/whitespace-only entries are silently discarded.
- Entries are appended in chronological order. No reordering or insertion.
- The transcript array is cleared when a new session starts (`status` transitions to `connecting` from `idle` or `expired`).

### PlaybackState

Tracks the audio playback queue and scheduling.

| Field           | Type                      | Description                                                |
| --------------- | ------------------------- | ---------------------------------------------------------- |
| `isPlaying`     | `boolean`                 | Whether any audio source is currently scheduled or playing |
| `sources`       | `AudioBufferSourceNode[]` | Active source nodes (for interrupt cleanup)                |
| `nextStartTime` | `number`                  | Web Audio clock time for next chunk scheduling             |
| `gainNode`      | `GainNode`                | Output gain node (for click-free interrupt ramp)           |

**Lifecycle rules**:

- On `assistant-audio` message: decode PCM16, create AudioBuffer at 24kHz, schedule via `source.start(nextStartTime)`.
- On `assistant-audio-end` message: mark current response boundary. UI may transition to idle-listening indicator.
- On interrupt (barge-in): stop all active sources, clear `sources` array, reset `nextStartTime`, ramp gain to 0 then back to 1.
- On new session start: interrupt and reset all playback state.

### MicrophoneCaptureState

Tracks the microphone capture pipeline.

| Field          | Type                       | Description                                       |
| -------------- | -------------------------- | ------------------------------------------------- |
| `stream`       | `MediaStream \| null`      | Active mic stream from getUserMedia               |
| `audioContext` | `AudioContext \| null`     | Audio context for capture pipeline                |
| `workletNode`  | `AudioWorkletNode \| null` | Capture processor node                            |
| `isCapturing`  | `boolean`                  | Whether audio is actively being captured and sent |

**Lifecycle rules**:

- Created when user starts a session and grants mic permission.
- `audioContext.resume()` must be called from the button click handler (Safari requirement).
- AudioWorklet processor downsamples to 24kHz and converts to PCM16 in real-time.
- Destroyed on session end or when user explicitly stops.
- On mic permission denied: set `isCapturing = false`, surface error to UI, allow retry.

## Relationships

```
ClientState
├── has many → TranscriptEntry[]     (cleared on new session)
├── has one  → PlaybackState         (reset on interrupt or new session)
└── has one  → MicrophoneCaptureState (created/destroyed with session)
```

## Wire Protocol Messages (existing, no changes)

The client consumes the protocol defined in `src/protocol/messages.ts`. No schema changes needed.

**Client → Server**: `session-start`, `audio-chunk`, `interrupt`, `session-end`  
**Server → Client**: `session-ack`, `user-transcript`, `assistant-transcript`, `assistant-audio`, `assistant-audio-end`, `error`, `session-resumed`, `session-expired`

## Storage

- **sessionStorage**: `sessionId` key persists across page refresh for reconnect.
- No other persistent storage. All state is in-memory and reset on tab close.
