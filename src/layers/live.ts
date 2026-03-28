import * as BunFileSystem from "@effect/platform-bun/BunFileSystem"
import { FetchHttpClient } from "@effect/platform"
import { Layer } from "effect"
import { AppConfigLive } from "../config/app-config"
import { InterruptCoordinatorLive } from "../services/interrupt-coordinator"
import { RealtimeAgentLive } from "../services/realtime-agent"
import { SessionAudioStoreLive } from "../services/session-audio-store"
import { SessionEventBusLive } from "../services/session-event-bus"
import { SessionManagerLive } from "../services/session-manager"
import { TranscriptStoreLive } from "../services/transcript-store"
import { TtsProviderLive } from "../services/tts-provider"
import { WebSocketLive } from "../services/web-socket"
import { WeatherServiceLive } from "../services/weather-service"

const RealtimeLayer = RealtimeAgentLive.pipe(Layer.provide(AppConfigLive))
const SessionAudioLayer = SessionAudioStoreLive.pipe(
  Layer.provide(Layer.mergeAll(AppConfigLive, BunFileSystem.layer))
)
const SessionLayer = SessionManagerLive.pipe(
  Layer.provide(Layer.mergeAll(RealtimeLayer, SessionAudioLayer))
)
const TtsLayer = TtsProviderLive.pipe(Layer.provide(AppConfigLive))
const WeatherLayer = WeatherServiceLive.pipe(Layer.provide(FetchHttpClient.layer))
const InterruptLayer = InterruptCoordinatorLive.pipe(
  Layer.provide(Layer.mergeAll(SessionLayer, RealtimeLayer, TtsLayer, SessionEventBusLive))
)

export const LiveLayer = Layer.mergeAll(
  AppConfigLive,
  RealtimeLayer,
  SessionAudioLayer,
  SessionLayer,
  SessionEventBusLive,
  TtsLayer,
  InterruptLayer,
  TranscriptStoreLive,
  WebSocketLive,
  WeatherLayer
)
