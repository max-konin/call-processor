---
description: "Task list for Phase 2 server integration"
---

# Tasks: Phase 2 - Server Integration

**Input**: Design documents from `/specs/002-server-integration/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/websocket-session-flow.md, quickstart.md

**Tests**: Test tasks are REQUIRED by constitution. Write tests first and verify failures before implementation.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Prepare test fixtures and runtime wiring skeleton for Phase 2 work.

- [ ] T001 Create Phase 2 websocket integration test plan notes in `specs/002-server-integration/quickstart.md`
- [x] T002 [P] Add websocket fake peer helpers and event fixture builders in `src/testing/helpers.ts`
- [x] T003 [P] Add top-level server integration test scaffold for websocket lifecycle in `src/index.test.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before ANY user story can be implemented.

**CRITICAL**: No user story work can begin until this phase is complete.

- [x] T004 Add fail-first protocol validation tests for invalid websocket payloads in `src/protocol/messages.test.ts`
- [x] T005 Implement runtime error-code mapping for websocket and provider failures in `src/protocol/errors.ts`
- [x] T006 [P] Add transcript store service interface and live layer wiring in `src/services/transcript-store.ts`
- [x] T007 [P] Add fail-first transcript store unit tests for append/list ordering in `src/services/transcript-store.test.ts`
- [x] T008 Extend session binding model for clientId/sessionId association and resume races in `src/services/session-manager.ts`
- [x] T009 Add fail-first tests for single-winner resume race and disconnect timer handling in `src/services/session-manager.test.ts`
- [x] T010 Replace websocket transport stub with connection registry + typed send helpers in `src/services/web-socket.ts`
- [x] T011 Add fail-first transport tests for connection binding, isolation, and safe cleanup in `src/services/web-socket.test.ts`
- [x] T012 Compose TranscriptStore and websocket transport layers into runtime wiring in `src/layers/live.ts`

**Checkpoint**: Foundation ready - user story implementation can now begin.

---

## Phase 3: User Story 1 - Real-Time Conversation Routing (Priority: P1) 🎯 MVP

**Goal**: Route inbound client audio/control messages into the correct realtime session and forward assistant outputs back to the same client.

**Independent Test**: Establish two sessions, send audio on each, and verify each client receives only its own `assistant-audio`, `assistant-transcript`, and `assistant-audio-end` events.

### Tests for User Story 1 (REQUIRED) ⚠️

- [x] T013 [P] [US1] Add fail-first server routing integration test for `session-start` -> `session-ack` flow in `src/index.test.ts`
- [x] T014 [P] [US1] Add fail-first server routing integration test for ordered `audio-chunk` forwarding in `src/index.test.ts`
- [x] T015 [P] [US1] Add fail-first isolation integration test for concurrent session event separation in `src/index.test.ts`

### Implementation for User Story 1

- [x] T016 [US1] Implement websocket session-start handling and client/session binding in `src/index.ts`
- [x] T017 [US1] Implement inbound `audio-chunk` routing from websocket to bound realtime session in `src/index.ts`
- [x] T018 [US1] Implement outbound assistant audio forwarding and explicit `assistant-audio-end` emission in `src/index.ts`
- [x] T019 [US1] Add structured lifecycle/event logging annotations for routing path in `src/index.ts`
- [x] T020 [US1] Expose realtime event subscription hooks required for routing in `src/services/realtime-agent.ts`
- [x] T021 [US1] Add realtime-agent unit tests for event forwarding and ordered emission assumptions in `src/services/realtime-agent.test.ts`

**Checkpoint**: User Story 1 is fully functional and independently testable.

---

## Phase 4: User Story 2 - Final-Only Transcript Experience (Priority: P1)

**Goal**: Emit and persist only finalized user/assistant transcripts while suppressing partial transcript fragments.

**Independent Test**: Drive a turn with partial + final transcript events and verify only final transcript messages are sent and stored.

### Tests for User Story 2 (REQUIRED) ⚠️

- [x] T022 [P] [US2] Add fail-first integration test that partial transcripts are never sent to clients in `src/index.test.ts`
- [x] T023 [P] [US2] Add fail-first transcript persistence test for final-only append behavior in `src/services/transcript-store.test.ts`

### Implementation for User Story 2

- [x] T024 [US2] Implement provider transcript event filtering to final-only server messages in `src/index.ts`
- [x] T025 [US2] Append finalized user and assistant transcripts to store on emit in `src/index.ts`
- [x] T026 [US2] Enforce non-empty final transcript writes and chronological ordering in `src/services/transcript-store.ts`
- [x] T027 [US2] Ensure transcript store retention lifetime semantics are explicit in service documentation comments in `src/services/transcript-store.ts`
- [x] T028 [US2] Add debug-level transcript event logging without raw audio payloads in `src/index.ts`

**Checkpoint**: User Stories 1 and 2 both function independently with final-only transcript guarantees.

---

## Phase 5: User Story 3 - Interruptions and Recovery (Priority: P2)

**Goal**: Handle explicit and provider-detected interruptions by canceling active response playback and starting the next response cycle cleanly.

**Independent Test**: During active assistant playback, trigger interruption and verify `assistant-audio-end` is emitted before new assistant audio is forwarded.

### Tests for User Story 3 (REQUIRED) ⚠️

- [x] T029 [P] [US3] Add fail-first integration test for explicit `interrupt` message behavior in `src/index.test.ts`
- [x] T030 [P] [US3] Add fail-first integration test for provider interruption event mapping in `src/index.test.ts`

### Implementation for User Story 3

- [x] T031 [US3] Implement websocket `interrupt` message handling to cancel in-progress responses in `src/index.ts`
- [x] T032 [US3] Implement deterministic playback-stop signaling on interruption in `src/index.ts`
- [x] T033 [US3] Extend realtime-agent event mapping for interruption/cancel events in `src/services/realtime-agent.ts`
- [x] T034 [US3] Add interruption-focused unit coverage for cancel-path edge cases in `src/services/realtime-agent.test.ts`

**Checkpoint**: User Story 3 is independently testable and does not regress US1/US2 behavior.

---

## Phase 6: User Story 4 - Session Disconnect and Resume Signaling (Priority: P2)

**Goal**: Support reconnect within 30 seconds (`session-resumed`) and emit `session-expired` outside the window, including unrecoverable provider-failure termination.

**Independent Test**: Disconnect/reconnect within and outside 30 seconds; verify `session-resumed` and `session-expired` behavior plus unrecoverable-provider `error` + teardown.

### Tests for User Story 4 (REQUIRED) ⚠️

- [x] T035 [P] [US4] Add fail-first integration test for reconnect within window returning `session-resumed` in `src/index.test.ts`
- [x] T036 [P] [US4] Add fail-first integration test for reconnect after timeout returning `session-expired` in `src/index.test.ts`
- [x] T037 [P] [US4] Add fail-first integration test for unrecoverable provider disconnect handling in `src/index.test.ts`

### Implementation for User Story 4

- [x] T038 [US4] Implement websocket close handling and delayed cleanup handoff to session manager in `src/index.ts`
- [x] T039 [US4] Implement session resume flow and single-winner resume response signaling in `src/index.ts`
- [x] T040 [US4] Implement unrecoverable provider failure path (`error` + optional `assistant-audio-end` + teardown) in `src/index.ts`
- [x] T041 [US4] Add session-manager updates for resume arbitration hooks used by server wiring in `src/services/session-manager.ts`

**Checkpoint**: All user stories are independently functional and protocol-complete for Phase 2 scope.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Final hardening and phase-level validation across all stories.

- [ ] T042 [P] Refresh protocol contract examples to match implemented behavior in `specs/002-server-integration/contracts/websocket-session-flow.md`
- [ ] T043 Run full quality gate suite (`bun test`, `bun run typecheck`, `bun run lint`, `bun run format:check`) from repository root in `/Users/max/projects/upfirst/call-processor-effects`
- [ ] T044 [P] Add/update quickstart smoke checklist with final verified command outputs in `specs/002-server-integration/quickstart.md`
- [ ] T045 Document final implementation notes and any deferred follow-ups in `specs/002-server-integration/plan.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies; start immediately.
- **Phase 2 (Foundational)**: Depends on Phase 1; blocks all user stories.
- **Phase 3 (US1)**: Depends on Phase 2; defines MVP routing baseline.
- **Phase 4 (US2)**: Depends on Phase 2; recommended after US1 event routing is in place.
- **Phase 5 (US3)**: Depends on US1 completion for interruption over active playback paths.
- **Phase 6 (US4)**: Depends on US1 and Phase 2 resume primitives.
- **Phase 7 (Polish)**: Depends on all targeted stories being complete.

### User Story Dependency Graph

```text
US1 (P1) ---> US3 (P2)
   |
   +-------> US4 (P2)

US2 (P1) depends on foundational + US1 event plumbing, but remains independently testable once wired.
```

### Parallel Opportunities

- Phase 1: T002 and T003 can run in parallel.
- Phase 2: T006/T007 and T010/T011 can run in parallel pairs after T004/T005.
- US1: T013, T014, T015 can run in parallel.
- US2: T022 and T023 can run in parallel.
- US3: T029 and T030 can run in parallel.
- US4: T035, T036, T037 can run in parallel.
- Polish: T042 and T044 can run in parallel.

---

## Parallel Example: User Story 1

```bash
# Run US1 fail-first integration tests in parallel workstreams
Task: "T013 [US1] session-start -> session-ack test in src/index.test.ts"
Task: "T014 [US1] ordered audio-chunk forwarding test in src/index.test.ts"
Task: "T015 [US1] concurrent-session isolation test in src/index.test.ts"
```

## Parallel Example: User Story 2

```bash
# Validate transcript filtering and storage in parallel
Task: "T022 [US2] partial transcript suppression test in src/index.test.ts"
Task: "T023 [US2] final-only transcript persistence test in src/services/transcript-store.test.ts"
```

## Parallel Example: User Story 3

```bash
# Cover interruption paths concurrently
Task: "T029 [US3] explicit interrupt behavior test in src/index.test.ts"
Task: "T030 [US3] provider interruption mapping test in src/index.test.ts"
```

## Parallel Example: User Story 4

```bash
# Cover reconnect and provider-failure paths concurrently
Task: "T035 [US4] reconnect within window test in src/index.test.ts"
Task: "T036 [US4] reconnect timeout expiry test in src/index.test.ts"
Task: "T037 [US4] unrecoverable provider disconnect test in src/index.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 and Phase 2.
2. Complete Phase 3 (US1).
3. Validate US1 independently using `src/index.test.ts` routing/isolation tests.
4. Demo MVP with `session-start`, `audio-chunk`, and assistant output forwarding.

### Incremental Delivery

1. Deliver US1 routing baseline.
2. Add US2 final-only transcript filtering and retention.
3. Add US3 interruption handling.
4. Add US4 reconnect/expiry and unrecoverable failure handling.
5. Run Phase 7 quality gates before marking feature complete.

### Parallel Team Strategy

1. Pair on Phase 1-2 foundation.
2. After foundation:
   - Engineer A: US1/US3 (`src/index.ts`, `src/services/realtime-agent.ts`)
   - Engineer B: US2 (`src/services/transcript-store.ts`, transcript tests)
   - Engineer C: US4 (`src/services/session-manager.ts`, reconnect tests)
3. Merge after each story checkpoint with full test suite validation.
