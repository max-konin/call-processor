# Quickstart: Phase 2 - Server Integration

**Feature**: 002-server-integration
**Date**: 2026-03-22

## Prerequisites

- Bun installed
- `OPENAI_API_KEY` set in local environment
- Dependencies installed with `bun install`

## Run the Server

```bash
bun run dev
```

Expected behavior:

- Bun server starts and accepts WebSocket connections.
- Session start messages receive `session-ack` within normal latency targets.

## Execute Test-First Loop

1. Write/adjust failing tests for one story at a time.
2. Implement minimum code to pass.
3. Refactor while keeping tests green.

Suggested test commands:

```bash
bun test src/services/web-socket.test.ts
bun test src/services/session-manager.test.ts
bun test src/services/transcript-store.test.ts
bun test src/index.test.ts
```

## Manual Smoke Flow (WebSocket)

1. Connect a browser client to the websocket endpoint.
2. Send `{ "type": "session-start" }` and confirm `session-ack`.
3. Send several `audio-chunk` messages and confirm `assistant-audio` responses.
4. Confirm only final transcripts arrive (`user-transcript`, `assistant-transcript`).
5. Trigger interruption (`interrupt`) and confirm immediate `assistant-audio-end`.
6. Disconnect and reconnect with previous `sessionId` within 30s; confirm `session-resumed`.
7. Reconnect after 30s and confirm `session-expired`.

## Quality Gates

All must pass before phase completion:

```bash
bun test
bun run typecheck
bun run lint
bun run format:check
```

## Key Files for This Phase

- `src/index.ts` - HTTP and websocket wiring
- `src/services/web-socket.ts` - websocket transport and connection registry
- `src/services/session-manager.ts` - session lifecycle and resume window
- `src/services/transcript-store.ts` - in-memory final transcript retention
- `src/protocol/messages.ts` - runtime schema validation and message unions
