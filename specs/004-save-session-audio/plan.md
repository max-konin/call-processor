# Implementation Plan: Session Audio File Capture

**Branch**: `004-save-session-audio` | **Date**: 2026-03-24 | **Spec**: `specs/004-save-session-audio/spec.md`
**Input**: Feature specification from `/specs/004-save-session-audio/spec.md`

## Summary

Add server-side session audio persistence for both inbound (client to provider) and outbound (provider to client) directions. Each session gets its own deterministic filesystem-safe folder and two direction-specific recordings in one standardized playback-friendly format. Recording persistence must never break active conversation flow; write/finalization failures are logged as operational events while sessions continue. Recordings remain disk-only and are never exposed by HTTP endpoints.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict), Bun runtime  
**Primary Dependencies**: `effect` ^3.21, `@effect/platform` ^0.96, `@effect/platform-bun` ^0.89, `@effect/schema` ^0.75, `@openai/agents-realtime` ^0.7  
**Storage**: Local filesystem (per-session folder + inbound/outbound audio files + lightweight metadata)  
**Testing**: `bun:test` with co-located `*.test.ts`; integration tests in `src/index.test.ts` and service tests in `src/services/*.test.ts`  
**Target Platform**: Bun server on macOS/Linux local or server environments with writable disk  
**Project Type**: Real-time web service (WebSocket server + browser client)  
**Performance Goals**: Recording files available within 5 seconds after session end; recording write path does not add perceptible latency to audio forwarding; active sessions survive 100% of induced recording write failures  
**Constraints**: No client/API key exposure, no HTTP serving of recordings, no audio payload logging, deterministic session-id-to-folder mapping, indefinite retention until manual delete  
**Scale/Scope**: In-memory session lifecycle remains unchanged; add durable audio artifacts per completed session (2 files max, one per direction)

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

- [x] Effect-first architecture preserved - Introduce a dedicated `SessionAudioStore` Effect service (Context Tag + Layer) for filesystem operations; runtime/handlers call service only.
- [x] Test-first plan defined - Add fail-first tests for audio capture persistence, finalization on all teardown paths, and failure-tolerant behavior.
- [x] Protocol schema coverage defined - No protocol message changes; existing Effect Schema contracts in `src/protocol/messages.ts` remain valid, with regression tests proving unchanged behavior.
- [x] Server-side security constraints preserved - Recordings remain server-side on disk and are explicitly excluded from HTTP/static serving paths.
- [x] Barge-in behavior addressed where applicable - Barge-in semantics remain unchanged; persistence hooks are append-only and must not interfere with interrupt/listening transitions.

### Post-Design Constitution Re-check

- [x] Effect-first architecture preserved - Design keeps all file I/O inside `SessionAudioStore` and injects via `LiveLayer`.
- [x] Test-first plan defined - Design identifies co-located tests in `session-audio-store.test.ts`, `session-manager.test.ts`, and `index.test.ts` before implementation.
- [x] Protocol schema coverage defined - No wire-level contract additions/removals; clarify with explicit "no protocol delta" contract doc.
- [x] Server-side security constraints preserved - Design includes explicit requirement: recordings are disk-only and not exposed through HTTP endpoints.
- [x] Barge-in behavior addressed where applicable - No change to `interrupt` flow or provider event handling; persistence failure path is isolated and non-fatal.

## Project Structure

### Documentation (this feature)

```text
specs/004-save-session-audio/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── session-audio-storage.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── config/
│   ├── app-config.ts                    # MODIFY: add recording root config
│   └── app-config.test.ts               # MODIFY: config coverage for recording root
├── layers/
│   └── live.ts                          # MODIFY: compose SessionAudioStoreLive
├── server/
│   └── server-runtime.ts                # MODIFY: inbound/outbound append hooks, non-fatal error handling
├── services/
│   ├── session-audio-store.ts           # NEW: filesystem persistence service
│   ├── session-audio-store.test.ts      # NEW: service-level persistence/finalization tests
│   ├── session-manager.ts               # MODIFY: init/finalize recording lifecycle on create/destroy/expiry
│   └── session-manager.test.ts          # MODIFY: teardown/finalization coverage
└── index.test.ts                        # MODIFY: integration scenarios for recording behavior

# Tests are co-located in src/** as *.test.ts
```

**Structure Decision**: Single-project structure remains. Add one new Effect service for disk persistence and wire it into existing runtime/session lifecycle layers. No frontend or protocol file changes are required.

## Complexity Tracking

> No constitution violations and no justified exceptions required.
