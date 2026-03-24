/* global AudioWorkletProcessor, registerProcessor, sampleRate */

const TARGET_SAMPLE_RATE = 24000
const FLUSH_THRESHOLD_BYTES = 2048
const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

const encodeBase64 = (bytes) => {
  let output = ""

  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index]
    const second = bytes[index + 1]
    const third = bytes[index + 2]

    const chunk = ((first ?? 0) << 16) | (((second ?? 0) & 0xff) << 8) | ((third ?? 0) & 0xff)

    output += BASE64_ALPHABET[(chunk >>> 18) & 63]
    output += BASE64_ALPHABET[(chunk >>> 12) & 63]
    output += second === undefined ? "=" : BASE64_ALPHABET[(chunk >>> 6) & 63]
    output += third === undefined ? "=" : BASE64_ALPHABET[chunk & 63]
  }

  return output
}

class AudioCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.resampleRatio = sampleRate / TARGET_SAMPLE_RATE
    this.resamplePosition = 0
    this.pendingBytes = []
  }

  flushPending(force = false) {
    while (
      this.pendingBytes.length >= FLUSH_THRESHOLD_BYTES ||
      (force && this.pendingBytes.length > 0)
    ) {
      const chunkSize = force
        ? this.pendingBytes.length
        : Math.floor(this.pendingBytes.length / FLUSH_THRESHOLD_BYTES) * FLUSH_THRESHOLD_BYTES
      const chunk = this.pendingBytes.splice(0, Math.max(FLUSH_THRESHOLD_BYTES, chunkSize))
      const encoded = encodeBase64(chunk)
      this.port.postMessage({ type: "audio-chunk", data: encoded })

      if (!force) {
        break
      }
    }
  }

  process(inputs) {
    const inputChannel = inputs[0] && inputs[0][0]
    if (!inputChannel || inputChannel.length === 0) {
      return true
    }

    let position = this.resamplePosition
    while (position + 1 < inputChannel.length) {
      const index = Math.floor(position)
      const fraction = position - index
      const first = inputChannel[index] ?? 0
      const second = inputChannel[index + 1] ?? first
      const interpolated = first + (second - first) * fraction
      const clamped = Math.max(-1, Math.min(1, interpolated))
      const pcm16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff
      const value = Math.round(pcm16)

      this.pendingBytes.push(value & 0xff, (value >> 8) & 0xff)
      position += this.resampleRatio
    }

    this.resamplePosition = position - inputChannel.length
    this.flushPending(false)

    return true
  }
}

registerProcessor("audio-capture-processor", AudioCaptureProcessor)
