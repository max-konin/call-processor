# Feature Specification: Phase 3 - Client

**Feature Branch**: `003-phase-3-client`  
**Created**: 2026-03-22  
**Status**: Draft  
**Input**: User description: "implement Phase 3: Client"

## Clarifications

### Session 2026-03-22

- Q: What should happen to transcript history when a new session starts? → A: Clear transcript when a new session starts.
- Q: How long should the client keep automatically retrying resume after a disconnect? → A: Retry resume attempts for up to 30 seconds.
- Q: What audio format should the client capture and play? → A: PCM16 at 24kHz mono, matching OpenAI Realtime API native format.
- Q: What is the minimum browser support baseline? → A: Evergreen browsers only (latest 2 versions of Chrome, Firefox, Safari, Edge).
- Q: Is HTTPS/WSS required for this phase? → A: Localhost-only for this phase; defer HTTPS/WSS to a deployment phase.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Start and run a voice conversation from the browser (Priority: P1)

A browser user opens the voice assistant page, starts a session, grants microphone access, and speaks naturally. The user hears assistant responses as audio and can continue the conversation without manual turn controls.

**Why this priority**: This is the core product value for the client phase. Without this flow, the browser cannot function as a usable voice assistant.

**Independent Test**: Can be fully tested by opening the browser client, starting a session, speaking a short prompt, and verifying assistant audio is heard for the same session.

**Acceptance Scenarios**:

1. **Given** the browser client is loaded and the server is reachable, **When** the user starts a session, **Then** the client enters an active state and is ready to send microphone audio.
2. **Given** an active session and microphone permission granted, **When** the user speaks, **Then** the client sends captured audio to the active session and receives assistant audio for playback.
3. **Given** assistant audio is received in multiple chunks, **When** playback occurs, **Then** the user hears one continuous response without duplicated or overlapping chunks.

---

### User Story 2 - View clean final transcripts only (Priority: P1)

While speaking with the assistant, the user sees a transcript panel that includes only finalized user and assistant utterances in conversation order. The UI does not show partial or in-progress fragments.

**Why this priority**: A clean transcript is a stated product goal and directly affects usability and trust in the conversation history.

**Independent Test**: Can be fully tested by completing several turns and verifying the transcript contains only final utterances and preserves turn order.

**Acceptance Scenarios**:

1. **Given** a user utterance is still in progress, **When** non-final text updates occur, **Then** no new transcript row is shown.
2. **Given** a user utterance is finalized, **When** final text arrives, **Then** one user transcript entry is added.
3. **Given** an assistant response finishes, **When** final assistant text is available, **Then** one assistant transcript entry is added after the related user entry.

---

### User Story 3 - Interrupt and recover playback cleanly (Priority: P2)

If the user interrupts while the assistant is speaking, the client stops the current playback promptly and transitions to the next response so the conversation remains controllable and natural.

**Why this priority**: Interruption handling is a key expectation in voice interfaces, but depends on the core conversation path already working.

**Independent Test**: Can be fully tested by starting assistant playback, triggering an interrupt, and verifying old playback stops before new response playback begins.

**Acceptance Scenarios**:

1. **Given** assistant audio is currently playing, **When** an interruption event is received, **Then** the client stops current playback and clears pending chunks for the interrupted response.
2. **Given** the interrupted turn is followed by a new assistant response, **When** new audio chunks arrive, **Then** playback resumes with the new response only.

---

### User Story 4 - Recover from temporary connection loss (Priority: P2)

During a conversation, if the browser temporarily disconnects, the client automatically attempts to resume the prior session. If resume succeeds, the user continues without manually restarting; if the session has expired, the user is clearly prompted to start a new session.

**Why this priority**: Automatic recovery reduces failed conversations caused by transient network issues and preserves user trust.

**Independent Test**: Can be fully tested by disconnecting and reconnecting once within the resume window and once after expiry, then verifying the expected client state each time.

**Acceptance Scenarios**:

1. **Given** a session disconnects briefly and remains resumable, **When** the client reconnects, **Then** the UI returns to active conversation state with the same session identity.
2. **Given** a disconnected session has expired, **When** reconnection is attempted, **Then** the user receives a clear expired-session message and a way to start a fresh session.

---

### Edge Cases

- Microphone permission is denied after session start; the client shows a clear action message and remains usable for retry once permission is granted.
- The client receives assistant audio before local playback resources are ready; chunks are buffered and played in correct order once playback can start.
- The server returns an error during an active session; the client shows the error context without freezing controls.
- The user refreshes the page mid-conversation; the client attempts session resume using the last known session identifier.
- Network reconnect succeeds but the first resume attempt fails transiently; the client retries resume during the 30-second window before declaring expiry.
- Empty or whitespace-only final transcript text is received; the client does not create a blank transcript entry.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: System MUST provide a browser-based interface where users can start and end a voice session.
- **FR-002**: System MUST request microphone access only when the user initiates a voice session, and MUST present a clear recovery path if access is denied.
- **FR-003**: System MUST capture microphone audio during an active session and transmit it continuously to the server until the user stops or the session ends.
- **FR-004**: System MUST play assistant audio responses in arrival order and prevent overlapping playback from multiple response turns.
- **FR-005**: System MUST treat assistant response boundaries as explicit playback boundaries so the UI can return to an idle-listening state between turns.
- **FR-006**: System MUST display only finalized transcript entries for both user and assistant messages.
- **FR-007**: System MUST append transcript entries in chronological conversation order and preserve speaker identity for each entry.
- **FR-008**: System MUST suppress partial transcript fragments from user-visible transcript history.
- **FR-009**: System MUST stop active playback and clear stale queued audio when an interruption occurs.
- **FR-010**: System MUST continue playback with new response audio after an interruption without replaying interrupted content.
- **FR-011**: System MUST automatically attempt session resume after unexpected disconnection using the previous session identifier.
- **FR-012**: System MUST return to active conversation state on successful resume and MUST prompt for a new session when resume is rejected as expired.
- **FR-013**: System MUST show user-visible status for key client states: connecting, active, reconnecting, expired, and error.
- **FR-014**: System MUST preserve the API key boundary by routing all voice traffic through the server and never requesting provider credentials from the browser user.
- **FR-015**: System MUST clear the on-screen transcript history whenever the user starts a new session.
- **FR-016**: System MUST continue automatic resume attempts after unexpected disconnection until resume succeeds or 30 seconds elapse, then transition to expired-session handling.
- **FR-017**: System MUST capture microphone audio as PCM16 at 24kHz mono and decode assistant audio in the same format for playback, matching the OpenAI Realtime API native encoding.

### Key Entities _(include if feature involves data)_

- **Client Session State**: The current browser-side conversation lifecycle state, including session identity, connection status, and whether the session is resumable.
- **Transcript Entry**: A finalized conversation item with speaker role, text content, and chronological position.
- **Playback Queue Item**: A unit of assistant audio awaiting or undergoing playback, associated with a single assistant response turn.
- **Audio Format**: All microphone capture and assistant audio playback uses PCM16 at 24kHz sample rate, mono channel, matching the OpenAI Realtime API native format. Base64-encoded for WebSocket transport.
- **Client Status Message**: User-visible feedback that communicates current readiness or failure state and any required next action.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: At least 95% of users can start a session and begin speaking within 10 seconds of opening the client page under normal conditions.
- **SC-002**: In at least 95% of conversation turns, assistant audio begins within 2 seconds after the user finishes speaking.
- **SC-003**: 100% of transcript entries shown to users are finalized text only, with zero partial fragments displayed.
- **SC-004**: In at least 95% of interruption tests, prior assistant playback stops within 500 ms and no interrupted audio continues afterward.
- **SC-005**: At least 99% of reconnect attempts made within the allowed resume window return users to an active session without manual restart.
- **SC-006**: 100% of expired-session reconnect attempts present a clear restart path to users within 2 seconds of expiry detection.

## Assumptions

- Session lifecycle and protocol event behavior from prior phases are available and stable for client integration.
- The client is browser-only for this phase; native mobile applications are out of scope.
- Target browser baseline is evergreen browsers only: latest 2 versions of Chrome, Firefox, Safari, and Edge. No polyfills for older browsers are required.
- The client runs on localhost only for this phase; HTTPS/WSS is deferred to a future deployment phase. Microphone access via `getUserMedia` is permitted on localhost without a secure context.
- Transcript history is session-scoped and does not require persistence after page reload or process restart.
- Starting a new session resets the on-screen transcript to an empty state.
- A temporary reconnect strategy is expected to run automatically after unplanned disconnects without requiring user configuration.
