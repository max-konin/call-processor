# Quickstart: Agent Functional Tools

**Branch**: `005-agent-tools` | **Date**: 2026-03-28

## Prerequisites

- Bun runtime installed
- Environment variables configured (see `.env.example`):
  - `OPENAI_API_KEY` (required)
  - `ELEVENLABS_API_KEY` (required)
  - `ELEVENLABS_VOICE_ID` (required)
- No additional API keys needed — Open-Meteo is free and keyless

## What Changes

This feature adds two functional tools to the voice assistant agent:

1. **Current Time** (`get_current_time`) — returns server-local date and time
2. **Weather** (`get_weather`) — accepts a location string, returns current weather from Open-Meteo

## New Files

```
src/
├── services/
│   ├── weather-service.ts          # WeatherService Effect service (Open-Meteo client)
│   ├── weather-service.test.ts     # Co-located tests
│   └── agent-tools.ts              # Tool definitions (get_current_time, get_weather)
│   └── agent-tools.test.ts         # Co-located tests
```

## Modified Files

```
src/
├── services/
│   └── realtime-agent.ts           # Agent constructor now includes tools array;
│                                   # eventStream extended for tool lifecycle events
├── layers/
│   └── live.ts                     # WeatherService layer added to composition
```

## How to Verify

1. Start the server: `bun run src/index.ts`
2. Connect via browser client
3. Ask: "What time is it?" → assistant should respond with current date/time
4. Ask: "What's the weather in Tokyo?" → assistant should respond with temperature and conditions
5. Ask: "What's the weather in Zxyqville?" → assistant should say it couldn't find that location

## Running Tests

```bash
bun test                    # all tests
bun test src/services/weather-service.test.ts    # weather service unit tests
bun test src/services/agent-tools.test.ts        # tool definition tests
```

## Architecture Notes

- Tools are defined using `tool()` from `@openai/agents-realtime` with Zod parameter schemas
- Tool execution is automatic — the SDK handles function_call events and routes results back to the model
- The weather tool calls into the `WeatherService` Effect service via `Effect.runPromise` at the tool execution boundary
- The time tool is pure computation (no Effect service needed)
- Tool observability: `agent_tool_start` / `agent_tool_end` events are logged via `Effect.log` with structured annotations
