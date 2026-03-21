import { Effect } from "effect"

const program = Effect.log("call-processor-effects bootstrap complete")

Effect.runFork(program)
