<!--
Sync Impact Report
- Version change: 2.0.0 -> 2.1.0
- Modified principles:
  - I. Effect-First Architecture -> I. Effect-First Architecture (expanded operational rules)
- Added sections:
  - Effect Operational Rules
- Removed sections: None
- Templates requiring updates:
  - ✅ updated: .specify/templates/plan-template.md
  - ✅ updated: .specify/templates/spec-template.md
  - ✅ updated: .specify/templates/tasks-template.md
  - ✅ verified aligned (no command files present): .specify/templates/commands/*.md
- Runtime guidance docs reviewed:
  - ✅ verified aligned: AGENTS.md
  - ✅ verified aligned: README.md
  - ✅ verified aligned: PDR.md
- Follow-up TODOs: None

Amendment: 2.0.0 -> 2.1.0 (2026-03-27)
- Rationale: governance now formalizes Effect TS operational constraints that were
  previously implied or documented only in runtime guidance. This materially expands
  implementation rules without changing provider architecture -> MINOR bump.
- Impacted sections:
  - I. Effect-First Architecture: added explicit non-negotiable operational constraints
  - Added section: Effect Operational Rules
  - Governance: compliance review now explicitly verifies operational Effect rules
- Migration actions:
  - Update planning and task templates to enforce Effect branching/recovery/lifecycle
    checks during design and implementation.
-->

# call-processor-effects Constitution

## Core Principles

### I. Effect-First Architecture
All production features MUST be implemented through Effect services using Context Tags
and Layers. Direct provider SDK calls inside route handlers or orchestration handlers
are prohibited. Every external provider integration (OpenAI Realtime) MUST have a
layered service boundary that can be substituted in tests.

In addition, Effect operational rules are non-negotiable:
- Success/failure branching MUST use `Effect.match` or `Effect.matchEffect`.
- If an `Either` value is explicitly required, branching MUST use `Either.match` or
  `Either.isLeft`/`Either.isRight`; manual branching on `left._tag` / `right._tag`
  is prohibited.
- Runtime runners (`Effect.runPromise`, `Runtime.runFork`) MUST exist only at runtime
  edges (HTTP/WS handlers, process entrypoints, tests), never inside domain services.

Rationale: this guarantees composability, type-safe control flow, and predictable
lifecycle boundaries in real-time flows.

### II. Test-First (NON-NEGOTIABLE)
Development MUST follow Red-Green-Refactor: write tests first, confirm they fail,
then implement the minimum code to pass, then refactor safely. Tests MUST be
co-located with source modules as `*.test.ts` files. `bun test` passing is a
required quality gate before work is considered complete.

Rationale: TDD is the primary mechanism for correctness in interruption-heavy,
concurrent voice pipelines.

### III. Schema-Validated Protocol
All client-server protocol messages MUST be defined and validated with Effect Schema
at runtime. Untyped parsing of incoming payloads is prohibited. Protocol changes MUST
update schema definitions and their tests in `src/protocol/`.

Rationale: explicit schemas prevent drift, protect boundaries, and keep WebSocket
interactions safe under evolving message contracts.

### IV. Server-Side Security
Provider API keys MUST remain server-side and MUST NOT be exposed to browser clients.
Session state and conversation context MUST be isolated per connection. All external
input MUST be validated before use.

Rationale: strict secret handling and boundary validation reduce leakage and
cross-session risk in real-time communication systems.

### V. Barge-In as First-Class
Barge-in behavior (user interrupts while assistant is speaking) MUST be implemented
as a first-class state transition. On barge-in, the active response pipeline MUST be
interrupted and the session MUST return to listening state deterministically.

Rationale: conversational quality depends on low-latency interruption semantics and
predictable cleanup of concurrent fibers.

## Technology Stack Constraints

- Runtime MUST be Bun.
- Core orchestration MUST use `effect`, `@effect/platform`, and
  `@effect/platform-bun`.
- Voice provider MUST be OpenAI Realtime API via `@openai/agents` +
  `@openai/agents/realtime`, serving as the single provider for STT, LLM, and TTS
  unless a constitution amendment authorizes a provider change.
- New files and directories MUST use `kebab-case`.
- Tests MUST be co-located with implementation modules and MUST NOT be placed in a
  top-level `test/` directory.

## Effect Operational Rules

- Error recovery MUST prefer typed recovery (`Effect.catchTag` /
  `Effect.catchTags`) and use `Effect.catchAll` only for explicit broad fallback
  paths.
- Resource lifecycle MUST use `Effect.acquireRelease` and/or `Effect.scoped` for
  sockets, subscriptions, and long-lived handles.
- Event sources MUST be represented with `Stream.async` and coordinated fan-out MUST
  prefer `PubSub` + `Stream.fromPubSub`; ordered single-consumer flows MUST prefer
  `Queue`.
- Retries and time-based behavior MUST use `Effect.retry(Schedule...)`; manual retry
  loops and ad-hoc timers are prohibited in service logic.
- Structured concurrency MUST prefer `Effect.all(..., { concurrency })` over
  ad-hoc `Promise.all` in service-layer code.

Rationale: these rules maintain deterministic teardown, typed failures, and observable
concurrency behavior under real-time load.

## Development Workflow

- Work MUST follow the sequence: `/speckit.constitution`, `/speckit.specify`,
  `/speckit.plan`, `/speckit.tasks`, `/speckit.implement`.
- Each plan MUST include a Constitution Check gate before research and again after
  design.
- Each implementation task list MUST include test tasks per story and enforce
  failing tests before implementation.
- Completion quality gates are mandatory: `bun test`, `bun run typecheck`,
  `bun run lint`, and `bun run format:check`.
- Changes that impact retry behavior or interruption semantics MUST include explicit
  test coverage for resilience and barge-in transitions.

## Governance

This constitution overrides conflicting local process notes for this repository.

Amendment process:
- Proposed amendments MUST include rationale, impacted principles or sections, and
  migration actions for active templates and guidance files.
- Versioning policy MUST follow semantic versioning:
  - MAJOR: incompatible governance changes or principle removals/redefinitions.
  - MINOR: new principle/section or materially expanded guidance.
  - PATCH: clarifications, wording improvements, typo fixes, non-semantic
    refinements.
- Compliance review MUST occur in every plan and pull request review, verifying
  explicit alignment with the five core principles and the Effect operational rules.

**Version**: 2.1.0 | **Ratified**: 2026-03-21 | **Last Amended**: 2026-03-27
