# Research: Phase 1 — Core Services

**Feature**: 001-core-services
**Date**: 2026-03-22

## Research Tasks

### R1: `@openai/agents` SDK API Surface

**Decision**: Use `RealtimeAgent` + `RealtimeSession` from `@openai/agents/realtime` as the single voice provider integration point.

**Rationale**: The SDK provides a high-level abstraction over the OpenAI Realtime WebSocket API, handling transport connection, event multiplexing, and barge-in natively. Wrapping it in Effect layers gives us testability (mock `RealtimeTransportLayer`) without reimplementing transport logic.

**Findings**:

#### RealtimeAgent

- Extends `Agent`, configured with `{ name, instructions, voice?, handoffs? }`.
- No `model` or `modelSettings` on agent level (handled by session).
- Immutable once constructed — safe to reuse across sessions.

#### RealtimeSession

- Main orchestrator. Extends `RuntimeEventEmitter<RealtimeSessionEventTypes>`.
- Constructor: `new RealtimeSession(agent, options?)` where options include `{ apiKey, transport, model?, config?, context? }`.
- Key methods:
  - `connect(options: { apiKey, model?, url? })` — establishes transport connection
  - `sendAudio(audio: ArrayBuffer, { commit? })` — sends audio to model
  - `sendMessage(message, otherEventData)` — sends text
  - `interrupt()` — interrupts current response
  - `close()` — disconnects transport
  - `updateAgent(newAgent)` — for handoffs (not used in Phase 1)

#### RealtimeTransportLayer (Interface)

- Properties: `status: 'connected' | 'disconnected' | 'connecting' | 'disconnecting'`
- Methods: `connect()`, `sendAudio()`, `sendEvent()`, `close()`, `interrupt()`, `updateSessionConfig()`
- The `OpenAIRealtimeWebSocket` implementation connects to `wss://api.openai.com/v1/realtime?model=...`
- **Critical for testing**: This interface can be mocked to avoid real OpenAI calls.

#### Transport Events (`RealtimeTransportEventTypes`)

- `audio`, `audio_interrupted`, `audio_done`
- `audio_transcript_delta`
- `turn_started`, `turn_done`
- `function_call`, `item_update`, `item_deleted`
- `error`, `connection_change`, `usage_update`
- Wildcard `*`

#### Session Events (`RealtimeSessionEventTypes`)

- `agent_start`, `agent_end`, `agent_handoff`
- `agent_tool_start`, `agent_tool_end`
- `audio_start`, `audio_stopped`, `audio`, `audio_interrupted`
- `history_updated`, `history_added`
- `error`, `transport_event`, `guardrail_tripped`

#### VAD / Barge-in

- Handled natively by the transport layer. OpenAI server-side VAD detects speech.
- When `input_audio_buffer.speech_started` arrives, the transport calls `interrupt()`, which cancels the ongoing response and emits `audio_interrupted`.

**Alternatives Considered**:

- Direct OpenAI Realtime WebSocket API (without SDK): Rejected because the SDK handles reconnection, event multiplexing, and barge-in natively. Reimplementing these in Effect would be significant effort with no benefit.
- WebRTC transport: Rejected per PDR — server-proxy topology requires WebSocket transport so the server can observe/intercept all events.

---

### R2: Effect Service Pattern for SDK Wrapping

**Decision**: Use `Context.Tag` + `Layer.effect` for stateful services, `Layer.succeed` for stateless ones. Use `Ref.make` for mutable session state.

**Rationale**: This is the established pattern in the codebase (`AppConfigService`, `ConversationManager`). It provides composability and test substitution via layer swapping.

**Findings**:

#### AppConfig Pattern (existing, to modify)

```typescript
export class AppConfigService extends Context.Tag("AppConfigService")<
  AppConfigService,
  AppConfig
>() {}

export const AppConfigLive = Layer.effect(AppConfigService, appConfig)
```

- Works well. Simplify by removing Deepgram/ElevenLabs fields.

#### RealtimeAgentService Pattern (new)

```typescript
interface RealtimeAgentService {
  readonly createSession: (sessionId: string) => Effect.Effect<RealtimeSession, ConnectionError>
  readonly destroySession: (session: RealtimeSession) => Effect.Effect<void>
}

export class RealtimeAgentTag extends Context.Tag("RealtimeAgentService")<
  RealtimeAgentTag,
  RealtimeAgentService
>() {}
```

- The service creates a `RealtimeAgent` instance once, then produces `RealtimeSession` instances per call.
- `createSession` creates a new `RealtimeSession`, calls `connect()`, and waits for the `connection_change` event indicating connected status.
- `destroySession` calls `session.close()`.

#### SessionManager Pattern (new)

```typescript
interface SessionManagerService {
  readonly create: (clientId: string) => Effect.Effect<SessionInfo, SessionCreateError>
  readonly get: (sessionId: string) => Effect.Effect<SessionInfo, SessionNotFoundError>
  readonly resume: (sessionId: string) => Effect.Effect<SessionInfo, SessionExpiredError>
  readonly destroy: (sessionId: string) => Effect.Effect<void>
  readonly onClientDisconnect: (sessionId: string) => Effect.Effect<void>
}
```

- Uses `Ref<Map<string, SessionEntry>>` for the session registry.
- `onClientDisconnect` starts a 30-second timer via `Effect.sleep` + `Effect.fork`.
- `resume` cancels the timer fiber and restores the session.

**Alternatives Considered**:

- Single monolithic service combining agent + session management: Rejected because it violates single-responsibility and makes testing harder.
- External state store (Redis, SQLite): Rejected per spec — in-memory only for this phase.

---

### R3: Protocol Schema Design

**Decision**: Replace the existing protocol schemas entirely. Use `Schema.Struct` + `Schema.Union` for both client and server message unions. Each message type is a discriminated union member keyed on `type`.

**Rationale**: The existing schemas are for the old multi-provider protocol (vad-start, vad-end, barge-in, tts-\*). The new protocol per PDR §4 has different message types (session-start, audio-chunk, interrupt, session-end + 8 server messages).

**Findings**:

#### Client-to-Server Messages (4 types)

| Type            | Fields               | Notes                |
| --------------- | -------------------- | -------------------- |
| `session-start` | `sessionId?: string` | Optional for resume  |
| `audio-chunk`   | `data: string`       | Base64-encoded audio |
| `interrupt`     | (none)               | Empty payload        |
| `session-end`   | (none)               | Empty payload        |

#### Server-to-Client Messages (8 types)

| Type                   | Fields                           | Notes  |
| ---------------------- | -------------------------------- | ------ |
| `session-ack`          | `sessionId: string`              |        |
| `user-transcript`      | `text: string, isFinal: boolean` |        |
| `assistant-transcript` | `text: string`                   |        |
| `assistant-audio`      | `data: string`                   | Base64 |
| `assistant-audio-end`  | (none)                           |        |
| `error`                | `code: string, message: string`  |        |
| `session-resumed`      | `sessionId: string`              |        |
| `session-expired`      | `reason: string`                 |        |

#### Schema Pattern

```typescript
export const SessionStartMessage = Schema.Struct({
  type: Schema.Literal("session-start"),
  sessionId: Schema.optional(Schema.String)
})

export const ClientMessage = Schema.Union(
  SessionStartMessage,
  AudioChunkMessage,
  InterruptMessage,
  SessionEndMessage
)
```

**Alternatives Considered**:

- Zod schemas: Rejected per constitution — Effect Schema is required for protocol validation.
- Protobuf: Rejected — unnecessary complexity for a WebSocket JSON protocol.

---

### R4: Dependency Changes

**Decision**: Remove `@deepgram/sdk`, `elevenlabs`, `openai`, `@effect/ai`, `@effect/ai-openai`. Add `@openai/agents`, `zod`.

**Rationale**: The multi-provider dependencies are no longer needed. `@openai/agents` is the single SDK. `zod` is a required peer dependency of `@openai/agents`.

**Findings**:

- `@deepgram/sdk` ^5.0.0 — DELETE (was STT provider)
- `elevenlabs` ^1.59.0 — DELETE (was TTS provider)
- `openai` ^6.32.0 — DELETE (was LLM provider, now handled by `@openai/agents`)
- `@effect/ai` ^0.35.0 — DELETE (was AI abstraction layer)
- `@effect/ai-openai` ^0.39.0 — DELETE (was OpenAI adapter for @effect/ai)
- `@openai/agents` — ADD (single provider SDK)
- `zod` — ADD (peer dependency of @openai/agents)

**Versions to install**:

- `@openai/agents@^0.7` (latest stable)
- `zod@^3.24` (latest 3.x)

---

### R5: Existing File Actions

**Decision**: Categorize every source file as KEEP, MODIFY, REPLACE, or DELETE.

| File                                        | Action  | Rationale                                                                |
| ------------------------------------------- | ------- | ------------------------------------------------------------------------ |
| `src/config/app-config.ts`                  | MODIFY  | Remove 6 Deepgram/ElevenLabs/OpenAI fields, keep `port` + `openAiApiKey` |
| `src/config/app-config.test.ts`             | MODIFY  | Update tests for simplified config                                       |
| `src/protocol/messages.ts`                  | REPLACE | Entirely new protocol per PDR §4                                         |
| `src/protocol/messages.test.ts`             | REPLACE | Tests for new schemas                                                    |
| `src/services/web-socket.ts`                | KEEP    | Interface is fine, expand in Phase 2                                     |
| `src/services/web-socket.test.ts`           | KEEP    | Expand in Phase 2                                                        |
| `src/services/conversation-manager.ts`      | DELETE  | Replaced by session-manager                                              |
| `src/services/conversation-manager.test.ts` | DELETE  | Replaced by session-manager tests                                        |
| `src/services/deepgram.ts`                  | DELETE  | No longer needed                                                         |
| `src/services/deepgram.test.ts`             | DELETE  | No longer needed                                                         |
| `src/services/eleven-labs.ts`               | DELETE  | No longer needed                                                         |
| `src/services/eleven-labs.test.ts`          | DELETE  | No longer needed                                                         |
| `src/services/open-ai.ts`                   | DELETE  | Replaced by realtime-agent                                               |
| `src/services/open-ai.test.ts`              | DELETE  | Replaced by realtime-agent tests                                         |
| `src/services/assistant-brain.ts`           | DELETE  | Legacy orchestrator                                                      |
| `src/services/assistant-brain.test.ts`      | DELETE  | Legacy orchestrator tests                                                |
| `src/services/webrtc-session.ts`            | DELETE  | Legacy WebRTC session                                                    |
| `src/services/webrtc-session.test.ts`       | DELETE  | Legacy WebRTC session tests                                              |
| `src/layers/live.ts`                        | REPLACE | New service composition                                                  |
| `src/index.ts`                              | KEEP    | Stub for now, real wiring in Phase 2                                     |
| `tsconfig.json`                             | KEEP    | Already correct                                                          |
| `package.json`                              | MODIFY  | Swap dependencies                                                        |

---

### R6: Testing Strategy

**Decision**: Mock `RealtimeTransportLayer` interface for unit tests. Use Effect-native synchronization primitives.

**Rationale**: Per constitution and AGENTS.md, tests must be co-located, use `bun:test`, and prefer Effect-native primitives (`Deferred`, `Queue`, `Ref`, `Effect.retry` + `Schedule`) over manual polling loops.

**Findings**:

#### Mock Transport

Create a mock implementation of `RealtimeTransportLayer` that:

- Tracks `connect()` / `close()` / `sendAudio()` calls
- Emits events programmatically via `emit()`
- Simulates `status` transitions

#### Test Layer Composition

```typescript
const TestConfig = Layer.succeed(AppConfigService, {
  port: "8080",
  openAiApiKey: "test-key"
})

const TestTransport = Layer.succeed(RealtimeTransportTag, mockTransport)

const TestLayer = Layer.mergeAll(TestConfig, TestTransport, SessionManagerLive)
```

#### Effect Testing Patterns

- Use `Effect.runPromise` to run test effects
- Use `Deferred` to signal async completions
- Use `Effect.retry(Schedule.spaced("100 millis").pipe(Schedule.recurs(10)))` for eventual assertions
- Use `TestClock` where feasible for deterministic time-based tests (30s session expiry)
