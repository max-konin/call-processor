# Data Model: Agent Functional Tools

**Branch**: `005-agent-tools` | **Date**: 2026-03-28

## Entities

### WeatherData

Structured weather information returned by the weather tool to the agent.

| Field                 | Type     | Description                                                |
| --------------------- | -------- | ---------------------------------------------------------- |
| `location`            | `string` | Resolved location name (e.g., "Berlin, Germany")           |
| `temperature`         | `number` | Current temperature in Celsius                             |
| `apparentTemperature` | `number` | Feels-like temperature in Celsius                          |
| `conditions`          | `string` | Human-readable weather description (e.g., "Partly cloudy") |
| `humidity`            | `number` | Relative humidity percentage                               |
| `windSpeed`           | `number` | Wind speed in km/h                                         |
| `precipitation`       | `number` | Current precipitation in mm                                |

**Validation rules**:

- `location` must be non-empty
- `temperature` and `apparentTemperature` are numeric (can be negative)
- `conditions` is derived from WMO weather code mapping (known finite set)
- `humidity` is 0–100
- `windSpeed` is >= 0
- `precipitation` is >= 0

### TimeData

Structured time information returned by the current time tool to the agent.

| Field       | Type     | Description                                            |
| ----------- | -------- | ------------------------------------------------------ |
| `dateTime`  | `string` | ISO 8601 formatted date-time string                    |
| `date`      | `string` | Human-readable date (e.g., "Saturday, March 28, 2026") |
| `time`      | `string` | Human-readable time (e.g., "3:45 PM")                  |
| `dayOfWeek` | `string` | Day name (e.g., "Saturday")                            |
| `timezone`  | `string` | Server timezone identifier                             |

**Validation rules**:

- `dateTime` must be valid ISO 8601
- All string fields must be non-empty

### GeocodingResult (internal, not exposed to agent)

Intermediate data from Open-Meteo Geocoding API.

| Field       | Type     | Description     |
| ----------- | -------- | --------------- |
| `name`      | `string` | Location name   |
| `latitude`  | `number` | WGS84 latitude  |
| `longitude` | `number` | WGS84 longitude |
| `country`   | `string` | Country name    |

**Lifecycle**: Created during weather tool execution, consumed immediately for forecast lookup, not persisted.

## Relationships

```
Caller utterance
  │
  ├─ "What time is it?" ──► time tool ──► TimeData ──► agent formulates response
  │
  └─ "Weather in {location}" ──► weather tool
                                    │
                                    ├─ Geocoding: location string → GeocodingResult
                                    │
                                    └─ Forecast: GeocodingResult → WeatherData ──► agent formulates response
```

## State Transitions

Tools are stateless request-response. No state transitions or lifecycle management beyond:

- Tool registered at agent construction time (immutable after creation)
- Tool invoked per request, returns result, no state carried between invocations

## Error Types

### WeatherApiError

Represents a failure when calling the Open-Meteo API (network error, timeout, unexpected response format).

| Field     | Type                | Description                           |
| --------- | ------------------- | ------------------------------------- |
| `_tag`    | `"WeatherApiError"` | Discriminant for Effect error channel |
| `message` | `string`            | Human-readable error description      |
| `cause`   | `unknown`           | Original error (optional)             |

### LocationNotFoundError

Represents a geocoding lookup that returned no results.

| Field      | Type                      | Description                            |
| ---------- | ------------------------- | -------------------------------------- |
| `_tag`     | `"LocationNotFoundError"` | Discriminant for Effect error channel  |
| `location` | `string`                  | The location string that was not found |

## WMO Weather Code Mapping

Static lookup table, no persistence. Maps integer codes to human-readable condition strings.

| Code Range | Category                                     |
| ---------- | -------------------------------------------- |
| 0          | Clear sky                                    |
| 1–3        | Mainly clear / Partly cloudy / Overcast      |
| 45, 48     | Fog                                          |
| 51–57      | Drizzle (light to dense, including freezing) |
| 61–67      | Rain (slight to heavy, including freezing)   |
| 71–77      | Snow (slight to heavy, including grains)     |
| 80–82      | Rain showers                                 |
| 85–86      | Snow showers                                 |
| 95–99      | Thunderstorms (with/without hail)            |
