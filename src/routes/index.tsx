import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  BellOff,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Fan,
  Flame,
  Info,
  Lightbulb,
  LogIn,
  RefreshCw,
  ScanEye,
  Thermometer,
  Wheat,
  WifiOff,
} from "lucide-react";
import { Card, CardTitle, Pill, StageBadge, type Tone } from "@/components/poultrix/ui";
import {
  agreeingDetection,
  sameStage,
  useAI,
  useHardware,
  display,
  stageName,
  type StageSchedule,
} from "@/lib/live-hardware";
import { usePiEndpoint } from "@/lib/live-endpoints";
import { systemLink, useMissedPolls, type SystemLink } from "@/components/poultrix/system-status";
import { useLiveAlerts, type LiveAlert } from "@/lib/live-alerts";
import {
  formatGrams,
  grams,
  readingStatus,
  type WeightPayload,
  type WeightReading,
} from "@/lib/live-weights";
import { HEATING_LABEL } from "@/lib/device-labels";
import type { Stage } from "@/lib/demo-data";

// The Devices tile is ~100 px wide on phones: show the name, with the
// bulb detail (the label's parenthetical) as a smaller second line.
const HEATING_NAME = HEATING_LABEL.replace(/\s*\(.*\)\s*$/, "");
const HEATING_DETAIL = /\(([^)]*)\)\s*$/.exec(HEATING_LABEL)?.[1];

/** The farm's clock: feeding and AI check times are Asia/Manila. */
const FARM_TIME_ZONE = "Asia/Manila";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Dashboard — POULTRIX" },
      { name: "description", content: "Live Poultrix hardware monitoring" },
    ],
  }),
  component: Dashboard,
});

type FeedingPlan = {
  targetGrams?: number | null;
  times?: string[];
  selectedCompartment?: number | null;
  confirmedStage?: string;
  automationStatus?: string;
  /** Owner's automatic-feeding switch (feeding_config.json). */
  automaticEnabled?: boolean;
};

function useEndpoint<T>(path: string) {
  // Live parts come from the shared snapshot; the feeding plan is polled every 60 s.
  return usePiEndpoint<T>(path);
}

function Dashboard() {
  const { data: hw, error: hardwareError, errorCode } = useHardware();
  const missedPolls = useMissedPolls();
  const system = systemLink(hw, hardwareError, errorCode, missedPolls);
  const { data: ai } = useAI();
  const { alerts, acknowledged } = useLiveAlerts();
  const { data: weight, error: weightError } = useEndpoint<WeightPayload>("/api/feeding/weight");
  const { data: feedingPlan, error: planError } = useEndpoint<FeedingPlan>("/api/feeding/config");

  const connected = hw?.connected === true && !hardwareError;
  const mode = hw?.mode?.toLowerCase();
  const live = connected && mode === "live";
  const temp = live ? hw?.temperature : null;
  const humidity = live ? hw?.humidity : null;
  const rawLight = live ? hw?.lightRaw : null;
  const target = connected ? hw?.temperatureTarget : undefined;
  const high = typeof temp === "number" && !!target && temp > target.max;
  const low = typeof temp === "number" && !!target && temp < target.min;
  const inRange = typeof temp === "number" && !!target && !high && !low;
  // Above target is a critical alert, so it reads red here too; below target is a warning.
  const tempTone: Tone = inRange ? "ok" : high ? "danger" : low ? "warn" : "neutral";
  const tempLabel =
    temp == null
      ? system.state === "checking"
        ? "Checking…"
        : "No reading"
      : !target
        ? "No target"
        : high
          ? "Above target"
          : low
            ? "Below target"
            : "In range";
  const stage = connected ? stageName(hw?.stage) : null;
  const agreeing = agreeingDetection(ai, hw?.stage);
  const hopper = weight?.hopper;
  const trough = weight?.trough;
  const schedule = ai?.schedule;
  // Confidence: the latest reading if it agrees with the confirmed stage, else
  // the last REAL confident reading that matched it (never computed). Each is
  // shown with the time of that reading.
  const lastMatch =
    ai?.lastAgreeingDetection && sameStage(ai.lastAgreeingDetection.stage, hw?.stage)
      ? ai.lastAgreeingDetection
      : null;
  const confidence =
    typeof agreeing?.confidence === "number" && ai?.lastInference
      ? { value: agreeing.confidence, at: ai.lastInference }
      : lastMatch
        ? { value: lastMatch.confidence, at: lastMatch.at }
        : null;
  // Last daily check: when the last scheduled daily AI check ran (not manual camera checks).
  const lastScheduled =
    schedule?.lastAttempt?.startedAt ?? schedule?.lastAttempt?.finishedAt ?? null;
  const nextStage = stageName(schedule?.nextStage);
  const batchDay = typeof schedule?.batchDay === "number" ? schedule.batchDay : null;
  const hasNextCheck = !!schedule && schedule.batchDay !== null;

  return (
    <div className="space-y-5">
      <h1 className="sr-only">Dashboard</h1>

      <StatusLine
        system={system}
        alerts={alerts}
        acknowledged={acknowledged}
        climateFine={system.state === "online" && inRange}
        tempOutside={
          high
            ? `${display(temp, " °C")}, above the target`
            : low
              ? `${display(temp, " °C")}, below the target`
              : null
        }
        tempText={inRange ? `${display(temp, " °C")} in range` : null}
        flock={[batchDay !== null ? `Day ${batchDay}` : null, stage].filter(Boolean).join(", ")}
        feedingPlan={feedingPlan}
      />

      {/* Vitals: the readings that change through the day come first. */}
      <div className="grid gap-5 md:grid-cols-3">
        <Card>
          <CardTitle
            icon={<Thermometer className="h-4 w-4" />}
            right={<Pill tone={tempTone}>{tempLabel}</Pill>}
          >
            Temperature
          </CardTitle>
          <div className="num text-4xl font-extrabold">{display(temp, "°C")}</div>
          <p className="mt-2 text-sm text-muted-foreground">
            Target {target ? `${target.min}–${target.max} °C` : "—"}
          </p>
          <p className="mt-3 text-sm text-muted-foreground">
            Humidity{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {display(humidity, "%")}
            </span>
            {" · "}Light sensor{" "}
            <span className="font-semibold text-foreground tabular-nums">
              {typeof rawLight === "number" ? String(rawLight) : "—"}
            </span>
            {typeof rawLight === "number" && <span> (higher is brighter)</span>}
          </p>
          <DetailLink to="/environment" className="mt-3">
            Climate and devices →
          </DetailLink>
        </Card>

        <Card>
          <CardTitle icon={<Wheat className="h-4 w-4" />}>Trough</CardTitle>
          <div className="num text-4xl font-extrabold">{formatGrams(trough)}</div>
          <p className="mt-2 text-sm text-muted-foreground">
            {weightError
              ? "Couldn't load the scale readings. They'll retry shortly."
              : scaleLine(trough)}
          </p>
          <p className="mt-3 text-sm text-muted-foreground">
            Hopper{" "}
            <span className="font-semibold text-foreground tabular-nums">{formatKg(hopper)}</span>
            {hopper && !weightError && scaleProblem(hopper) ? ` · ${scaleProblem(hopper)}` : ""}
          </p>
          <DetailLink to="/feeding" className="mt-3">
            Feeding details →
          </DetailLink>
        </Card>

        <NextFeedingCard feedingPlan={feedingPlan} planError={planError} />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle
            icon={<ScanEye className="h-4 w-4" />}
            right={<DetailLink to="/ai-stage">AI details →</DetailLink>}
          >
            Growth stage
          </CardTitle>
          <div className="flex flex-wrap items-center gap-3">
            {stage ? (
              <StageBadge stage={stage as Stage} size="lg" />
            ) : (
              <span className="text-lg font-semibold text-muted-foreground">
                {connected ? "Not confirmed yet" : "—"}
              </span>
            )}
          </div>
          <div className={`mt-4 grid grid-cols-2 gap-3 ${hasNextCheck ? "sm:grid-cols-3" : ""}`}>
            <Stat
              label="AI confidence"
              value={confidence ? `${confidence.value.toFixed(1)}%` : "—"}
              sub={confidence ? `from the check at ${formatTime(confidence.at)}` : undefined}
            />
            <Stat
              label="Last daily check"
              value={lastScheduled ? formatTime(lastScheduled) : "—"}
            />
            {hasNextCheck && schedule && (
              <NextAiCheck schedule={schedule} className="col-span-2 sm:col-span-1" />
            )}
          </div>
          {nextStage && schedule?.nextStageFromDay ? (
            <p className="mt-3 text-sm text-muted-foreground">
              {nextStage} can be confirmed from day {schedule.nextStageFromDay}. The camera checks
              once a day at {formatClock(schedule.checkTime)}.
            </p>
          ) : null}
        </Card>

        <Card>
          <CardTitle icon={<Cpu className="h-4 w-4" />}>Devices</CardTitle>
          <div className="grid grid-cols-3 gap-2">
            <Device
              on={connected && (hw?.fansOn ?? 0) > 0}
              icon={<Fan className="h-5 w-5" />}
              motion="device-spin"
              label="Fans"
              value={!connected ? "—" : (hw?.fansOn ?? 0) > 0 ? `${hw?.fansOn} of 4 on` : "Off"}
            />
            <Device
              on={connected && (hw?.heatersOn ?? 0) > 0}
              icon={<FireIcon on={connected && (hw?.heatersOn ?? 0) > 0} />}
              label={HEATING_NAME}
              detail={HEATING_DETAIL}
              value={!connected ? "—" : (hw?.heatersOn ?? 0) > 0 ? "On" : "Off"}
            />
            <Device
              on={connected && !!hw?.led}
              icon={<BulbIcon on={connected && !!hw?.led} />}
              label="Light"
              value={!connected ? "—" : hw?.led ? "On" : "Off"}
            />
          </div>
          <div className="mt-4 flex items-center gap-2 text-sm">
            <Camera
              className={`h-4 w-4 ${!connected ? "text-muted-foreground" : hw?.camera?.connected ? "text-ok-text" : "text-warn-text"}`}
              aria-hidden="true"
            />
            <span className="text-muted-foreground">Camera</span>
            <span
              className={
                !connected
                  ? "text-muted-foreground"
                  : hw?.camera?.connected
                    ? "font-semibold text-ok-text"
                    : "font-semibold text-warn-text"
              }
            >
              {!connected ? "—" : hw?.camera?.connected ? "Connected" : "Unavailable"}
            </span>
          </div>
        </Card>
      </div>
    </div>
  );
}

const SEVERITY_RANK: Record<LiveAlert["severity"], number> = { critical: 0, warning: 1, info: 2 };

/** The alert's own farm-language wording (live-alerts.ts is the single source). */
function plainAlert(alert: LiveAlert): { title: string; detail: string } {
  return { title: alert.title, detail: alert.description };
}
function topAlert(list: LiveAlert[]): LiveAlert | undefined {
  return [...list].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity])[0];
}

/**
 * The at-a-glance answer: "is the flock fine, and does anything need me?"
 * Built only from data the page already has (snapshot + alerts), no new requests.
 * "Flock is fine" appears only when the header would say Online and the
 * temperature is live and inside its target, with no warning or critical
 * alert active (acknowledged or not). Acknowledged good news doesn't block it.
 */
function StatusLine({
  system,
  alerts,
  acknowledged,
  climateFine,
  tempOutside,
  tempText,
  flock,
  feedingPlan,
}: {
  system: SystemLink;
  alerts: LiveAlert[];
  acknowledged: LiveAlert[];
  climateFine: boolean;
  /** A live temperature outside its target that hasn't been out long enough to alert yet. */
  tempOutside: string | null;
  tempText: string | null;
  flock: string;
  feedingPlan: FeedingPlan | null | undefined;
}) {
  const now = useNow();
  const next = getNextFeeding(feedingPlan?.times, now);
  const automaticOff = feedingPlan?.automaticEnabled === false;
  const top = topAlert(alerts);
  const ackedSerious = topAlert(acknowledged.filter((a) => a.severity !== "info"));
  const ackedNews = topAlert(acknowledged.filter((a) => a.severity === "info"));

  let tone: Tone;
  let icon: ReactNode;
  let headline: string;
  let detail: string | null = null;
  let note: string | null = null;
  let link: { to: "/alerts" | "/login" | "/profile"; label: string } | null = null;

  if (system.state === "checking") {
    tone = "neutral";
    icon = <Clock className="h-6 w-6" aria-hidden="true" />;
    headline = "Checking the farm…";
  } else if (system.state === "not-approved") {
    tone = "warn";
    icon = <LogIn className="h-6 w-6" aria-hidden="true" />;
    headline = "This account isn't approved yet";
    detail = "Ask the farm owner to add your email. To use a different account, sign out first.";
    link = { to: "/profile", label: "Sign out" };
  } else if (system.state === "signed-out") {
    tone = "warn";
    icon = <LogIn className="h-6 w-6" aria-hidden="true" />;
    headline = "You're signed out";
    detail = "Sign in again to see the farm.";
    link = { to: "/login", label: "Sign in" };
  } else if (system.state === "reconnecting") {
    tone = "warn";
    icon = <RefreshCw className="h-6 w-6" aria-hidden="true" />;
    headline = "Reconnecting…";
    detail = "The last update didn't reach the farm. Trying again.";
  } else if (system.state === "pi-offline") {
    tone = "danger";
    icon = <WifiOff className="h-6 w-6" aria-hidden="true" />;
    headline = "Can't reach the farm right now";
    detail =
      "Readings will return when it answers. If this lasts, check the farm's power and internet.";
  } else if (top) {
    const plain = plainAlert(top);
    tone = top.severity === "critical" ? "danger" : top.severity === "warning" ? "warn" : "info";
    icon =
      top.severity === "info" ? (
        <Info className="h-6 w-6" aria-hidden="true" />
      ) : (
        <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      );
    headline = plain.title;
    detail = plain.detail;
    link = {
      to: "/alerts",
      label: alerts.length === 1 ? "View alert" : `View ${alerts.length} alerts`,
    };
  } else if (ackedSerious) {
    // Known, still happening: quiet, but never "fine".
    tone = "neutral";
    icon = <BellOff className="h-6 w-6" aria-hidden="true" />;
    headline = `Acknowledged: ${plainAlert(ackedSerious).title}`;
    detail = "Still happening. It won't ring the bell again.";
    link = { to: "/alerts", label: "View alerts" };
  } else if (system.state === "arduino-offline") {
    tone = "danger";
    icon = <AlertTriangle className="h-6 w-6" aria-hidden="true" />;
    headline = "Controller not connected";
    detail = "Live readings stop until the Arduino reconnects to the Raspberry Pi.";
  } else if (system.state === "connecting") {
    tone = "neutral";
    icon = <RefreshCw className="h-6 w-6" aria-hidden="true" />;
    headline = "Connecting to the controller…";
    detail = "The Arduino is connected and waiting for the Raspberry Pi's signal.";
  } else if (tempOutside) {
    tone = "warn";
    icon = <AlertTriangle className="h-6 w-6" aria-hidden="true" />;
    headline = "Watching the temperature";
    detail = `${tempOutside}. An alert follows if it stays there.`;
  } else if (!climateFine) {
    tone = "neutral";
    icon = <Clock className="h-6 w-6" aria-hidden="true" />;
    headline = "Waiting for a temperature reading";
    detail = "The flock's status shows once the controller reports a live temperature.";
  } else {
    tone = "ok";
    icon = <CheckCircle2 className="h-6 w-6" aria-hidden="true" />;
    headline = flock ? `Flock is fine · ${flock}` : "Flock is fine";
    detail =
      [
        tempText,
        automaticOff
          ? "automatic feeding off"
          : next
            ? `next feed ${formatClock(next.time)}`
            : null,
      ]
        .filter(Boolean)
        .join(" · ") || null;
    if (ackedNews) note = `Noted: ${plainAlert(ackedNews).title}`;
  }

  const frame: Record<Tone, string> = {
    ok: "border-ok/30 bg-ok-soft",
    warn: "border-warn/40 bg-warn-soft",
    danger: "border-danger/40 bg-danger-soft",
    info: "border-info/30 bg-info-soft",
    neutral: "bg-surface",
  };
  const ink: Record<Tone, string> = {
    ok: "text-ok-text",
    warn: "text-warn-text",
    danger: "text-danger-text",
    info: "text-info-text",
    neutral: "text-muted-foreground",
  };

  return (
    <section
      aria-label="Farm status"
      className={`flex flex-col gap-4 rounded-xl border p-5 sm:flex-row sm:items-center sm:justify-between ${frame[tone]}`}
    >
      {/* Only the headline is announced, so live readings in the detail don't chatter. */}
      <p className="sr-only" aria-live="polite">
        {headline}
      </p>
      <div className="flex min-w-0 items-start gap-3">
        <span className={`mt-1 shrink-0 ${ink[tone]}`}>{icon}</span>
        <div className="min-w-0">
          <p
            aria-hidden="true"
            className={`font-display text-2xl font-bold leading-tight tracking-tight sm:text-3xl ${tone === "neutral" ? "text-foreground" : ink[tone]}`}
          >
            {headline}
          </p>
          {detail && <p className="mt-1 text-sm text-foreground sm:text-base">{detail}</p>}
          {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
        </div>
      </div>
      {link && (
        <Link
          to={link.to}
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg border bg-card px-4 text-sm font-semibold text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {link.label}
        </Link>
      )}
    </section>
  );
}

/** Farmer-facing scale status; null when the reading is fine. */
function scaleProblem(reading?: WeightReading | null): string | null {
  if (!reading) return "not reported";
  if (reading.connected === false) return "scale disconnected";
  if (grams(reading) === null) return readingStatus(reading).toLowerCase();
  if ((reading.missedReadings ?? 0) > 0) return "scale not responding, showing last reading";
  if (reading.estimated) return "estimated";
  return null;
}
function scaleLine(reading?: WeightReading | null): string {
  if (!reading) return "No scale reading yet.";
  const problem = scaleProblem(reading);
  const at = reading.updatedAt ? formatTime(reading.updatedAt) : null;
  if (problem)
    return `${problem.charAt(0).toUpperCase()}${problem.slice(1)}${at ? ` · ${at}` : ""}`;
  return at ? `Updated ${at}` : "Update time unavailable";
}
/** Hopper in kg with one decimal (the scale isn't gram-precise at kilogram loads). */
function formatKg(reading?: WeightReading | null): string {
  const value = grams(reading);
  return value === null ? "—" : `${(value / 1000).toFixed(1)} kg`;
}

/** "17 h 58 m" / "1 d 2 h" / "12 m" until `iso`; "—" when unknown. Minute resolution keeps the page calm. */
function countdown(iso: string | null | undefined, now: number): string {
  if (!iso) return "—";
  const ms = new Date(iso).getTime() - now;
  if (!Number.isFinite(ms)) return "—";
  if (ms <= 0) return "Due now";
  return duration(ms);
}
function duration(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60000));
  const d = Math.floor(minutes / 1440),
    h = Math.floor((minutes % 1440) / 60),
    m = minutes % 60;
  return d > 0 ? `${d} d ${h} h` : h > 0 ? `${h} h ${m} m` : `${m} m`;
}

/** Re-renders the countdowns every 15 s (they show minutes); the rest of the page doesn't tick. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** "… →" card link with a 24 px minimum touch target (WCAG 2.5.8). */
function DetailLink({
  to,
  children,
  className = "",
}: {
  to: "/ai-stage" | "/feeding" | "/environment";
  children: ReactNode;
  className?: string | undefined;
}) {
  return (
    <Link
      to={to}
      className={`-mx-2 -my-2 inline-flex min-h-10 shrink-0 items-center rounded-md px-2 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
    >
      {children}
    </Link>
  );
}

function NextAiCheck({
  schedule,
  className,
}: {
  schedule: StageSchedule;
  className?: string | undefined;
}) {
  const now = useNow();
  return (
    <Stat
      label="Next AI check"
      value={schedule.windowOpen ? "Checking now" : countdown(schedule.nextCheckAt, now)}
      className={className}
    />
  );
}

function NextFeedingCard({
  feedingPlan,
  planError,
}: {
  feedingPlan: FeedingPlan | null | undefined;
  planError: string | null | undefined;
}) {
  const now = useNow();
  const nextFeeding = getNextFeeding(feedingPlan?.times, now);
  const automaticOff = feedingPlan?.automaticEnabled === false;
  const assignedCompartment = feedingPlan?.selectedCompartment;
  const targetGrams =
    typeof feedingPlan?.targetGrams === "number" &&
    Number.isFinite(feedingPlan.targetGrams) &&
    feedingPlan.targetGrams > 0
      ? feedingPlan.targetGrams
      : null;
  return (
    <Card>
      <CardTitle icon={<Clock className="h-4 w-4" />}>Next feeding</CardTitle>
      <div className="num text-4xl font-extrabold">
        {automaticOff ? "Off" : nextFeeding ? formatClock(nextFeeding.time) : "—"}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {planError
          ? "Couldn't load the feeding plan. It'll retry shortly."
          : automaticOff
            ? "Automatic feeding is switched off."
            : nextFeeding
              ? `${nextFeeding.tomorrow ? "Tomorrow" : "Today"} · in ${duration(nextFeeding.remainingMs)}`
              : "No feeding times set."}
      </p>
      <p className="mt-3 text-sm text-muted-foreground">
        Amount{" "}
        <span className="font-semibold text-foreground tabular-nums">
          {targetGrams !== null
            ? `${targetGrams.toLocaleString(undefined, { maximumFractionDigits: 2 })} g`
            : "—"}
        </span>
        {" · "}
        {assignedCompartment === 1 || assignedCompartment === 2 ? (
          <span className="inline-flex items-center gap-1.5">
            {/* Same colors as the Feeding page: compartment 1 green, compartment 2 orange. */}
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${assignedCompartment === 1 ? "bg-compartment-1" : "bg-compartment-2"}`}
              aria-hidden="true"
            />
            <span
              className={`font-semibold ${assignedCompartment === 1 ? "text-compartment-1-text" : "text-compartment-2-text"}`}
            >
              Compartment {assignedCompartment}
            </span>
          </span>
        ) : (
          "No compartment assigned"
        )}
      </p>
      {feedingPlan && feedingPlan.automationStatus !== "COMMISSIONED" && (
        <p className="mt-3 text-xs text-muted-foreground">
          Automatic feeding stays locked until the feeder has been tested on this farm.
        </p>
      )}
    </Card>
  );
}

/** "14:00" → "2:00 PM" (a farm clock time, shown as written). */
function formatClock(hhmm: string | null | undefined): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm ?? "");
  if (!match) return hhmm || "—";
  const d = new Date(2000, 0, 1, Number(match[1]), Number(match[2]));
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}
/** "10:42 AM" today, "Nov 28, 10:42 AM" otherwise. */
function formatTime(value: string): string {
  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return "—";
  const sameDay = time.toDateString() === new Date().toDateString();
  return time.toLocaleString(
    undefined,
    sameDay
      ? { hour: "numeric", minute: "2-digit" }
      : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" },
  );
}
function Stat({
  label,
  value,
  sub,
  className = "",
}: {
  label: string;
  value: string;
  sub?: string | undefined;
  className?: string | undefined;
}) {
  return (
    <div className={`rounded-xl bg-surface p-3 ${className}`}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 break-words text-lg font-bold tabular-nums">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
/** Green icon and tile while the Arduino reports the device on. */
/** Heater icon: the same outline flame as when off, flickering like a real
 *  fire when on (the flame stretches and leans from its base, a small inner
 *  flame flickers faster, a spark rises off the tip). */
function FireIcon({ on }: { on: boolean }) {
  if (!on) return <Flame className="h-5 w-5" />;
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 overflow-visible"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path
        className="fire-outer"
        d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"
      />
      <path
        className="fire-inner"
        strokeWidth={1.5}
        d="M12 18.5a1.8 1.8 0 0 1-1.8-1.8c0-1.2.9-1.9 1.8-3.2.9 1.3 1.8 2 1.8 3.2a1.8 1.8 0 0 1-1.8 1.8z"
      />
      <circle className="fire-spark" cx="16" cy="4" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

// Rays above and beside the bulb: straight up, the two diagonals, the two sides.
const RAY_ANGLES = [0, -45, 45, -90, 90];
/** Light icon: the plain bulb when off; rays travel out from it when on. */
function BulbIcon({ on }: { on: boolean }) {
  if (!on) return <Lightbulb className="h-5 w-5" />;
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 overflow-visible"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
      <path d="M9 18h6" />
      <path d="M10 22h4" />
      {RAY_ANGLES.map((angle, i) => (
        <g key={angle} transform={`rotate(${angle} 12 8)`}>
          <line
            className="light-ray"
            x1="12"
            y1="-0.5"
            x2="12"
            y2="-2.5"
            strokeWidth={1.75}
            style={{ animationDelay: `${i * 0.18}s` }}
          />
        </g>
      ))}
    </svg>
  );
}

function Device({
  icon,
  label,
  detail,
  value,
  on,
  motion,
}: {
  icon: React.ReactNode;
  /** Loop played on the icon while the device is on (see styles.css). */
  motion?: "device-spin";
  label: string;
  detail?: string | undefined;
  value: string;
  on: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3 text-center transition-colors ${on ? "border-ok/40 bg-ok-soft" : "bg-surface"}`}
    >
      <div className={`flex justify-center ${on ? "text-ok-text" : "text-muted-foreground"}`}>
        <span aria-hidden="true" className={`inline-flex ${on && motion ? motion : ""}`}>
          {icon}
        </span>
      </div>
      <div className="mt-1 text-xs font-semibold">{label}</div>
      {detail && <div className="text-[11px] leading-tight text-muted-foreground">{detail}</div>}
      <div
        className={`mt-1 text-xs ${on ? "font-semibold text-ok-text" : "text-muted-foreground"}`}
      >
        {value}
      </div>
    </div>
  );
}

/** Minutes since midnight on the farm's clock (Asia/Manila), whatever the viewer's time zone. */
function farmMinutes(nowMs: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: FARM_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(nowMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get("hour") * 60 + get("minute") + get("second") / 60;
}

/** Next configured HH:mm feeding slot on the farm's clock (Asia/Manila). */
function getNextFeeding(
  times: string[] | undefined,
  nowMs: number,
): { time: string; remainingMs: number; tomorrow: boolean } | null {
  if (!Array.isArray(times)) return null;
  const nowMin = farmMinutes(nowMs);
  const candidates = times.flatMap((time) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(time);
    if (!match) return [];
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) return [];
    const slot = hour * 60 + minute;
    const tomorrow = slot <= nowMin;
    return [
      {
        time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
        remainingMs: ((tomorrow ? slot + 1440 : slot) - nowMin) * 60000,
        tomorrow,
      },
    ];
  });
  candidates.sort((a, b) => a.remainingMs - b.remainingMs);
  return candidates[0] ?? null;
}
