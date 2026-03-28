# Tasks: Agent Functional Tools

**Input**: Design documents from `/specs/005-agent-tools/`
**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Test tasks are REQUIRED by constitution. Write tests first and verify failures before implementation.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

- **Single project**: `src/` at repository root with co-located `*.test.ts`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Add shared error types and foundational types needed by both user stories

- [x] T001 [P] Add `WeatherApiError` tagged error class to `src/protocol/errors.ts` using `Data.TaggedError("WeatherApiError")` with fields `message: string` and `cause: unknown`
- [x] T002 [P] Add `LocationNotFoundError` tagged error class to `src/protocol/errors.ts` using `Data.TaggedError("LocationNotFoundError")` with field `location: string`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Create the agent tools module and modify the agent to accept tools — MUST be complete before either user story can be implemented

**CRITICAL**: No user story work can begin until this phase is complete

- [x] T003 Create `src/services/agent-tools.ts` with an empty `makeAgentTools` function that returns an empty `FunctionTool[]` array. This module will be the central place where tools are defined using `tool()` from `@openai/agents-realtime`. Import `tool` from `@openai/agents/realtime` and `z` from `zod`. Export the function so it can be consumed by `realtime-agent.ts`
- [x] T004 Modify `src/services/realtime-agent.ts` to accept tools in the agent constructor: import `makeAgentTools` from `agent-tools.ts` and pass the returned array as the `tools` property in `new OpenAIRealtimeAgent({ name, instructions, tools })`. The `makeAgentTools` function currently returns an empty array, so behavior is unchanged
- [x] T005 Extend the `subscribedEvents` array in `src/services/realtime-agent.ts` to include `"agent_tool_start"` and `"agent_tool_end"` event types. In the `eventStream` function, add handling for these events: log each `agent_tool_start` with `Effect.log` including annotations for tool name and call details, and log each `agent_tool_end` with annotations for tool name, result status (success/failure), and computed duration (FR-010 observability requirement)

**Checkpoint**: Agent now accepts tools (currently empty) and logs tool lifecycle events. Existing tests must still pass.

---

## Phase 3: User Story 1 - Caller Asks for Current Time (Priority: P1) MVP

**Goal**: Add a `get_current_time` tool that returns structured server-local date/time data so the assistant can answer time questions

**Independent Test**: Start a voice session, ask "What time is it?", verify the assistant responds with an accurate, naturally-phrased current date and time

### Tests for User Story 1 (REQUIRED)

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T006 [US1] Write unit tests for `get_current_time` tool in `src/services/agent-tools.test.ts`. Tests should: (1) verify the tool is named `"get_current_time"`, (2) verify it has a description suitable for the LLM, (3) verify calling the tool's execute function returns a JSON string containing `dateTime` (valid ISO 8601), `date`, `time`, `dayOfWeek`, and `timezone` fields, (4) verify all returned string fields are non-empty. Use `bun:test` with `describe`/`it` blocks. These tests should fail initially since the tool is not yet implemented

### Implementation for User Story 1

- [x] T007 [US1] Implement the `get_current_time` tool in `src/services/agent-tools.ts` using `tool()` from `@openai/agents/realtime`. The tool should: have `name: "get_current_time"`, have a `description` explaining it returns current server date and time, have no `parameters` (omit or use `undefined`), and an `execute` function that creates a `TimeData` object with `dateTime` (ISO string via `new Date().toISOString()`), `date` (human-readable via `toLocaleDateString`), `time` (human-readable via `toLocaleTimeString`), `dayOfWeek` (day name), and `timezone` (from `Intl.DateTimeFormat().resolvedOptions().timeZone`), then returns `JSON.stringify(timeData)`. Add this tool to the array returned by `makeAgentTools`
- [x] T008 [US1] Verify tests pass by running `bun test src/services/agent-tools.test.ts`. All T006 tests should now pass

**Checkpoint**: At this point, User Story 1 should be fully functional — the agent has a working time tool that the SDK will invoke automatically when callers ask about time

---

## Phase 4: User Story 2 - Caller Asks for Weather at a Location (Priority: P2)

**Goal**: Add a `WeatherService` Effect service wrapping Open-Meteo API calls, and a `get_weather` tool that accepts a location string and returns current weather conditions

**Independent Test**: Start a voice session, ask "What's the weather in New York?", verify the assistant responds with temperature in Celsius and weather conditions

### Tests for User Story 2 (REQUIRED)

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [x] T009 [P] [US2] Write unit tests for `WeatherService` in `src/services/weather-service.test.ts`. Tests should cover: (1) successful weather lookup — mock HTTP responses for both geocoding and forecast endpoints, verify returned `WeatherData` has correct `location`, `temperature`, `conditions`, `humidity`, `windSpeed`, `precipitation` fields; (2) location not found — mock geocoding response with empty `results` array, verify `LocationNotFoundError` is raised; (3) API error — mock HTTP failure, verify `WeatherApiError` is raised; (4) WMO weather code mapping — verify known codes (e.g., 0 → "Clear sky", 3 → "Overcast", 61 → "Rain: Slight") map correctly. Use `Effect.runPromise` in tests with a test layer providing mocked HTTP client. Tests should fail initially
- [x] T010 [P] [US2] Write unit tests for `get_weather` tool in `src/services/agent-tools.test.ts`. Tests should: (1) verify the tool is named `"get_weather"`, (2) verify it has a Zod schema parameter with `location: z.string()`, (3) verify it has a description suitable for the LLM. Note: the execute function integration test is covered by the WeatherService tests since the tool delegates to the service. Tests should fail initially

### Implementation for User Story 2

- [x] T011 [US2] Create `src/services/weather-service.ts` with: (1) a WMO weather code lookup table mapping integer codes to human-readable condition strings (all codes from data-model.md: 0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99), (2) Effect Schema definitions for `GeocodingResponse` (with `results` array containing `name`, `latitude`, `longitude`, `country`) and `ForecastResponse` (with `current` object containing `temperature_2m`, `apparent_temperature`, `relative_humidity_2m`, `weather_code`, `wind_speed_10m`, `precipitation`), (3) a `WeatherData` interface matching data-model.md, (4) the `WeatherService` Context Tag and interface with a `getWeather(location: string)` method returning `Effect.Effect<WeatherData, LocationNotFoundError | WeatherApiError>`, (5) `WeatherServiceLive` layer implementation that uses `@effect/platform` `HttpClient` to call Open-Meteo Geocoding API (`GET https://geocoding-api.open-meteo.com/v1/search?name={location}&count=1&language=en`) then Forecast API (`GET https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation&temperature_unit=celsius&timezone=auto`), mapping empty geocoding results to `LocationNotFoundError` and HTTP/parse failures to `WeatherApiError`
- [x] T012 [US2] Add `WeatherServiceLive` layer to `src/layers/live.ts`: import `WeatherServiceLive` from `weather-service.ts`, create `WeatherLayer` providing it with `HttpClient.layer` from `@effect/platform-bun`, and add it to the `LiveLayer` merge
- [x] T013 [US2] Implement the `get_weather` tool in `src/services/agent-tools.ts`: use `tool()` with `name: "get_weather"`, `description` explaining it gets current weather for a location, `parameters: z.object({ location: z.string().describe("City name or location") })`, and an `execute` function that calls `WeatherService.getWeather(input.location)` via `Effect.runPromise` (providing the `WeatherServiceLive` layer), catching `LocationNotFoundError` to return a string like `"Location not found: {location}. Please ask the caller to clarify."` and catching `WeatherApiError` to return `"Weather service is currently unavailable. Please try again shortly."`, and on success returning `JSON.stringify(weatherData)`. The `makeAgentTools` function needs access to the Effect runtime/layer for the weather service — accept it as a parameter or construct it internally
- [x] T014 [US2] Verify all tests pass by running `bun test src/services/weather-service.test.ts` and `bun test src/services/agent-tools.test.ts`

**Checkpoint**: At this point, User Stories 1 AND 2 should both work — the agent has time and weather tools, both invoked automatically by the SDK

---

## Phase 5: Polish & Cross-Cutting Concerns

**Purpose**: Quality gates, verification, and cleanup

- [x] T015 Run full test suite with `bun test` and verify all existing tests still pass (no regressions from agent constructor changes in T004)
- [x] T016 Run `bun run typecheck` and fix any type errors
- [x] T017 Run `bun run lint` and fix any lint issues
- [x] T018 Run `bun run format:check` and fix any formatting issues
- [ ] T019 Validate quickstart.md scenarios manually or via smoke test: start the server, verify time tool responds to "What time is it?", verify weather tool responds to "What's the weather in Tokyo?", verify unrecognized location returns graceful message

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies — can start immediately
- **Foundational (Phase 2)**: Depends on Setup (T001, T002) for error types
- **User Story 1 (Phase 3)**: Depends on Foundational (T003, T004, T005) — the agent must accept tools
- **User Story 2 (Phase 4)**: Depends on Foundational (T003, T004, T005) — can run in parallel with US1 if staffed, but sequential execution is recommended (US1 validates the tool pipeline first)
- **Polish (Phase 5)**: Depends on all user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: Can start after Foundational (Phase 2) — No dependencies on other stories
- **User Story 2 (P2)**: Can start after Foundational (Phase 2) — Shares `agent-tools.ts` with US1 but works on different tool definition; independent if US1 is complete first

### Within Each User Story

- Tests MUST be written and FAIL before implementation
- Service layer before tool definition (US2: WeatherService before get_weather tool)
- Layer composition after service implementation
- Verify tests pass after implementation

### Parallel Opportunities

- T001 and T002 can run in parallel (different error classes, same file but independent additions)
- T009 and T010 can run in parallel (different test files)
- Once Foundational is complete, US1 and US2 can theoretically run in parallel (different tool definitions, different services)

---

## Parallel Example: User Story 2

```bash
# Launch test writing tasks in parallel:
Task: "Write WeatherService tests in src/services/weather-service.test.ts"
Task: "Write get_weather tool tests in src/services/agent-tools.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (error types)
2. Complete Phase 2: Foundational (agent tools module, agent constructor, observability)
3. Complete Phase 3: User Story 1 (time tool)
4. **STOP and VALIDATE**: Test time tool independently — ask "What time is it?" in a voice session
5. Deploy/demo if ready — proves the tool-calling pipeline works end-to-end

### Incremental Delivery

1. Complete Setup + Foundational → Agent accepts tools, logs tool events
2. Add User Story 1 (time tool) → Test independently → Deploy/Demo (MVP!)
3. Add User Story 2 (weather tool) → Test independently → Deploy/Demo
4. Each story adds value without breaking previous stories

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Each user story should be independently completable and testable
- Verify tests fail before implementing
- Do not use manual `left._tag` / `right._tag` branching in implementation tasks
- Commit after each task or logical group
- Stop at any checkpoint to validate story independently
- The `makeAgentTools` function in `agent-tools.ts` is the central registry — US1 adds `get_current_time`, US2 adds `get_weather`
- Tool execute functions are runtime boundaries — `Effect.runPromise` is appropriate there per constitution
