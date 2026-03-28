import { isRecord } from "./helpers"

export function isBenignProviderError(payload: unknown, message: string): boolean {
  const normalized = message.trim().toLowerCase()

  if (normalized.length === 0) {
    return true
  }

  if (
    normalized.includes("cancellation failed: no active response") ||
    normalized.includes("response.cancel") ||
    normalized === "error"
  ) {
    return true
  }

  return hasErrorCode(payload, "response_cancel_not_active")
}

function hasErrorCode(value: unknown, expectedCode: string): boolean {
  if (!isRecord(value)) {
    return false
  }

  const code = value["code"]
  if (typeof code === "string" && code === expectedCode) {
    return true
  }

  const nestedError = value["error"]
  if (hasErrorCode(nestedError, expectedCode)) {
    return true
  }

  const errors = value["errors"]
  if (Array.isArray(errors)) {
    return errors.some((item) => hasErrorCode(item, expectedCode))
  }

  return false
}
