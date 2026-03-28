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

## Effect coding standards

- Prefer direct `Effect` composition over converting to `Either` unless you must return an `Either` to callers.
- Never branch on `left._tag` / `right._tag` manually.
  - Use `Effect.match` / `Effect.matchEffect` for success/failure branching.
  - Use `Either.match` or `Either.isLeft` / `Either.isRight` when working with explicit `Either` values.
- Prefer typed recovery:
  - Use `Effect.catchTag` / `Effect.catchTags` for tagged domain errors.
  - Use `Effect.catchAll` only for broad fallback paths.
- Keep error channels typed and explicit; avoid `unknown` in public service signatures when a concrete error type is known.
- Use `Effect.gen` for multi-step workflows; use `pipe` + combinators (`map`, `flatMap`, `tap`) for short linear logic.
- Resource safety is mandatory:
  - Use `Effect.acquireRelease` / `Effect.scoped` for subscriptions, sockets, and file handles.
  - Prefer `forkScoped` for child fibers tied to lifecycle; use `forkDaemon` only for intentional background work.
- Concurrency defaults:
  - Use `Effect.all(..., { concurrency })` for structured parallelism.
  - Avoid ad-hoc `Promise.all` in service logic.
- Streams and eventing:
  - Represent push/event sources with `Stream.async`.
  - Prefer `PubSub` + `Stream.fromPubSub` for fan-out.
  - Prefer `Queue` for ordered single-consumer processing.
- Retries and time behavior:
  - Use `Effect.retry(Schedule...)` instead of manual loops/timeouts.
  - Keep retry policies explicit at call sites.
- Runtime boundaries:
  - `Effect.runPromise` / `Runtime.runFork` only at app edges (HTTP/WS handlers, process entrypoints, tests).
  - Do not call runtime runners inside domain services.
- Logging and observability:
  - Use `Effect.annotateLogs(...)` for context (`service`, `sessionId`, etc.).
  - Keep log payloads structured and never log raw audio/base64.

## Expected workflow

1. `/speckit.constitution`
2. `/speckit.specify`
3. `/speckit.plan`
4. `/speckit.tasks`
5. `/speckit.implement`

## Active Technologies

- TypeScript 5.9 (strict), Bun runtime + `effect` ^3.21, `@effect/platform` ^0.96, `@effect/platform-bun` ^0.89, `@effect/schema` ^0.75, `@openai/agents-realtime` ^0.7, `zod` ^3 (peer dep for tool parameter schemas) (005-agent-tools)
- N/A — tools are stateless, no persistence (005-agent-tools)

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
