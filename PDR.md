# Project Design Review (PDR)

## Status

- **Date**: 2026-03-22

---

## 1. Goals

1. Build a real-time voice assistant using OpenAI Realtime API via `@openai/agents/realtime`.
2. Use Effect as the server-side runtime layer (lifecycle, config, logging, error handling).
3. Deliver a working voice assistant with barge-in support and clean transcript UI.

## 2. Non-Goals

- Multi-provider STT/TTS support (only OpenAI Realtime).
- Persistent conversation storage (in-memory only).
- Mobile or native client (browser only).
- Multi-agent handoffs (single RealtimeAgent).
- Client-side VAD (server-side only via OpenAI Realtime turn detection).

---

## 3. Architecture

### 3.1 Stack

| Layer      | Technology                                   |
| ---------- | -------------------------------------------- |
| Runtime    | Bun                                          |
| Server FW  | Effect + `@effect/platform-bun`              |
| Agent SDK  | `@openai/agents` + `@openai/agents/realtime` |
| Transport  | `OpenAIRealtimeWebSocket` (server-proxied)   |
| Client     | Browser HTML/JS, WebSocket to server         |
| Validation | Effect Schema (client<->server protocol)     |

### 3.2 Topology

```
┌─────────┐   WebSocket    ┌──────────────────────────┐   WebSocket    ┌──────────────┐
│ Browser │ ◄────────────► │ Bun Server (Effect)      │ ◄────────────► │ OpenAI       │
│ Client  │   audio/events │                          │   Realtime API │ Realtime API │
│         │                │ ┌──────────────────────┐ │                │              │
│         │                │ │ RealtimeAgent        │ │                │              │
│         │                │ │ + RealtimeSession    │ │                │              │
│         │                │ │ + OpenAIRealtimeWS   │ │                │              │
│         │                │ └──────────────────────┘ │                │              │
└─────────┘                └──────────────────────────┘                └──────────────┘
```

**Key decision**: Server proxy. All Realtime API traffic flows through the Bun server.

- API key stays server-side only.
- Effect layers control lifecycle, logging, error handling.
- Server can observe/intercept all events for guardrails and logging.

### 3.3 Service Architecture (Effect Layers)

| Service                | Responsibility                                              |
| ---------------------- | ----------------------------------------------------------- |
| `AppConfig`            | Reads env vars via `Effect.Config`                          |
| `RealtimeAgentService` | Creates and configures `RealtimeAgent` + `RealtimeSession`  |
| `SessionManager`       | Maps sessionId -> active RealtimeSession, handles lifecycle |
| `WebSocketTransport`   | Client<->Server WS protocol (send/receive typed messages)   |
| `TranscriptStore`      | Collects finalized transcripts per session for UI           |

---

## 4. Event Model

### 4.1 Client -> Server (WebSocket)

| Message         | Payload            | Description                       |
| --------------- | ------------------ | --------------------------------- |
| `session-start` | `{ sessionId? }`   | Start new session or resume       |
| `audio-chunk`   | `{ data: base64 }` | Raw audio from microphone         |
| `interrupt`     | `{}`               | User wants to interrupt assistant |
| `session-end`   | `{}`               | Graceful session termination      |

### 4.2 Server -> Client (WebSocket)

| Message                | Payload             | Description                            |
| ---------------------- | ------------------- | -------------------------------------- |
| `session-ack`          | `{ sessionId }`     | Session established                    |
| `user-transcript`      | `{ text, isFinal }` | User speech transcription (final only) |
| `assistant-transcript` | `{ text }`          | Final assistant response text          |
| `assistant-audio`      | `{ data: base64 }`  | TTS audio chunk for playback           |
| `assistant-audio-end`  | `{}`                | Marks end of current audio response    |
| `error`                | `{ code, message }` | Error notification                     |
| `session-resumed`      | `{ sessionId }`     | Session successfully resumed           |
| `session-expired`      | `{ reason }`        | Resume failed, client should start new |

### 4.3 Event Flow (Happy Path)

```
Client                          Server                         OpenAI Realtime
  │  session-start ─────────────►│                                    │
  │◄──────────────── session-ack │  connect(RealtimeSession) ────────►│
  │                              │◄─────────────── session.created    │
  │  audio-chunk ───────────────►│  (forward audio to transport)      │
  │  audio-chunk ───────────────►│  ─────────────────────────────────►│
  │  ...                         │                                    │
  │                              │  (server-side VAD detects end)     │
  │◄──── user-transcript(final)  │◄── input_audio_transcription       │
  │                              │◄── response.audio.delta ───────────│
  │◄──── assistant-audio         │                                    │
  │◄──── assistant-audio         │                                    │
  │◄──── assistant-transcript    │◄── response.completed ─────────────│
  │◄──── assistant-audio-end     │                                    │
```

---

## 5. Transcript Policy

| Source    | Partials shown in UI? | Final shown in UI? |
| --------- | --------------------- | ------------------ |
| User      | No                    | Yes                |
| Assistant | No                    | Yes                |

**Decision**: Only finalized transcripts appear in the chat UI. No partial/streaming text display.
This avoids flicker, simplifies the client, and keeps the transcript clean.

---

## 6. VAD / Turn Detection

**Decision**: Server-side only, delegated to OpenAI Realtime API.

- OpenAI Realtime has built-in voice activity detection (server VAD mode).
- The server sets `turn_detection: { type: 'server_vad' }` in the session config.
- No client-side VAD code is needed.
- OpenAI determines when the user stops speaking and triggers response generation automatically.

---

## 7. Barge-in Spec

### 7.1 Trigger

User starts speaking while assistant audio is playing. OpenAI Realtime server VAD detects new user input and automatically:

1. Cancels the current in-progress response.
2. Begins processing the new user input.

### 7.2 Client Behavior

- Client may also send `interrupt` message explicitly (e.g., user taps a stop button).
- On receiving new `assistant-audio` after interruption, the client stops any currently playing audio and starts the new response.

### 7.3 Server Behavior

- On detecting barge-in via transport events (`response.cancelled` or similar), the server:
  1. Logs the interruption with `turnId` and timing.
  2. Sends `assistant-audio-end` to signal playback stop.
  3. Continues forwarding the new response events.

### 7.4 OpenAI Realtime Handling

The `RealtimeSession` handles barge-in natively. When server VAD detects new speech during an active response:

- The ongoing response is automatically interrupted.
- A new response cycle begins with the new user input.
- The SDK fires appropriate transport events that we forward to the client.

---

## 8. Reconnect Policy

**Decision**: 30-second resume window.

### 8.1 Flow

1. Client WebSocket disconnects (network issue, tab switch, etc.).
2. Client immediately attempts reconnection with `session-start { sessionId: <previous> }`.
3. Server checks if `SessionManager` still holds the session:
   - **Within 30s**: Session exists, transport still connected to OpenAI. Respond with `session-resumed`.
   - **After 30s**: Session has been cleaned up. Respond with `session-expired { reason: 'timeout' }`. Client starts fresh.

### 8.2 Server-Side Cleanup

- `SessionManager` starts a 30-second timer on client disconnect.
- If client reconnects within window, timer is cancelled, session continues.
- If timer fires, `RealtimeSession.close()` is called, resources are freed.

### 8.3 OpenAI Transport Disconnect

- If the OpenAI WebSocket connection drops:
  - `RealtimeSession` handles reconnection internally (SDK-level retry).
  - If unrecoverable, server sends `error` to client and cleans up the session.

---

## 9. Logging / Observability Policy

### 9.1 Rules

- **Only** `Effect.log` / `Effect.logDebug` / `Effect.logError`. No `console.log`.
- Structured format: `{ service, event, sessionId, turnId?, latencyMs?, status? }`.
- **Never** log `audioBase64`, raw audio payloads, or full transcript content at info level.
- Transcript content may be logged at `Debug` level for development.

### 9.2 Key Log Points

| Service                | Event                        | Level |
| ---------------------- | ---------------------------- | ----- |
| `SessionManager`       | `session.created`            | Info  |
| `SessionManager`       | `session.resumed`            | Info  |
| `SessionManager`       | `session.expired`            | Info  |
| `SessionManager`       | `session.destroyed`          | Info  |
| `RealtimeAgentService` | `agent.connected`            | Info  |
| `RealtimeAgentService` | `agent.disconnected`         | Warn  |
| `RealtimeAgentService` | `agent.error`                | Error |
| `WebSocketTransport`   | `client.connected`           | Info  |
| `WebSocketTransport`   | `client.disconnected`        | Info  |
| `WebSocketTransport`   | `client.message.invalid`     | Warn  |
| `TranscriptStore`      | `transcript.user.final`      | Debug |
| `TranscriptStore`      | `transcript.assistant.final` | Debug |

---

## 10. Security

- `OPENAI_API_KEY` stays server-side only in `.env`.
- No ephemeral tokens issued to client (server-proxy model).
- Client sends raw audio; server handles all API communication.
- Effect Schema validates all client messages before processing.
- Session IDs are server-generated UUIDs.

---

## 11. Dependencies

### 11.1 Runtime

| Package                | Version | Purpose                      |
| ---------------------- | ------- | ---------------------------- |
| `@openai/agents`       | ^0.7.x  | Agent SDK + Realtime support |
| `zod`                  | ^3.x    | Required peer dep for agents |
| `effect`               | ^3.x    | Core runtime                 |
| `@effect/platform`     | ^0.96.x | Platform abstractions        |
| `@effect/platform-bun` | ^0.89.x | Bun-specific platform        |
| `@effect/schema`       | ^0.75.x | Protocol message validation  |

---

## 12. File Structure (Target)

```
src/
├── index.ts                    # Bun HTTP + WS server entrypoint
├── config/
│   └── app-config.ts           # Effect Config layer (OPENAI_API_KEY, PORT)
├── protocol/
│   └── messages.ts             # Effect Schema for client<->server messages
├── services/
│   ├── realtime-agent.ts       # RealtimeAgent + RealtimeSession creation
│   ├── session-manager.ts      # Session lifecycle (create/resume/expire/destroy)
│   ├── web-socket.ts           # Client WS transport (typed send/receive)
│   └── transcript-store.ts     # Finalized transcript accumulation per session
├── layers/
│   └── live.ts                 # Compose all live layers
└── testing/
    └── helpers.ts              # Test utilities
public/
└── index.html                  # Browser client (mic capture + WS + audio playback)
```

---

## 13. Test Plan

### 13.1 Approach

- Co-located tests (`*.test.ts`) next to modules.
- `bun:test` with Effect-native assertions.
- Mock the `RealtimeTransportLayer` interface for unit tests (no real OpenAI calls).
- Integration tests with real API keys run manually / in CI with secrets.

### 13.2 Scenarios

| Scenario               | What we test                                                     |
| ---------------------- | ---------------------------------------------------------------- |
| Happy path             | session-start -> audio -> transcript -> assistant response       |
| Barge-in               | User speaks during assistant response -> interruption + new turn |
| Reconnect (within 30s) | Client disconnects and reconnects -> session-resumed             |
| Reconnect (after 30s)  | Client reconnects too late -> session-expired                    |
| Transport error        | OpenAI WS drops -> error propagation to client                   |
| Invalid client message | Malformed WS message -> error response, session stays alive      |
| Session end            | Graceful session-end -> cleanup                                  |
| Concurrent sessions    | Multiple clients -> session isolation                            |

### 13.3 Test Layers

```typescript
// Mock transport that doesn't connect to OpenAI
const TestTransportLayer = Layer.succeed(RealtimeTransportTag, mockTransport)

// Full test layer
const TestLayer = pipe(
  AppConfigLayer,
  Layer.provideMerge(TestTransportLayer),
  Layer.provideMerge(SessionManagerLayer),
  Layer.provideMerge(TranscriptStoreLayer)
)
```

---

## 14. Open Questions (Resolved)

| Question                   | Decision                      | Rationale                                       |
| -------------------------- | ----------------------------- | ----------------------------------------------- |
| Partial transcripts in UI? | Final only                    | Cleaner UX, no flicker                          |
| VAD / turn detection?      | Server-side (OpenAI Realtime) | Built-in, simpler client                        |
| Reconnect policy?          | 30s resume window             | Balance between UX and resource management      |
| Transport topology?        | Server proxy                  | API key security, Effect control, observability |

---

## 15. Implementation Plan

### Phase 0: Setup

- Create clean branch from `master`.
- Update `package.json` with target dependencies.
- Keep project scaffolding (eslint, prettier, tsconfig, bunfig).

### Phase 1: Core Services

- Implement `AppConfig` (simplified: only `OPENAI_API_KEY`, `PORT`).
- Implement `RealtimeAgentService` (create agent, session, connect transport).
- Implement `SessionManager` (create, resume, expire, destroy).
- Implement protocol schemas (`messages.ts`).
- Tests for each service.

### Phase 2: Server Integration

- Wire up `index.ts`: HTTP server + WS handler.
- Route client messages through `SessionManager` -> `RealtimeSession`.
- Forward transport events back to client via `WebSocketTransport`.
- Implement `TranscriptStore`.
- Tests for message routing and event forwarding.

### Phase 3: Client

- Rewrite `public/index.html` for simplified protocol.
- Microphone capture -> WS audio-chunk.
- Audio playback queue for assistant-audio.
- Final transcript display only.

### Phase 4: Polish

- Barge-in testing and edge cases.
- Reconnect flow testing.
- Logging verification.
- Manual E2E testing with real OpenAI API.
