# Quickstart: Phase 1 — Core Services

**Feature**: 001-core-services
**Date**: 2026-03-22

## Prerequisites

- Bun runtime installed (v1.1+)
- OpenAI API key with Realtime API access

## Setup

```bash
# Clone and checkout branch
git checkout 001-core-services

# Install dependencies
bun install

# Configure environment
cp .env.example .env
# Edit .env and set OPENAI_API_KEY=sk-...
```

## Environment Variables

| Variable         | Required | Default | Description                         |
| ---------------- | -------- | ------- | ----------------------------------- |
| `OPENAI_API_KEY` | Yes      | —       | OpenAI API key with Realtime access |
| `PORT`           | No       | `8080`  | Server port                         |

## Run Tests

```bash
# Run all tests
bun test

# Run tests in watch mode
bun test --watch

# Run specific test file
bun test src/config/app-config.test.ts
bun test src/protocol/messages.test.ts
bun test src/services/realtime-agent.test.ts
bun test src/services/session-manager.test.ts
```

## Quality Gates

All must pass before Phase 1 is considered complete:

```bash
bun test              # All tests pass
bun run typecheck     # No type errors
bun run lint          # No lint errors
bun run format:check  # Code is formatted
```

## Key Files (Phase 1)

| File                              | Purpose                                        |
| --------------------------------- | ---------------------------------------------- |
| `src/config/app-config.ts`        | Environment configuration service              |
| `src/protocol/messages.ts`        | Protocol schema definitions (12 message types) |
| `src/services/realtime-agent.ts`  | RealtimeAgent + RealtimeSession lifecycle      |
| `src/services/session-manager.ts` | Session registry and lifecycle management      |
| `src/layers/live.ts`              | Service composition layer                      |

## Architecture Overview

```
AppConfig ─── provides API key ──► RealtimeAgentService
                                         │
                                    creates sessions
                                         │
                                         ▼
                                   SessionManager
                                    (in-memory registry)
                                         │
                                    manages lifecycle
                                         │
                                         ▼
                                   RealtimeSession (SDK)
                                    ↕ OpenAI Realtime API
```

## What Phase 1 Does NOT Include

- HTTP/WebSocket server wiring (`index.ts` remains a stub)
- Audio forwarding through sessions
- Transcript accumulation
- Browser client
- Barge-in handling behavior (schema only)

These are covered in Phase 2 (Server Integration) and Phase 3 (Client).
