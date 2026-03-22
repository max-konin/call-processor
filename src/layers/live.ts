import { Layer } from "effect"
import { AppConfigLive } from "../config/app-config"
import { RealtimeAgentLive } from "../services/realtime-agent"
import { SessionManagerLive } from "../services/session-manager"
import { WebSocketLive } from "../services/web-socket"

export const LiveLayer = Layer.mergeAll(
  AppConfigLive,
  RealtimeAgentLive,
  SessionManagerLive,
  WebSocketLive
)
