# Contract: Session Audio Storage

**Feature**: 004-save-session-audio  
**Date**: 2026-03-24

## Purpose

Define the storage contract for session audio persistence. This feature does not add or change public HTTP/WebSocket message schemas.

## Scope

- Capture and persist inbound and outbound audio to disk.
- Isolate files by per-session directory.
- Keep recordings private to server filesystem (no HTTP exposure).

## Directory Layout Contract

```text
<recordings-root>/
└── <safe-session-key>/
    ├── metadata.json    # Mapping + finalize metadata for operator lookup
    ├── inbound.pcm      # Optional: present only when inbound audio exists
    └── outbound.pcm     # Optional: present only when outbound audio exists
```

## Naming and Mapping Rules

- `<safe-session-key>` MUST be deterministically derived from `sessionId`.
- Mapping MUST be stable and reversible for operational lookup by `sessionId`.
- Folder names MUST be filesystem-safe.

## File Format Contract

- Both directions use the same standardized format: `pcm-s16le`.
- Zero-byte files MUST NOT be emitted.
- If a direction has no captured audio, that direction file is omitted.

## Lifecycle Contract

- Recording context is initialized when session is created.
- Audio data is appended during live session processing.
- Finalization occurs on any terminal session path:
  - explicit session end
  - provider unrecoverable termination
  - disconnect timeout expiry
- Recording failures MUST NOT terminate active conversation processing.

## Security and Exposure Contract

- Recording files MUST NOT be served via HTTP endpoints.
- Recording files MUST NOT be written under static `public/` assets.
- Requests under `/recordings` MUST return `404 Not Found`.
- Raw audio payload/base64 content MUST NOT be logged.

## Protocol Impact

- WebSocket protocol message schemas: no change.
- HTTP route surface: no change.
