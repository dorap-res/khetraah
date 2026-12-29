"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowClockwise,
  ArrowRight,
  CloudSun,
  MapPin,
  X,
} from "@phosphor-icons/react";
import { apiFetch, requestJson, type CrewProfile } from "@/lib/api";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { dateLabel, remaining, workDay } from "@/lib/crewPlan";

interface Place {
  name: string;
  admin1: string;
  admin2: string;
  latitude: number;
  longitude: number;
}
interface WeatherDay {
  date_local: string;
  precipitation_probability: number | null;
  precipitation_mm: number | null;
  high_c: number | null;
}
interface Week {
  fetched_at: string;
  days: WeatherDay[];
  source: string;
  timezone: string;
}
interface Selection {
  day?: string;
  crew?: CrewProfile;
  crewId?: string;
  workers?: number;
  apply: (date: string) => void;
}
interface WeatherState {
  open: (selection: Selection) => void;
  forecast?: Week;
  place?: Place;
  stale: boolean;
}
const Context = createContext<WeatherState | null>(null);
export function useWeather() {
  return useContext(Context)!;
}
function placeLabel(place: Place) {
  return [
    ...new Set([place.name, place.admin2, place.admin1].filter(Boolean)),
  ].join(", ");
}
function measure(value: number | null, unit: string) {
  return value === null ? "—" : `${value}${unit}`;
}

// One session-only selection, shared between the conversation and full booking form.
export function WeatherProvider({ children }: { children: ReactNode }) {
  const { locale, ui, t, settings } = useLocale();
  const [town, setTown] = useState("");
  const [places, setPlaces] = useState<Place[]>();
  const [place, setPlace] = useState<Place>();
  const [forecast, setForecast] = useState<Week>();
  const [selection, setSelection] = useState<Selection>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const operation = useRef(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!forecast) return;
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [forecast]);
  const stale =
    !!forecast &&
    (now - Date.parse(forecast.fetched_at) > 3600_000 ||
      forecast.days[0].date_local !== workDay());
  // Refresh the public crew totals when opening; never expose individual requests here.
  const [availability, setAvailability] = useState<CrewProfile>();
  useEffect(() => {
    if (!selection || (!selection.crew && !selection.workers)) return;
    let active = true;
    async function updateSchedule() {
      try {
        const result = await apiFetch("/api/v1/labour/crews", {
          cache: "no-store",
        });
        if (!result.ok) return;
        const crews: CrewProfile[] = await result.json();
        const id = selection?.crew?.crew_id ?? selection?.crewId;
        if (active)
          setAvailability(
            crews.find((c) => c.crew_id === id) ??
              (!id && crews.length === 1 ? crews[0] : undefined),
          );
      } catch {
        /* Town weather remains useful when a crew cannot be verified. */
      }
    }
    void updateSchedule();
    return () => {
      active = false;
    };
  }, [selection]);
  function open(next: Selection) {
    if (!settings.weather) return;
    setNow(Date.now());
    setAvailability(undefined);
    setSelection(next);
    dialog.current?.showModal();
  }
  function close() {
    operation.current++;
    setLoading(false);
    setSelection(undefined);
  }
  async function load(selected?: Place) {
    const id = ++operation.current;
    setLoading(true);
    setError("");
    setPlaces(undefined);
    setForecast(undefined);
    setPlace(selected);
    try {
      if (selected) {
        const response = await requestJson<Week>("/api/v1/weather/week", {
          latitude: selected.latitude,
          longitude: selected.longitude,
        });
        if (!response.ok || !response.data?.days?.length) throw new Error();
        if (id === operation.current) {
          setNow(Date.now());
          setForecast(response.data);
        }
      } else {
        const response = await requestJson<Place[]>("/api/v1/weather/places", {
          town: town.trim(),
        });
        if (!response.ok || !Array.isArray(response.data)) throw new Error();
        if (id === operation.current) setPlaces(response.data);
      }
    } catch {
      if (id === operation.current) setError(ui.forecastFailed);
    } finally {
      if (id === operation.current) setLoading(false);
    }
  }
  const current = selection?.day ?? workDay();
  return (
    <Context.Provider value={{ open, forecast, place, stale }}>
      {children}
      <dialog
        className="weather-dialog"
        ref={dialog}
        aria-labelledby="weather-title"
        onClose={close}
      >
        <div className="weather-title">
          <h2 id="weather-title">{ui.weather}</h2>
          <button
            className="icon"
            aria-label={t.dialog.cancel}
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        {!place ? (
          <>
            <p className="muted">{ui.weatherNotice}</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void load();
              }}
            >
              <label className="field">
                {ui.town}
                <input
                  autoComplete="off"
                  value={town}
                  disabled={loading}
                  minLength={2}
                  maxLength={64}
                  required
                  onChange={(e) => {
                    setPlaces(undefined);
                    setTown(e.target.value);
                  }}
                />
              </label>
              <button
                className="btn"
                disabled={loading || town.trim().length < 2}
              >
                {ui.searchTown}
              </button>
            </form>
            {places?.length === 0 && <p className="muted">{ui.noTown}</p>}
            {places?.map((item, i) => (
              <button
                key={i}
                type="button"
                className="place-choice"
                onClick={() => void load(item)}
              >
                <MapPin />
                {placeLabel(item)}
                <ArrowRight />
              </button>
            ))}
          </>
        ) : (
          <div className="weather-location">
            <strong>{placeLabel(place)}</strong>
            <button
              disabled={loading}
              onClick={() => {
                setForecast(undefined);
                setPlace(undefined);
                setError("");
              }}
            >
              {ui.changeTown}
            </button>
            <button
              className="icon"
              aria-label={ui.refresh}
              disabled={loading}
              onClick={() => void load(place)}
            >
              <ArrowClockwise />
            </button>
          </div>
        )}
        {loading && <p role="status">{t.dialog.processing}</p>}
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        {forecast && (
          <>
            <p className="muted">
              {ui.forecastAt}{" "}
              {new Date(forecast.fetched_at).toLocaleString(locale, {
                timeZone: forecast.timezone,
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}{" "}
              IST
            </p>
            {stale ? (
              <p className="banner banner-warning">{ui.staleWeather}</p>
            ) : (
              <>
                <p>{selection?.crew ? ui.weatherPick : ui.weatherPlan}</p>
                {availability && (
                  <p className="muted">
                    {availability.crew_name} · {availability.region}
                  </p>
                )}
                <div className="day-options">
                  {forecast.days.map((day) => {
                    const date = day.date_local;
                    const available = availability
                      ? remaining(availability, date)
                      : undefined;
                    const full =
                      available !== undefined &&
                      available < (selection?.workers || 1);
                    return (
                      <button
                        type="button"
                        key={date}
                        aria-pressed={current === date}
                        disabled={full}
                        onClick={() => {
                          selection?.apply(date);
                          dialog.current?.close();
                        }}
                      >
                        <span>
                          <strong>{dateLabel(date, locale)}</strong>
                          <small>
                            {ui.highTemp} {measure(day.high_c, "°C")}
                          </small>
                        </span>
                        <span>
                          {ui.rain}{" "}
                          {measure(day.precipitation_probability, "%")}
                          <small>{measure(day.precipitation_mm, " mm")}</small>
                        </span>
                        {available !== undefined && (
                          <span className="day-capacity">
                            {ui.crewCount}: {available}
                            <small>{full ? ui.tooFew : ui.unallocated}</small>
                          </span>
                        )}
                        <ArrowRight />
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}
        <p className="weather-credit">
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
            Open-Meteo
          </a>{" "}
          ·{" "}
          <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
            GeoNames
          </a>{" "}
          ·{" "}
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
            rel="noreferrer"
          >
            CC BY 4.0
          </a>
        </p>
      </dialog>
    </Context.Provider>
  );
}

export function WeatherButton({
  disabled,
  ...selection
}: Selection & { disabled?: boolean }) {
  const { settings, ui } = useLocale();
  const { place, forecast, stale, open } = useWeather();
  if (!settings.weather) return null;
  const day = forecast?.days.find((d) => d.date_local === selection.day);
  return (
    <button
      type="button"
      className="weather-action"
      disabled={disabled}
      onClick={() => open(selection)}
    >
      <CloudSun />
      <span>
        {place && forecast ? place.name : ui.weather}
        {place && forecast && (
          <small>
            {stale
              ? ui.staleWeather
              : day
                ? `${ui.rain} ${measure(day.precipitation_probability, "%")} · ${measure(day.precipitation_mm, " mm")} · ${measure(day.high_c, "°C")}`
                : ui.noDay}
          </small>
        )}
      </span>
      <ArrowRight />
    </button>
  );
}
