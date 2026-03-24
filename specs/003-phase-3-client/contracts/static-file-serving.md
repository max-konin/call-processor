# Static File Serving Contract: HTTP Server

**Feature**: 003-phase-3-client  
**Date**: 2026-03-23

## Overview

Phase 3 extends the existing HTTP server to serve static files from the `public/` directory. This is the only server-side code change in this phase.

## Endpoints

### Existing (no changes)

| Method | Path      | Response    | Description          |
| ------ | --------- | ----------- | -------------------- |
| GET    | `/ws`     | 101 Upgrade | WebSocket connection |
| GET    | `/health` | 200 `"ok"`  | Health check         |

### New

| Method | Path      | Response                         | Description                          |
| ------ | --------- | -------------------------------- | ------------------------------------ |
| GET    | `/`       | 200 (serves `public/index.html`) | Root redirects to index              |
| GET    | `/{path}` | 200 / 404                        | Serves file from `public/` if exists |

## Routing Priority

1. `/ws` — WebSocket upgrade (existing)
2. `/health` — Health check (existing)
3. Static file lookup in `public/` directory
4. 404 fallback

## Static File Serving Rules

- **Root mapping**: `GET /` → `public/index.html`
- **Direct mapping**: `GET /foo.js` → `public/foo.js`
- **Path traversal prevention**: Resolved path must start with the `public/` directory absolute path. Requests containing `..` that escape the directory return 403.
- **Missing files**: Return `404 Not Found`
- **MIME types**: Explicit mapping for known extensions:

| Extension | Content-Type                      |
| --------- | --------------------------------- |
| `.html`   | `text/html; charset=utf-8`        |
| `.js`     | `text/javascript; charset=utf-8`  |
| `.css`    | `text/css; charset=utf-8`         |
| `.json`   | `application/json; charset=utf-8` |
| `.png`    | `image/png`                       |
| `.svg`    | `image/svg+xml`                   |
| `.ico`    | `image/x-icon`                    |
| (other)   | `application/octet-stream`        |

## Implementation Notes

- Uses `Bun.file()` for lazy, efficient file reads.
- `Bun.file().exists()` is async; the fetch handler returns `Promise<Response>`.
- No caching headers needed for localhost development.
- No directory listing. Only exact file matches.

## Files Served

For Phase 3, the `public/` directory will contain:

| File                 | Purpose                                                           |
| -------------------- | ----------------------------------------------------------------- |
| `index.html`         | Main browser client (HTML + inline JS + CSS)                      |
| `audio-processor.js` | AudioWorklet processor (required as separate file by browser API) |
