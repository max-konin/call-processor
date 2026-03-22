# Implementation Plan: Phase 1 — Core Services

**Branch**: `001-core-services` | **Date**: 2026-03-22 | **Spec**: [specs/001-core-services/spec.md](spec.md)
**Input**: Feature specification from `specs/001-core-services/spec.md`

## Summary

Implement the foundational Effect services for the real-time voice assistant: `AppConfig` (environment configuration), `RealtimeAgentService` (OpenAI Realtime API connection lifecycle), `SessionManager` (session create/resume/expire/destroy), and protocol schemas (Effect Schema definitions for all 12 client-server message types). This phase establishes the service layer that Phase 2 will wire to HTTP/WS handlers. All services follow Effect Context Tag + Layer patterns with co-located TDD tests using mocked `RealtimeTransportLayer`.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict) on Bun runtime
**Primary Dependencies**: `effect` ^3.21, `@effect/platform` ^0.96, `@effect/platform-bun` ^0.89, `@effect/schema` ^0.75, `@openai/agents` ^0.7 + `@openai/agents/realtime`, `zod` ^3 (peer dep)
**Storage**: N/A — in-memory session state only
**Testing**: `bun:test` with Effect-native assertions (`Effect.runPromise`, `Deferred`, `Ref`, `Schedule`)
**Target Platform**: Bun server (Linux/macOS), browser client (Phase 3)
**Project Type**: Web service (real-time voice assistant)
**Performance Goals**: Session creation <2s, 50+ concurrent sessions without degradation (design target, validated in Phase 2)
**Constraints**: Server startup <3s, session resume within 30s window, no audio payload logging
**Scale/Scope**: Single server, in-memory state, ~10 source files for Phase 1

## Constitution Check (Pre-Research Gate)

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

- [x] Effect-first architecture preserved — All services modeled with `Context.Tag` + `Layer.effect`/`Layer.succeed`. `RealtimeAgent`/`RealtimeSession` SDK calls are wrapped in `RealtimeAgentService` layer, never called directly in handlers.
- [x] Test-first plan defined — Every service gets a co-located `*.test.ts`. Tests written before implementation (red-green-refactor). Mock `RealtimeTransportLayer` for unit tests, no real OpenAI calls.
- [x] Protocol schema coverage defined — All 4 client-to-server and 8 server-to-client message types defined as `Schema.Struct` + `Schema.Union` in `src/protocol/messages.ts` with decode/encode round-trip tests.
- [x] Server-side security constraints preserved — `OPENAI_API_KEY` read from env via `Effect.Config`, never exposed to client. Session IDs are server-generated UUIDs. All incoming client messages validated by Effect Schema before processing.
- [x] Barge-in behavior addressed — `interrupt` message schema defined in Phase 1. Barge-in handling behavior (state transitions, audio cancellation) deferred to Phase 2 per spec assumptions. Schema readiness ensures Phase 2 can wire it immediately.

## Project Structure

### Documentation (this feature)

```text
specs/001-core-services/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output (WebSocket protocol contracts)
│   └── websocket-protocol.md
├── checklists/
│   └── requirements.md  # Quality checklist (completed)
└── tasks.md             # Phase 2 output (/speckit.tasks command)
```

### Source Code (repository root)

```text
src/
├── index.ts                        # Stub (real server wiring is Phase 2)
├── config/
│   ├── app-config.ts               # MODIFY: simplify to OPENAI_API_KEY + PORT
│   └── app-config.test.ts          # MODIFY: update tests for new config shape
├── protocol/
│   ├── messages.ts                 # REPLACE: new protocol per PDR §4
│   └── messages.test.ts            # REPLACE: tests for all 12 message schemas
├── services/
│   ├── realtime-agent.ts           # NEW: RealtimeAgent + RealtimeSession lifecycle
│   ├── realtime-agent.test.ts      # NEW: tests with mock transport
│   ├── session-manager.ts          # NEW: session registry + lifecycle
│   ├── session-manager.test.ts     # NEW: create/resume/expire/destroy tests
│   ├── web-socket.ts               # KEEP: expand interface in Phase 2
│   └── web-socket.test.ts          # KEEP: expand in Phase 2
├── layers/
│   └── live.ts                     # REPLACE: new service composition
└── testing/
    └── helpers.ts                  # NEW (if needed): test utilities

# Files to DELETE (legacy multi-provider):
#   src/services/conversation-manager.ts + .test.ts
#   src/services/deepgram.ts + .test.ts
#   src/services/eleven-labs.ts + .test.ts
#   src/services/open-ai.ts + .test.ts
```

**Structure Decision**: Single-project layout. All source under `src/` with co-located tests. Legacy multi-provider services (deepgram, eleven-labs, open-ai, conversation-manager) are deleted. New services (realtime-agent, session-manager) replace them. Protocol schemas are fully rewritten. `layers/live.ts` is recomposed with the new service set.

## Complexity Tracking

> No constitution violations. All design choices align with the five core principles.

| Violation | Why Needed | Simpler Alternative Rejected Because |
| --------- | ---------- | ------------------------------------ |
| (none)    | —          | —                                    |

## Constitution Check (Post-Design Gate)

_Re-evaluation after Phase 1 design artifacts are complete._

- [x] **I. Effect-first architecture** — `data-model.md` defines `AppConfigService`, `RealtimeAgentService`, `SessionManager` all as `Context.Tag` + `Layer` services. `RealtimeSession` SDK is wrapped behind `RealtimeAgentService.createSession()`. No direct SDK calls in handlers.
- [x] **II. Test-first plan** — Every new service (`realtime-agent.ts`, `session-manager.ts`) and modified module (`app-config.ts`, `messages.ts`) has a co-located `*.test.ts`. Mock `RealtimeTransportLayer` strategy documented in `research.md`.
- [x] **III. Protocol schema coverage** — `contracts/websocket-protocol.md` defines all 12 message types with field-level detail. `data-model.md` specifies `Schema.Struct` + `Schema.Union` pattern. Round-trip decode/encode tests planned.
- [x] **IV. Server-side security** — `AppConfig` reads `OPENAI_API_KEY` from env via `Effect.Config`. Session IDs are server-generated UUIDs. All client messages validated by Effect Schema before processing.
- [x] **V. Barge-in addressed** — `interrupt` message schema defined in contracts. Barge-in handling behavior deferred to Phase 2 per spec assumptions. `research.md` documents native VAD/barge-in in the SDK transport layer.

**Result**: All five gates PASS. No violations.

## Generated Artifacts

| Artifact      | Path                                                      | Status   |
| ------------- | --------------------------------------------------------- | -------- |
| Plan          | `specs/001-core-services/plan.md`                         | Complete |
| Research      | `specs/001-core-services/research.md`                     | Complete |
| Data Model    | `specs/001-core-services/data-model.md`                   | Complete |
| Contracts     | `specs/001-core-services/contracts/websocket-protocol.md` | Complete |
| Quickstart    | `specs/001-core-services/quickstart.md`                   | Complete |
| Agent Context | `AGENTS.md`                                               | Updated  |
