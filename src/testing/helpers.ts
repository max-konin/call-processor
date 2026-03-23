import { EventEmitter } from "node:events"
import type { ServerMessage } from "../protocol/messages"

export class FakePeer {
  readonly messages: Array<ServerMessage> = []

  readonly send = (message: ServerMessage): void => {
    this.messages.push(message)
  }
}

export type FakeRealtimeEventName =
  | "assistant_audio"
  | "assistant_audio_end"
  | "assistant_transcript_final"
  | "user_transcript_final"
  | "response_cancelled"
  | "provider_unrecoverable"

export class FakeRealtimeSession extends EventEmitter {
  readonly sentAudio: Array<string> = []
  interruptCalls = 0
  closeCalls = 0

  async connect(): Promise<void> {
    return Promise.resolve()
  }

  close(): void {
    this.closeCalls += 1
  }

  sendAudioChunk(data: string): void {
    this.sentAudio.push(data)
  }

  interrupt(): void {
    this.interruptCalls += 1
  }
}

export const emitFakeRealtimeEvent = (
  session: FakeRealtimeSession,
  eventName: FakeRealtimeEventName,
  payload: unknown
): void => {
  session.emit(eventName, payload)
}
