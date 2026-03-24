# Tasks: Phase 3 - Client

**Input**: Design documents from `/specs/003-phase-3-client/`
**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Server-side test tasks are REQUIRED by constitution. Client-side code is vanilla JS in `public/` — tested manually per PDR single-file approach (no `bun:test` for browser code).

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3, US4)
- Include exact file paths in descriptions

## Path Conventions

- Server: `src/` at repository root with co-located `*.test.ts`
- Client: `public/` at repository root (vanilla JS, no build step)

---

## Phase 1: Setup

**Purpose**: No new project setup needed — project structure exists from Phases 001/002. This phase handles only the server-side prerequisite for serving client files.

- [x] T001 Write tests for static file serving (root mapping, MIME types, 404 fallback, path traversal prevention) in `src/server/start-http-server.test.ts`
- [x] T002 Add static file serving to the fetch handler in `src/server/start-http-server.ts` per `contracts/static-file-serving.md`: serve `public/` files with MIME type mapping, `GET /` → `public/index.html`, `Bun.file()` with `exists()` check, path traversal guard returning 403
- [x] T003 Verify `bun test` passes with static file serving tests in `src/server/start-http-server.test.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core client infrastructure that MUST be complete before ANY user story can be implemented. Creates the AudioWorklet processor and the client HTML scaffold with state machine and WebSocket connection.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [x] T004 Create AudioWorklet processor in `public/audio-processor.js`: register `audio-capture-processor` class that downsamples from `sampleRate` to 24kHz via linear interpolation, converts Float32 to Int16 PCM16, base64-encodes, and posts to main thread via `port.postMessage`
- [x] T005 Create client HTML scaffold in `public/index.html` with: basic HTML structure (head with meta viewport, title), minimal CSS for layout (status bar, transcript panel, control button area), a `<script>` block containing the ClientState state machine (idle/connecting/active/reconnecting/expired/error) with transition functions per `data-model.md`, UI rendering function that updates status display and button states based on current ClientStatus, and WebSocket connection management (open/close/error handlers, JSON message dispatch by `type` field)

**Checkpoint**: Server serves `public/index.html` and `public/audio-processor.js`. Client loads in browser with status display and a "Start Session" button. WebSocket connects to `/ws` but no audio or transcript functionality yet.

---

## Phase 3: User Story 1 — Start and run a voice conversation from the browser (Priority: P1) 🎯 MVP

**Goal**: User opens the page, clicks "Start Session", grants mic access, speaks, and hears the assistant's audio response.

**Independent Test**: Open browser at `http://localhost:8080`, click "Start Session", speak a short prompt, verify assistant audio is heard.

### Implementation for User Story 1

- [x] T006 [US1] Implement session start flow in `public/index.html`: on "Start Session" button click, create AudioContext and call `resume()` (Safari gesture requirement), open WebSocket to `ws://localhost:{port}/ws`, send `session-start` message (without sessionId for new session), handle `session-ack` response by storing `sessionId` and transitioning state to `active`
- [x] T007 [US1] Implement microphone capture in `public/index.html`: on `active` state entry, call `getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })`, load AudioWorklet module from `/audio-processor.js`, connect MediaStreamSource → AudioWorkletNode, forward `port.onmessage` data as `{ type: "audio-chunk", data: base64 }` over WebSocket. Handle mic permission denied: show error message with retry path per FR-002, remain in actionable state
- [x] T008 [US1] Implement audio playback queue in `public/index.html`: create playback AudioContext with GainNode → destination chain, on `assistant-audio` message decode base64 → Uint8Array → Int16Array → Float32Array (divide by 32768), create AudioBuffer at 24kHz sample rate, schedule via `source.start(nextStartTime)` for gapless playback, track active AudioBufferSourceNodes in array, on `assistant-audio-end` mark response boundary and update UI to idle-listening indicator per FR-005
- [x] T009 [US1] Implement session end flow in `public/index.html`: on "End Session" button click, send `session-end` message, stop all mic capture (disconnect worklet, stop MediaStream tracks, close capture AudioContext), clear playback queue (stop active sources, reset nextStartTime), transition state to `idle`. Handle `error` message from server: display error context in status area per FR-013, transition to `error` state without freezing controls
- [ ] T010 [US1] Verify User Story 1 end-to-end: run `bun run dev`, open `http://localhost:8080` in browser, start session, speak, confirm audio response plays back without overlap or duplication (FR-004), end session, confirm clean teardown

**Checkpoint**: Core voice conversation works. User can start a session, speak, hear assistant response, and end session.

---

## Phase 4: User Story 2 — View clean final transcripts only (Priority: P1)

**Goal**: User sees a transcript panel showing only finalized user and assistant utterances in conversation order. No partial fragments.

**Independent Test**: Complete several voice turns and verify the transcript panel contains only finalized text in correct order with speaker labels.

### Implementation for User Story 2

- [x] T011 [US2] Implement transcript display in `public/index.html`: add transcript panel container to HTML, create `addTranscriptEntry(role, text)` function that appends a DOM element with speaker label ("You" / "Assistant") and text content, auto-scroll to latest entry. On `user-transcript` message: only add entry if `isFinal === true` (FR-006, FR-008), skip if text is empty or whitespace-only after trim. On `assistant-transcript` message: add entry with role "assistant", skip if text is empty or whitespace-only
- [x] T012 [US2] Implement transcript clearing on new session in `public/index.html`: when starting a new session (state transitions to `connecting` from `idle` or `expired`), clear all transcript entries from the DOM and reset transcript array per FR-015
- [ ] T013 [US2] Verify User Story 2: run `bun run dev`, complete 2-3 voice turns, confirm transcript panel shows only final text entries with correct speaker labels in chronological order, confirm no partial fragments appear, start a new session and confirm transcript clears

**Checkpoint**: Transcript panel displays finalized conversation history. Combined with US1, the core voice assistant experience is complete.

---

## Phase 5: User Story 3 — Interrupt and recover playback cleanly (Priority: P2)

**Goal**: When the user starts speaking while the assistant is responding, playback stops immediately and the new response plays without remnants of the old one.

**Independent Test**: Start assistant playback, interrupt by speaking, verify old audio stops within 500ms and new response plays cleanly.

### Implementation for User Story 3

- [x] T014 [US3] Implement barge-in interrupt handling in `public/index.html`: on `assistant-audio-end` received while audio sources are still playing (server-side VAD detected speech), call `stop()` on all tracked AudioBufferSourceNodes with try/catch, clear sources array, ramp GainNode to 0 over 5ms then restore to 1, reset `nextStartTime` to 0 so next response plays immediately (FR-009, FR-010). Ensure subsequent `assistant-audio` messages for the new response are queued and played correctly after interrupt
- [x] T015 [US3] Implement explicit interrupt button in `public/index.html`: add a "Stop" or interrupt control visible during `active` state while assistant audio is playing, on click send `{ type: "interrupt" }` message to server, immediately stop local playback using same interrupt logic as T014
- [ ] T016 [US3] Verify User Story 3: start a conversation, let assistant begin responding, speak to trigger barge-in, confirm old playback stops promptly (SC-004: <500ms), confirm new response plays without replaying interrupted content, test explicit interrupt button functions correctly

**Checkpoint**: Barge-in works reliably. User can interrupt naturally and receive new responses cleanly.

---

## Phase 6: User Story 4 — Recover from temporary connection loss (Priority: P2)

**Goal**: On unexpected disconnect, client auto-reconnects and resumes the session within 30 seconds. After 30 seconds, shows expired state with restart option.

**Independent Test**: Disconnect network briefly, verify auto-resume. Wait >30 seconds after disconnect, verify expired state with "Start New Session" prompt.

### Implementation for User Story 4

- [x] T017 [US4] Implement auto-reconnect on WebSocket close in `public/index.html`: on unexpected WebSocket `close` event (not from user-initiated session-end), transition state to `reconnecting`, save current `sessionId` to `sessionStorage`, attempt to reopen WebSocket connection, on reopen send `session-start` with stored `sessionId` for resume. Handle `session-resumed`: transition to `active`, restart mic capture, update UI. Handle `session-expired`: clear `sessionStorage`, transition to `expired` state, show "Start New Session" prompt (FR-011, FR-012, FR-016)
- [x] T018 [US4] Implement 30-second reconnect timeout in `public/index.html`: start a 30-second timer on entering `reconnecting` state, if timer expires before successful resume transition to `expired` state, clear timer on successful resume or explicit new session start. Implement retry backoff for WebSocket reconnect attempts (retry every 1-2 seconds during the 30s window per FR-016)
- [x] T019 [US4] Implement page refresh session recovery in `public/index.html`: on page load, check `sessionStorage` for existing `sessionId`, if found and WebSocket connects successfully send `session-start` with that `sessionId`, handle `session-ack` vs `session-resumed` vs `session-expired` appropriately. Clear `sessionStorage` on explicit session end or expired state
- [ ] T020 [US4] Verify User Story 4: start a session, simulate disconnect (close WebSocket or disable network briefly), confirm client shows `reconnecting` state and auto-resumes within 30s, start another session, wait >30s after disconnect, confirm `expired` state with restart prompt, refresh page mid-conversation and confirm session resume attempt

**Checkpoint**: Session resilience works. User survives brief disconnects and gets clear guidance on expired sessions.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Edge case handling, error UX, and quality gates.

- [x] T021 [P] Handle edge case in `public/index.html`: assistant audio received before AudioContext is ready — buffer chunks and play in order once playback context is initialized
- [x] T022 [P] Handle edge case in `public/index.html`: server returns error during active session — display error code and message in status area without freezing controls, allow retry or new session
- [ ] T023 Run all quality gates: `bun test` (server tests pass), `bun run typecheck` (no type errors), `bun run lint` (no lint errors), `bun run format:check` (formatting correct)
- [ ] T024 Manual end-to-end verification: complete full conversation flow covering all 4 user stories, edge cases from spec (mic denied, page refresh, empty transcript suppression, buffered audio, server error display), verify all acceptance scenarios from spec.md pass

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — start immediately. Server-side test + static file serving.
- **Foundational (Phase 2)**: Depends on Phase 1 completion (static serving must work to serve client files). BLOCKS all user stories.
- **US1 (Phase 3)**: Depends on Phase 2 (client scaffold with state machine + WebSocket + AudioWorklet).
- **US2 (Phase 4)**: Depends on Phase 2 (client scaffold). Can run in parallel with US1 but benefits from US1 being complete (transcript entries come from active sessions).
- **US3 (Phase 5)**: Depends on US1 (playback queue must exist to test interrupts).
- **US4 (Phase 6)**: Depends on Phase 2 (WebSocket connection logic). Can run in parallel with US1/US2 for the reconnect logic, but full testing requires US1.
- **Polish (Phase 7)**: Depends on all user stories being complete.

### User Story Dependencies

- **US1 (P1)**: Depends on Foundational only. No dependencies on other stories. **MVP deliverable.**
- **US2 (P1)**: Depends on Foundational only for UI work. Independently testable with mock messages, but full testing benefits from US1.
- **US3 (P2)**: Depends on US1 (needs working playback queue to test interrupt behavior).
- **US4 (P2)**: Depends on Foundational for reconnect logic. Full testing requires US1.

### Within Each User Story

- Implementation tasks are ordered by dependency (earlier tasks produce artifacts later ones consume)
- Verification task is always last in each story phase

### Parallel Opportunities

- T001 (static serving tests) can be done independently before T002 (implementation) — TDD
- T004 (AudioWorklet) and T005 (HTML scaffold) can run in parallel [P] — different files
- Within US2: T011 and T012 target different concerns in the same file, best done sequentially
- US1 and US2 can theoretically run in parallel (different functional areas in same file), but since they share `public/index.html`, sequential execution avoids merge conflicts
- T021 and T022 (polish edge cases) can run in parallel [P] — independent concerns

---

## Parallel Example: Phase 2 (Foundational)

```
# These two tasks modify different files and can run in parallel:
Task T004: "Create AudioWorklet processor in public/audio-processor.js"
Task T005: "Create client HTML scaffold in public/index.html"
```

## Parallel Example: Phase 7 (Polish)

```
# These edge case tasks are independent:
Task T021: "Handle audio buffering edge case in public/index.html"
Task T022: "Handle server error edge case in public/index.html"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (static file serving + tests)
2. Complete Phase 2: Foundational (AudioWorklet + HTML scaffold)
3. Complete Phase 3: User Story 1 (mic capture, playback, session flow)
4. **STOP and VALIDATE**: Start server, open browser, have a voice conversation
5. This delivers a working voice assistant in the browser

### Incremental Delivery

1. Setup + Foundational → Server serves client page ✓
2. Add US1 → Full voice conversation works → **MVP!**
3. Add US2 → Transcript panel shows conversation history
4. Add US3 → Barge-in interrupts work naturally
5. Add US4 → Session survives disconnects and page refresh
6. Polish → Edge cases handled, quality gates pass

### Single Developer Strategy (Recommended)

All tasks target 2 server-side files and 2 client-side files. Sequential execution in priority order is most practical:

1. Phase 1 → Phase 2 → Phase 3 (US1) → **validate MVP**
2. Phase 4 (US2) → Phase 5 (US3) → Phase 6 (US4)
3. Phase 7 (Polish + Quality Gates)

---

## Notes

- All client code lives in `public/index.html` (inline JS/CSS) and `public/audio-processor.js`
- Server-side changes are limited to `src/server/start-http-server.ts` (static file serving)
- No protocol schema changes — client consumes existing message types from Phase 1/2
- AudioWorklet processor must be a separate JS file (browser platform requirement)
- Safari requires `AudioContext.resume()` from user gesture — "Start Session" button click handles this
- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Commit after each task or logical group
- Stop at any checkpoint to validate story independently
