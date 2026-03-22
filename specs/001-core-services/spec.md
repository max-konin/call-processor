# Feature Specification: Phase 1 — Core Services

**Feature Branch**: `001-core-services`  
**Created**: 2026-03-22  
**Status**: Draft  
**Input**: User description: "Phase 1: Core Services from PDR"

## User Scenarios & Testing _(mandatory)_

### User Story 1 — Server Reads Configuration at Startup (Priority: P1)

An operator starts the voice assistant server. The server reads required configuration values (provider API key and server port) from the environment. If any required value is missing, the server refuses to start and reports which value is absent. When all values are present, the server starts successfully and is ready to accept connections.

**Why this priority**: Nothing else works without valid configuration. This is the foundation every other service depends on.

**Independent Test**: Can be fully tested by starting the server with various environment configurations and verifying it either starts successfully or reports the specific missing value.

**Acceptance Scenarios**:

1. **Given** all required configuration values are present in the environment, **When** the server starts, **Then** it initializes successfully and is ready to accept connections.
2. **Given** the provider API key is missing from the environment, **When** the server attempts to start, **Then** it fails with a clear message identifying the missing API key.
3. **Given** the port value is missing from the environment, **When** the server attempts to start, **Then** it uses a sensible default port (8080) and logs which default was applied.

---

### User Story 2 — Client Starts a Voice Session (Priority: P1)

A user opens the voice assistant in their browser and initiates a conversation. The server creates a new voice session, establishes a connection to the voice provider on the user's behalf, and acknowledges the session back to the client with a unique session identifier. The user can then begin speaking.

**Why this priority**: Session creation is the entry point for all voice interactions. Without it, no conversation can happen.

**Independent Test**: Can be fully tested by sending a session-start request and verifying the server responds with a valid session acknowledgment and the voice provider connection is established.

**Acceptance Scenarios**:

1. **Given** the server is running, **When** a client sends a session-start request, **Then** the server creates a new session with a unique identifier, connects to the voice provider, and responds with a session acknowledgment containing the session identifier.
2. **Given** the server is running, **When** a client sends a session-start request but the voice provider connection fails, **Then** the server responds with an error message explaining the failure and does not create a dangling session.
3. **Given** the server is running, **When** multiple clients send session-start requests simultaneously, **Then** each client receives its own independent session with a unique identifier.

---

### User Story 3 — Client Resumes a Disconnected Session (Priority: P2)

A user's browser loses its connection to the server briefly (network hiccup, tab switch). The client automatically attempts to reconnect using its previous session identifier. If reconnection happens within the resume window (30 seconds), the session continues seamlessly. If too much time has passed, the server informs the client that the session has expired and the client must start a new session.

**Why this priority**: Reconnection provides resilience and a smoother user experience, but requires session creation (P1) to work first.

**Independent Test**: Can be fully tested by establishing a session, disconnecting, and reconnecting within and outside the 30-second window to verify resume and expiry behaviors.

**Acceptance Scenarios**:

1. **Given** a client has an active session and disconnects, **When** the client reconnects with the same session identifier within 30 seconds, **Then** the server resumes the existing session and responds with a session-resumed confirmation.
2. **Given** a client has an active session and disconnects, **When** the client reconnects with the same session identifier after 30 seconds, **Then** the server responds with a session-expired notification indicating the reason, and the client must start a new session.
3. **Given** a client disconnects, **When** 30 seconds elapse without reconnection, **Then** the server cleans up all resources associated with that session (voice provider connection, session state).
4. **Given** a client reconnects within the resume window, **When** the session is resumed, **Then** the voice provider connection is still active and the user can continue speaking without re-establishing it.

---

### User Story 4 — Graceful Session Termination (Priority: P2)

A user finishes their conversation and closes the voice assistant. The client sends a session-end request. The server gracefully terminates the session, closes the voice provider connection, and releases all associated resources.

**Why this priority**: Clean resource management prevents resource leaks and ensures server stability, but depends on session creation being in place.

**Independent Test**: Can be fully tested by starting a session, sending a session-end request, and verifying all resources are released and the session identifier is no longer valid.

**Acceptance Scenarios**:

1. **Given** a client has an active session, **When** the client sends a session-end request, **Then** the server closes the voice provider connection, releases all session resources, and the session identifier becomes invalid.
2. **Given** a client sends a session-end request, **When** the same client tries to use the ended session identifier, **Then** the server treats it as a new session request or returns an error.

---

### User Story 5 — Protocol Message Validation (Priority: P1)

The server receives messages from browser clients over the WebSocket connection. Every incoming message is validated against the defined protocol schema before processing. Valid messages are routed to the appropriate handler. Invalid messages are rejected with a descriptive error, and the session remains active (the server does not crash or disconnect the client).

**Why this priority**: Message validation is a security and reliability requirement. Without it, malformed messages could crash sessions or introduce undefined behavior.

**Independent Test**: Can be fully tested by sending well-formed and malformed messages to the server and verifying correct routing or rejection behavior.

**Acceptance Scenarios**:

1. **Given** a client sends a well-formed message matching the protocol schema, **When** the server receives it, **Then** the message is accepted and routed to the appropriate handler.
2. **Given** a client sends a malformed message (missing required fields, wrong types, unknown message type), **When** the server receives it, **Then** the server responds with an error message describing the validation failure, and the session remains active.
3. **Given** a client sends a message with an unrecognized message type, **When** the server receives it, **Then** the server responds with an error and does not process the message.

---

### Edge Cases

- What happens when the voice provider's connection drops while a session is active? The server must detect the failure, notify the client with an error message, and clean up the session.
- What happens when a client sends a session-start request with a session identifier that does not exist? The server treats it as a new session and issues a fresh identifier.
- What happens when the server reaches its resource limits (many concurrent sessions)? The server should reject new session requests with a clear error rather than degrading existing sessions.
- What happens when a client sends audio data before receiving a session acknowledgment? The server MUST discard the audio silently (no crash, no error to client). The user may need to repeat themselves once the session is established.
- What happens when two clients attempt to resume the same session identifier simultaneously? Only one should succeed; the other should receive an error.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: System MUST read the voice provider API key from the environment at startup and refuse to start if it is missing.
- **FR-002**: System MUST read the server port from the environment at startup and fall back to a default value (8080) if not specified.
- **FR-003**: System MUST create a new voice session with a unique server-generated identifier when a client sends a session-start request.
- **FR-004**: System MUST establish a connection to the voice provider when creating a new session, verified by the session reaching a ready state (provider confirms session created). If the connection fails, the session MUST be torn down (no dangling sessions).
- **FR-005**: System MUST maintain a registry of active sessions, mapping session identifiers to their associated voice provider connections and state.
- **FR-006**: System MUST support session resumption when a client reconnects with a valid session identifier within a 30-second window after disconnection.
- **FR-007**: System MUST automatically clean up sessions (close voice provider connections, free resources) after 30 seconds of client disconnection without reconnection.
- **FR-008**: System MUST respond with a session-expired notification when a client attempts to resume a session that has already been cleaned up.
- **FR-009**: System MUST gracefully terminate sessions when a client sends a session-end request, closing the voice provider connection and freeing all resources.
- **FR-010**: System MUST validate all incoming client messages against the protocol schema before processing.
- **FR-011**: System MUST respond with a descriptive error message when receiving an invalid client message, without terminating the session.
- **FR-012**: System MUST define protocol schemas for all client-to-server messages: session-start (with optional session identifier for resume), audio-chunk, interrupt, and session-end. Phase 1 defines and validates these schemas; handler wiring is deferred to Phase 2.
- **FR-013**: System MUST define protocol schemas for all server-to-client messages: session-ack, user-transcript, assistant-transcript, assistant-audio, assistant-audio-end, error, session-resumed, and session-expired. Phase 1 defines and validates these schemas; handler wiring is deferred to Phase 2.
- **FR-014**: System MUST isolate sessions from each other — actions in one session must not affect another session.
- **FR-015**: System MUST log session lifecycle events (created, resumed, expired, destroyed) using structured logging with service name, event type, and session identifier.
- **FR-016**: System MUST never log audio payloads or raw provider content at standard log levels.

### Key Entities

- **Session**: Represents an active voice conversation. Attributes: unique identifier, creation timestamp, connection status (active/disconnected), associated voice provider connection reference, disconnect timestamp (when applicable).
- **Protocol Message**: A typed, validated message exchanged between client and server over WebSocket. Categorized as client-to-server or server-to-client, each with a specific message type and payload structure.
- **App Configuration**: Server startup parameters read from the environment. Attributes: voice provider API key (required), server port (optional with default).

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Server starts and is ready to accept connections within 3 seconds when all configuration is valid.
- **SC-002**: Session creation (from client request to session acknowledgment) completes within 2 seconds under normal conditions.
- **SC-003**: 100% of malformed client messages are rejected with descriptive errors without affecting the session.
- **SC-004**: Session resume within the 30-second window succeeds 100% of the time when the server is healthy.
- **SC-005**: Expired sessions are cleaned up within 5 seconds after the 30-second resume window elapses.
- **SC-006**: System supports at least 50 concurrent active sessions without degradation in session creation or message validation response times. This is a design target validated during Phase 2 integration testing, not a Phase 1 unit test requirement.
- **SC-007**: All session lifecycle events (create, resume, expire, destroy) are captured in structured logs with session identifier traceability.
- **SC-008**: Every protocol message type (4 client-to-server, 8 server-to-client) has a validated schema definition that can be tested independently.

## Assumptions

- The voice provider is OpenAI Realtime API, accessed via the `@openai/agents` SDK's `RealtimeAgent` and `RealtimeSession` abstractions.
- Session state is in-memory only; there is no persistent storage requirement for this phase.
- Session identifiers are server-generated UUIDs.
- The 30-second resume window is a fixed value, not user-configurable.
- The default port of 8080 is appropriate for local development; production port configuration is out of scope for this phase.
- This phase does not include the browser client, audio forwarding logic, or transcript accumulation — those are covered in Phase 2.
- The voice provider connection (OpenAI Realtime WebSocket) is created per session, not shared across sessions.
- Phase 1 creates and configures the voice provider connection (verifiable by the session reaching a ready state). Audio forwarding through it is Phase 2.
- Protocol schemas are fully defined and unit-tested in Phase 1. Wiring schemas to message handlers and the HTTP/WS server is Phase 2.
- The `interrupt` message schema is defined in Phase 1. Barge-in handling behavior is Phase 2.
- Audio received before session acknowledgment is discarded (not buffered).
