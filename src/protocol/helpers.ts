export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

export function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value)
  } catch {
    return "<unserializable>"
  }
}
