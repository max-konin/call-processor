import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test"
import { makeAgentTools } from "./agent-tools"

interface TimeResult {
  dateTime: string
  date: string
  time: string
  dayOfWeek: string
  timezone: string
}

interface WeatherResult {
  location: string
  temperature: number
  apparentTemperature: number
  conditions: string
  humidity: number
  windSpeed: number
  precipitation: number
}

describe("get_current_time tool", () => {
  const tools = makeAgentTools()
  const timeTool = tools.find((t) => t.name === "get_current_time")

  it("is registered in makeAgentTools", () => {
    expect(timeTool).toBeDefined()
  })

  it("has the name 'get_current_time'", () => {
    expect(timeTool!.name).toBe("get_current_time")
  })

  it("has a description suitable for the LLM", () => {
    expect(timeTool!.description).toBeDefined()
    expect(typeof timeTool!.description).toBe("string")
    expect(timeTool!.description.length).toBeGreaterThan(10)
  })

  it("returns a JSON string with all required fields", async () => {
    const result: unknown = await timeTool!.invoke(undefined as never, "{}")
    expect(typeof result).toBe("string")

    const parsed = JSON.parse(String(result)) as TimeResult
    expect(parsed).toHaveProperty("dateTime")
    expect(parsed).toHaveProperty("date")
    expect(parsed).toHaveProperty("time")
    expect(parsed).toHaveProperty("dayOfWeek")
    expect(parsed).toHaveProperty("timezone")
  })

  it("returns a valid ISO 8601 dateTime", async () => {
    const result: unknown = await timeTool!.invoke(undefined as never, "{}")
    const parsed = JSON.parse(String(result)) as TimeResult
    const date = new Date(parsed.dateTime)
    expect(date.toISOString()).toBe(parsed.dateTime)
  })

  it("returns non-empty string fields", async () => {
    const result: unknown = await timeTool!.invoke(undefined as never, "{}")
    const parsed = JSON.parse(String(result)) as TimeResult

    expect(parsed.dateTime.length).toBeGreaterThan(0)
    expect(parsed.date.length).toBeGreaterThan(0)
    expect(parsed.time.length).toBeGreaterThan(0)
    expect(parsed.dayOfWeek.length).toBeGreaterThan(0)
    expect(parsed.timezone.length).toBeGreaterThan(0)
  })
})

describe("get_weather tool", () => {
  const tools = makeAgentTools()
  const weatherTool = tools.find((t) => t.name === "get_weather")

  it("is registered in makeAgentTools", () => {
    expect(weatherTool).toBeDefined()
  })

  it("has the name 'get_weather'", () => {
    expect(weatherTool!.name).toBe("get_weather")
  })

  it("has a description suitable for the LLM", () => {
    expect(weatherTool!.description).toBeDefined()
    expect(typeof weatherTool!.description).toBe("string")
    expect(weatherTool!.description.length).toBeGreaterThan(10)
  })

  it("has a Zod schema parameter with a location field", () => {
    expect(weatherTool!.parameters).toBeDefined()
    const schema = weatherTool!.parameters
    // Verify the schema has a 'location' property by checking the shape
    expect(schema).toHaveProperty("properties")
    const props = (schema as { properties?: Record<string, unknown> }).properties
    expect(props).toHaveProperty("location")
  })
})

describe("get_weather tool execute integration", () => {
  const originalFetch = globalThis.fetch
  let tools: ReturnType<typeof makeAgentTools>
  let weatherTool: ReturnType<typeof makeAgentTools>[number] | undefined

  beforeEach(() => {
    // Create tools fresh for each test so the internal layer picks up the mocked fetch
    tools = makeAgentTools()
    weatherTool = tools.find((t) => t.name === "get_weather")
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
  })

  function mockFetch(handler: (url: string) => object): void {
    globalThis.fetch = mock((input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
      const body = JSON.stringify(handler(url))
      return Promise.resolve(
        new Response(body, { status: 200, headers: { "Content-Type": "application/json" } })
      )
    }) as unknown as typeof fetch
  }

  it("returns weather JSON for a successful lookup", async () => {
    mockFetch((url) => {
      if (url.includes("geocoding-api")) {
        return {
          results: [{ name: "Tokyo", latitude: 35.68, longitude: 139.76, country: "Japan" }]
        }
      }
      return {
        current: {
          temperature_2m: 25.0,
          apparent_temperature: 23.5,
          relative_humidity_2m: 70,
          weather_code: 1,
          wind_speed_10m: 8.5,
          precipitation: 0
        }
      }
    })

    const result: unknown = await weatherTool!.invoke(
      undefined as never,
      JSON.stringify({ location: "Tokyo" })
    )
    const parsed = JSON.parse(String(result)) as WeatherResult

    expect(parsed.location).toBe("Tokyo, Japan")
    expect(parsed.temperature).toBe(25.0)
    expect(parsed.apparentTemperature).toBe(23.5)
    expect(parsed.conditions).toBe("Mainly clear")
    expect(parsed.humidity).toBe(70)
    expect(parsed.windSpeed).toBe(8.5)
    expect(parsed.precipitation).toBe(0)
  })

  it("returns user-friendly message when location is not found", async () => {
    mockFetch((url) => {
      if (url.includes("geocoding-api")) {
        return { results: [] }
      }
      return {}
    })

    const result: unknown = await weatherTool!.invoke(
      undefined as never,
      JSON.stringify({ location: "Xyzzyville" })
    )

    expect(String(result)).toContain("Location not found")
    expect(String(result)).toContain("Xyzzyville")
  })

  it("returns unavailable message when API fails", async () => {
    globalThis.fetch = mock(() =>
      Promise.resolve(new Response("Internal Server Error", { status: 500 }))
    ) as unknown as typeof fetch

    const result: unknown = await weatherTool!.invoke(
      undefined as never,
      JSON.stringify({ location: "Berlin" })
    )

    expect(String(result)).toContain("Weather service is currently unavailable")
  })
})
