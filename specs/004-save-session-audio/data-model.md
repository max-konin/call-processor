# Data Model: Session Audio File Capture

**Feature**: 004-save-session-audio  
**Date**: 2026-03-24

## Entities

### SessionRecording

Represents the persisted recording container for one voice session.

| Field                | Type                                                                  | Description                                                 |
| -------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------- |
| `sessionId`          | `string`                                                              | Canonical session identifier from runtime lifecycle.        |
| `safeSessionKey`     | `string`                                                              | Filesystem-safe deterministic key derived from `sessionId`. |
| `directoryPath`      | `string`                                                              | Absolute path to the per-session recording directory.       |
| `createdAtMs`        | `number`                                                              | Epoch milliseconds when recording context was initialized.  |
| `finalizedAtMs`      | `number \| null`                                                      | Epoch milliseconds when recording finalization completed.   |
| `status`             | `"active" \| "finalized" \| "failed"`                                 | Recording lifecycle state.                                  |
| `finalizationReason` | `"session-end" \| "provider-failure" \| "disconnect-timeout" \| null` | Terminal reason when finalized.                             |

**Validation rules**:

- `sessionId` must be non-empty.
- `safeSessionKey` must be deterministic for a given `sessionId`.
- `directoryPath` must never resolve under the static `public/` directory.

### DirectionalAudioFile

Represents one direction-specific recording file for a session.

| Field        | Type                      | Description                                        |
| ------------ | ------------------------- | -------------------------------------------------- |
| `sessionId`  | `string`                  | Owning session identifier.                         |
| `direction`  | `"inbound" \| "outbound"` | Audio direction relative to server.                |
| `filePath`   | `string`                  | Finalized audio file path (`.wav`).                |
| `format`     | `"wav-pcm16"`             | Standardized playback-friendly format.             |
| `byteLength` | `number`                  | Total payload bytes written for this direction.    |
| `chunkCount` | `number`                  | Number of appended chunks.                         |
| `hasAudio`   | `boolean`                 | Whether any non-empty audio chunks were persisted. |

**Validation rules**:

- Exactly one file per direction per session.
- File is finalized only if `hasAudio = true`.
- Zero-byte outputs are not allowed.

### RecordingPersistenceEvent

Operational record for write/finalization outcomes.

| Field         | Type                                                                                 | Description                           |
| ------------- | ------------------------------------------------------------------------------------ | ------------------------------------- |
| `sessionId`   | `string`                                                                             | Related session identifier.           |
| `eventType`   | `"append-succeeded" \| "append-failed" \| "finalize-succeeded" \| "finalize-failed"` | Persistence operation outcome.        |
| `direction`   | `"inbound" \| "outbound" \| null`                                                    | Optional direction for append events. |
| `timestampMs` | `number`                                                                             | Event timestamp.                      |
| `errorCode`   | `string \| null`                                                                     | Error classification when failed.     |

**Validation rules**:

- Audio payload content must not be logged as part of event fields.
- Failed events do not transition runtime session to failed conversation state.

## Relationships

```text
SessionRecording
├── has up to 2 -> DirectionalAudioFile (inbound, outbound)
└── has many    -> RecordingPersistenceEvent
```

## State Transitions

### SessionRecording

```text
active -> finalized   : finalize succeeds on terminal lifecycle event
active -> failed      : finalization attempt fails (session still ends normally)
failed -> finalized   : optional recovery finalization succeeds later
```

### DirectionalAudioFile

```text
not-created -> writing     : first valid chunk for direction arrives
writing -> finalized       : session finalization writes valid WAV output
writing -> discarded       : no valid bytes or finalization failure
```

## Scale and Volume Assumptions

- Maximum two recording files per session.
- Indefinite retention increases disk usage linearly with session count.
- Concurrent sessions may append to different files at the same time and must remain isolated by session directory.
