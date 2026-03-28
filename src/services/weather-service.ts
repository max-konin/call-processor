import { Context, Effect, Layer, Schema } from "effect"
import { HttpClient } from "@effect/platform"
import { LocationNotFoundError, WeatherApiError } from "../protocol/errors"

// ---------------------------------------------------------------------------
// WMO Weather Code Mapping
// ---------------------------------------------------------------------------

const wmoWeatherCodes: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Drizzle: Light",
  53: "Drizzle: Moderate",
  55: "Drizzle: Dense",
  56: "Freezing drizzle: Light",
  57: "Freezing drizzle: Dense",
  61: "Rain: Slight",
  63: "Rain: Moderate",
  65: "Rain: Heavy",
  66: "Freezing rain: Light",
  67: "Freezing rain: Heavy",
  71: "Snowfall: Slight",
  73: "Snowfall: Moderate",
  75: "Snowfall: Heavy",
  77: "Snow grains",
  80: "Rain showers: Slight",
  81: "Rain showers: Moderate",
  82: "Rain showers: Violent",
  85: "Snow showers: Slight",
  86: "Snow showers: Heavy",
  95: "Thunderstorm: Slight or moderate",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail"
}

function describeWeatherCode(code: number): string {
  return wmoWeatherCodes[code] ?? "Unknown"
}

// ---------------------------------------------------------------------------
// Effect Schema definitions for API response validation
// ---------------------------------------------------------------------------

const GeocodingResultSchema = Schema.Struct({
  name: Schema.String,
  latitude: Schema.Number,
  longitude: Schema.Number,
  country: Schema.String
})

const GeocodingResponseSchema = Schema.Struct({
  results: Schema.optional(Schema.Array(GeocodingResultSchema))
})

const ForecastCurrentSchema = Schema.Struct({
  temperature_2m: Schema.Number,
  apparent_temperature: Schema.Number,
  relative_humidity_2m: Schema.Number,
  weather_code: Schema.Number,
  wind_speed_10m: Schema.Number,
  precipitation: Schema.Number
})

const ForecastResponseSchema = Schema.Struct({
  current: ForecastCurrentSchema
})

// ---------------------------------------------------------------------------
// Data types
// ---------------------------------------------------------------------------

export interface WeatherData {
  readonly location: string
  readonly temperature: number
  readonly apparentTemperature: number
  readonly conditions: string
  readonly humidity: number
  readonly windSpeed: number
  readonly precipitation: number
}

interface GeocodingResult {
  readonly name: string
  readonly latitude: number
  readonly longitude: number
  readonly country: string
}

// ---------------------------------------------------------------------------
// Service definition
// ---------------------------------------------------------------------------

export interface WeatherServiceInterface {
  readonly getWeather: (
    location: string
  ) => Effect.Effect<WeatherData, LocationNotFoundError | WeatherApiError>
}

export class WeatherService extends Context.Tag("WeatherService")<
  WeatherService,
  WeatherServiceInterface
>() {}

// ---------------------------------------------------------------------------
// Live implementation
// ---------------------------------------------------------------------------

const GEOCODING_BASE_URL = "https://geocoding-api.open-meteo.com/v1/search"
const FORECAST_BASE_URL = "https://api.open-meteo.com/v1/forecast"

function geocode(
  client: HttpClient.HttpClient,
  location: string
): Effect.Effect<GeocodingResult, LocationNotFoundError | WeatherApiError> {
  const url = `${GEOCODING_BASE_URL}?name=${encodeURIComponent(location)}&count=1&language=en`

  return Effect.gen(function* () {
    const response = yield* client
      .get(url)
      .pipe(
        Effect.catchAll((cause) =>
          Effect.fail(new WeatherApiError({ message: `Geocoding request failed`, cause }))
        )
      )

    const body = yield* response.json.pipe(
      Effect.catchAll((cause) =>
        Effect.fail(new WeatherApiError({ message: `Failed to parse geocoding response`, cause }))
      )
    )

    const data = yield* Schema.decodeUnknown(GeocodingResponseSchema)(body).pipe(
      Effect.catchAll((cause) =>
        Effect.fail(new WeatherApiError({ message: `Invalid geocoding response structure`, cause }))
      )
    )

    const results = data.results

    if (!results || results.length === 0) {
      return yield* Effect.fail(new LocationNotFoundError({ location }))
    }

    // Safe: length check above guarantees at least one element
    const first = results[0]!
    return {
      name: first.name,
      latitude: first.latitude,
      longitude: first.longitude,
      country: first.country
    } satisfies GeocodingResult
  })
}

function fetchForecast(
  client: HttpClient.HttpClient,
  geo: GeocodingResult
): Effect.Effect<typeof ForecastResponseSchema.Type, WeatherApiError> {
  const params = [
    `latitude=${geo.latitude}`,
    `longitude=${geo.longitude}`,
    `current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,precipitation`,
    `temperature_unit=celsius`,
    `timezone=auto`
  ].join("&")
  const url = `${FORECAST_BASE_URL}?${params}`

  return Effect.gen(function* () {
    const response = yield* client
      .get(url)
      .pipe(
        Effect.catchAll((cause) =>
          Effect.fail(new WeatherApiError({ message: `Forecast request failed`, cause }))
        )
      )

    const body = yield* response.json.pipe(
      Effect.catchAll((cause) =>
        Effect.fail(new WeatherApiError({ message: `Failed to parse forecast response`, cause }))
      )
    )

    return yield* Schema.decodeUnknown(ForecastResponseSchema)(body).pipe(
      Effect.catchAll((cause) =>
        Effect.fail(new WeatherApiError({ message: `Invalid forecast response structure`, cause }))
      )
    )
  })
}

export const WeatherServiceLive = Layer.effect(
  WeatherService,
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient

    return {
      getWeather(location: string) {
        return Effect.gen(function* () {
          const geo = yield* geocode(client, location)
          const forecast = yield* fetchForecast(client, geo)
          const current = forecast.current

          return {
            location: `${geo.name}, ${geo.country}`,
            temperature: current.temperature_2m,
            apparentTemperature: current.apparent_temperature,
            conditions: describeWeatherCode(current.weather_code),
            humidity: current.relative_humidity_2m,
            windSpeed: current.wind_speed_10m,
            precipitation: current.precipitation
          } satisfies WeatherData
        })
      }
    }
  })
)
