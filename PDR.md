# Project Design Review (PDR)

## Project Overview

`call-processor-effects` is a real-time browser voice assistant powered by Bun + Effect.
The user speaks in the browser, server transcribes with Deepgram, generates response with OpenAI,
and synthesizes speech with ElevenLabs.

## Architecture Summary

- Client transport: WebSocket (audio chunks, events, transcripts, control messages)
- Server runtime: Bun
- Core orchestration: Effect fibers + layers
- AI providers:
  - STT: Deepgram streaming
  - LLM: OpenAI via `@effect/ai-openai`
  - TTS: ElevenLabs streaming
- Validation: Effect Schema for all protocol messages

## State Machine

- `IDLE`: session created, waiting for user speech
- `LISTENING`: client sends audio chunks, STT in progress
- `PROCESSING`: transcript finalized, LLM generating response
- `SPEAKING`: TTS audio streaming to client
- Transition on barge-in: `SPEAKING -> LISTENING`

## Barge-in Handling

Barge-in is first-class behavior.

1. Client detects user speech while assistant is speaking (VAD event).
2. Client sends `barge-in` message immediately.
3. Server interrupts active fiber tree (`LLM + TTS pipeline`) via `Fiber.interrupt`.
4. Server emits `tts-stop` acknowledgement.
5. Session returns to `LISTENING` and accepts new audio.

Why this design:

- Effect interruption guarantees structured cleanup.
- Low latency due to client-side detection.
- Deterministic behavior in overlapping turn-taking.

## Conversation Context Policy

- Context is stored per session as rolling chat history.
- Full recent context is included in each LLM request.
- Context window trimming uses a sliding strategy (recent turns prioritized).

## Interim Transcript Policy

- Deepgram interim transcripts are forwarded to client in near real time.
- Final transcripts are explicitly marked (`isFinal: true`).
- UI can display "live typing" transcript updates.

## Reconnection Strategy

On provider disconnect or transient errors, retry with exponential backoff.

- Deepgram stream: reconnect and continue streaming
- OpenAI stream: retry request with preserved context
- ElevenLabs stream: re-open generation stream when safe

Effect implementation:

- `Effect.retry` + `Schedule.exponential`
- Bounded retries + observability logging
- Escalate to client-visible error after retry budget is exhausted

## WebSocket Protocol Highlights

Client -> Server:

- `session-start`
- `audio-chunk`
- `vad-start`
- `vad-end`
- `barge-in`

Server -> Client:

- `session-ack`
- `transcript`
- `assistant-thinking`
- `tts-start`
- `tts-chunk`
- `tts-stop`
- `error`

## Security and Privacy

- API keys only on server (`.env`)
- No provider secrets exposed to browser
- Input/output validation via schemas
- Session-scoped context isolation

## Testing Strategy (TDD)

- Start behavior with co-located tests (`*.test.ts` next to modules)
- Unit test each service with test layers/mocks
- Protocol schema tests for message decoding and encoding
- Barge-in tests for interruption semantics and state transitions
- Reconnection tests for retry schedules and failure handling

## Phase-1 Deliverables

- Bun + Effect project bootstrap
- Provider dependencies installed
- ESLint + Prettier configured
- Spec-kit initialized for OpenCode commands
- Initial architecture skeleton in `src/`
- Initial TDD skeleton in `src/**/**.test.ts`
