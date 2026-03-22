# Feature Specification: Phase 2 - Server Integration

**Feature Branch**: `002-server-integration`  
**Created**: 2026-03-22  
**Status**: Draft  
**Input**: User description: "Implement Phase 2: Server Integration from PDR"

## Clarifications

### Session 2026-03-22

- Q: How should inbound audio/message burst rates be handled in Phase 2? → A: No rate limiting in Phase 2; defer controls to later phases.
- Q: How long should finalized transcripts be retained in memory? → A: Keep transcripts in memory until server restart.
- Q: What client authentication is required to start a session in Phase 2? → A: No client authentication is required.
- Q: How should unrecoverable provider disconnects be handled during an active session? → A: Send an error, terminate session, require new session start.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Real-Time Conversation Routing (Priority: P1)

A browser user starts a voice session and speaks naturally. The server accepts incoming audio chunks, routes them to the active voice session, and returns assistant audio and transcript events back to the same client so the conversation feels continuous and responsive.

**Why this priority**: This is the core value of the feature. Without end-to-end routing, the assistant cannot function for users.

**Independent Test**: Can be fully tested by establishing a session, sending audio chunks, and verifying that assistant audio plus final transcript events return to the same client in the expected order.

**Acceptance Scenarios**:

1. **Given** an acknowledged active session, **When** the client sends valid audio chunks, **Then** the server routes those chunks to that session and later sends assistant audio events back to the same client.
2. **Given** an active session receiving a completed assistant response, **When** the response finishes, **Then** the server sends both the final assistant transcript and an explicit end-of-audio signal.
3. **Given** two concurrent active sessions, **When** each client sends audio chunks, **Then** each client receives only its own assistant outputs and never receives another session's events.

---

### User Story 2 - Final-Only Transcript Experience (Priority: P1)

A user sees a clean transcript in the UI that only includes finalized user and assistant text. Partial or in-progress transcript fragments are not shown, preventing flicker and reducing confusion.

**Why this priority**: The product decision is a clean transcript experience. Showing partial text would violate expected behavior and degrade usability.

**Independent Test**: Can be fully tested by driving a full speaking turn and verifying only final transcript entries are emitted to the client and stored for the session.

**Acceptance Scenarios**:

1. **Given** the voice system emits intermediate transcript fragments, **When** the server processes these events, **Then** it does not forward them to the client transcript view.
2. **Given** a user speaking turn reaches a final transcription state, **When** the final text is available, **Then** the server forwards a final user transcript event to the client.
3. **Given** the assistant completes a response, **When** final response text is available, **Then** the server forwards a final assistant transcript event and records it in the session transcript history.

---

### User Story 3 - Interruptions and Recovery (Priority: P2)

While assistant audio is playing, a user interrupts by speaking again or sending an explicit interrupt action. The server stops the prior playback stream cleanly and continues the next response cycle so the user can quickly redirect the conversation.

**Why this priority**: Interruptibility is a key voice interaction expectation, but it depends on core routing and transcript behavior already working.

**Independent Test**: Can be fully tested by triggering an in-progress assistant response, issuing an interruption, and verifying playback stop signaling and continuation with a new response.

**Acceptance Scenarios**:

1. **Given** assistant audio is actively streaming to a client, **When** an interruption is detected, **Then** the server sends an end-of-audio signal for the interrupted response before forwarding new response output.
2. **Given** a client sends an explicit interrupt action during assistant playback, **When** the server receives it, **Then** the in-progress response is cancelled and a new user turn can proceed.
3. **Given** an interruption occurs and the next response starts, **When** new assistant audio events arrive, **Then** the client receives the new stream without stale audio continuation from the prior response.

---

### User Story 4 - Session Disconnect and Resume Signaling (Priority: P2)

A user briefly loses connectivity and reconnects with the previous session identifier. If the reconnect happens within the resume window, the user continues the session; otherwise the user is told to start a new one.

**Why this priority**: This keeps conversation continuity for transient network issues and protects users from silent failure.

**Independent Test**: Can be fully tested by disconnecting and reconnecting once within the allowed window and once after expiry, then verifying the corresponding resume or expiry events.

**Acceptance Scenarios**:

1. **Given** a previously active session disconnected recently, **When** the client reconnects within 30 seconds using the same session identifier, **Then** the server confirms resumption and continues accepting session traffic.
2. **Given** a previously active session exceeded the 30-second reconnect window, **When** the client attempts to resume using that identifier, **Then** the server sends a session-expired event with an actionable reason.

---

### Edge Cases

- A client sends audio before session acknowledgment; the server discards the audio and keeps the connection stable.
- A client sends malformed or unknown message types during an active session; the server returns a structured error and keeps the session alive.
- Assistant output ends without an audio payload (for example, text-only completion); the server still emits a clear end-of-audio signal to unblock playback state.
- A client disconnects during active assistant playback; the server schedules cleanup and does not leak playback or transcript state into a future session.
- Multiple reconnect attempts arrive for the same disconnected session; only one reconnect is accepted and others receive a clear failure signal.
- Under sustained burst traffic, application-layer throttling is not applied in this phase; behavior depends on underlying transport/provider limits.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: System MUST expose a browser-accessible session endpoint that accepts client session start requests and returns an acknowledgment with a server-issued session identifier.
- **FR-002**: System MUST route each accepted client message to exactly one active session context determined by session identifier or active connection binding.
- **FR-003**: System MUST forward valid client audio chunks to the active voice conversation for that session while preserving per-session ordering.
- **FR-004**: System MUST forward assistant audio chunks from the active session back to the originating client connection.
- **FR-005**: System MUST emit an explicit assistant-audio-end event whenever an assistant response ends, whether by completion or interruption.
- **FR-006**: System MUST forward only finalized user transcript text to clients and MUST suppress partial user transcript fragments.
- **FR-007**: System MUST forward only finalized assistant transcript text to clients and MUST suppress partial assistant transcript fragments.
- **FR-008**: System MUST store finalized transcript entries per session in chronological order for both user and assistant turns.
- **FR-009**: System MUST process explicit interrupt actions during active assistant output by cancelling the in-progress response and enabling the next turn.
- **FR-010**: System MUST support reconnect attempts for previously disconnected sessions within 30 seconds and emit session-resumed when successful.
- **FR-011**: System MUST emit session-expired for reconnect attempts outside the 30-second window and require a new session start.
- **FR-012**: System MUST return a descriptive error event for invalid client messages and continue serving other valid messages for the session.
- **FR-013**: System MUST keep concurrent sessions isolated so that audio, transcripts, and errors from one session are never delivered to another session.
- **FR-014**: System MUST log session and transport lifecycle events with enough metadata to trace session flow without logging raw audio content.
- **FR-015**: System MUST retain finalized transcript history in memory for the lifetime of the running server process and make it unavailable after process restart.
- **FR-016**: System MUST allow session start requests without client authentication in Phase 2.
- **FR-017**: System MUST send an error event and terminate the affected session when the upstream provider connection becomes unrecoverable, and clients MUST start a new session to continue.

### Key Entities _(include if feature involves data)_

- **Session Connection**: A live conversation channel between one client and one server-managed voice session, including identifiers, connection status, and resume eligibility window.
- **Client Message**: A user-originated event sent to the server (session start, audio chunk, interrupt, session end) that is validated and routed.
- **Server Event**: A server-originated event sent to the client (acknowledgments, transcripts, assistant audio, end-of-audio, errors, resume/expiry notifications).
- **Transcript Entry**: A finalized text record linked to a session and turn participant (user or assistant), stored in chronological order.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: At least 95% of session start requests receive a session acknowledgment within 2 seconds under normal operating conditions.
- **SC-002**: In at least 95% of speaking turns, users hear assistant audio begin within 2 seconds after they stop speaking.
- **SC-003**: 100% of transcript entries visible to users are final text only (no partial transcript fragments displayed).
- **SC-004**: 100% of interruption events result in playback stop signaling before new assistant audio is delivered.
- **SC-005**: Session reconnection succeeds in at least 99% of attempts made within the 30-second resume window when the service is healthy.
- **SC-006**: 100% of reconnect attempts after the 30-second window receive an explicit session-expired response.
- **SC-007**: During tests with at least 50 concurrent sessions, zero cross-session event leakage is observed.
- **SC-008**: 100% of malformed client messages receive descriptive error responses without terminating healthy active sessions.

## Assumptions

- Session lifecycle primitives from the prior phase are already available and verified (create, resume, expire, destroy).
- The resume window remains fixed at 30 seconds for this phase.
- Session state is maintained in memory for active sessions only.
- The feature targets browser clients; native/mobile client behavior is out of scope.
- The server remains the sole gateway to the voice provider; clients do not connect to the provider directly.
- Application-layer rate limiting/throttling is out of scope for Phase 2 and is deferred to a later phase.
- Finalized transcript history remains in memory until server restart unless superseded by a later retention policy.
- Client authentication/authorization is out of scope for Phase 2.
