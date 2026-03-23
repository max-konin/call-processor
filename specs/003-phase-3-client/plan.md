# Implementation Plan: Phase 3 - Client

**Branch**: `003-phase-3-client` | **Date**: 2026-03-23 | **Spec**: `specs/003-phase-3-client/spec.md`
**Input**: Feature specification from `/specs/003-phase-3-client/spec.md`

## Summary

Implement a browser-based voice assistant client as a self-contained vanilla HTML/JS page (`public/index.html`). The client connects to the existing Bun server via WebSocket at `/ws`, captures microphone audio as PCM16/24kHz/mono, plays back assistant audio through the Web Audio API, displays finalized-only transcripts, handles barge-in (interrupt and clear playback), and automatically attempts session resume on disconnect within a 30-second window. Server-side changes are limited to adding static file serving for `public/` assets.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict) on Bun runtime for server; vanilla JavaScript (ES2022+) for browser client  
**Primary Dependencies**: `effect` ^3.21, `@effect/platform` ^0.96, `@effect/platform-bun` ^0.89, `@effect/schema` ^0.75, `@openai/agents` ^0.7 (server); Web Audio API, getUserMedia, WebSocket (browser built-ins)  
**Storage**: N/A — in-memory session state only (server); sessionStorage for sessionId persistence (client)  
**Testing**: `bun:test` for server-side changes; manual browser testing for client UI (no client-side test framework per PDR single-file approach)  
**Target Platform**: Evergreen browsers (latest 2 versions of Chrome, Firefox, Safari, Edge); localhost only for this phase  
**Project Type**: Web service with browser client (single-page vanilla HTML/JS)  
**Performance Goals**: Session start <10s (SC-001); assistant audio latency <2s after user finishes (SC-002); interrupt stops playback <500ms (SC-004)  
**Constraints**: PCM16 24kHz mono audio format; no bundler/framework; single `public/index.html` file per PDR; localhost-only (no HTTPS/WSS)  
**Scale/Scope**: Single concurrent user per browser tab; 1 HTML file + minor server-side static serving addition

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

- [x] Effect-first architecture preserved — Server-side static file serving addition will use Effect service patterns. Client is vanilla JS outside the Effect boundary (browser runtime), which is architecturally correct since Effect runs server-side only.
- [x] Test-first plan defined — Server-side changes (static file serving) will have co-located `*.test.ts` tests. Client is a single vanilla JS file tested manually per PDR guidance; no `bun:test` for browser code.
- [x] Protocol schema coverage defined — No protocol message changes needed. Client consumes the existing schema-validated protocol from Phase 1/2. All message types already defined in `src/protocol/messages.ts`.
- [x] Server-side security constraints preserved — API keys remain server-side. Client connects via WebSocket proxy; no provider credentials exposed. FR-014 explicitly enforced.
- [x] Barge-in behavior addressed — Client implements interrupt handling: stops current playback, clears queued audio, resumes with new response only (FR-009, FR-010). Explicit `interrupt` message sending supported.

## Project Structure

### Documentation (this feature)

```text
specs/003-phase-3-client/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
└── tasks.md             # Phase 2 output (/speckit.tasks command)
```

### Source Code (repository root)

```text
src/
├── index.ts                          # Entry point (existing)
├── config/
│   └── app-config.ts                 # AppConfig service (existing)
├── layers/
│   └── live.ts                       # Live layer composition (existing)
├── protocol/
│   ├── messages.ts                   # Protocol schemas (existing, no changes)
│   └── errors.ts                     # Error types (existing, no changes)
├── server/
│   ├── start-http-server.ts          # HTTP/WS server (MODIFY: add static file serving)
│   ├── start-http-server.test.ts     # Tests for static serving (NEW)
│   └── server-runtime.ts            # WS orchestration (existing, no changes)
├── services/
│   ├── realtime-agent.ts             # RealtimeAgent service (existing)
│   ├── session-manager.ts            # Session lifecycle (existing)
│   ├── transcript-store.ts           # Transcript accumulation (existing)
│   └── web-socket.ts                 # WS transport registry (existing)
└── testing/
    └── helpers.ts                    # Test utilities (existing)

public/
└── index.html                        # Browser client (REWRITE: full implementation)

# Tests are co-located in src/** as *.test.ts
```

**Structure Decision**: Single project with server code in `src/` and client as a self-contained vanilla HTML/JS file in `public/index.html`. This follows the PDR Section 12 file structure. No separate frontend build pipeline. The only server-side code change is extending the fetch handler in `start-http-server.ts` to serve static files from `public/`.

## Complexity Tracking

> No constitution violations. All principles satisfied without exceptions.
