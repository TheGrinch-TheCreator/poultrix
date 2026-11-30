import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ChevronRight, Droplets, Sun, Thermometer } from "lucide-react";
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
import { Card, CardTitle, PageHeader } from "@/components/poultrix/ui";
import { authorizedFetch, piErrorMessage } from "@/lib/pi-client";
import { sameStage, stageName, useHardware } from "@/lib/live-hardware";

export const Route = createFileRoute("/history")({
  head: () => ({
    meta: [
      { title: "History — POULTRIX" },
      {
        name: "description",
        content:
          "What the farm recorded: temperature, humidity and light, feeding, camera checks and controller events.",
      },
    ],
  }),
  component: HistoryPage,
});

type Env = {
  id: number;
  recorded_at: string;
  temperature_c: number | null;
  humidity_pct: number | null;
  light_raw: number | null;
};
type AICheck = {
  id: number;
  recorded_at: string;
  detected_stage: string | null;
  confidence_pct: number | null;
  status: string | null;
  source?: string | null;
};
type Feed = {
  id: number;
  recorded_at: string;
  gate: number | null;
  event_type: string;
  duration_ms: number | null;
  estimated_dispensed_grams: number | null;
  stage: string | null;
  message: string | null;
};
type SystemEvent = { id: number; recorded_at: string; event_type: string; detail: string | null };
type History = { environment?: Env[]; ai?: AICheck[]; feeding?: Feed[]; system?: SystemEvent[] };

const FARM_TZ = "Asia/Manila";
/** The Pi keeps one reading every 15 s and returns at most this many (app.py _history_query). */
const READINGS_LIMIT = 1500;
const RANGES = [1, 7, 30] as const;

function farmTime(ms: number, withDate: boolean): string {
  return new Date(ms).toLocaleString(undefined, {
    timeZone: FARM_TZ,
    ...(withDate ? { month: "short", day: "numeric" } : {}),
    hour: "numeric",
    minute: "2-digit",
  });
}
function farmDay(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    timeZone: FARM_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}
function farmDayKey(ms: number): string {
  return new Date(ms).toLocaleDateString("en-CA", { timeZone: FARM_TZ });
}

/** Plain wording for a feeding-gate record. */
function feedText(e: Feed): string {
  const gate = e.gate != null ? `Gate ${e.gate}` : "Feeder";
  const grams =
    typeof e.estimated_dispensed_grams === "number"
      ? ` · about ${Math.round(e.estimated_dispensed_grams)} g`
      : "";
  switch (e.event_type.toUpperCase()) {
    case "STARTED":
      return `${gate} opened`;
    case "COMPLETED":
      return `${gate} finished${grams}`;
    case "STOPPED":
      return `${gate} stopped${grams}`;
    case "ERROR":
    case "FAULT":
      return `${gate}: problem${e.message ? ` (${e.message.replace(/^FEED_ERROR:/, "")})` : ""}`;
    default:
      return `${gate}: ${e.event_type.toLowerCase().replaceAll("_", " ")}${grams}`;
  }
}
/** Plain wording for a controller event (BOOT:, PI:, WATCHDOG:, SYSTEM_ERROR:). */
function systemText(e: SystemEvent): string {
  const detail = (e.detail ?? "").trim();
  switch (e.event_type.toUpperCase()) {
    case "BOOT":
      return "Controller started";
    case "PI":
      return /offline/i.test(detail)
        ? "Controller lost contact with the Raspberry Pi (it keeps the climate running)"
        : /online/i.test(detail)
          ? "Controller back in contact with the Raspberry Pi"
          : `Raspberry Pi link: ${detail.toLowerCase()}`;
    case "WATCHDOG":
      return `Controller safety check${detail ? `: ${detail.toLowerCase()}` : ""}`;
    case "SYSTEM_ERROR":
      return `Controller error${detail ? `: ${detail}` : ""}`;
    default:
      return `${e.event_type}${detail ? `: ${detail}` : ""}`;
  }
}

type LogEntry = { at: number; kind: "feed" | "system" | "camera"; text: string; problem?: boolean };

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

function HistoryPage() {
  const animate = useChartAnimation();
  const [days, setDays] = useState<(typeof RANGES)[number]>(1);
  const [data, setData] = useState<History | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { data: hw } = useHardware();
  const flockStage = hw?.stage ?? null;

  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      try {
        const response = await authorizedFetch(`/api/history?days=${days}`);
        const payload = (await response.json()) as History;
        if (active) {
          setData(payload);
          setError("");
          setLoadedAt(Date.now());
        }
      } catch (cause) {
        if (active) setError(piErrorMessage(cause));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [days, attempt]);

  const env = (data?.environment ?? [])
    .map((x) => ({
      t: Date.parse(x.recorded_at),
      temperature: x.temperature_c,
      humidity: x.humidity_pct,
      light: x.light_raw,
    }))
    .filter((x) => Number.isFinite(x.t))
    .sort((a, b) => a.t - b.t);
  const first = env[0]?.t ?? null;
  const last = env[env.length - 1]?.t ?? null;
  const capped = env.length >= READINGS_LIMIT;
  const multiDay = first !== null && last !== null && farmDayKey(first) !== farmDayKey(last);
  const spanText =
    first !== null && last !== null
      ? `Showing ${farmTime(first, multiDay)} – ${farmTime(last, multiDay)} · ${env.length.toLocaleString()} readings`
      : null;

  // Camera checks: real camera checks only. Outside the AI Growth Stage page a
  // detection is named only when it agrees with the flock's confirmed stage.
  const cameraChecks: LogEntry[] = (data?.ai ?? [])
    .filter((x) => x.source !== "bypass_simulation")
    .map((x) => {
      const at = Date.parse(x.recorded_at);
      const agrees = sameStage(x.detected_stage, flockStage);
      const status = String(x.status ?? "").toLowerCase();
      const text =
        status === "error"
          ? "Camera check failed"
          : status === "tie"
            ? "Camera check: no clear stage"
            : status === "low_confidence"
              ? "Camera check: not sure enough to count"
              : agrees
                ? `Camera check matches the current flock stage: ${stageName(x.detected_stage)}${typeof x.confidence_pct === "number" ? ` (${x.confidence_pct.toFixed(0)}% sure)` : ""}`
                : "Camera check: didn't match the current flock stage";
      return { at, kind: "camera" as const, text, problem: status === "error" };
    });
  const log: LogEntry[] = [
    ...(data?.feeding ?? []).map((e) => ({
      at: Date.parse(e.recorded_at),
      kind: "feed" as const,
      text: feedText(e),
      problem: /^(ERROR|FAULT)$/i.test(e.event_type),
    })),
    ...(data?.system ?? []).map((e) => ({
      at: Date.parse(e.recorded_at),
      kind: "system" as const,
      text: systemText(e),
      problem:
        /SYSTEM_ERROR/i.test(e.event_type) ||
        (/^PI$/i.test(e.event_type) && /offline/i.test(e.detail ?? "")),
    })),
    ...cameraChecks,
  ]
    .filter((e) => Number.isFinite(e.at))
    .sort((a, b) => b.at - a.at);
  /** Entries of one kind, grouped by farm day (newest first). */
  const groupByDay = (kind: LogEntry["kind"]) => {
    const days = new Map<string, LogEntry[]>();
    for (const e of log) {
      if (e.kind !== kind) continue;
      const key = farmDayKey(e.at);
      days.set(key, [...(days.get(key) ?? []), e]);
    }
    return days;
  };
  const LOGS: { kind: LogEntry["kind"]; title: string; empty: string; note?: string }[] = [
    {
      kind: "feed",
      title: "Feeding",
      empty: "No feeding recorded for this period.",
      note: "Amounts are estimates from the gate timing.",
    },
    {
      kind: "camera",
      title: "Camera checks",
      empty: "No camera checks recorded for this period.",
      note: "A check's stage is named here only when it matches the flock's current stage.",
    },
    {
      kind: "system",
      title: "Controller",
      empty: "No controller events recorded for this period.",
    },
  ];

  const axis = { stroke: "var(--muted-foreground)", fontSize: 12, tickLine: false } as const;
  const xAxis = (
    <XAxis
      dataKey="t"
      type="number"
      scale="time"
      domain={["dataMin", "dataMax"]}
      tickFormatter={(v: number) => farmTime(v, multiDay)}
      minTickGap={40}
      {...axis}
    />
  );
  const tooltip = (
    <Tooltip
      labelFormatter={(v) => farmTime(Number(v), true)}
      contentStyle={{
        background: "var(--popover)",
        border: "1px solid var(--border)",
        borderRadius: 12,
        color: "var(--popover-foreground)",
      }}
    />
  );
  const emptyChart = (
    <p className="grid h-full place-items-center text-sm text-muted-foreground">
      {loading
        ? "Loading…"
        : error
          ? "Couldn't load the readings."
          : "No readings saved for this period yet."}
    </p>
  );
  const target = hw?.temperatureTarget;

  return (
    <>
      <PageHeader
        title="History"
        subtitle="What the farm recorded: readings, feeding, camera checks and controller events"
      />

      <div
        className="mb-3 flex flex-wrap items-center gap-2"
        role="group"
        aria-label="History range"
      >
        {RANGES.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={days === n}
            onClick={() => setDays(n)}
            className={`min-h-11 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${days === n ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent"}`}
          >
            {n === 1 ? "24 hours" : `${n} days`}
          </button>
        ))}
        {loadedAt && (
          <span className="ml-auto text-xs text-muted-foreground">
            As of {farmTime(loadedAt, false)}
          </span>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-danger/40 bg-danger-soft p-3 text-sm text-foreground"
        >
          Couldn't load the history: {error}
          <button
            type="button"
            onClick={() => setAttempt((v) => v + 1)}
            className="min-h-10 rounded-lg px-2 font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Retry
          </button>
        </p>
      )}

      {spanText && (
        <p className="mb-4 text-sm text-muted-foreground">
          {spanText}.
          {capped && days > 1 ? " Only the most recent readings are available for this range." : ""}
          {capped && days === 1 && last !== null && first !== null && last - first < 23 * 3_600_000
            ? " Only the most recent readings are available."
            : ""}
        </p>
      )}

      <div className="grid gap-5">
        <Card>
          <CardTitle
            icon={<Thermometer className="h-4 w-4" />}
            right={
              <Link
                to="/environment"
                className="-my-2 inline-flex min-h-10 items-center gap-1 rounded-md px-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Climate <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            }
          >
            Temperature (°C)
          </CardTitle>
          <div
            className="h-64"
            role="img"
            aria-label={spanText ? `Temperature, ${spanText}` : "Temperature history"}
          >
            {env.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={env}>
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
              emptyChart
            )}
          </div>
          {target && env.length > 0 && (
            <p className="mt-2 text-xs text-muted-foreground">
              The shaded band is today's target for the current stage ({target.min}–{target.max}{" "}
              °C).
            </p>
          )}
        </Card>
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardTitle icon={<Droplets className="h-4 w-4" />}>Humidity (%)</CardTitle>
            <div className="h-48" role="img" aria-label="Humidity history">
              {env.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={env}>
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
                emptyChart
              )}
            </div>
          </Card>
          <Card>
            <CardTitle icon={<Sun className="h-4 w-4" />}>
              Light sensor (higher is brighter)
            </CardTitle>
            <div className="h-48" role="img" aria-label="Light sensor history">
              {env.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={env}>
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
                emptyChart
              )}
            </div>
          </Card>
        </div>
      </div>

      <section aria-labelledby="log-title" className="mt-6">
        <h2 id="log-title" className="mb-3 text-xl font-bold">
          What happened
        </h2>
        <div className="grid gap-5 lg:grid-cols-2">
          {LOGS.map((logType) => {
            const days = groupByDay(logType.kind);
            return (
              <Card key={logType.kind} className={logType.kind === "system" ? "lg:col-span-2" : ""}>
                <CardTitle>{logType.title}</CardTitle>
                {loading && !data ? (
                  <p className="text-sm text-muted-foreground">Loading…</p>
                ) : days.size === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {error ? "Couldn't load these events." : logType.empty}
                  </p>
                ) : (
                  <div className="space-y-4">
                    {[...days.entries()].map(([key, entries]) => (
                      <div key={key}>
                        <h3 className="font-sans text-xs font-semibold tracking-normal text-muted-foreground">
                          {farmDay(entries[0]!.at)}
                        </h3>
                        <ul className="mt-1 divide-y text-sm">
                          {entries.map((e, i) => (
                            <li
                              key={`${e.at}-${i}`}
                              className="flex items-start justify-between gap-3 py-2"
                            >
                              <span className={e.problem ? "font-medium text-danger-text" : ""}>
                                {e.text}
                              </span>
                              <time
                                className="shrink-0 tabular-nums text-muted-foreground"
                                dateTime={new Date(e.at).toISOString()}
                              >
                                {farmTime(e.at, false)}
                              </time>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                    {logType.note && (
                      <p className="text-xs text-muted-foreground">{logType.note}</p>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      </section>
    </>
  );
}
