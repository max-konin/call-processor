# Feature Specification: Agent Functional Tools

**Feature Branch**: `005-agent-tools`  
**Created**: 2026-03-28  
**Status**: Draft  
**Input**: User description: "Implement 2 functional tools for the Agent: current time and weather in a location provided by caller"

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Caller Asks for Current Time (Priority: P1)

A caller in a voice conversation asks the assistant "What time is it?" or a similar question about the current time. The assistant invokes its time tool, retrieves the current date and time, and speaks the answer back to the caller naturally.

**Why this priority**: Current time is a self-contained tool with no external dependencies (no API keys, no network calls to third parties). It validates the entire tool-calling pipeline end-to-end with minimal risk, making it the ideal first tool to deliver.

**Independent Test**: Can be fully tested by starting a voice session, asking "What time is it?", and verifying the assistant responds with an accurate, naturally-phrased time. Delivers immediate value as a functional proof that agent tools work.

**Acceptance Scenarios**:

1. **Given** a caller is in an active voice session, **When** the caller asks "What time is it?", **Then** the assistant responds with the current date and time in a human-friendly format (e.g., "It's 3:45 PM on Saturday, March 28th").
2. **Given** a caller is in an active voice session, **When** the caller asks "What day is it today?", **Then** the assistant responds with the current date.
3. **Given** a caller is in an active voice session, **When** the caller asks a question unrelated to time, **Then** the time tool is not invoked and the assistant responds normally.

---

### User Story 2 - Caller Asks for Weather at a Location (Priority: P2)

A caller in a voice conversation asks about the weather at a specific location (e.g., "What's the weather in Paris?"). The assistant invokes its weather tool with the location extracted from the caller's speech, retrieves current weather conditions, and speaks the answer back naturally.

**Why this priority**: Weather requires an external data source, which adds integration complexity beyond the time tool. It validates location-parameter extraction from natural speech and external data retrieval, but depends on the tool-calling pipeline proven by P1.

**Independent Test**: Can be fully tested by starting a voice session, asking "What's the weather in New York?", and verifying the assistant responds with current weather conditions for that location. Delivers real-world utility to callers.

**Acceptance Scenarios**:

1. **Given** a caller is in an active voice session, **When** the caller asks "What's the weather in London?", **Then** the assistant responds with current weather conditions for London including temperature and general conditions (e.g., "It's currently 12 degrees Celsius and cloudy in London").
2. **Given** a caller is in an active voice session, **When** the caller asks "Is it raining in Tokyo?", **Then** the assistant responds with precipitation-relevant weather information for Tokyo.
3. **Given** a caller is in an active voice session, **When** the caller asks about weather but provides an ambiguous or unrecognizable location (e.g., "What's the weather in Zxyqville?"), **Then** the assistant informs the caller that it could not find weather information for that location and asks them to clarify.
4. **Given** a caller is in an active voice session, **When** the caller asks about weather without specifying a location (e.g., "What's the weather like?"), **Then** the assistant asks the caller which location they would like weather information for.

---

### Edge Cases

- What happens when the weather data source is temporarily unavailable? The assistant should inform the caller that weather information is currently unavailable and suggest trying again shortly.
- What happens when the caller asks for weather in a location with multiple matches (e.g., "Portland")? The assistant should use reasonable defaults (e.g., most populous match) or ask for clarification (e.g., "Did you mean Portland, Oregon or Portland, Maine?").
- What happens when a tool call takes longer than expected to return? The assistant should respond within a reasonable timeframe; if the tool call is delayed, the assistant should not leave the caller in silence indefinitely.
- What happens when the caller asks about time and weather in the same utterance (e.g., "What time is it and what's the weather in Berlin?")? The assistant should invoke both tools and respond with both pieces of information.
- What happens when the caller interrupts (barge-in) while the assistant is speaking a tool result? The existing barge-in behavior should apply — the assistant stops speaking and listens to the caller.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The agent MUST expose a "current time" tool that returns the current date and time when invoked.
- **FR-002**: The agent MUST expose a "weather" tool that accepts a location parameter and returns current weather conditions for that location.
- **FR-003**: The agent MUST automatically invoke the appropriate tool when the caller's speech implies a request for time or weather information.
- **FR-004**: The weather tool MUST accept a location as a text string (city name, region, or similar natural-language location description).
- **FR-005**: The weather tool MUST return at minimum: temperature in Celsius, general weather conditions (e.g., sunny, cloudy, rainy), and the resolved location name.
- **FR-006**: When the weather data source is unavailable or returns an error, the system MUST return a graceful error message rather than failing silently or crashing the session.
- **FR-007**: When the weather tool receives an unrecognizable location, the system MUST return an indication that the location was not found so the agent can ask for clarification.
- **FR-008**: Tool invocations MUST NOT block or disrupt the voice session's audio pipeline (barge-in, VAD, and audio streaming must continue to function normally during tool execution).
- **FR-009**: Tool results MUST be returned to the agent so it can formulate a natural-language spoken response (tools return structured data, not pre-formatted speech).
- **FR-010**: Each tool invocation MUST be logged with the tool name, input parameters, result status (success/failure), and execution duration for operational observability.

### Constitution Alignment Constraints _(mandatory)_

- **CA-001**: Tool definitions MUST be registered through the Effect service layer (Context Tags + Layers), not as direct SDK calls embedded in handlers. The agent configuration with tools must be composable via Effect Layers.
- **CA-002**: Tool execution errors MUST be handled using typed Effect error channels (`Effect.catchTag` / `Effect.catchTags`), not manual `_tag` branching.
- **CA-003**: Tool execution is synchronous request-response (no streaming/eventing within a single tool call), so Stream/event primitives are N/A for individual tool invocations. The existing session event stream architecture remains unchanged.
- **CA-004**: Tool definitions are server-side only; no API keys or external service credentials are exposed to the client. Barge-in behavior is preserved — tool execution does not interfere with the interrupt coordinator. Protocol validation of tool call/result messages follows the existing Schema-based approach.

### Key Entities

- **ToolDefinition**: A named capability registered with the agent, including its parameter schema and execution logic. Each tool has a unique name, a description for the LLM, input parameters, and an execution function.
- **ToolResult**: The structured data returned by a tool execution, containing either a successful result payload or an error indication. Consumed by the agent to formulate a spoken response.
- **WeatherData**: Current weather information for a location, including temperature in Celsius, conditions description, and resolved location name.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: When a caller asks for the current time, the assistant responds with an accurate time (within 1 minute of actual time) in 100% of attempts during normal operation.
- **SC-002**: When a caller asks for weather at a recognized location, the assistant responds with current weather conditions in at least 95% of attempts (accounting for occasional external data source failures).
- **SC-003**: Tool invocations complete and the assistant begins its spoken response within 3 seconds of the caller finishing their request.
- **SC-004**: Barge-in continues to function normally during and after tool invocations — the caller can interrupt the assistant's tool-result response at any point.
- **SC-005**: When the weather data source is unavailable, the assistant provides a clear, caller-friendly explanation rather than silence or a generic error, in 100% of failure cases.

## Assumptions

- The weather tool will use Open-Meteo as its data source. Open-Meteo is free, requires no API key, provides global coverage via geocoding, and returns structured JSON over REST.
- The time tool returns server-local time. If timezone-aware responses are needed in the future, that would be a separate enhancement.
- The OpenAI Realtime API / `@openai/agents-realtime` SDK supports tool definitions and will automatically handle tool-call detection from the caller's speech and routing of tool results back into the conversation. The system registers tools; the LLM decides when to invoke them.
- Tool execution happens server-side. The caller never directly interacts with tools — the agent mediates all tool usage through natural conversation.

## Clarifications

### Session 2026-03-28

- Q: What temperature unit should the weather tool use? → A: Celsius only
- Q: Which weather data source should the weather tool use? → A: Open-Meteo (free, no API key, global coverage, REST/JSON)
- Q: What level of observability should tool invocations have? → A: Log each tool call (tool name, parameters, success/failure, duration)
