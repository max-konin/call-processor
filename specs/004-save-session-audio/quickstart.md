# Quickstart: Session Audio File Capture

**Feature**: 004-save-session-audio  
**Date**: 2026-03-24

## Prerequisites

- Bun installed
- `OPENAI_API_KEY` set
- Writable local directory for persisted recordings
- Optional: `SESSION_RECORDINGS_ROOT` set (defaults to `.data/session-audio`)

## Development Setup

```bash
bun install
export SESSION_RECORDINGS_ROOT=".data/session-audio"
bun run dev
```

Server runs at `http://localhost:8080`.

## Implementation Order (TDD)

1. Add failing tests for new persistence service (`session-audio-store.test.ts`).
2. Implement `SessionAudioStore` Effect service:
   - deterministic session folder derivation
   - inbound/outbound append operations
   - finalization behavior
3. Add failing session lifecycle tests (`session-manager.test.ts`) for finalize-on-destroy and finalize-on-timeout.
4. Integrate service into session lifecycle (`session-manager.ts`, `live.ts`).
5. Add failing runtime integration tests (`index.test.ts`) for inbound/outbound capture and non-fatal write failures.
6. Hook append calls into runtime event/message flow (`server-runtime.ts`).
7. Add config support and tests for recordings root path (`app-config.ts`, `app-config.test.ts`).

## Verification Commands

```bash
bun test
bun run typecheck
bun run lint
bun run format:check
```

## Manual Validation

1. Start a session and exchange two-way audio.
2. End session and verify a per-session directory exists under configured recordings root.
3. Confirm `metadata.json` and `inbound.pcm` and/or `outbound.pcm` exist in the session directory.
4. Confirm recordings are not available from HTTP routes (including static asset paths).
5. Simulate write failure (read-only folder) and verify session still operates while failure is logged.

## Expected Outputs

- Per-session isolated folders with standardized PCM files.
- Finalized files available quickly after session termination.
- No protocol schema changes and no new HTTP endpoints.
