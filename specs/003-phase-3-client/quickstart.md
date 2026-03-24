# Quickstart: Phase 3 - Client

**Feature**: 003-phase-3-client  
**Date**: 2026-03-23

## Prerequisites

- Bun runtime installed
- `OPENAI_API_KEY` environment variable set
- Phases 001 (core services) and 002 (server integration) implemented and passing tests

## Development Setup

```bash
# Install dependencies
bun install

# Start the server
bun run dev
# Server starts at http://localhost:8080

# Open the client
# Navigate to http://localhost:8080 in a supported browser
```

## File Locations

### Server-side (modify)

| File                                   | Change                                |
| -------------------------------------- | ------------------------------------- |
| `src/server/start-http-server.ts`      | Add static file serving for `public/` |
| `src/server/start-http-server.test.ts` | Tests for static file serving (new)   |

### Client-side (create/rewrite)

| File                        | Purpose                                        |
| --------------------------- | ---------------------------------------------- |
| `public/index.html`         | Full browser client (rewrite from placeholder) |
| `public/audio-processor.js` | AudioWorklet processor for mic capture (new)   |

## Key Implementation Order

1. **Static file serving** — Extend `start-http-server.ts` fetch handler to serve `public/` files. Write tests first.
2. **AudioWorklet processor** — Create `public/audio-processor.js` with downsampling and PCM16 encoding.
3. **Client HTML/JS** — Rewrite `public/index.html` with:
   - WebSocket connection to `/ws`
   - Microphone capture via getUserMedia + AudioWorklet
   - Audio playback queue via Web Audio API
   - Transcript display (final only)
   - Client state management (idle/connecting/active/reconnecting/expired/error)
   - Barge-in handling (stop playback on interrupt)
   - Auto-reconnect with sessionStorage persistence

## Testing

```bash
# Run all tests (server-side)
bun test

# Type checking
bun run typecheck

# Linting
bun run lint

# Format check
bun run format:check
```

### Server-side tests

- Static file serving: response codes, MIME types, path traversal prevention, root mapping.

### Client-side testing

- Manual browser testing (no client-side test framework per PDR single-file approach).
- Test flows: start session, speak, hear response, interrupt, disconnect/reconnect, session expiry.

## Audio Format Reference

- **Format**: PCM16 (signed 16-bit integers, little-endian)
- **Sample rate**: 24,000 Hz
- **Channels**: 1 (mono)
- **Transport**: Base64-encoded in JSON WebSocket messages
- **Chunk size**: ~2048–4096 bytes per message (~42–85ms of audio)

## Protocol Reference

See `specs/003-phase-3-client/contracts/websocket-protocol.md` for full message format and sequence diagrams.
