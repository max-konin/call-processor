import { Layer } from "effect"
import { AppConfigLive } from "../config/app-config"
import { ConversationManagerLive } from "../services/conversation-manager"
import { DeepgramLive } from "../services/deepgram"
import { ElevenLabsLive } from "../services/eleven-labs"
import { OpenAILive } from "../services/open-ai"
import { WebSocketLive } from "../services/web-socket"

export const LiveLayer = Layer.mergeAll(
  AppConfigLive,
  DeepgramLive,
  ElevenLabsLive,
  OpenAILive,
  WebSocketLive,
  ConversationManagerLive
)
