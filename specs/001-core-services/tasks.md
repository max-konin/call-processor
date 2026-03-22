# Tasks: Phase 1 — Core Services

**Input**: Design documents from `specs/001-core-services/`
**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/websocket-protocol.md

**Tests**: Test tasks are REQUIRED by constitution. Write tests first and verify failures before implementation.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

- **Single project**: `src/` at repository root with co-located `*.test.ts`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Clean up legacy code, swap dependencies, prepare project for new architecture

- [x] T001 Update `package.json`: remove `@deepgram/sdk`, `elevenlabs`, `openai`, `@effect/ai`, `@effect/ai-openai`; add `@openai/agents` ^0.7 and `zod` ^3.24; run `bun install`
- [x] T002 Delete legacy service files: `src/services/deepgram.ts`, `src/services/deepgram.test.ts`, `src/services/eleven-labs.ts`, `src/services/eleven-labs.test.ts`, `src/services/open-ai.ts`, `src/services/open-ai.test.ts`, `src/services/conversation-manager.ts`, `src/services/conversation-manager.test.ts`
- [x] T002a Gut `src/layers/live.ts`: remove imports of `DeepgramLive`, `ElevenLabsLive`, `OpenAILive`, `ConversationManagerLive` and their usage in `Layer.mergeAll`; leave a minimal placeholder (just `AppConfigLive` + `WebSocketLive`) so the file compiles — full replacement happens in Phase 8 (T028)
- [x] T003 Update `src/services/web-socket.ts`: update `ServerMessage` import to reference new protocol schemas (type import only — keep existing service interface)
- [x] T004 Update `.env.example`: remove `DEEPGRAM_API_KEY`, `DEEPGRAM_MODEL`, `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL_ID`, `ELEVENLABS_VOICE_ID`, `OPENAI_MODEL`; keep only `OPENAI_API_KEY` and `PORT`

**Checkpoint**: Project compiles with new dependencies, no references to deleted services remain (except `layers/live.ts` which is replaced in Phase 2)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Error types and protocol schemas that ALL user stories depend on

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

### Error Types

- [x] T005 Define tagged error types (`ConfigMissingError`, `ConnectionError`, `SessionNotFoundError`, `SessionExpiredError`, `SessionCreateError`, `ProtocolError`) using `Data.TaggedError` in `src/protocol/errors.ts` per data-model.md §5

### Protocol Schemas (User Story 5 schemas, but foundational — all stories reference these types)

- [x] T006 [P] Write tests for all 4 client-to-server message schemas (session-start, audio-chunk, interrupt, session-end) in `src/protocol/messages.test.ts` — test valid decode, invalid decode (missing fields, wrong types), and unknown type rejection per contracts/websocket-protocol.md
- [x] T007 [P] Write tests for all 8 server-to-client message schemas (session-ack, user-transcript, assistant-transcript, assistant-audio, assistant-audio-end, error, session-resumed, session-expired) in `src/protocol/messages.test.ts` — test valid decode/encode round-trips per contracts/websocket-protocol.md
- [x] T008 [P] Write tests for `ClientMessage` union decode: valid messages route to correct schema, malformed JSON fails, unknown type fails in `src/protocol/messages.test.ts`
- [x] T009 Replace `src/protocol/messages.ts` with new schemas per data-model.md §4 and contracts/websocket-protocol.md: define all 12 message schemas using `Schema.Struct` + `Schema.Literal` discriminators, export `ClientMessage` and `ServerMessage` unions, export individual schemas and types
- [x] T010 Verify all protocol tests pass: run `bun test src/protocol/messages.test.ts`

**Checkpoint**: Foundation ready — all error types and protocol schemas are defined and tested. User story implementation can now begin.

---

## Phase 3: User Story 1 — Server Reads Configuration at Startup (Priority: P1) 🎯 MVP

**Goal**: `AppConfig` Effect service reads `OPENAI_API_KEY` (required) and `PORT` (optional, default 8080) from the environment. Server refuses to start if API key is missing.

**Independent Test**: Run `bun test src/config/app-config.test.ts` — verify config loads with all values, fails on missing API key, defaults port to 8080.

### Tests for User Story 1 (REQUIRED) ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T011 [US1] Write tests in `src/config/app-config.test.ts`: (1) loads `OPENAI_API_KEY` and `PORT` from env successfully, (2) fails with clear error when `OPENAI_API_KEY` is missing, (3) defaults `PORT` to 8080 when not set — use `ConfigProvider.fromMap` for test isolation per Effect testing patterns

### Implementation for User Story 1

- [x] T012 [US1] Modify `src/config/app-config.ts`: simplify `AppConfig` interface to `{ openAiApiKey: string; port: number }`, update `Config.all` to read only `OPENAI_API_KEY` (required) and `PORT` (optional with `Config.withDefault`), export `AppConfigService` tag and `AppConfigLive` layer per data-model.md §1
- [x] T013 [US1] Verify tests pass: run `bun test src/config/app-config.test.ts`

**Checkpoint**: AppConfig is functional. Server can read environment configuration and fail fast on missing values.

---

## Phase 4: User Story 2 — Client Starts a Voice Session (Priority: P1)

**Goal**: `RealtimeAgentService` wraps `@openai/agents/realtime` SDK to create/destroy `RealtimeSession` instances. `SessionManager` maintains an in-memory registry of active sessions with create/get/destroy operations.

**Independent Test**: Run `bun test src/services/realtime-agent.test.ts src/services/session-manager.test.ts` — verify session creation produces a unique ID, connects to voice provider (mocked), registers in session map, and cleans up on failure.

### Tests for User Story 2 (REQUIRED) ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T014 [P] [US2] Write tests in `src/services/realtime-agent.test.ts`: (1) `createSession` returns a `RealtimeSession` and calls `connect()` on transport, (2) `createSession` fails with `ConnectionError` when transport connection fails, (3) `destroySession` calls `close()` on the session — use mock `RealtimeTransportLayer` per research.md §R6
- [x] T015 [P] [US2] Write tests in `src/services/session-manager.test.ts`: (1) `create` produces a session with unique UUID and status `active`, (2) `create` stores session in registry (verifiable via `get`), (3) `get` returns session by ID, (4) `get` fails with `SessionNotFoundError` for unknown ID, (5) concurrent `create` calls produce independent sessions with unique IDs — use mock `RealtimeAgentService` layer

### Implementation for User Story 2

- [x] T016 [US2] Implement `RealtimeAgentService` in `src/services/realtime-agent.ts`: define `RealtimeAgentService` interface with `createSession(sessionId)` and `destroySession(session)` methods, define `RealtimeAgent` Context.Tag, implement `RealtimeAgentLive` layer that constructs a `RealtimeAgent` once and creates `RealtimeSession` instances per `createSession` call, handle connection errors with `ConnectionError` tagged error per research.md §R2
- [x] T017 [US2] Implement `SessionManager` in `src/services/session-manager.ts`: define `SessionManagerService` interface with `create`, `get`, `destroy` methods (resume/disconnect added in US3), define `SessionManager` Context.Tag, implement `SessionManagerLive` layer using `Ref<Map<string, SessionEntry>>` for registry, `create` generates UUID, calls `RealtimeAgentService.createSession`, stores `SessionEntry` with status `active`, `destroy` calls `RealtimeAgentService.destroySession` and removes entry, add structured logging per FR-015/FR-016 using `Effect.log` with `{ service: "SessionManager", event, sessionId }`
- [x] T018 [US2] Verify all US2 tests pass: run `bun test src/services/realtime-agent.test.ts src/services/session-manager.test.ts`

**Checkpoint**: Sessions can be created with a unique ID and provider connection, stored in registry, retrieved by ID, and destroyed cleanly. Provider connection failures are handled without dangling sessions.

---

## Phase 5: User Story 5 — Protocol Message Validation (Priority: P1)

**Goal**: All incoming client messages are validated against `ClientMessage` schema. Valid messages are accepted; invalid messages produce descriptive `ErrorMessage` responses without killing the session.

**Independent Test**: Already covered by Phase 2 protocol tests (T006–T010). This phase adds the validation helper function that wires schema decode to error responses.

**Note**: Protocol schemas were already implemented in Phase 2 (foundational). This phase adds the validation logic that maps decode failures to `ErrorMessage` responses — the "glue" between raw input and typed messages.

### Tests for User Story 5 (REQUIRED) ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T019 [US5] Write tests in `src/protocol/messages.test.ts` (append to existing): (1) `validateClientMessage` returns decoded message for valid input, (2) `validateClientMessage` returns `ProtocolError` with descriptive message for invalid input, (3) `validateClientMessage` returns `ProtocolError` for non-JSON string input, (4) `validateClientMessage` returns `ProtocolError` for unknown message type

### Implementation for User Story 5

- [x] T020 [US5] Add `validateClientMessage` function in `src/protocol/messages.ts`: accepts `unknown` input, decodes with `Schema.decodeUnknown(ClientMessage)`, maps `ParseError` to `ProtocolError` with human-readable message, returns `Effect<ClientMessage, ProtocolError>`
- [x] T021 [US5] Verify tests pass: run `bun test src/protocol/messages.test.ts`

**Checkpoint**: Any raw input can be validated against the protocol schema, producing either a typed `ClientMessage` or a descriptive `ProtocolError`. Sessions remain alive on validation failures.

---

## Phase 6: User Story 3 — Client Resumes a Disconnected Session (Priority: P2)

**Goal**: `SessionManager` supports session disconnection with a 30-second resume window. On disconnect, a cleanup timer fiber is forked. If client reconnects within 30s, the timer is cancelled and the session resumes. After 30s, the session is destroyed.

**Independent Test**: Run `bun test src/services/session-manager.test.ts` — verify resume within window succeeds, resume after window fails with `SessionExpiredError`, cleanup runs after timeout, concurrent resume attempts are handled.

### Tests for User Story 3 (REQUIRED) ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T022 [US3] Write resume/disconnect tests in `src/services/session-manager.test.ts` (append to existing): (1) `onClientDisconnect` transitions session status to `disconnected`, (2) `resume` within 30s window cancels cleanup fiber and transitions back to `active`, (3) `resume` after 30s returns `SessionExpiredError` (session already cleaned up), (4) after 30s timeout, session is removed from registry and `RealtimeSession.close()` is called, (5) `resume` on unknown session ID returns `SessionExpiredError`, (6) two concurrent `resume` calls on same session — only one succeeds — use `TestClock` or controlled `Effect.sleep` for deterministic timing

### Implementation for User Story 3

- [x] T023 [US3] Extend `SessionManagerService` interface and `SessionManagerLive` in `src/services/session-manager.ts`: add `onClientDisconnect(sessionId)` method that sets status to `disconnected`, records `disconnectedAt` timestamp, forks a cleanup fiber (`Effect.sleep("30 seconds")` then `destroy`), stores fiber reference in `SessionEntry.cleanupFiber`; add `resume(sessionId)` method that checks session exists and is `disconnected`, cancels `cleanupFiber` via `Fiber.interrupt`, transitions back to `active`, clears `disconnectedAt` and `cleanupFiber`, returns `SessionInfo`; handle race conditions via `Ref.modify` atomicity; add structured logging for resume/expire/disconnect events per FR-015
- [x] T024 [US3] Verify all US3 tests pass: run `bun test src/services/session-manager.test.ts`

**Checkpoint**: Sessions survive brief disconnections and resume within 30s. Expired sessions are cleaned up automatically. Race conditions between concurrent resume attempts are handled safely.

---

## Phase 7: User Story 4 — Graceful Session Termination (Priority: P2)

**Goal**: Client sends `session-end`, server calls `destroy` on `SessionManager`, which closes the `RealtimeSession`, frees resources, and removes the session from the registry.

**Independent Test**: Run `bun test src/services/session-manager.test.ts` — verify `destroy` closes provider connection, removes session from registry, and subsequent `get` fails.

**Note**: The `destroy` method was already implemented in US2 (Phase 4). This phase adds tests specifically for the graceful termination acceptance scenarios and verifies the `session-end` → `destroy` → cleanup chain is complete.

### Tests for User Story 4 (REQUIRED) ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T025 [US4] Write graceful termination tests in `src/services/session-manager.test.ts` (append to existing): (1) `destroy` closes the `RealtimeSession` via `RealtimeAgentService.destroySession`, (2) `destroy` removes session from registry — subsequent `get` returns `SessionNotFoundError`, (3) `destroy` on an already-destroyed session is idempotent (no error), (4) `destroy` on a `disconnected` session cancels cleanup fiber before destroying

### Implementation for User Story 4

- [x] T026 [US4] Extend `destroy` in `src/services/session-manager.ts`: ensure `destroy` cancels any active `cleanupFiber` before closing the session, make `destroy` idempotent (no-op if session already removed), add structured logging for `session.destroyed` event per FR-015
- [x] T027 [US4] Verify all US4 tests pass: run `bun test src/services/session-manager.test.ts`

**Checkpoint**: Sessions terminate gracefully with full resource cleanup. Repeated destruction is safe. Cleanup fibers are cancelled on explicit termination.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Wire layers, verify quality gates, clean up

- [x] T028 Replace `src/layers/live.ts` with new service composition: import `AppConfigLive`, `RealtimeAgentLive`, `SessionManagerLive`, `WebSocketLive`; compose with `Layer.mergeAll` and proper dependency provision
- [x] T029 Verify `src/index.ts` still compiles (stub — no functional changes for Phase 1)
- [x] T030 Run full test suite: `bun test` — all tests pass
- [x] T031 Run type checker: `bun run typecheck` — no type errors
- [x] T032 Run linter: `bun run lint` — no lint errors
- [x] T033 Run formatter check: `bun run format:check` — code is formatted (run `bun run format` if needed)
- [x] T034 Verify quickstart.md accuracy: confirm all file paths and commands match actual implementation

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — start immediately
- **Foundational (Phase 2)**: Depends on Setup completion — BLOCKS all user stories
- **US1 (Phase 3)**: Depends on Phase 2 — no cross-story dependencies
- **US2 (Phase 4)**: Depends on Phase 2 — no cross-story dependencies (uses AppConfig but only needs the type, not US1 tests passing)
- **US5 (Phase 5)**: Depends on Phase 2 — no cross-story dependencies (schemas already built)
- **US3 (Phase 6)**: Depends on Phase 4 (US2) — extends SessionManager with resume/disconnect
- **US4 (Phase 7)**: Depends on Phase 4 (US2) — extends SessionManager destroy behavior
- **Polish (Phase 8)**: Depends on all user stories being complete

### User Story Dependencies

```
Phase 1 (Setup)
    │
    ▼
Phase 2 (Foundational: errors + schemas)
    │
    ├──► Phase 3 (US1: AppConfig) ──────────────────────────┐
    │                                                        │
    ├──► Phase 4 (US2: RealtimeAgent + SessionManager) ─────┤
    │        │                                               │
    │        ├──► Phase 6 (US3: Resume/Disconnect)          │
    │        │                                               │
    │        └──► Phase 7 (US4: Graceful Termination)       │
    │                                                        │
    └──► Phase 5 (US5: Protocol Validation)                 │
                                                             │
                                                             ▼
                                                     Phase 8 (Polish)
```

### Within Each User Story

- Tests MUST be written and FAIL before implementation
- Error types before service implementations
- Service interfaces before service logic
- Core implementation before edge case handling
- Story complete before moving to next priority

### Parallel Opportunities

- **Phase 2**: T006, T007, T008 can all run in parallel (different test groups, same file — but no implementation conflicts)
- **Phase 3 + Phase 4 + Phase 5**: US1, US2, US5 can all proceed in parallel after Phase 2 (different files, no dependencies)
- **Phase 4**: T014 and T015 can run in parallel (different test files)
- **Phase 6 + Phase 7**: US3 and US4 can proceed in parallel after US2 (both extend SessionManager but in different methods)

---

## Parallel Example: After Phase 2

```bash
# Launch US1, US2, and US5 in parallel (all independent after foundational):
Task: "T011 [US1] Write AppConfig tests in src/config/app-config.test.ts"
Task: "T014 [US2] Write RealtimeAgent tests in src/services/realtime-agent.test.ts"
Task: "T019 [US5] Write validation tests in src/protocol/messages.test.ts"
```

---

## Implementation Strategy

### MVP First (US1 + US2 + US5)

1. Complete Phase 1: Setup (dependency swap, legacy deletion)
2. Complete Phase 2: Foundational (error types + protocol schemas)
3. Complete Phase 3: US1 — AppConfig
4. Complete Phase 4: US2 — RealtimeAgent + SessionManager (create/get/destroy)
5. Complete Phase 5: US5 — Protocol validation helper
6. **STOP and VALIDATE**: Run `bun test` — all P1 stories functional
7. Continue to US3/US4 if time permits

### Incremental Delivery

1. Setup + Foundational → Foundation ready
2. Add US1 (AppConfig) → Config works → can validate env setup
3. Add US2 (Sessions) → Sessions create/destroy → core lifecycle works
4. Add US5 (Validation) → Messages validated → protocol safe
5. Add US3 (Resume) → Reconnection works → resilience added
6. Add US4 (Termination) → Clean shutdown → stability complete
7. Polish → All quality gates pass → ready for Phase 2 (Server Integration)

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Each user story should be independently completable and testable
- Verify tests fail before implementing
- Commit after each task or logical group
- Stop at any checkpoint to validate story independently
- Avoid: vague tasks, same file conflicts, cross-story dependencies that break independence
