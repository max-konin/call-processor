# Tasks: Session Audio File Capture

**Input**: Design documents from `/specs/004-save-session-audio/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/session-audio-storage.md, quickstart.md

**Tests**: Test tasks are REQUIRED by constitution. Write tests first and verify failures before implementation.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1, US2, US3)
- Every task includes an exact file path

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Prepare shared scaffolding for filesystem recording work.

- [x] T001 Add recording test fixture helpers in `src/testing/helpers.ts`
- [x] T002 Create audio persistence service test skeleton in `src/services/session-audio-store.test.ts`
- [x] T003 [P] Create audio persistence service scaffold in `src/services/session-audio-store.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core plumbing that blocks all user stories until complete.

**⚠️ CRITICAL**: No user story work starts before this phase is complete.

- [x] T004 Add failing config test for recordings root in `src/config/app-config.test.ts`
- [x] T005 Implement recordings root config parsing in `src/config/app-config.ts`
- [x] T006 Add `SessionAudioStore` service id to observability constants in `src/observability/logging.ts`
- [x] T007 Wire `SessionAudioStoreLive` into runtime composition in `src/layers/live.ts`
- [x] T008 Add no-protocol-delta regression test coverage in `src/protocol/messages.test.ts`

**Checkpoint**: Foundation ready - user story implementation can begin.

---

## Phase 3: User Story 1 - Save both audio directions per session (Priority: P1) 🎯 MVP

**Goal**: Persist inbound and outbound session audio as separate standardized files for each session.

**Independent Test**: Start a session, send inbound chunks and outbound assistant audio, end the session, then verify the session folder contains finalized direction files with audio content.

### Tests for User Story 1 (REQUIRED) ⚠️

- [x] T009 [US1] Add failing service tests for per-session folder creation and directional append in `src/services/session-audio-store.test.ts`
- [x] T010 [US1] Add failing service tests for PCM persistence and empty-direction suppression in `src/services/session-audio-store.test.ts`
- [x] T011 [US1] Add failing integration test for inbound/outbound persistence on `session-end` in `src/index.test.ts`

### Implementation for User Story 1

- [x] T012 [US1] Implement per-session recording initialization and directory creation in `src/services/session-audio-store.ts`
- [x] T013 [US1] Implement inbound/outbound chunk append APIs in `src/services/session-audio-store.ts`
- [x] T014 [US1] Implement PCM finalize-on-end behavior in `src/services/session-audio-store.ts`
- [x] T015 [P] [US1] Initialize recording context on session create in `src/services/session-manager.ts`
- [x] T016 [US1] Finalize recordings on session destroy path in `src/services/session-manager.ts`
- [x] T017 [P] [US1] Hook inbound/outbound recording appends into runtime flow in `src/server/server-runtime.ts`

**Checkpoint**: User Story 1 is independently functional and testable.

---

## Phase 4: User Story 2 - Locate recordings by session ID (Priority: P2)

**Goal**: Ensure deterministic session-id mapping and strict per-session isolation so recordings are reliably discoverable.

**Independent Test**: Run multiple sessions (including IDs with unsafe filesystem characters) and verify each session resolves to a deterministic folder containing only that session's files.

### Tests for User Story 2 (REQUIRED) ⚠️

- [x] T018 [P] [US2] Add failing tests for deterministic safe-session-key mapping in `src/services/session-audio-store.test.ts`
- [x] T019 [US2] Add failing integration test for cross-session isolation under concurrent sessions in `src/index.test.ts`

### Implementation for User Story 2

- [x] T020 [US2] Implement deterministic filesystem-safe session key mapping in `src/services/session-audio-store.ts`
- [x] T021 [US2] Persist session-id mapping metadata for operator lookup in `src/services/session-audio-store.ts`
- [x] T022 [US2] Enforce per-session path isolation guards during append/finalize in `src/services/session-audio-store.ts`

**Checkpoint**: User Story 2 is independently functional and testable.

---

## Phase 5: User Story 3 - Preserve service reliability when file saving fails (Priority: P3)

**Goal**: Keep live sessions usable when recording writes/finalization fail, while surfacing failures through structured logs/events.

**Independent Test**: Simulate append/finalize failures and verify conversation flow continues, errors are logged, and teardown paths still complete.

### Tests for User Story 3 (REQUIRED) ⚠️

- [x] T023 [P] [US3] Add failing integration test for non-fatal append failure during active session in `src/index.test.ts`
- [x] T024 [P] [US3] Add failing session lifecycle tests for finalize on disconnect-timeout and provider failure in `src/services/session-manager.test.ts`
- [x] T025 [US3] Add failing HTTP non-exposure regression test for recordings in `src/server/start-http-server.test.ts`

### Implementation for User Story 3

- [x] T026 [US3] Add non-fatal recording error handling with structured logs in `src/server/server-runtime.ts`
- [x] T027 [US3] Ensure finalize-on-timeout and finalize-on-provider-failure lifecycle handling in `src/services/session-manager.ts`
- [x] T028 [P] [US3] Emit persistence outcome events without audio payload data in `src/services/session-audio-store.ts`
- [x] T029 [P] [US3] Ensure recordings remain outside static file surface in `src/server/start-http-server.ts`

**Checkpoint**: User Story 3 is independently functional and testable.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Final verification and documentation alignment across stories.

- [x] T030 [P] Update implementation notes for recording root and validation steps in `specs/004-save-session-audio/quickstart.md`
- [x] T031 [P] Update storage contract details if implementation diverges in `specs/004-save-session-audio/contracts/session-audio-storage.md`
- [x] T032 Run full quality gate commands and record outcomes in `specs/004-save-session-audio/tasks.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies.
- **Phase 2 (Foundational)**: Depends on Phase 1 completion; blocks all user stories.
- **Phase 3 (US1)**: Depends on Phase 2 completion.
- **Phase 4 (US2)**: Depends on Phase 2 completion; can run after US1 MVP or in parallel when staffed.
- **Phase 5 (US3)**: Depends on Phase 2 completion; validates resilience of implemented recording paths.
- **Phase 6 (Polish)**: Depends on completion of all targeted user stories.

### User Story Dependency Graph

- **US1 (P1)**: No dependency on other stories (MVP).
- **US2 (P2)**: Depends on shared recording service introduced for US1 but remains independently testable.
- **US3 (P3)**: Depends on recording hooks from US1 and lifecycle/mapping paths validated in US2.

Graph: `US1 -> US2 -> US3`

### Within Each User Story

- Tests first and failing before implementation.
- Service logic before runtime/session integration.
- Integration and resilience validation after core implementation.

---

## Parallel Opportunities

- **Setup**: T003 can run in parallel with T001/T002 after initial fixture planning.
- **Foundational**: T006 and T008 can run in parallel after T005 is scoped.
- **US1**: T015 and T017 can proceed in parallel after T012-T014.
- **US2**: T018 and T019 can run in parallel before T020-T022.
- **US3**: T023 and T024 can run in parallel; T028 and T029 can run in parallel after T026/T027.
- **Polish**: T030 and T031 run in parallel before final quality gate task T032.

## Parallel Example: User Story 1

```bash
# Run US1 integration hooks in parallel after service core is done:
Task: "T015 [US1] ... src/services/session-manager.ts"
Task: "T017 [US1] ... src/server/server-runtime.ts"
```

## Parallel Example: User Story 2

```bash
# Run US2 fail-first tests in parallel:
Task: "T018 [US2] ... src/services/session-audio-store.test.ts"
Task: "T019 [US2] ... src/index.test.ts"
```

## Parallel Example: User Story 3

```bash
# Run US3 fail-first tests in parallel:
Task: "T023 [US3] ... src/index.test.ts"
Task: "T024 [US3] ... src/services/session-manager.test.ts"

# Run US3 implementation tasks in parallel after lifecycle decisions:
Task: "T028 [US3] ... src/services/session-audio-store.ts"
Task: "T029 [US3] ... src/server/start-http-server.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 and Phase 2.
2. Complete Phase 3 (US1).
3. Validate US1 independent test and quality gates.
4. Demo MVP with two-way recording persistence.

### Incremental Delivery

1. Deliver US1 (core recording persistence).
2. Deliver US2 (deterministic session-id discoverability and isolation).
3. Deliver US3 (failure-tolerant behavior and non-exposure safeguards).
4. Finish with Phase 6 polish and full verification.

### Parallel Team Strategy

1. Team aligns on Phase 1 and 2 shared contracts.
2. Developer A drives US1 core persistence.
3. Developer B prepares US2 mapping/isolation tests and implementation.
4. Developer C prepares US3 resilience tests and runtime safeguards.

---

## Quality Gate Results

- `bun test` - PASS
- `bun run typecheck` - PASS
- `bun run lint` - PASS
- `bun run format:check` - PASS
