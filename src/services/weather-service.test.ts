import { describe, expect, it } from "bun:test"
import { Effect, Layer } from "effect"
import { HttpClient, HttpClientResponse } from "@effect/platform"
import type { HttpClientError } from "@effect/platform"
import { WeatherService, WeatherServiceLive } from "./weather-service"
import { LocationNotFoundError, WeatherApiError } from "../protocol/errors"

function makeGeocodingResponse(
  results: Array<{ name: string; latitude: number; longitude: number; country: string }>
) {
  return { results }
}

function makeForecastResponse(
  overrides?: Partial<{
    temperature_2m: number
    apparent_temperature: number
    relative_humidity_2m: number
    weather_code: number
    wind_speed_10m: number
    precipitation: number
  }>
) {
  return {
    current: {
      temperature_2m: overrides?.temperature_2m ?? 22.5,
      apparent_temperature: overrides?.apparent_temperature ?? 21.0,
      relative_humidity_2m: overrides?.relative_humidity_2m ?? 65,
      weather_code: overrides?.weather_code ?? 0,
      wind_speed_10m: overrides?.wind_speed_10m ?? 12.3,
      precipitation: overrides?.precipitation ?? 0
    }
  }
}

function makeMockHttpClient(handler: (url: string) => unknown): Layer.Layer<HttpClient.HttpClient> {
  const mockClient = HttpClient.make((request, url) =>
    Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        new Response(JSON.stringify(handler(url.toString())), {
          status: 200,
          headers: { "Content-Type": "application/json" }
        })
      )
    )
  )

  return Layer.succeed(HttpClient.HttpClient, mockClient)
}

function makeMockHttpClientError(): Layer.Layer<HttpClient.HttpClient> {
  const mockClient = HttpClient.make((request) =>
    Effect.fail({
      _tag: "ResponseError",
      request,
      response: HttpClientResponse.fromWeb(
        request,
        new Response("Internal Server Error", { status: 500 })
      ),
      reason: "StatusCode",
      description: "non-2xx status code"
    } as unknown as HttpClientError.HttpClientError)
  )

  return Layer.succeed(HttpClient.HttpClient, mockClient)
}

function runWithMockHttp(handler: (url: string) => unknown) {
  const httpLayer = makeMockHttpClient(handler)
  const weatherLayer = WeatherServiceLive.pipe(Layer.provide(httpLayer))

  return Effect.gen(function* () {
    const service = yield* WeatherService
    return yield* service.getWeather("Berlin")
  }).pipe(Effect.provide(weatherLayer))
}

describe("WeatherService", () => {
  it("returns weather data for a successful lookup", async () => {
    const result = await Effect.runPromise(
      runWithMockHttp((url) => {
        if (url.includes("geocoding-api")) {
          return makeGeocodingResponse([
            { name: "Berlin", latitude: 52.52, longitude: 13.41, country: "Germany" }
          ])
        }
        return makeForecastResponse({ temperature_2m: 18.5, weather_code: 2 })
      })
    )

    expect(result.location).toBe("Berlin, Germany")
    expect(result.temperature).toBe(18.5)
    expect(result.conditions).toBe("Partly cloudy")
    expect(result.humidity).toBe(65)
    expect(result.windSpeed).toBe(12.3)
    expect(result.precipitation).toBe(0)
  })

  it("returns apparentTemperature from the forecast", async () => {
    const result = await Effect.runPromise(
      runWithMockHttp((url) => {
        if (url.includes("geocoding-api")) {
          return makeGeocodingResponse([
            { name: "Berlin", latitude: 52.52, longitude: 13.41, country: "Germany" }
          ])
        }
        return makeForecastResponse({ apparent_temperature: 19.2 })
      })
    )

    expect(result.apparentTemperature).toBe(19.2)
  })

  it("raises LocationNotFoundError when geocoding returns empty results", async () => {
    const program = runWithMockHttp((url) => {
      if (url.includes("geocoding-api")) {
        return makeGeocodingResponse([])
      }
      return makeForecastResponse()
    })

    const result = await Effect.runPromise(
      program.pipe(
        Effect.matchEffect({
          onSuccess: () => Effect.succeed("should-not-reach" as const),
          onFailure: (error) => Effect.succeed(error)
        })
      )
    )

    expect(result).toBeInstanceOf(LocationNotFoundError)
    if (result instanceof LocationNotFoundError) {
      expect(result.location).toBe("Berlin")
    }
  })

  it("raises LocationNotFoundError when geocoding results field is missing", async () => {
    const program = runWithMockHttp((url) => {
      if (url.includes("geocoding-api")) {
        return {}
      }
      return makeForecastResponse()
    })

    const result = await Effect.runPromise(
      program.pipe(
        Effect.matchEffect({
          onSuccess: () => Effect.succeed("should-not-reach" as const),
          onFailure: (error) => Effect.succeed(error)
        })
      )
    )

    expect(result).toBeInstanceOf(LocationNotFoundError)
  })

  it("raises WeatherApiError when HTTP request fails", async () => {
    const httpLayer = makeMockHttpClientError()
    const weatherLayer = WeatherServiceLive.pipe(Layer.provide(httpLayer))

    const program = Effect.gen(function* () {
      const service = yield* WeatherService
      return yield* service.getWeather("Berlin")
    }).pipe(Effect.provide(weatherLayer))

    const result = await Effect.runPromise(
      program.pipe(
        Effect.matchEffect({
          onSuccess: () => Effect.succeed("should-not-reach" as const),
          onFailure: (error) => Effect.succeed(error)
        })
      )
    )

    expect(result).toBeInstanceOf(WeatherApiError)
  })

  describe("WMO weather code mapping", () => {
    async function getConditionsForCode(code: number): Promise<string> {
      const result = await Effect.runPromise(
        runWithMockHttp((url) => {
          if (url.includes("geocoding-api")) {
            return makeGeocodingResponse([
              { name: "Test", latitude: 0, longitude: 0, country: "Test" }
            ])
          }
          return makeForecastResponse({ weather_code: code })
        })
      )
      return result.conditions
    }

    it("maps code 0 to 'Clear sky'", async () => {
      expect(await getConditionsForCode(0)).toBe("Clear sky")
    })

    it("maps code 3 to 'Overcast'", async () => {
      expect(await getConditionsForCode(3)).toBe("Overcast")
    })

    it("maps code 61 to 'Rain: Slight'", async () => {
      expect(await getConditionsForCode(61)).toBe("Rain: Slight")
    })

    it("maps code 95 to 'Thunderstorm: Slight or moderate'", async () => {
      expect(await getConditionsForCode(95)).toBe("Thunderstorm: Slight or moderate")
    })

    it("maps unknown code to 'Unknown'", async () => {
      expect(await getConditionsForCode(999)).toBe("Unknown")
    })
  })
})
