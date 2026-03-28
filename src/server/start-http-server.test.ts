import { describe, expect, it } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { resolveStaticAssetPath, serveStaticAsset } from "./start-http-server"

const withTempPublicDirectory = async (
  run: (publicDirectory: string) => Promise<void> | void
): Promise<void> => {
  const temporaryDirectory = mkdtempSync(join(tmpdir(), "call-processor-public-"))
  try {
    await run(temporaryDirectory)
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true })
  }
}

describe("startHttpServer static file serving", () => {
  it("maps / to index.html with html content type", async () => {
    await withTempPublicDirectory(async (publicDirectory) => {
      writeFileSync(join(publicDirectory, "index.html"), "<h1>Hello</h1>", "utf8")

      const response = await serveStaticAsset("/", publicDirectory)

      expect(response.status).toBe(200)
      expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8")
      expect(await response.text()).toBe("<h1>Hello</h1>")
    })
  })

  it("serves JavaScript files with the expected MIME type", async () => {
    await withTempPublicDirectory(async (publicDirectory) => {
      writeFileSync(join(publicDirectory, "audio-processor.js"), "registerProcessor()", "utf8")

      const response = await serveStaticAsset("/audio-processor.js", publicDirectory)

      expect(response.status).toBe(200)
      expect(response.headers.get("content-type")).toBe("text/javascript; charset=utf-8")
      expect(await response.text()).toBe("registerProcessor()")
    })
  })

  it("returns 404 for missing static files", async () => {
    await withTempPublicDirectory(async (publicDirectory) => {
      const response = await serveStaticAsset("/missing.js", publicDirectory)
      expect(response.status).toBe(404)
      expect(await response.text()).toBe("Not Found")
    })
  })

  it("rejects path traversal attempts with 403", async () => {
    await withTempPublicDirectory(async (publicDirectory) => {
      const nestedDirectory = join(publicDirectory, "nested")
      mkdirSync(nestedDirectory)
      writeFileSync(join(nestedDirectory, "safe.txt"), "safe", "utf8")

      const directTraversal = resolveStaticAssetPath("/../package.json", publicDirectory)
      expect(directTraversal).toEqual({ status: 403 })

      const response = await serveStaticAsset("/../package.json", publicDirectory)
      expect(response.status).toBe(403)
      expect(await response.text()).toBe("Forbidden")
    })
  })

  it("does not expose files outside public directory", async () => {
    await withTempPublicDirectory(async (publicDirectory) => {
      const response = await serveStaticAsset("/recordings/inbound.pcm", publicDirectory)
      expect(response.status).toBe(404)
    })
  })
})
