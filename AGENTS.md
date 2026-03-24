# call-processor-effects

This project builds a real-time AI voice assistant using Bun and Effect.

## Core stack

- Runtime: Bun
- Effect libraries: `effect`, `@effect/platform`, `@effect/platform-bun`, `@effect/schema`
- Voice Agent: `@openai/agents` + `@openai/agents/realtime` (RealtimeAgent + RealtimeSession)
- Transport: Server-proxied WebSocket (Browser <-> Bun Server <-> OpenAI Realtime API)
- Testing: `bun:test` with TDD-first workflow

## Architecture

- Single provider: OpenAI Realtime API handles STT, LLM, and TTS in one session.
- Server proxy topology: all Realtime API traffic flows through the Bun server.
- Effect services wrap `RealtimeAgent`/`RealtimeSession` lifecycle.
- VAD/turn detection: server-side (OpenAI Realtime built-in).
- Barge-in: handled natively by OpenAI Realtime server VAD.
- Reconnect: 30-second resume window, then new session.
- Transcripts: only finalized text shown in UI (no partial/streaming display).
- See `PDR.md` for full architecture specification.

## Engineering rules

- Use `kebab-case` for all new file and folder names.
- Keep tests co-located with modules (`*.test.ts`), not in a top-level `test/` folder.
- Prefer Effect services (Context Tags + Layers) over direct SDK calls in handlers.
- Use Effect Schema for all wire protocol message validation.
- Keep provider API keys server-side only.
- Handle barge-in as a first-class scenario.
- Only `Effect.log` for logging. No `console.log`. Put contextual fields in log annotations (for example `service`, `sessionId`) via `Effect.annotateLogs(...)`; keep message payload focused on event data.
- Never log audio payloads or raw base64 content.
- Prefer `function` declarations over arrow-assigned functions for module-level and service-level logic. Use arrow functions mainly for short inline callbacks.

## Effect testing approach

- Prefer Effect-native synchronization primitives (`Deferred`, `Queue`, `Ref`) over manual polling loops.
- For eventual assertions, use `Effect.retry` with `Schedule` (for example `Schedule.spaced` + `Schedule.recurs`) instead of custom `eventually` helpers built on `setTimeout`.
- For time-based behavior, prefer `Effect.sleep` and use test services (`TestClock` / `TestContext`) when feasible to keep tests deterministic.
- Keep tests in `bun:test`, but run async checks through `Effect.runPromise` so failures stay in the Effect error model.
- Mock `RealtimeTransportLayer` interface for unit tests (no real OpenAI calls).

## Expected workflow

1. `/speckit.constitution`
2. `/speckit.specify`
3. `/speckit.plan`
4. `/speckit.tasks`
5. `/speckit.implement`

## Active Technologies
- TypeScript 5.9 (strict), Bun runtime + `effect` ^3.21, `@effect/platform` ^0.96, `@effect/platform-bun` ^0.89, `@effect/schema` ^0.75, `@openai/agents-realtime` ^0.7 (004-save-session-audio)
- Local filesystem (per-session folder + inbound/outbound audio files + lightweight metadata) (004-save-session-audio)

- In-memory only (`SessionManager` registry + transcript map), reset on process restar (002-server-integration)
- TypeScript 5.9 (strict) on Bun runtime for server; vanilla JavaScript (ES2022+) for browser clien + `effect` ^3.21, `@effect/platform` ^0.96, `@effect/platform-bun` ^0.89, `@effect/schema` ^0.75, `@openai/agents` ^0.7 (server); Web Audio API, getUserMedia, WebSocket (browser built-ins) (003-phase-3-client)
- N/A — in-memory session state only (server); sessionStorage for sessionId persistence (client) (003-phase-3-client)

- TypeScript 5.9 (strict) on Bun runtime + `effect` ^3.21, `@effect/platform` ^0.96, `@effect/platform-bun` ^0.89, `@effect/schema` ^0.75, `@openai/agents` ^0.7 + `@openai/agents/realtime`, `zod` ^3 (peer dep) (001-core-services)
- N/A — in-memory session state only (001-core-services)

- TypeScript (strict) on Bun runtime + `effect`, `@effect/platform`, `@effect/platform-bun`, `@effect/schema`, `@openai/agents`, `zod`
- In-memory session state only; no persistence after session completion.

## Recent Changes

- Adopted `@openai/agents` RealtimeAgent as single voice provider (OpenAI Realtime for STT, LLM, TTS).
