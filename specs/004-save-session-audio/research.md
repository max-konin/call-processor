# Research: Session Audio File Capture

**Feature**: 004-save-session-audio  
**Date**: 2026-03-24

## 1. Standardized Recording Format

**Decision**: Save both inbound and outbound recordings as WAV (RIFF) with PCM16 audio.

**Rationale**: WAV is widely playable and QA-friendly while preserving original PCM fidelity. It avoids encoder dependencies and reduces operational complexity for a real-time server path.

**Alternatives considered**:

- Raw PCM (`.pcm`) files only - simplest writes, but poor usability because sample rate/channels must be provided manually for playback.
- Ogg/Opus - smaller files but introduces encoding complexity and lossy compression.
- FLAC - lossless and compact but adds encoding complexity not needed for this feature.

## 2. Session Folder Naming Strategy

**Decision**: Use a deterministic filesystem-safe folder name derived from session ID (canonical percent-encoding of unsafe characters).

**Rationale**: This satisfies the clarified requirement for deterministic mapping while preventing invalid path issues across host filesystems.

**Alternatives considered**:

- Raw session ID as folder name - fragile with filesystem-invalid characters.
- Hash-only folder names - filesystem-safe but harms operator discoverability without lookup tooling.
- Reject invalid session IDs - conflicts with requirement to keep sessions usable under persistence errors.

## 3. Lifecycle Integration Points

**Decision**: Split persistence responsibilities across runtime flow and session lifecycle:

- Append inbound chunks when handling client `audio-chunk` messages.
- Append outbound chunks when handling provider `assistant-audio` events.
- Initialize per-session recording context on session creation.
- Finalize recording files on all teardown paths (normal end, provider failure, disconnect timeout).

**Rationale**: Runtime has direction-aware audio events, while SessionManager owns the complete end-of-session lifecycle including timeout cleanup.

**Alternatives considered**:

- Finalize only in `session-end` handling - misses disconnect-timeout cleanup path.
- Put all write/finalize logic in server runtime - duplicates teardown logic and weakens lifecycle guarantees.
- Finalize only in SessionManager without runtime hooks - cannot capture direction-specific append events cleanly.

## 4. Failure Tolerance Behavior

**Decision**: Recording write/finalization failures are non-fatal for active conversations; failures are logged as structured operational events.

**Rationale**: Preserves core voice interaction reliability while still surfacing persistence issues for follow-up.

**Alternatives considered**:

- Fail session on recording error - violates feature requirement that sessions continue despite persistence failures.
- Silent failure with no logs - harms debuggability and operational visibility.

## 5. Exposure and Access Boundary

**Decision**: Recordings remain disk-only artifacts and are not exposed by HTTP routes.

**Rationale**: Matches clarified scope and reduces accidental data leakage through web endpoints.

**Alternatives considered**:

- Add HTTP endpoints for retrieval - explicitly out of scope and increases security/privacy risk.
- Place recordings under static `public/` tree - conflicts with security intent and architecture boundaries.
