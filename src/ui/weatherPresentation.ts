import { t } from '../core/i18n';
import { weatherCodeKey, weatherIcon } from '../core/weather';
import { primaryWeatherAlert, type CurrentWeather, type WeatherAlert } from '../core/weatherLive';

export const WEATHER_ROTATE_MS = 5000;

export type WeatherUnit = 'metric' | 'imperial';
export type WeatherFrame = { icon: string; title: string; detail: string };
export type WeatherMetric = { label: string; value: string };

export type WeatherPresentation = {
  alert: WeatherAlert | null;
  alerts: WeatherAlert[];
  frames: WeatherFrame[];
  metrics: WeatherMetric[];
  hours: NonNullable<CurrentWeather['summary']['hours']>;
};

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function weatherTemperature(value: number | null | undefined, units: WeatherUnit): string {
  const temp = finite(value);
  if (temp == null) return '—';
  return `${Math.round(units === 'imperial' ? temp * 9 / 5 + 32 : temp)}°`;
}

function weatherSpeed(value: number | null | undefined, units: WeatherUnit): string {
  const speed = finite(value);
  if (speed == null) return '—';
  const shown = units === 'imperial' ? speed * 0.621371 : speed;
  return `${shown < 10 ? shown.toFixed(1) : Math.round(shown)} ${units === 'imperial' ? 'mph' : 'km/h'}`;
}

function weatherVisibility(value: number | null | undefined, units: WeatherUnit): string {
  const meters = finite(value);
  if (meters == null) return '—';
  if (units === 'imperial') {
    const miles = meters / 1609.344;
    return `${miles < 0.1 ? Math.round(meters * 3.28084) : miles.toFixed(1)} ${miles < 0.1 ? 'ft' : 'mi'}`;
  }
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

function weatherIntensity(value: number | null, units: WeatherUnit): string {
  if (value == null) return '—';
  const shown = units === 'imperial' ? value / 25.4 : value;
  return units === 'imperial'
    ? `${shown.toFixed(shown < 1 ? 2 : 1)} in/h`
    : `${shown.toFixed(1)} mm/h`;
}

function weatherPrecipitation(value: number | null, units: WeatherUnit): string {
  if (value == null) return '—';
  const shown = units === 'imperial' ? value / 25.4 : value;
  return units === 'imperial'
    ? `${shown.toFixed(shown < 1 ? 2 : 1)} in`
    : `${shown.toFixed(1)} mm`;
}

function weatherUv(value: number | null | undefined): string {
  const uv = finite(value);
  if (uv == null) return '—';
  return uv < 10 ? String(Math.round(uv * 10) / 10) : String(Math.round(uv));
}

function uvLabel(value: number | null | undefined): string {
  const uv = finite(value);
  if (uv == null) return '';
  const key = uv < 3 ? 'uvLow' : uv < 6 ? 'uvModerate' : uv < 8 ? 'uvHigh' : uv < 11 ? 'uvVeryHigh' : 'uvExtreme';
  return t(`weather.${key}`);
}

function feelsLikeEffect(temp: number | null, apparent: number | null): string {
  if (temp == null || apparent == null) return t('weather.feelsLike');
  if (apparent - temp <= -2) return t('weather.windChill');
  if (apparent - temp >= 2) return t('weather.heatEffect');
  return t('weather.feelsSimilar');
}

export function weatherAlertLabel(alert: WeatherAlert): string {
  return `${t(`weather.levels.${alert.level}`)} · ${t(`weather.alerts.${alert.kind}`)}${alert.forecast ? ` · ${t('weather.forecast')}` : ''}`;
}

export function weatherHourLabel(time: number, timezone?: string): string {
  try {
    return new Date(time).toLocaleTimeString(undefined, {
      hour: '2-digit', minute: '2-digit', hour12: false,
      ...(timezone ? { timeZone: timezone } : {})
    });
  } catch {
    return new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
  }
}

export function buildWeatherPresentation(
  current: CurrentWeather,
  units: WeatherUnit = 'metric',
  alertsEnabled = true
): WeatherPresentation {
  const summary = current.summary;
  const temp = weatherTemperature(summary.temp, units);
  const apparent = weatherTemperature(summary.apparent, units);
  const condition = summary.condition?.trim() || t(`story.codes.${weatherCodeKey(summary.code)}`);
  const alerts = alertsEnabled ? current.alerts.slice(0, 10) : [];
  const alert = primaryWeatherAlert(alerts);
  const rain = finite(summary.rain);
  const intensity = finite(summary.precipitationIntensity);
  const precipitation = finite(summary.precipitation);
  const hours = (summary.hours || []).filter((hour) => finite(hour.time) != null).slice(0, 4);
  const frames: WeatherFrame[] = [{
    icon: weatherIcon(summary.code),
    title: `${condition}${summary.temp != null ? ` · ${temp}` : ''}`,
    detail: `${t('weather.feelsLike')} ${apparent} · ${feelsLikeEffect(summary.temp, summary.apparent)}`
  }];
  if (summary.apparent != null) {
    frames.push({
      icon: '°',
      title: `${t('weather.feelsLike')} ${apparent}`,
      detail: feelsLikeEffect(summary.temp, summary.apparent)
    });
  }
  if (summary.wind != null || summary.gust != null) {
    frames.push({
      icon: '↟',
      title: `${t('weather.wind')} ${weatherSpeed(summary.wind, units)}`,
      detail: `${t('weather.gust')} ${weatherSpeed(summary.gust, units)}`
    });
  }
  if (rain != null || intensity != null || precipitation != null) {
    frames.push({
      icon: '≋',
      title: `${t('weather.rainProbability')} ${rain == null ? '—' : `${Math.round(rain)}%`}`,
      detail: intensity != null
        ? `${t('weather.precipitationIntensity')} ${weatherIntensity(intensity, units)}`
        : `${t('weather.precipitationAmount')} ${weatherPrecipitation(precipitation, units)}`
    });
  }
  if (summary.visibility != null || summary.uv != null) {
    frames.push({
      icon: '◉',
      title: `${t('weather.visibility')} ${weatherVisibility(summary.visibility, units)}`,
      detail: `${t('weather.uvIndex')} ${weatherUv(summary.uv)}${uvLabel(summary.uv) ? ` · ${uvLabel(summary.uv)}` : ''}`
    });
  }
  if (hours.length) {
    const [next, ...later] = hours;
    frames.push({
      icon: '◷',
      title: `${weatherHourLabel(next.time!, current.timezone)} ${weatherTemperature(next.temp, units)} ${weatherIcon(next.code)}`,
      detail: later.map((hour) => `${weatherHourLabel(hour.time!, current.timezone)} ${weatherTemperature(hour.temp, units)} ${weatherIcon(hour.code)}`).join(' · ')
    });
  }
  if (alert) {
    frames.unshift({
      icon: '⚠',
      title: weatherAlertLabel(alert),
      detail: alert.message || `${alert.official ? t('weather.official') : t('weather.risk')} · ${current.source}`
    });
  }
  return {
    alert, alerts, frames, hours,
    metrics: [
      { label: t('weather.temperature'), value: temp },
      { label: t('weather.feelsLike'), value: `${apparent} · ${feelsLikeEffect(summary.temp, summary.apparent)}` },
      { label: t('weather.wind'), value: weatherSpeed(summary.wind, units) },
      { label: t('weather.gust'), value: weatherSpeed(summary.gust, units) },
      { label: t('weather.rainProbability'), value: rain == null ? '—' : `${Math.round(rain)}%` },
      { label: t('weather.precipitationIntensity'), value: weatherIntensity(intensity, units) },
      { label: t('weather.precipitationAmount'), value: weatherPrecipitation(precipitation, units) },
      { label: t('weather.visibility'), value: weatherVisibility(summary.visibility, units) },
      { label: t('weather.uvIndex'), value: `${weatherUv(summary.uv)}${uvLabel(summary.uv) ? ` · ${uvLabel(summary.uv)}` : ''}` }
    ]
  };
}
