import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Camera,
  Cpu,
  Droplets,
  Fan,
  Flame,
  LineChart,
  Lightbulb,
  ScanEye,
  Sun,
  Thermometer,
  Wheat,
} from "lucide-react";
import { Card, CardTitle, Pill } from "@/components/poultrix/ui";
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
import {
  formatWeight,
  formatGrams,
  readingStatus,
  formatReadingTime,
  type WeightPayload,
} from "@/lib/live-weights";
import { HEATING_LABEL } from "@/lib/device-labels";

// The Devices tile is ~100 px wide on phones: show the name, with the
// bulb detail (the label's parenthetical) as a smaller second line.
const HEATING_NAME = HEATING_LABEL.replace(/\s*\(.*\)\s*$/, "");
const HEATING_DETAIL = /\(([^)]*)\)\s*$/.exec(HEATING_LABEL)?.[1];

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
};

function useEndpoint<T>(path: string) {
  // Live parts come from the shared snapshot; the feeding plan is polled every 60 s.
  return usePiEndpoint<T>(path);
}

function Dashboard() {
  const { data: hw, error: hardwareError } = useHardware();
  const { data: ai } = useAI();
  const { data: weight, error: weightError } = useEndpoint<WeightPayload>("/api/feeding/weight");
  const { data: feedingPlan, error: planError } = useEndpoint<FeedingPlan>("/api/feeding/config");

  const connected = hw?.connected === true && !hardwareError;
  const mode = hw?.mode?.toLowerCase();
  const live = connected && mode === "live";
  const temp = live ? hw?.temperature : null;
  const humidity = live ? hw?.humidity : null;
  const rawLight = live ? hw?.lightRaw : null;
  const target = hw?.temperatureTarget;
  const high = typeof temp === "number" && target && temp > target.max;
  const low = typeof temp === "number" && target && temp < target.min;
  const stage = connected ? stageName(hw?.stage) : null;
  const agreeing = agreeingDetection(ai, hw?.stage);
  const detectedStage = agreeing?.stage ?? null;
  const hopper = weight?.hopper;
  const trough = weight?.trough;
  const schedule = ai?.schedule;
  // Confidence: the latest reading if it agrees with the confirmed stage, else
  // the last REAL confident reading that matched it (never computed).
  const lastMatch =
    ai?.lastAgreeingDetection && sameStage(ai.lastAgreeingDetection.stage, hw?.stage)
      ? ai.lastAgreeingDetection
      : null;
  const aiConfidence =
    typeof agreeing?.confidence === "number" && ai?.lastInference
      ? `${agreeing.confidence.toFixed(1)}%`
      : lastMatch
        ? `${lastMatch.confidence.toFixed(1)}%`
        : "—";
  // Last analyzed: when the last scheduled daily AI check ran (not manual camera checks).
  const lastScheduled =
    schedule?.lastAttempt?.startedAt ?? schedule?.lastAttempt?.finishedAt ?? null;
  const nextStage = stageName(schedule?.nextStage);

  return (
    <div className="space-y-5">
      <h1 className="sr-only">Dashboard</h1>
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle
            icon={<ScanEye className="h-4 w-4" />}
            right={<DetailLink to="/ai-stage">AI details →</DetailLink>}
          >
            Confirmed growth stage
          </CardTitle>
          <div className="mt-2 text-5xl font-extrabold">{stage || "—"}</div>
          <p className="mt-2 text-sm text-muted-foreground">
            {stage
              ? "Arduino-confirmed growth stage (restored after restart)"
              : "Waiting for Arduino confirmation"}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="AI confidence" value={aiConfidence} />
            <Stat label="Last analyzed" value={lastScheduled ? formatDate(lastScheduled) : "—"} />
            {schedule && schedule.batchDay !== null && (
              <NextAiCheck schedule={schedule} className="col-span-2 sm:col-span-1" />
            )}
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Latest AI detection: {detectedStage || "—"}. The main stage above comes from Arduino
            confirmation, not an unconfirmed AI prediction.
            {nextStage && schedule?.nextStageFromDay
              ? ` ${nextStage} can be confirmed from day ${schedule.nextStageFromDay}; the AI checks once a day at ${schedule.checkTime}.`
              : ""}
          </p>
        </Card>
        <Card>
          <CardTitle
            icon={<Thermometer className="h-4 w-4" />}
            right={
              <Pill tone={!live || temp == null ? "neutral" : high || low ? "warn" : "ok"}>
                {!live || temp == null
                  ? "No live reading"
                  : high
                    ? "Above target"
                    : low
                      ? "Below target"
                      : "In range"}
              </Pill>
            }
          >
            Temperature
          </CardTitle>
          <div className="num mt-2 text-5xl font-extrabold">{display(temp, "°C")}</div>
          <p className="mt-2 text-sm text-muted-foreground">
            Target: {connected && target ? `${target.min}–${target.max}°C` : "—"}
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Stat
              label="Humidity"
              value={display(humidity, "%")}
              icon={<Droplets className="h-4 w-4" />}
            />
            <Stat
              label="LDR raw"
              value={typeof rawLight === "number" ? String(rawLight) : "—"}
              icon={<Sun className="h-4 w-4" />}
            />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            {!live
              ? "Waiting for the Arduino to report sensor readings."
              : "Readings reported by Arduino sensors."}
          </p>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardTitle
            icon={<Wheat className="h-4 w-4" />}
            right={<DetailLink to="/feeding">Feeding details →</DetailLink>}
          >
            Feed compartments · live monitoring
          </CardTitle>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl bg-surface p-4">
              <div className="text-xs uppercase tracking-wider text-muted-foreground">
                Hopper · calibrated load cell
              </div>
              <div className="num mt-2 text-4xl font-extrabold">{formatWeight(hopper)}</div>
              <p className="mt-2 text-xs text-muted-foreground">
                {weightError ? `Weight API: ${weightError}` : readingStatus(hopper)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{formatReadingTime(hopper)}</p>
              <div className="mt-4 text-xs uppercase tracking-wider text-muted-foreground">
                Trough · calibrated load cell
              </div>
              <div className="num mt-2 text-4xl font-extrabold">{formatGrams(trough)}</div>
              <p className="mt-2 text-xs text-muted-foreground">
                {weightError ? `Weight API: ${weightError}` : readingStatus(trough)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{formatReadingTime(trough)}</p>
              {!hopper && !trough && (
                <p className="mt-2 flex items-start gap-1.5 text-xs text-foreground">
                  <AlertTriangle
                    className="mt-px h-3.5 w-3.5 shrink-0 text-warn-text"
                    aria-hidden="true"
                  />
                  The API has not supplied separate hopper and trough fields. Verify the Raspberry
                  Pi parser before displaying weights.
                </p>
              )}
            </div>
            <NextFeedingTile feedingPlan={feedingPlan} planError={planError} />
          </div>
        </Card>
        <Card>
          <CardTitle
            icon={<Cpu className="h-4 w-4" />}
            right={<DetailLink to="/environment">Environment →</DetailLink>}
          >
            Devices
          </CardTitle>
          <div className="grid grid-cols-3 gap-2">
            <Device
              on={connected && (hw?.fansOn ?? 0) > 0}
              icon={<Fan className="h-5 w-5" />}
              label="Fans"
              value={connected ? `${hw?.fansOn ?? 0}/4 ON` : "—"}
            />
            <Device
              on={connected && (hw?.heatersOn ?? 0) > 0}
              icon={<Flame className="h-5 w-5" />}
              label={HEATING_NAME}
              detail={HEATING_DETAIL}
              value={connected ? `${(hw?.heatersOn ?? 0) > 0 ? 1 : 0}/1 relay ON` : "—"}
            />
            <Device
              on={connected && !!hw?.led}
              icon={<Lightbulb className="h-5 w-5" />}
              label="Light"
              value={connected ? (hw?.led ? "ON" : "OFF") : "—"}
            />
          </div>
          <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
            <Camera className={`h-4 w-4 ${hw?.camera?.connected ? "text-ok-text" : ""}`} /> Camera:{" "}
            <span className={hw?.camera?.connected ? "font-semibold text-ok-text" : ""}>
              {hw?.camera?.connected ? "Connected" : "Unavailable"}
            </span>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Device states are Arduino-reported commands, not independent electrical feedback.
          </p>
        </Card>
      </div>
      <Card>
        <CardTitle
          icon={<LineChart className="h-4 w-4" />}
          right={<DetailLink to="/history">History →</DetailLink>}
        >
          History
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Saved readings from the farm's hardware are on the History &amp; Reports page.
        </p>
      </Card>
    </div>
  );
}

/** "17 h 58 m 12 s" / "1 d 2 h 3 m 4 s" / "58 s" until `iso`; "—" when unknown. */
function countdown(iso: string | null | undefined, now: number): string {
  if (!iso) return "—";
  const ms = new Date(iso).getTime() - now;
  if (!Number.isFinite(ms)) return "—";
  if (ms <= 0) return "Due now";
  const s = Math.floor(ms / 1000),
    d = Math.floor(s / 86400),
    h = Math.floor((s % 86400) / 3600),
    m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return d > 0
    ? `${d} d ${h} h ${m} m ${sec} s`
    : h > 0
      ? `${h} h ${m} m ${sec} s`
      : m > 0
        ? `${m} m ${sec} s`
        : `${sec} s`;
}

/** Ticks once a second; only the countdown components use it, so the rest of the Dashboard doesn't re-render every second. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** "… →" card link with a 24 px minimum touch target (WCAG 2.5.8). */
function DetailLink({
  to,
  children,
}: {
  to: "/ai-stage" | "/feeding" | "/environment" | "/history";
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      className="-my-1 -mr-1.5 inline-flex min-h-6 shrink-0 items-center rounded-md px-1.5 text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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

function NextFeedingTile({
  feedingPlan,
  planError,
}: {
  feedingPlan: FeedingPlan | null | undefined;
  planError: string | null | undefined;
}) {
  const now = useNow();
  const nextFeeding = getNextFeeding(feedingPlan?.times, now);
  const assignedCompartment = feedingPlan?.selectedCompartment;
  const commissioned = feedingPlan?.automationStatus === "COMMISSIONED";
  return (
    <div className="rounded-xl border p-4">
      <div className="text-xs uppercase tracking-wider text-muted-foreground">
        Next scheduled feeding
      </div>
      <div className="num mt-2 text-3xl font-extrabold">{nextFeeding ? nextFeeding.time : "—"}</div>
      <div className="mt-3 text-xs text-muted-foreground">Countdown</div>
      <div className="num mt-1 text-3xl font-bold tabular-nums">
        {nextFeeding ? formatCountdown(nextFeeding.remainingMs) : "—"}
      </div>
      {nextFeeding && (
        <p className="mt-1 text-xs text-muted-foreground">
          {nextFeeding.tomorrow ? "Tomorrow" : "Today"} · device local time
        </p>
      )}
      <div className="mt-4 text-xs uppercase tracking-wider text-muted-foreground">
        Next feeding target
      </div>
      <div className="num mt-1 text-2xl font-bold">
        {nextFeeding &&
        typeof feedingPlan?.targetGrams === "number" &&
        Number.isFinite(feedingPlan.targetGrams) &&
        feedingPlan.targetGrams > 0
          ? `${feedingPlan.targetGrams.toLocaleString(undefined, { maximumFractionDigits: 2 })} g`
          : "—"}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Planned amount per session, based on the saved flock size and confirmed growth stage.
      </p>
      <div className="mt-4 text-xs uppercase tracking-wider text-muted-foreground">
        Assigned feed compartment
      </div>
      <div className="mt-2 flex items-center gap-2">
        {assignedCompartment === 1 || assignedCompartment === 2 ? (
          <>
            {/* Same colors as the Feeding page: compartment 1 green, compartment 2 orange. */}
            <span
              className={`inline-block h-3 w-3 rounded-full ${assignedCompartment === 1 ? "bg-compartment-1" : "bg-compartment-2"}`}
              aria-hidden="true"
            />
            <span
              className={`font-semibold ${assignedCompartment === 1 ? "text-compartment-1-text" : "text-compartment-2-text"}`}
            >
              Compartment {assignedCompartment}
            </span>
          </>
        ) : (
          <span className="text-sm text-muted-foreground">Not assigned</span>
        )}
      </div>
      {planError && (
        <p className="mt-2 text-xs text-danger-text">Feeding plan unavailable: {planError}</p>
      )}
      {!planError && !nextFeeding && (
        <p className="mt-2 text-xs text-muted-foreground">No valid feeding times configured.</p>
      )}
      {feedingPlan && (
        <p className="mt-4 text-xs text-muted-foreground">
          {commissioned
            ? "Times and amount follow the active stage standards. Automatic feeding is switched on the Feeding page."
            : "Schedule preview only. Automatic dispensing is locked until the timed-feed check passes."}
        </p>
      )}
    </div>
  );
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  const time = new Date(value);
  return Number.isNaN(time.getTime())
    ? "—"
    : time.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}
function Stat({
  label,
  value,
  icon,
  className = "",
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
  className?: string | undefined;
}) {
  return (
    <div className={`rounded-xl bg-surface p-3 ${className}`}>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </div>
      <div className="mt-1 break-words text-lg font-bold tabular-nums">{value}</div>
    </div>
  );
}
/** Green icon and tile while the Arduino reports the device on. */
function Device({
  icon,
  label,
  detail,
  value,
  on,
}: {
  icon: React.ReactNode;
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
        {icon}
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

/** Finds the next configured HH:mm slot in the browser's local time zone. */
function getNextFeeding(
  times: string[] | undefined,
  nowMs: number,
): { time: string; remainingMs: number; tomorrow: boolean } | null {
  if (!Array.isArray(times)) return null;
  const now = new Date(nowMs);
  const candidates = times.flatMap((time) => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(time);
    if (!match) return [];
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) return [];
    const next = new Date(now);
    next.setHours(hour, minute, 0, 0);
    if (next.getTime() <= nowMs) next.setDate(next.getDate() + 1);
    return [
      {
        time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
        nextMs: next.getTime(),
      },
    ];
  });
  candidates.sort((a, b) => a.nextMs - b.nextMs);
  const next = candidates[0];
  if (!next) return null;
  return {
    time: next.time,
    remainingMs: Math.max(0, next.nextMs - nowMs),
    tomorrow:
      new Date(next.nextMs).getDate() !== now.getDate() ||
      new Date(next.nextMs).getMonth() !== now.getMonth(),
  };
}
function formatCountdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return [hours, minutes, remainder].map((n) => String(n).padStart(2, "0")).join(":");
}
