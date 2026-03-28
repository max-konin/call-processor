# Contracts: Agent Functional Tools

**Branch**: `005-agent-tools` | **Date**: 2026-03-28

This feature does not expose new external-facing interfaces (no new client-server protocol messages, no new HTTP endpoints, no new WebSocket message types). Tools are internal to the agent — the caller interacts via natural speech, and the existing voice session protocol carries the responses.

## Internal Service Contracts

### WeatherService

Effect service providing weather data lookup.

```
Interface: WeatherService
Tag: "WeatherService"

Operations:
  getWeather(location: string)
    → Success: WeatherData
    → Errors: LocationNotFoundError | WeatherApiError

Dependencies: HttpClient (for Open-Meteo API calls)
```

### Tool Definitions (SDK integration)

Tools are registered with the `RealtimeAgent` at construction time. They are not Effect services themselves — they are SDK-level `FunctionTool` objects whose `execute` functions call into Effect services at the runtime boundary.

```
Tool: get_current_time
  Parameters: (none)
  Returns: TimeData (stringified JSON)
  SDK Type: FunctionTool<unknown>

Tool: get_weather
  Parameters: { location: string }
  Returns: WeatherData (stringified JSON) or error message string
  SDK Type: FunctionTool<unknown>
```

### Open-Meteo API (external, consumed)

```
Geocoding:
  GET https://geocoding-api.open-meteo.com/v1/search
  Query: name={location}&count=1&language=en
  Response: { results: [{ name, latitude, longitude, country, ... }] }
  Error: results array empty or missing → LocationNotFoundError

Forecast:
  GET https://api.open-meteo.com/v1/forecast
  Query: latitude={lat}&longitude={lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation&temperature_unit=celsius&timezone=auto
  Response: { current: { temperature_2m, apparent_temperature, weather_code, ... } }
  Error: HTTP error or unexpected response → WeatherApiError
```

## Protocol Impact

No changes to the existing client-server protocol (`ClientMessage` / `ServerMessage` schemas in `src/protocol/messages.ts`). Tool results flow through the existing assistant transcript pipeline:

1. Tool returns structured data to the SDK
2. SDK sends result to OpenAI Realtime API
3. Model generates text response incorporating tool data
4. Existing `text-delta` / `text-done` event flow delivers response to TTS and client

No new `SessionEvent` variants are needed for the tool results themselves. Tool observability logging (FR-010) uses the SDK's `agent_tool_start` / `agent_tool_end` events mapped to `Effect.log` calls within the existing event stream handler.
