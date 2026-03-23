import { Layer } from "effect"
import { AppConfigLive } from "../config/app-config"
import { RealtimeAgentLive } from "../services/realtime-agent"
import { SessionManagerLive } from "../services/session-manager"
import { TranscriptStoreLive } from "../services/transcript-store"
import { WebSocketLive } from "../services/web-socket"

const RealtimeLayer = RealtimeAgentLive.pipe(Layer.provide(AppConfigLive))
const SessionLayer = SessionManagerLive.pipe(Layer.provide(RealtimeLayer))

export const LiveLayer = Layer.mergeAll(
  AppConfigLive,
  RealtimeLayer,
  SessionLayer,
  TranscriptStoreLive,
  WebSocketLive
)
