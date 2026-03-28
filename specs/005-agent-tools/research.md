# Research: Agent Functional Tools

**Branch**: `005-agent-tools` | **Date**: 2026-03-28

## R1: Tool Registration API (`@openai/agents-realtime` v0.7.2)

**Decision**: Use the `tool()` factory function from `@openai/agents-realtime` with Zod schemas for parameter definitions. Pass tools via the `tools` array in the `RealtimeAgent` constructor.

**Rationale**: This is the SDK's official API. Tool execution is fully automatic — `RealtimeSession` listens for `function_call` events from the OpenAI transport, calls the tool's `execute` function, and sends results back via `sendFunctionCallOutput`. No manual intervention required.

**Key findings**:

- `tool({ name, description, parameters: z.object(...), execute })` creates a `FunctionTool`
- `RealtimeAgent` constructor accepts `tools: FunctionTool[]`
- The `execute` function receives typed input (inferred from Zod schema) and returns `Promise<unknown> | unknown`
- The SDK stringifies the return value and sends it to the model, which then generates a spoken response
- `backgroundResult()` can suppress model response after tool execution (not needed for this feature)
- Session emits `agent_tool_start` and `agent_tool_end` events for observability
- The generic `TContext` parameter on `RealtimeAgent<TContext>` / `RealtimeSession<TContext>` represents custom user context merged with `{ history: RealtimeItem[] }`; currently `unknown` throughout the codebase

**Alternatives considered**:

- Manual tool call handling via transport events: Rejected — duplicates SDK built-in behavior, error-prone, no advantage
- JSON Schema instead of Zod for parameters: Rejected — loses type inference on `execute` input, Zod is already a peer dependency

## R2: Open-Meteo API Integration

**Decision**: Use Open-Meteo's Geocoding API + Forecast API for weather data. Two sequential HTTP calls: geocode city name to coordinates, then fetch current weather.

**Rationale**: Open-Meteo is free for non-commercial use, requires no API key, provides global coverage, and returns structured JSON. This aligns with the spec's "no paid API credentials" assumption.

**Key findings**:

### Geocoding API

- Endpoint: `GET https://geocoding-api.open-meteo.com/v1/search`
- Parameters: `name` (required), `count` (default 10), `language` (default `en`)
- Returns: `{ results: [{ name, latitude, longitude, country, ... }] }`
- Empty/missing `results` array indicates location not found

### Forecast API (current weather)

- Endpoint: `GET https://api.open-meteo.com/v1/forecast`
- Parameters: `latitude`, `longitude` (required), `current` (comma-separated variable names), `temperature_unit` (default `celsius`), `timezone` (use `auto`)
- Current variables needed: `temperature_2m`, `weather_code`, `apparent_temperature`, `relative_humidity_2m`, `wind_speed_10m`, `precipitation`
- Returns: `{ current: { temperature_2m, weather_code, ... }, current_units: { ... } }`
- `weather_code` is a WMO integer code that must be mapped to human-readable descriptions

### WMO Weather Code Mapping

- 0: Clear sky, 1: Mainly clear, 2: Partly cloudy, 3: Overcast
- 45/48: Fog variants, 51/53/55: Drizzle, 61/63/65: Rain, 71/73/75: Snowfall
- 80/81/82: Rain showers, 85/86: Snow showers, 95/96/99: Thunderstorms

### Rate Limits

- No documented hard limits for free tier; fair-use expected
- No API key required for non-commercial use

**Alternatives considered**:

- OpenWeatherMap: Rejected — requires API key registration even for free tier, contradicts "no credentials" goal
- wttr.in: Rejected — less structured data, less reliable, not designed as a programmatic API

## R3: Effect Service Integration Pattern

**Decision**: Create a `WeatherService` Effect service (Context Tag + Layer) that wraps the Open-Meteo HTTP calls. Tool `execute` functions will call into Effect services via `Effect.runPromise` at the tool execution boundary.

**Rationale**: The SDK's `tool()` execute function is a plain async function (not Effect). The boundary between SDK tool execution and Effect services requires a runtime call. This is acceptable because tool execute functions are runtime edge boundaries (similar to HTTP/WS handlers per the constitution).

**Key findings**:

- The `tool()` execute function signature is `(input, context?, details?) => Promise<unknown> | unknown`
- This is a runtime edge — `Effect.runPromise` is appropriate here per constitution rule (runtime runners at app edges only)
- The `RealtimeAgent` is currently created lazily in `makeRealtimeAgentService` with a cached singleton pattern
- Tools must be registered at agent construction time, so tool definitions must be available when the agent is instantiated
- The agent is currently typed as `RealtimeAgent<unknown>` / `RealtimeSession<unknown>` — this will remain `unknown` since we don't need custom session context for these tools

**Alternatives considered**:

- Making tools pure Effect programs executed within the session fiber: Rejected — SDK calls `execute` directly as a Promise, no way to intercept
- Passing Effect runtime as TContext: Over-engineering — `Effect.runPromise` at the tool boundary is simpler and constitution-compliant

## R4: Current Time Tool Design

**Decision**: Implement as a zero-parameter tool that returns server-local date/time as a structured string.

**Rationale**: No external dependencies. The tool returns raw data (ISO string + human-readable components); the LLM formats it naturally for speech.

**Key findings**:

- No parameters needed (server-local time per spec assumption)
- Return format: structured object with date, time, day-of-week for the LLM to format naturally
- No Effect service needed — pure computation, no I/O
- Still logged per FR-010 observability requirement

**Alternatives considered**:

- Returning pre-formatted speech text: Rejected — FR-009 requires structured data; LLM should decide phrasing
- Supporting timezone parameter: Rejected — explicitly deferred per spec assumptions

## R5: Tool Observability Integration

**Decision**: Use `agent_tool_start` and `agent_tool_end` session events for logging, plus `Effect.annotateLogs` for structured context.

**Rationale**: The SDK already emits lifecycle events. Subscribing to these and logging with Effect's structured logging satisfies FR-010 without custom instrumentation inside tool execute functions.

**Key findings**:

- `session.on('agent_tool_start', ...)` provides tool name and call details
- `session.on('agent_tool_end', ...)` provides tool name, result, and call details
- Duration can be computed from start/end timestamps
- These events fire within the existing `eventStream` subscription in `realtime-agent.ts`
- The existing `subscribedEvents` array in `realtime-agent.ts` will need to be extended to capture these new event types

**Alternatives considered**:

- Logging inside each tool's execute function: Rejected — duplicates what SDK events provide; mixes concerns
- External tracing (OpenTelemetry spans): Over-engineering for current scope; can be added later
