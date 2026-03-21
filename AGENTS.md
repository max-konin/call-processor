# call-processor-effects

This project builds a real-time AI voice assistant using Bun and Effect.

## Core stack

- Runtime: Bun
- Effect libraries: `effect`, `@effect/platform`, `@effect/platform-bun`
- STT: Deepgram
- TTS: ElevenLabs
- LLM: OpenAI (`@effect/ai-openai`)
- Transport: browser audio + WebSocket signaling protocol
- Testing: `bun:test` with TDD-first workflow

## Engineering rules

- Use `kebab-case` for all new file and folder names.
- Keep tests co-located with modules (`*.test.ts`), not in a top-level `test/` folder.
- Prefer Effect services (Context Tags + Layers) over direct SDK calls in handlers.
- Use Effect Schema for all wire protocol message validation.
- Keep provider API keys server-side only.
- Handle barge-in as a first-class scenario: interrupt current response and resume listening.

## Expected workflow

1. `/speckit.constitution`
2. `/speckit.specify`
3. `/speckit.plan`
4. `/speckit.tasks`
5. `/speckit.implement`
