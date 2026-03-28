import { tool } from "@openai/agents-realtime"
import type { FunctionTool } from "@openai/agents-core"
import { FetchHttpClient } from "@effect/platform"
import { Effect, Layer } from "effect"
import { z } from "zod"
import { WeatherService, WeatherServiceLive } from "./weather-service"

interface TimeData {
  readonly dateTime: string
  readonly date: string
  readonly time: string
  readonly dayOfWeek: string
  readonly timezone: string
}

function getCurrentTime(): TimeData {
  const now = new Date()
  return {
    dateTime: now.toISOString(),
    date: now.toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric"
    }),
    time: now.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true
    }),
    dayOfWeek: now.toLocaleDateString("en-US", { weekday: "long" }),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function makeAgentTools(): FunctionTool<any, any, any>[] {
  const currentTimeTool = tool({
    name: "get_current_time",
    description:
      "Returns the current server date and time including the date, time, day of the week, and timezone. Use this when the caller asks what time or date it is.",
    parameters: z.object({}),
    execute: () => {
      const timeData = getCurrentTime()
      return JSON.stringify(timeData)
    }
  })

  const weatherLayer = WeatherServiceLive.pipe(Layer.provide(FetchHttpClient.layer))

  const weatherTool = tool({
    name: "get_weather",
    description:
      "Returns the current weather conditions for a given location including temperature in Celsius, conditions, humidity, wind speed, and precipitation. Use this when the caller asks about the weather at a specific place.",
    parameters: z.object({
      location: z.string().describe("City name or location to get weather for")
    }),
    execute: async (input) => {
      const program = Effect.gen(function* () {
        const service = yield* WeatherService
        const data = yield* service.getWeather(input.location)
        return JSON.stringify(data)
      }).pipe(
        Effect.provide(weatherLayer),
        Effect.catchTag("LocationNotFoundError", (error) =>
          Effect.succeed(`Location not found: ${error.location}. Please ask the caller to clarify.`)
        ),
        Effect.catchTag("WeatherApiError", () =>
          Effect.succeed("Weather service is currently unavailable. Please try again shortly.")
        )
      )

      return await Effect.runPromise(program)
    }
  })

  return [currentTimeTool, weatherTool]
}
