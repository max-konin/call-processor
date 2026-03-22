# Implementation Plan: Phase 2 - Server Integration

**Branch**: `002-server-integration` | **Date**: 2026-03-22 | **Spec**: [specs/002-server-integration/spec.md](spec.md)
**Input**: Feature specification from `specs/002-server-integration/spec.md`

## Summary

Implement Bun WebSocket server integration that binds each client connection to a `SessionManager` session, routes inbound audio and control messages into `RealtimeSession`, and forwards assistant audio/final transcript events back to the same client. This phase adds final-only transcript persistence, interruption signaling (`assistant-audio-end`), reconnect handling with a 30-second resume window, and structured lifecycle/error logging via Effect services.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict) on Bun runtime
**Primary Dependencies**: `effect` ^3.21, `@effect/platform` ^0.96, `@effect/platform-bun` ^0.89, `@effect/schema` ^0.75, `@openai/agents` ^0.7
**Storage**: In-memory only (`SessionManager` registry + transcript map), reset on process restart
**Testing**: `bun:test` with `Effect.runPromise`, co-located `*.test.ts`, mocked realtime/session transport events
**Target Platform**: Bun server process with browser WebSocket clients
**Project Type**: Real-time web service
**Performance Goals**: `session-start` ack <= 2s for >=95% requests; assistant audio start <= 2s after user stop in >=95% turns
**Constraints**: No client auth in Phase 2, no app-layer rate limiting, no audio/base64 logging, 30-second resume window, final transcripts only
**Scale/Scope**: Minimum 50 concurrent isolated sessions; single server instance; protocol already defined in `src/protocol/messages.ts`

## Constitution Check (Pre-Research Gate)

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

- [x] Effect-first architecture preserved - route handlers delegate to Effect services (`SessionManager`, `RealtimeAgent`, `WebSocketTransport`, new `TranscriptStore`) with Context Tags + Layers.
- [x] Test-first plan defined - add fail-first tests for WebSocket routing, transcript filtering, reconnect timeout behavior, interruption signaling, and isolation; co-located in `src/**`.
- [x] Protocol schema coverage defined - all inbound client payloads decoded via `validateClientMessage`; server events continue to conform to existing schema unions.
- [x] Server-side security constraints preserved - provider key remains server-only, client payloads validated before action, and per-session isolation is enforced in connection/session binding.
- [x] Barge-in behavior addressed - explicit `interrupt` and provider interruption events both produce deterministic `assistant-audio-end` and return-to-listening flow.

## Project Structure

### Documentation (this feature)

```text
specs/002-server-integration/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── websocket-session-flow.md
├── checklists/
│   └── requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── index.ts                           # REPLACE: Bun HTTP + WebSocket server wiring
├── layers/
│   └── live.ts                        # MODIFY: include TranscriptStore + server integration dependencies
├── protocol/
│   ├── errors.ts                      # MODIFY: map runtime failures to protocol error codes
│   ├── messages.ts                    # KEEP: Phase 1 schema source of truth
│   └── messages.test.ts               # MODIFY: add coverage for any new protocol invariants
├── services/
│   ├── realtime-agent.ts              # MODIFY: expose event subscription hooks used by server wiring
│   ├── realtime-agent.test.ts         # MODIFY: interruption/disconnect behavior coverage
│   ├── session-manager.ts             # MODIFY: reconnect race handling + session binding helpers
│   ├── session-manager.test.ts        # MODIFY: reconnect window and concurrent resume tests
│   ├── transcript-store.ts            # NEW: finalized transcript persistence per session
│   ├── transcript-store.test.ts       # NEW: final-only append/read ordering tests
│   ├── web-socket.ts                  # REPLACE: concrete connection registry + typed send/broadcast helpers
│   └── web-socket.test.ts             # REPLACE: routing, validation, and isolation tests
└── testing/
    └── helpers.ts                     # NEW/MODIFY: fake socket + fake realtime event fixtures

public/
└── index.html                         # KEEP for Phase 2 smoke test compatibility
```

**Structure Decision**: Keep the current single-project `src/` layout. Add `transcript-store` as a dedicated Effect service, expand `web-socket.ts` from stub to transport implementation, and wire all runtime orchestration in `src/index.ts` while preserving schema-first protocol boundaries.

## Complexity Tracking

> No constitution violations. Design remains within established architecture constraints.

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --------- | ---------- | ------------------------------------ |
| (none)    | -          | -                                    |

## Constitution Check (Post-Design Gate)

_Re-evaluation after design artifacts (`research.md`, `data-model.md`, `contracts/`, `quickstart.md`)._

- [x] **I. Effect-first architecture** - Data model keeps all mutable runtime state in Effect services/layers; no direct SDK handling in WebSocket handler code paths.
- [x] **II. Test-first** - Quickstart and research define fail-first tests for each user story and edge case before implementation edits.
- [x] **III. Schema-validated protocol** - Contract keeps `src/protocol/messages.ts` as the authoritative runtime validator and defines error handling for malformed payloads.
- [x] **IV. Server-side security** - Contract enforces server-proxy topology, no API key exposure, validated inputs, and per-session routing isolation.
- [x] **V. Barge-in first-class** - Event flow explicitly models interruption paths (explicit interrupt + provider barge-in) with required playback-stop signaling.

**Result**: All gates PASS; no unresolved clarifications.

## Generated Artifacts

| Artifact      | Path                                                               | Status   |
| ------------- | ------------------------------------------------------------------ | -------- |
| Plan          | `specs/002-server-integration/plan.md`                             | Complete |
| Research      | `specs/002-server-integration/research.md`                         | Complete |
| Data Model    | `specs/002-server-integration/data-model.md`                       | Complete |
| Contracts     | `specs/002-server-integration/contracts/websocket-session-flow.md` | Complete |
| Quickstart    | `specs/002-server-integration/quickstart.md`                       | Complete |
| Agent Context | `AGENTS.md`                                                        | Updated  |
