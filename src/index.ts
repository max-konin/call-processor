import { Effect } from "effect"
import { withRuntimeLogging } from "./observability/logging"
import { startHttpServer } from "./server/start-http-server"

if (import.meta.main) {
  void Effect.runPromise(withRuntimeLogging(startHttpServer))
}
