# Feature Specification: Session Audio File Capture

**Feature Branch**: `004-save-session-audio`  
**Created**: 2026-03-24  
**Status**: Draft  
**Input**: User description: "Implement saving inbound and outbound audio to files& files should be located in folder with name == sessionId"

## Clarifications

### Session 2026-03-24

- Q: How should session IDs with filesystem-invalid characters be handled for per-session folder naming? → A: Use a filesystem-safe folder name with deterministic mapping to the original session ID.
- Q: What is the default recording retention policy? → A: Keep recordings indefinitely until manually deleted.
- Q: Who can access recordings through HTTP endpoints? → A: Recordings are not exposed through the HTTP server.
- Q: Which recording format should be used for saved files? → A: Use one standardized playback-friendly format for all sessions.

### Session 2026-03-28

- Implementation note: Runtime now uses OpenAI text output + ElevenLabs TTS synthesis; recording requirements remain unchanged and apply to inbound and outbound PCM persisted by the server.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Save both audio directions per session (Priority: P1)

As an operator reviewing a completed conversation, I can find both inbound and outbound audio recordings saved for that session.

**Why this priority**: This is the core request and enables replay, audit, and troubleshooting for every session.

**Independent Test**: Start and complete a session with two-way audio, then verify that two audio files (inbound and outbound) exist and contain the full session audio.

**Acceptance Scenarios**:

1. **Given** a session with audible inbound and outbound traffic, **When** the session ends, **Then** the system stores separate inbound and outbound audio files for that session.
2. **Given** a session where one direction has no audio, **When** the session ends, **Then** the system still creates the session folder and stores the direction that has audio without failing the session.

---

### User Story 2 - Locate recordings by session ID (Priority: P2)

As a support engineer, I can locate saved audio quickly using the session ID.

**Why this priority**: Fast retrieval is needed for incident response and quality checks after calls complete.

**Independent Test**: Run multiple sessions and verify each session has its own filesystem-safe folder deterministically mapped to that session ID and contains only that session's audio files.

**Acceptance Scenarios**:

1. **Given** multiple completed sessions, **When** recordings are stored, **Then** each session's audio files are placed in a unique filesystem-safe folder that is deterministically mapped to that session's ID.

---

### User Story 3 - Preserve service reliability when file saving fails (Priority: P3)

As an operator, I want sessions to continue even if audio files cannot be fully written, so live conversations are not interrupted.

**Why this priority**: Recording is important, but preserving active conversation continuity is more critical.

**Independent Test**: Simulate a file-write failure during an active session and verify the session remains active while the failure is recorded for follow-up.

**Acceptance Scenarios**:

1. **Given** an active session and a storage write failure, **When** audio saving is attempted, **Then** the conversation continues and the failure is surfaced for operational visibility.

### Edge Cases

- Session ends unexpectedly (disconnect or crash) before normal completion.
- Session ID contains characters that are not valid for folder names on the host filesystem.
- Two sessions start at nearly the same time and finish out of order.
- Storage path exists but is not writable.
- One direction (inbound or outbound) has zero captured audio for the full session.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: System MUST capture audio received from the user side (inbound) and audio sent to the user side (outbound) as separate recording streams per session.
- **FR-002**: System MUST persist captured inbound and outbound audio as separate files tied to the same session.
- **FR-003**: System MUST create a dedicated folder for each session using a filesystem-safe name that is deterministically derived from the session ID.
- **FR-004**: System MUST store all audio files for a session only inside that session's folder.
- **FR-005**: System MUST ensure files from different sessions are never mixed in the same folder.
- **FR-006**: System MUST finalize and close session audio files when a session ends, including abnormal termination.
- **FR-007**: System MUST continue the live session when audio file persistence fails and MUST record the failure for operators.
- **FR-008**: System MUST avoid writing empty or zero-byte audio files for directions where no audio was captured.
- **FR-009**: System MUST make saved session audio available for post-session retrieval within 5 seconds of session end.
- **FR-010**: System MUST retain saved session audio files indefinitely until an operator or administrator manually deletes them.
- **FR-011**: System MUST keep recordings on disk only and MUST NOT expose recording files through HTTP endpoints.
- **FR-012**: System MUST store all saved inbound and outbound recordings in one standardized playback-friendly format across all sessions.

### Key Entities _(include if feature involves data)_

- **Session Recording**: Represents one conversation session's stored media set; includes session ID, session folder path, and completion state.
- **Directional Audio File**: Represents a single audio recording for one direction (inbound or outbound); linked to exactly one session recording and using the standardized recording format.
- **Recording Persistence Event**: Represents an operational event when recording write/finalization succeeds or fails for a session.

### Assumptions

- Session IDs are unique for active and completed sessions.
- Session IDs can be transformed into filesystem-safe folder names while preserving a deterministic mapping to the original session ID.
- Manual deletion workflows, retention governance controls, and archival tooling are out of scope for this feature.

### Dependencies

- The runtime environment provides writable storage for creating per-session folders and audio files.
- Session IDs are available at the time recording capture starts and remain stable through session completion.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: In at least 99% of completed sessions with two-way audio, both inbound and outbound audio files are available in the session's folder within 5 seconds of session end.
- **SC-002**: 100% of recorded sessions are discoverable by session ID using the deterministic folder mapping.
- **SC-003**: During validation runs with induced storage failures, 100% of active sessions remain usable for conversation without forced termination due to recording errors.
- **SC-004**: Support or QA staff can retrieve target session recordings by session ID in under 30 seconds for at least 95% of sampled sessions.
