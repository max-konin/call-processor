import { EventEmitter } from "node:events"
import { mkdtempSync, rmSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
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

export function createTempDirectory(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

export function removeDirectory(directoryPath: string): void {
  rmSync(directoryPath, { recursive: true, force: true })
}

export function encodePcm16Samples(samples: ReadonlyArray<number>): string {
  const buffer = Buffer.alloc(samples.length * 2)
  samples.forEach((sample, index) => {
    buffer.writeInt16LE(sample, index * 2)
  })
  return buffer.toString("base64")
}
