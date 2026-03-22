<!--
Sync Impact Report
- Version change: 0.0.0 -> 1.0.0
- Modified principles:
  - Template Principle 1 -> I. Effect-First Architecture
  - Template Principle 2 -> II. Test-First (NON-NEGOTIABLE)
  - Template Principle 3 -> III. Schema-Validated Protocol
  - Template Principle 4 -> IV. Server-Side Security
  - Template Principle 5 -> V. Barge-In as First-Class
- Added sections:
  - Technology Stack Constraints
  - Development Workflow
- Removed sections: None
- Templates requiring updates:
  - updated: .specify/templates/plan-template.md
  - updated: .specify/templates/tasks-template.md
  - verified aligned (no update needed): .specify/templates/spec-template.md
  - verified aligned (no command files present): .specify/templates/commands/*.md
- Runtime guidance docs reviewed:
  - verified aligned: AGENTS.md
  - verified aligned: README.md
  - verified aligned: PDR.md
- Follow-up TODOs: None

Amendment: 1.0.0 -> 2.0.0 (2026-03-22)
- Rationale: PDR adopts OpenAI Realtime API as single provider for STT, LLM, and TTS,
  replacing the previous multi-provider architecture (Deepgram STT + OpenAI LLM + ElevenLabs TTS).
  This is an incompatible governance change (provider constraint redefined) -> MAJOR bump.
- Impacted sections:
  - Technology Stack Constraints: replaced multi-provider mandate with single-provider mandate
  - I. Effect-First Architecture: updated provider list in example parenthetical
- Migration actions:
  - Existing Deepgram, ElevenLabs, and separate OpenAI services will be replaced by
    RealtimeAgent/RealtimeSession Effect service wrappers in 001-core-services.
  - AppConfig will be simplified to remove Deepgram/ElevenLabs keys.
  - LiveLayer will be recomposed with new service set.
-->

# call-processor-effects Constitution

## Core Principles

### I. Effect-First Architecture
All production features MUST be implemented through Effect services using Context Tags and
Layers. Direct provider SDK calls inside route handlers or orchestration handlers are
prohibited. Every external provider integration (OpenAI Realtime) MUST have a layered service
boundary that can be substituted in tests.

Rationale: this guarantees composability, test isolation, and structured lifecycle control in
real-time flows.

### II. Test-First (NON-NEGOTIABLE)
Development MUST follow Red-Green-Refactor: write tests first, confirm they fail, then
implement the minimum code to pass, then refactor safely. Tests MUST be co-located with source
modules as `*.test.ts` files. `bun test` passing is a required quality gate before work is
considered complete.

Rationale: TDD is the primary mechanism for correctness in interruption-heavy, concurrent voice
pipelines.

### III. Schema-Validated Protocol
All client-server protocol messages MUST be defined and validated with Effect Schema at runtime.
Untyped parsing of incoming payloads is prohibited. Protocol changes MUST update schema
definitions and their tests in `src/protocol/`.

Rationale: explicit schemas prevent drift, protect boundaries, and keep WebSocket interactions
safe under evolving message contracts.

### IV. Server-Side Security
Provider API keys MUST remain server-side and MUST NOT be exposed to browser clients. Session
state and conversation context MUST be isolated per connection. All external input MUST be
validated before use.

Rationale: strict secret handling and boundary validation reduce leakage and cross-session risk
in real-time communication systems.

### V. Barge-In as First-Class
Barge-in behavior (user interrupts while assistant is speaking) MUST be implemented as a
first-class state transition. On barge-in, the active response pipeline MUST be interrupted and
the session MUST return to listening state deterministically.

Rationale: conversational quality depends on low-latency interruption semantics and predictable
cleanup of concurrent fibers.

## Technology Stack Constraints

- Runtime MUST be Bun.
- Core orchestration MUST use `effect`, `@effect/platform`, and `@effect/platform-bun`.
- Voice provider MUST be OpenAI Realtime API via `@openai/agents` + `@openai/agents/realtime`,
  serving as the single provider for STT, LLM, and TTS unless a constitution amendment
  authorizes a provider change.
- New files and directories MUST use `kebab-case`.
- Tests MUST be co-located with implementation modules and MUST NOT be placed in a top-level
  `test/` directory.

## Development Workflow

- Work MUST follow the sequence: `/speckit.constitution`, `/speckit.specify`, `/speckit.plan`,
  `/speckit.tasks`, `/speckit.implement`.
- Each plan MUST include a Constitution Check gate before research and again after design.
- Each implementation task list MUST include test tasks per story and enforce failing tests
  before implementation.
- Completion quality gates are mandatory: `bun test`, `bun run typecheck`, `bun run lint`, and
  `bun run format:check`.
- Changes that impact retry behavior or interruption semantics MUST include explicit test
  coverage for resilience and barge-in transitions.

## Governance

This constitution overrides conflicting local process notes for this repository.

Amendment process:
- Proposed amendments MUST include rationale, impacted principles or sections, and migration
  actions for active templates and guidance files.
- Versioning policy MUST follow semantic versioning:
  - MAJOR: incompatible governance changes or principle removals/redefinitions.
  - MINOR: new principle/section or materially expanded guidance.
  - PATCH: clarifications, wording improvements, typo fixes, non-semantic refinements.
- Compliance review MUST occur in every plan and pull request review, verifying explicit
  alignment with the five core principles.

**Version**: 2.0.0 | **Ratified**: 2026-03-21 | **Last Amended**: 2026-03-22
