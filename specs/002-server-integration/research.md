# Research: Phase 2 - Server Integration

**Feature**: 002-server-integration
**Date**: 2026-03-22

## R1: Bun WebSocket Integration with Effect Services

**Decision**: Implement the WebSocket endpoint in `src/index.ts` and immediately hand off each parsed message to Effect programs that depend on `SessionManager`, `WebSocketTransport`, and `TranscriptStore`.

**Rationale**: This keeps transport concerns in Bun while preserving constitution-required Effect-first service boundaries for lifecycle, validation, logging, and state transitions.

**Alternatives considered**:

- Directly handling all state in Bun callback closures - rejected because it bypasses layer substitution and weakens testability.
- Adding a separate HTTP framework - rejected because Bun + `@effect/platform-bun` already satisfies runtime needs with less complexity.

---

## R2: Realtime Event Mapping for Final-Only UX

**Decision**: Map provider events into server protocol with strict filtering:

- forward `assistant-audio` chunks as they arrive,
- emit `assistant-audio-end` on both completion and interruption,
- emit transcript messages only for final user/assistant text.

**Rationale**: This directly satisfies FR-005, FR-006, FR-007, and FR-009 while matching the PDR transcript policy and barge-in expectations.

**Alternatives considered**:

- Forwarding partial transcript deltas for responsiveness - rejected due to explicit final-only requirement and UI flicker risk.
- Letting client infer audio end from inactivity - rejected because explicit end events are required for deterministic playback behavior.

---

## R3: Transcript Retention Model

**Decision**: Add a `TranscriptStore` Effect service backed by `Ref<Map<string, ReadonlyArray<TranscriptEntry>>>`, append-only per session, retained for process lifetime.

**Rationale**: Meets FR-008 and FR-015 with minimal operational complexity and strong deterministic behavior in tests.

**Alternatives considered**:

- Store transcripts inside `SessionManager` entries - rejected to avoid coupling routing lifecycle to transcript concerns.
- Persist to external DB - rejected because persistence is explicitly out of scope for Phase 2.

---

## R4: Disconnect, Resume, and Unrecoverable Failure Handling

**Decision**: Keep `SessionManager` as source of truth for reconnect eligibility and extend server wiring to:

- call `onClientDisconnect(sessionId)` on socket close,
- accept exactly one successful resume in the 30-second window,
- emit `session-expired` outside the window,
- emit `error` and terminate session when provider disconnect is unrecoverable.

**Rationale**: Preserves existing resume-timer mechanics and makes FR-010/FR-011/FR-017 behavior explicit at the protocol boundary.

**Alternatives considered**:

- Automatic transparent recreation on unrecoverable provider failure - rejected because spec requires explicit error and new session start.
- Multiple resumes against one disconnected session - rejected due to isolation and race ambiguity.

---

## R5: Test Strategy for Real-Time Routing

**Decision**: Use co-located tests with mocked realtime/session transport and fake websocket peers, driven by Effect-native synchronization (`Deferred`, `Queue`, `Ref`) and retry schedules for eventual assertions.

**Rationale**: Aligns with constitution and AGENTS guidance while keeping asynchronous routing tests deterministic and fast.

**Alternatives considered**:

- Manual `setTimeout` polling loops - rejected due to flaky timing and explicit guidance to prefer Effect primitives.
- Live OpenAI integration in unit tests - rejected; only mock transport in unit scope.
