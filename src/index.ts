import { Effect } from "effect"
import { startHttpServer } from "./server/start-http-server"

if (import.meta.main) {
  void Effect.runPromise(startHttpServer)
}
