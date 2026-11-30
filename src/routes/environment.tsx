import { useEffect, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AlertTriangle, Droplets, Sun, Thermometer } from "lucide-react";
import { BulbIcon, FanIcon, FireIcon } from "@/components/poultrix/DeviceIcons";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardTitle, PageHeader, Pill, type Tone } from "@/components/poultrix/ui";
import { StandardsBadge } from "@/components/poultrix/StandardsBadge";
import { systemLink, useMissedPolls } from "@/components/poultrix/system-status";
import { authorizedFetch, piErrorMessage } from "@/lib/pi-client";
import { display, stageName, useHardware } from "@/lib/live-hardware";
import { STAGE_LABEL, STANDARD_STAGES, useStandards } from "@/lib/standards";
import { HEATING_LABEL } from "@/lib/device-labels";

export const Route = createFileRoute("/environment")({
  head: () => ({ meta: [{ title: "Climate — POULTRIX" }] }),
  component: ClimatePage,
});

type EnvReading = {
  recorded_at: string;
  temperature_c: number | null;
  humidity_pct: number | null;
  light_raw: number | null;
  lux: number | null;
};

const FARM_TZ = "Asia/Manila";
/** Fans in the house (firmware FAN1–FAN4). */
const FAN_COUNT = 4;
/** Firmware dead band: heater off this far above the stage minimum. */
const HEATER_OFF_MARGIN = 0.3;
/** 24 h view refreshes once a minute; 7 and 30 days load once when chosen. */
const LIVE_HISTORY_MS = 60_000;

const HEATING_NAME = HEATING_LABEL.replace(/\s*\(.*\)\s*$/, "");
const HEATING_DETAIL = /\(([^)]*)\)\s*$/.exec(HEATING_LABEL)?.[1];
const degrees = (value: number) => `${Number(value.toFixed(1))} °C`;

function ClimatePage() {
  const { data, error, errorCode } = useHardware();
  const missedPolls = useMissedPolls();
  const system = systemLink(data, error, errorCode, missedPolls);
  const { data: standards } = useStandards();

  const connected = system.state === "online" || system.state === "connecting";
  const live = connected && data?.mode?.toLowerCase() === "live";
  const temp = live ? data?.temperature : null;
  const humidity = live ? data?.humidity : null;
  const light = live ? data?.lightRaw : null;
  const target = connected ? data?.temperatureTarget : undefined;
  const stage = connected ? stageName(data?.stage) : null;
  const high = typeof temp === "number" && !!target && temp > target.max;
  const low = typeof temp === "number" && !!target && temp < target.min;
  const sensorDown = live && data?.temperature == null;

  const tempState: { tone: Tone; label: string } =
    system.state === "checking"
      ? { tone: "neutral", label: "Checking…" }
      : temp == null
        ? { tone: "neutral", label: "No reading" }
        : !target
          ? { tone: "neutral", label: "No target" }
          : high
            ? { tone: "danger", label: "Above target" }
            : low
              ? { tone: "warn", label: "Below target" }
              : { tone: "ok", label: "In range" };

  const fansOn = connected ? (data?.fansOn ?? 0) : null;
  const heaterOn = connected ? (data?.heatersOn ?? 0) > 0 : null;
  const ledOn = connected ? !!data?.led : null;

  return (
    <>
      <PageHeader
        title="Climate"
        subtitle="The house temperature, and what the fans, heater and light are doing"
      />

      {sensorDown && (
        <p
          role="alert"
          className="mb-5 flex items-start gap-2 rounded-xl border border-danger/40 bg-danger-soft p-4 text-sm text-foreground"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger-text" aria-hidden="true" />
          Temperature sensor not reporting. The controller switches the heater and fans off until it
          reads again.
        </p>
      )}

      {/* 1. The reading, with its target and stage. */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle
            icon={<Thermometer className="h-4 w-4" />}
            right={<Pill tone={tempState.tone}>{tempState.label}</Pill>}
          >
            Temperature
          </CardTitle>
          <div className="num text-6xl font-extrabold">{display(temp, "°C")}</div>
          <p className="mt-2 text-sm text-muted-foreground">
            Target{" "}
            <span className="font-semibold text-foreground">
              {target ? `${target.min}–${target.max} °C` : "—"}
            </span>
            {stage ? ` for ${stage}` : ""}
          </p>
        </Card>
        <Card>
          <CardTitle icon={<Droplets className="h-4 w-4" />}>Humidity and light</CardTitle>
          <dl className="space-y-4">
            <div>
              <dt className="text-xs text-muted-foreground">Humidity</dt>
              <dd className="num text-3xl font-extrabold">{display(humidity, "%")}</dd>
              <dd className="text-xs text-muted-foreground">Watched only; nothing controls it.</dd>
            </div>
            <div>
              <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Sun className="h-3.5 w-3.5" aria-hidden="true" /> Light sensor
              </dt>
              <dd className="num text-3xl font-extrabold">
                {typeof light === "number" ? String(light) : "—"}
              </dd>
              <dd className="text-xs text-muted-foreground">Higher is brighter.</dd>
            </div>
          </dl>
        </Card>
      </div>

      {/* 2. What each device is doing, and why. */}
      <Card className="mt-5">
        <CardTitle>What the controller is doing</CardTitle>
        <div className="grid gap-3 md:grid-cols-3">
          <DeviceTile
            icon={<FanIcon on={fansOn !== null && fansOn > 0} />}
            label="Fans"
            on={fansOn === null ? null : fansOn > 0}
            value={
              fansOn === null ? "Unknown" : fansOn > 0 ? `${fansOn} of ${FAN_COUNT} on` : "Off"
            }
            bars={fansOn === null ? null : { on: fansOn, total: FAN_COUNT }}
            why={
              target
                ? `Fan 1 runs above ${degrees(target.max)}, fan 2 above ${degrees(target.max + 1)}, and so on: one more for each degree warmer.`
                : "They start when the house is warmer than the stage's top temperature."
            }
          />
          <DeviceTile
            icon={<FireIcon on={heaterOn === true} />}
            label={HEATING_NAME}
            detail={HEATING_DETAIL}
            on={heaterOn}
            value={heaterOn === null ? "Unknown" : heaterOn ? "On" : "Off"}
            why={
              target
                ? `On below ${degrees(target.min)}, off again at ${degrees(target.min + HEATER_OFF_MARGIN)}.`
                : "On when the house is cooler than the stage's bottom temperature."
            }
          />
          <DeviceTile
            icon={<BulbIcon on={ledOn === true} />}
            label="Light"
            on={ledOn}
            value={ledOn === null ? "Unknown" : ledOn ? "On" : "Off"}
            why={
              heaterOn
                ? "Kept off while the heating bulbs are on: they give light too."
                : "On when it gets dark (below 100 lux); off once it has been bright (above 250 lux) for 4 seconds. Kept off while the heating bulbs are on."
            }
          />
        </div>
        <p className="mt-4 text-sm text-muted-foreground">
          {connected
            ? "States as reported by the controller. It waits at least 30 seconds between automatic changes, so a fan or the heater can switch a little after the temperature crosses its line."
            : "The controller's state is unknown right now."}{" "}
          The controller runs on the Raspberry Pi's power: it keeps the climate running if the
          internet drops, but not if the Pi is switched off.
        </p>
      </Card>

      {/* 3. History. */}
      <HistorySection target={target} />

      {/* 4. The stage standards. */}
      <Card className="mt-5">
        <CardTitle right={<StandardsBadge />}>Temperature for each stage</CardTitle>
        {standards ? (
          <>
            <table className="w-full text-sm">
              <caption className="sr-only">Target temperature for each stage</caption>
              <thead>
                <tr className="text-left text-xs text-muted-foreground">
                  <th scope="col" className="pb-2 font-medium">
                    Stage
                  </th>
                  <th scope="col" className="pb-2 font-medium">
                    Days
                  </th>
                  <th scope="col" className="pb-2 text-right font-medium">
                    Temperature
                  </th>
                </tr>
              </thead>
              <tbody>
                {STANDARD_STAGES.map((s) => {
                  const current = stage === STAGE_LABEL[s];
                  return (
                    <tr
                      key={s}
                      aria-current={current ? "true" : undefined}
                      className={`border-t ${current ? "bg-accent/40 font-semibold" : ""}`}
                    >
                      <th scope="row" className="py-2 pl-2 text-left font-medium">
                        {STAGE_LABEL[s]}
                        {current && <span className="ml-2 text-xs text-muted-foreground">now</span>}
                      </th>
                      <td className="py-2 tabular-nums">
                        {standards.stageDays[s].fromDay}–{standards.stageDays[s].toDay}
                      </td>
                      <td className="py-2 pr-2 text-right tabular-nums">
                        {standards.active[s].temperatureMin}–{standards.active[s].temperatureMax} °C
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {standards.source === "pcarrd" && (
              <p className="mt-3 text-xs text-muted-foreground">
                Source: {standards.sourceLabel}. The Finisher range is set by the researchers;
                PCARRD advises heat only when needed after day 21.
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Checking…</p>
        )}
      </Card>
    </>
  );
}

function DeviceTile({
  icon,
  label,
  detail,
  on,
  value,
  bars,
  why,
}: {
  icon: ReactNode;
  label: string;
  detail?: string | undefined;
  on: boolean | null;
  value: string;
  bars?: { on: number; total: number } | null;
  why: string;
}) {
  return (
    <div className={`rounded-xl border p-4 ${on ? "border-ok/30 bg-ok-soft" : "bg-surface"}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-semibold">
          <span className={on ? "text-ok-text" : "text-muted-foreground"} aria-hidden="true">
            {icon}
          </span>
          {label}
        </span>
        <Pill tone={on === null ? "neutral" : on ? "ok" : "neutral"}>{value}</Pill>
      </div>
      {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
      {bars && (
        <div className="mt-3 flex gap-1.5" aria-hidden="true">
          {Array.from({ length: bars.total }, (_, i) => (
            <span
              key={i}
              className={`h-2 flex-1 rounded-full ${i < bars.on ? "bg-ok" : "bg-border"}`}
            />
          ))}
        </div>
      )}
      <p className="mt-3 text-sm text-muted-foreground">{why}</p>
    </div>
  );
}

function farmTime(ms: number, withDate: boolean): string {
  return new Date(ms).toLocaleString(undefined, {
    timeZone: FARM_TZ,
    ...(withDate ? { month: "short", day: "numeric" } : {}),
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Chart line animation, off when the device asks for reduced motion. */
function useChartAnimation(): boolean {
  const [animate, setAnimate] = useState(true);
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setAnimate(!query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return animate;
}

function HistorySection({ target }: { target: { min: number; max: number } | undefined }) {
  const animate = useChartAnimation();
  const [days, setDays] = useState(1);
  const [history, setHistory] = useState<EnvReading[] | null>(null);
  const [historyError, setHistoryError] = useState("");

  useEffect(() => {
    let active = true;
    setHistory(null);
    setHistoryError("");
    const load = async () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      try {
        const res = await authorizedFetch(`/api/history?days=${days}`);
        const json = (await res.json()) as { environment?: EnvReading[] };
        if (active) {
          setHistory(Array.isArray(json.environment) ? json.environment : []);
          setHistoryError("");
        }
      } catch (cause) {
        if (active) setHistoryError(piErrorMessage(cause));
      }
    };
    void load();
    if (days !== 1)
      return () => {
        active = false;
      };
    const timer = setInterval(() => void load(), LIVE_HISTORY_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [days]);

  const rows = (history ?? [])
    .map((x) => ({
      t: Date.parse(x.recorded_at),
      temperature: x.temperature_c,
      humidity: x.humidity_pct,
      light: x.light_raw,
    }))
    .filter((x) => Number.isFinite(x.t))
    .sort((a, b) => a.t - b.t);
  const temps = rows.map((r) => r.temperature).filter((v): v is number => typeof v === "number");
  const outside = target ? temps.filter((v) => v < target.min || v > target.max).length : 0;
  // The Pi returns at most the newest 1,500 readings (one every 15 s, about
  // 6 hours), so say exactly which span is shown rather than "last 24 hours".
  const first = rows[0]?.t ?? null;
  const last = rows[rows.length - 1]?.t ?? null;
  const withDate =
    first !== null && last !== null
      ? new Date(first).toLocaleDateString("en-CA", { timeZone: FARM_TZ }) !==
        new Date(last).toLocaleDateString("en-CA", { timeZone: FARM_TZ })
      : days !== 1;
  const capped =
    rows.length >= 1500 &&
    first !== null &&
    last !== null &&
    last - first < days * 86_400_000 * 0.95;
  const summary =
    temps.length > 0 && first !== null && last !== null
      ? `${farmTime(first, withDate)} – ${farmTime(last, withDate)}: ${degrees(Math.min(...temps))} to ${degrees(Math.max(...temps))} across ${temps.length} readings${target ? `; ${outside} outside the target` : ""}.${capped ? " Only the most recent readings are available for this range." : ""}`
      : null;

  const empty = (
    <p className="grid h-full place-items-center text-sm text-muted-foreground">
      {historyError
        ? "Couldn't load history. Retrying."
        : history === null
          ? "Loading…"
          : "No readings saved for this period yet."}
    </p>
  );
  const axis = {
    stroke: "var(--muted-foreground)",
    fontSize: 12,
    tickLine: false,
  } as const;
  const tooltip = (
    <Tooltip
      labelFormatter={(value) => farmTime(Number(value), true)}
      contentStyle={{
        background: "var(--popover)",
        border: "1px solid var(--border)",
        borderRadius: 12,
        color: "var(--popover-foreground)",
      }}
    />
  );
  const xAxis = (
    <XAxis
      dataKey="t"
      type="number"
      scale="time"
      domain={["dataMin", "dataMax"]}
      tickFormatter={(value: number) => farmTime(value, withDate)}
      minTickGap={40}
      {...axis}
    />
  );

  return (
    <section aria-labelledby="history-title" className="mt-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="history-title" className="text-xl font-bold">
          History
        </h2>
        <div role="group" aria-label="History range" className="flex gap-2">
          {[1, 7, 30].map((n) => (
            <button
              type="button"
              key={n}
              onClick={() => setDays(n)}
              aria-pressed={days === n}
              className={`min-h-11 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${days === n ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent"}`}
            >
              {n === 1 ? "24 hours" : `${n} days`}
            </button>
          ))}
        </div>
      </div>
      {summary && <p className="mb-3 text-sm text-muted-foreground">{summary}</p>}
      <div className="grid gap-5">
        <Card>
          <CardTitle icon={<Thermometer className="h-4 w-4" />}>Temperature (°C)</CardTitle>
          <div className="h-64" role="img" aria-label={summary ?? "Temperature history"}>
            {rows.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={rows}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  {target && (
                    <ReferenceArea
                      y1={target.min}
                      y2={target.max}
                      fill="var(--ok)"
                      fillOpacity={0.12}
                      ifOverflow="extendDomain"
                    />
                  )}
                  {xAxis}
                  <YAxis domain={["auto", "auto"]} width={40} {...axis} />
                  {tooltip}
                  <Line
                    type="monotone"
                    dataKey="temperature"
                    name="Temperature °C"
                    stroke="var(--chart-4)"
                    strokeWidth={2}
                    dot={false}
                    connectNulls={false}
                    isAnimationActive={animate}
                  />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              empty
            )}
          </div>
          {target && rows.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              The shaded band is the target for the current stage ({target.min}–{target.max} °C).
            </p>
          )}
        </Card>
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardTitle icon={<Droplets className="h-4 w-4" />}>Humidity (%)</CardTitle>
            <div className="h-48" role="img" aria-label="Humidity history">
              {rows.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={rows}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    {xAxis}
                    <YAxis domain={[0, 100]} width={40} {...axis} />
                    {tooltip}
                    <Line
                      type="monotone"
                      dataKey="humidity"
                      name="Humidity %"
                      stroke="var(--chart-2)"
                      strokeWidth={2}
                      dot={false}
                      connectNulls={false}
                      isAnimationActive={animate}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                empty
              )}
            </div>
          </Card>
          <Card>
            <CardTitle icon={<Sun className="h-4 w-4" />}>
              Light sensor (higher is brighter)
            </CardTitle>
            <div className="h-48" role="img" aria-label="Light sensor history">
              {rows.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={rows}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    {xAxis}
                    <YAxis width={40} {...axis} />
                    {tooltip}
                    <Line
                      type="monotone"
                      dataKey="light"
                      name="Light sensor"
                      stroke="var(--chart-3)"
                      strokeWidth={2}
                      dot={false}
                      connectNulls={false}
                      isAnimationActive={animate}
                    />
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                empty
              )}
            </div>
          </Card>
        </div>
      </div>
    </section>
  );
}
