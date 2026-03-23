# Research: Phase 3 - Client

**Feature**: 003-phase-3-client  
**Date**: 2026-03-23

## 1. Microphone Capture as PCM16 24kHz Mono

**Decision**: Use `getUserMedia` → `AudioWorkletNode` pipeline with manual downsampling in the worklet processor.

**Rationale**: AudioWorklet runs on the audio thread with sample-accurate timing and low latency. Manual downsampling in the worklet is required because Safari ignores the `sampleRate` option on `AudioContext` constructor, always using the hardware rate (typically 48kHz). Linear interpolation handles both 48kHz→24kHz (2:1) and 44.1kHz→24kHz (1.8375:1) ratios correctly.

**Alternatives considered**:

- `ScriptProcessorNode` — Deprecated, runs on main thread, causes glitches under load. Rejected.
- `AudioContext({ sampleRate: 24000 })` — Not supported in Safari; cannot rely on it cross-browser. Rejected.
- `MediaRecorder` API — Outputs compressed formats (Opus/WebM), not raw PCM16. Would require server-side transcoding. Rejected.

**Implementation pattern**:

- AudioWorklet processor receives 128-frame blocks at the hardware sample rate.
- Downsample via linear interpolation: `ratio = sampleRate / 24000`.
- Convert Float32 [-1,1] → Int16: `s < 0 ? s * 0x8000 : s * 0x7FFF`.
- Base64-encode the PCM16 bytes and post to main thread via `port.postMessage`.
- Main thread sends as `{ type: "audio-chunk", data: base64 }` over WebSocket.
- The AudioWorklet processor JS file must be served as a separate static file (it is loaded via `audioWorklet.addModule(url)`).

**Chunk sizing**: At 24kHz mono PCM16, each worklet block produces ~64 samples (128 bytes). Accumulating ~2048–4096 bytes (~42–85ms of audio) per WebSocket message balances latency vs message overhead. The OpenAI Realtime API accepts any chunk size.

## 2. Audio Playback of PCM16 24kHz Chunks

**Decision**: Use `AudioBufferSourceNode` with buffers created at 24000Hz sample rate. Browser automatically resamples to hardware rate on playback.

**Rationale**: Creating `AudioBuffer` at the source sample rate (24000) and letting the browser resample is the simplest cross-browser approach. Safari handles this correctly despite ignoring `sampleRate` on the AudioContext constructor. Scheduled playback via `source.start(when)` provides sample-accurate gapless sequencing.

**Alternatives considered**:

- `OfflineAudioContext` for manual resampling — Adds latency and complexity. Only needed if you require the resampled waveform for visualization. Rejected.
- `<audio>` element with MediaSource — Requires container format (WebM/MP4), not raw PCM. Rejected.
- Decoding entire response before playback — Adds unacceptable latency for streaming. Rejected.

**Implementation pattern**:

- Decode base64 → `Uint8Array` → `Int16Array` → `Float32Array` (divide by 32768).
- Create `AudioBuffer(1, length, 24000)`, set channel data, create `AudioBufferSourceNode`.
- Schedule via `source.start(nextStartTime)` where `nextStartTime` tracks cumulative duration.
- Track active sources in an array for interrupt capability.
- On interrupt: call `source.stop()` on all active sources, clear the array, reset `nextStartTime`.
- Use a `GainNode` between sources and destination for click-free interrupt (ramp gain to 0 over 5ms).

**Safari requirement**: `AudioContext.resume()` must be called from a user gesture handler (click/tap). The "Start Session" button click should both create/resume the AudioContext and begin the session.

## 3. Bun Static File Serving

**Decision**: Extend the existing `fetch` handler in `start-http-server.ts` to serve files from `public/` directory using `Bun.file()`.

**Rationale**: `Bun.file()` is lazy (no disk I/O until response body is consumed) and efficient. Adding a fallback static file handler after the existing `/ws` and `/health` routes keeps the server minimal. No external middleware or framework needed.

**Alternatives considered**:

- Dedicated static file middleware package — Adds a dependency for a trivial feature. Rejected.
- Separate dev server (e.g., Vite) — Adds complexity and a second process. The PDR specifies a single server. Rejected.
- Embedding HTML as a string in server code — Fragile, hard to maintain, prevents serving additional assets like the AudioWorklet JS file. Rejected.

**Implementation pattern**:

- Map `/` → `/index.html`.
- Resolve against `public/` directory with path traversal prevention (`safePath.startsWith(PUBLIC_DIR)`).
- Use `Bun.file(safePath)` with async `file.exists()` check for graceful 404.
- Explicit MIME type mapping for `.html`, `.js`, `.css`, `.json` to ensure correct `Content-Type` headers (Bun auto-detection may use generic types).

## 4. Session ID Persistence for Reconnect

**Decision**: Use `sessionStorage` to persist `sessionId` across page refresh.

**Rationale**: `sessionStorage` is per-tab and survives refresh but not tab close. This exactly matches the voice session lifecycle: refresh should reconnect (within 30s window), but opening a new tab should start a fresh session. `localStorage` would cause bugs where multiple tabs try to rejoin the same session.

**Alternatives considered**:

- `localStorage` — Shared across tabs, would cause duplicate reconnect attempts from multiple tabs. Rejected.
- URL hash/query parameter — Visible to user, survives bookmarking (undesirable), clutters URL. Rejected.
- In-memory only (no persistence) — Refresh would always start new session, losing the reconnect opportunity. Rejected.

**Implementation pattern**:

- On `session-ack` or `session-resumed`: `sessionStorage.setItem('sessionId', id)`.
- On page load: check `sessionStorage.getItem('sessionId')` and send `session-start` with that ID.
- On `session-expired` or explicit session end: `sessionStorage.removeItem('sessionId')`.

## 5. Client Architecture (Single-File vs Multi-File)

**Decision**: Use `public/index.html` as the main file with a separate `public/audio-processor.js` for the AudioWorklet processor.

**Rationale**: The AudioWorklet spec requires the processor to be loaded via `audioWorklet.addModule(url)`, which fetches a separate JS file. This is a browser platform constraint, not a design choice. All other client logic (WebSocket, UI, state management, playback) stays inline in `index.html` via `<script>` tags, keeping the implementation as close to the PDR's single-file intent as possible.

**Alternatives considered**:

- Embedding AudioWorklet code as a Blob URL — Works in Chrome/Firefox but Safari has restrictions on Blob URLs for worklets. Rejected for cross-browser compatibility.
- Bundling everything into one file — Not possible due to `audioWorklet.addModule()` platform requirement. Rejected.

## Cross-Browser Compatibility Matrix

| API                          | Chrome | Firefox | Safari | Edge | Required By        |
| ---------------------------- | ------ | ------- | ------ | ---- | ------------------ |
| `AudioWorkletNode`           | 66+    | 76+     | 14.1+  | 79+  | Mic capture        |
| `getUserMedia`               | 53+    | 36+     | 11+    | 12+  | Mic capture        |
| `AudioBuffer(ch, len, rate)` | All    | All     | All    | All  | Playback           |
| `AudioContext.resume()`      | All    | All     | All    | All  | Safari gesture req |
| `sessionStorage`             | All    | All     | All    | All  | Reconnect          |
| `WebSocket`                  | All    | All     | All    | All  | Transport          |
| `btoa`/`atob`                | All    | All     | All    | All  | Base64 encoding    |

All required APIs are available in the latest 2 versions of all target browsers. No polyfills needed.
