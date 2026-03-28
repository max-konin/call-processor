# Implementation Plan: Agent Functional Tools

**Branch**: `005-agent-tools` | **Date**: 2026-03-28 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `/specs/005-agent-tools/spec.md`

## Summary

Add two functional tools to the voice assistant agent: a current-time tool (server-local) and a weather tool (Open-Meteo API). Tools are registered via the `@openai/agents-realtime` SDK's `tool()` function with Zod parameter schemas. Tool execution is automatic — the SDK detects tool-call intent from the caller's speech and routes results back to the model for natural-language response generation. A new `WeatherService` Effect service wraps Open-Meteo HTTP calls (geocoding + forecast). Tool lifecycle is logged for observability.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict), Bun runtime  
**Primary Dependencies**: `effect` ^3.21, `@effect/platform` ^0.96, `@effect/platform-bun` ^0.89, `@effect/schema` ^0.75, `@openai/agents-realtime` ^0.7, `zod` ^3 (peer dep for tool parameter schemas)  
**Storage**: N/A — tools are stateless, no persistence  
**Testing**: `bun:test` with TDD-first workflow, co-located `*.test.ts` files  
**Target Platform**: Bun server (Linux/macOS)  
**Project Type**: Web service (real-time voice assistant)  
**Performance Goals**: Tool invocations complete within 3 seconds (SC-003)  
**Constraints**: No paid API keys for weather; Open-Meteo free tier (no key required)  
**Scale/Scope**: Per-session tool execution; no shared state between sessions

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

- [x] Effect-first architecture preserved — `WeatherService` is a Context Tag + Layer; tool execute functions call Effect services via `Effect.runPromise` at the runtime boundary (same pattern as HTTP/WS handlers)
- [x] Effect branching/recovery strategy defined — `WeatherApiError` and `LocationNotFoundError` are tagged errors; recovery uses `Effect.catchTag` in the weather service; tool execute wraps failures as user-friendly error strings for the LLM
- [x] Effect runtime boundaries and lifecycle defined — `Effect.runPromise` only in tool execute functions (runtime edge); no runtime runners in domain services; tools are stateless (no resource lifecycle needed)
- [x] Stream/event primitives selected for async flows — N/A for tool execution (synchronous request-response); existing `eventStream` subscription extended to capture `agent_tool_start` / `agent_tool_end` SDK events for logging
- [x] Test-first plan defined — `*.test.ts` co-located; `WeatherService` tested with mocked HTTP responses; tool definitions tested with mock execute; integration tested via mock transport layer
- [x] Protocol schema coverage defined — No new client-server protocol messages; tool results flow through existing `text-delta` / `text-done` / `assistant-transcript-final` pipeline; no schema changes needed
- [x] Server-side security constraints preserved — No new API keys (Open-Meteo is keyless); tool execution is server-side only; no tool metadata or credentials exposed to browser client
- [x] Barge-in behavior addressed — Tool execution is non-blocking; SDK handles barge-in natively (cancels pending response); interrupt coordinator unchanged; tools do not interfere with VAD or audio pipeline

## Project Structure

### Documentation (this feature)

```text
specs/005-agent-tools/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/
│   └── contracts.md     # Phase 1 output
└── tasks.md             # Phase 2 output (created by /speckit.tasks)
```

### Source Code (repository root)

```text
src/
├── services/
│   ├── weather-service.ts          # NEW: WeatherService Effect service (Open-Meteo client)
│   ├── weather-service.test.ts     # NEW: Co-located tests
│   ├── agent-tools.ts              # NEW: Tool definitions (get_current_time, get_weather)
│   ├── agent-tools.test.ts         # NEW: Co-located tests
│   ├── realtime-agent.ts           # MODIFIED: Agent constructor includes tools; eventStream extended
│   └── realtime-agent.test.ts      # MODIFIED: Tests updated for tool-equipped agent
├── layers/
│   └── live.ts                     # MODIFIED: WeatherService layer added
├── protocol/
│   └── errors.ts                   # MODIFIED: WeatherApiError, LocationNotFoundError added

# Tests are co-located in src/** as *.test.ts
```

**Structure Decision**: Single project, extending existing `src/services/` directory. New service (`weather-service.ts`) follows the same Context Tag + Layer pattern as all existing services. Tool definitions (`agent-tools.ts`) are a new module that constructs SDK `FunctionTool` objects.

## Complexity Tracking

No constitution violations. No complexity justifications needed.
