import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  CircleOff,
  Clock,
  HelpCircle,
  Info,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import { Card, CardTitle, PageHeader, Pill, type Tone } from "@/components/poultrix/ui";
import { systemLink, useMissedPolls } from "@/components/poultrix/system-status";
import { useOwner } from "@/components/poultrix/use-owner";
import { useAI, useHardware } from "@/lib/live-hardware";
import { usePiEndpoint } from "@/lib/live-endpoints";
import { usePiSnapshot } from "@/lib/pi-snapshot";
import { useLiveAlerts, type LiveAlert } from "@/lib/live-alerts";
import { grams, type WeightPayload, type WeightReading } from "@/lib/live-weights";
import { HEATING_LABEL } from "@/lib/device-labels";

export const Route = createFileRoute("/hardware")({
  head: () => ({
    meta: [
      { title: "System Status — POULTRIX" },
      {
        name: "description",
        content: "Whether each part of the farm system is working, and what to do if not.",
      },
    ],
  }),
  component: SystemStatusPage,
});

type Health = {
  status?: string;
  issues?: string[];
  internet?: boolean;
  arduino?: boolean;
  camera?: boolean;
  aiModel?: boolean;
  dht22?: string | null;
  lastChecked?: string;
};
type Gate = { status?: string };
type Feeding = { connected?: boolean; gates?: Record<string, Gate> };

/** ok = working · off = fine but not running · problem · waiting = can't tell (usually because something upstream is down). */
type Condition = "ok" | "off" | "problem" | "waiting";
type Row = { name: string; detail: string; condition: Condition; word: string };

const FARM_TZ = "Asia/Manila";
const TONE: Record<Condition, Tone> = {
  ok: "ok",
  off: "neutral",
  problem: "danger",
  waiting: "neutral",
};
const ICON = { ok: CheckCircle2, off: CircleOff, problem: AlertTriangle, waiting: HelpCircle };
const SEVERITY_RANK: Record<LiveAlert["severity"], number> = { critical: 0, warning: 1, info: 2 };
const FAN_COUNT = 4;

function clock(ms: number | string | null | undefined): string {
  if (ms == null) return "—";
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleTimeString(undefined, {
    timeZone: FARM_TZ,
    hour: "numeric",
    minute: "2-digit",
  });
}

/** The current value, or the last one while `hold` is true (a single missed update). */
function useLastKnown<T>(value: T | null, hold: boolean): T | null {
  const [last, setLast] = useState<T | null>(value);
  useEffect(() => {
    if (value !== null) setLast(value);
  }, [value]);
  return value ?? (hold ? last : null);
}

function scaleRow(
  name: string,
  reading: WeightReading | null | undefined,
  live: boolean,
  unit: "g" | "kg",
): Row {
  const value = grams(reading);
  if (!live)
    return { name, detail: "Waiting for the controller.", condition: "waiting", word: "Waiting" };
  if (value === null)
    return {
      name,
      detail: reading?.connected === false ? "Not connected." : "No valid reading.",
      condition: "problem",
      word: "Problem",
    };
  const shown = unit === "g" ? `${Math.round(value)} g` : `${(value / 1000).toFixed(1)} kg`;
  const stale = (reading?.missedReadings ?? 0) > 0;
  return {
    name,
    detail: stale ? `${shown} · not responding right now, showing the last reading` : shown,
    condition: stale ? "problem" : "ok",
    word: stale ? "Problem" : "Working",
  };
}

function gateRow(key: string, gate: Gate | undefined, live: boolean): Row {
  const status = gate?.status?.toUpperCase() ?? "";
  const name = `Feeding gate ${key.replace(/^gate/i, "")}`;
  if (!live)
    return { name, detail: "Waiting for the controller.", condition: "waiting", word: "Waiting" };
  if (status === "DISPENSING" || status === "OPEN")
    return { name, detail: "Feeding now.", condition: "ok", word: "Feeding" };
  if (status === "FAULT" || status === "ERROR")
    return {
      name,
      detail: "Reported a fault. Check the gate and its power before the next feeding.",
      condition: "problem",
      word: "Problem",
    };
  if (["COMPLETED", "CLOSED", "IDLE", "STOPPED"].includes(status))
    return { name, detail: "Closed.", condition: "off", word: "Closed" };
  return {
    name,
    detail: "No report since the last restart.",
    condition: "waiting",
    word: "Not reported yet",
  };
}

function SystemStatusPage() {
  const { data: hwNow, error: hwError, errorCode } = useHardware();
  const missedPolls = useMissedPolls();
  const system = systemLink(hwNow, hwError, errorCode, missedPolls);
  const reconnecting = system.state === "reconnecting";
  const { data: aiNow } = useAI();
  const { data: healthNow } = usePiEndpoint<Health>("/api/system/health");
  const { data: weightNow } = usePiEndpoint<WeightPayload>("/api/feeding/weight");
  const { data: feedingNow } = usePiEndpoint<Feeding>("/api/feeding/status");
  // One missed update on mobile data is normal: keep the last values, as the header does.
  const hw = useLastKnown(hwNow, reconnecting);
  const ai = useLastKnown(aiNow, reconnecting);
  const health = useLastKnown(healthNow, reconnecting);
  const weight = useLastKnown(weightNow, reconnecting);
  const feeding = useLastKnown(feedingNow, reconnecting);
  const { updatedAt } = usePiSnapshot();
  const { alerts } = useLiveAlerts();
  const { owner } = useOwner();

  const reachable = !!hw;
  const controller = reachable && hw?.connected === true && health?.arduino !== false;
  const live = controller && hw?.mode?.toLowerCase() === "live";
  const sensorRow = (name: string, value: number | null | undefined, ok: string): Row =>
    !live
      ? { name, detail: "Waiting for the controller.", condition: "waiting", word: "Waiting" }
      : typeof value === "number" && Number.isFinite(value)
        ? { name, detail: ok, condition: "ok", word: "Working" }
        : { name, detail: "Not reporting.", condition: "problem", word: "Problem" };
  const piHealth = (
    value: boolean | undefined,
    okText: string,
    badText: string,
    name: string,
  ): Row =>
    !reachable || !health || value === undefined
      ? { name, detail: "Waiting for the Raspberry Pi.", condition: "waiting", word: "Waiting" }
      : value
        ? { name, detail: okText, condition: "ok", word: "Working" }
        : { name, detail: badText, condition: "problem", word: "Problem" };

  const gateKeys = Object.keys(feeding?.gates ?? {}).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  const groups: {
    title: string;
    rows: Row[];
    link?: { to: "/environment" | "/feeding" | "/ai-stage"; label: string };
  }[] = [
    {
      title: "Connection",
      rows: [
        {
          name: "Raspberry Pi",
          detail: reachable
            ? reconnecting
              ? "Reconnecting… showing the last values."
              : "Reachable."
            : system.label,
          condition: reachable
            ? reconnecting
              ? "waiting"
              : "ok"
            : system.state === "checking"
              ? "waiting"
              : "problem",
          word: reachable
            ? reconnecting
              ? "Reconnecting"
              : "Working"
            : system.state === "checking"
              ? "Checking"
              : "Problem",
        },
        !reachable
          ? {
              name: "Controller",
              detail: "Waiting for the Raspberry Pi.",
              condition: "waiting",
              word: "Waiting",
            }
          : !controller
            ? {
                name: "Controller",
                detail: "The Raspberry Pi can't talk to the climate and feeding controller.",
                condition: "problem",
                word: "Problem",
              }
            : system.state === "connecting"
              ? {
                  name: "Controller",
                  detail: "Connected; waiting for it to see the Raspberry Pi.",
                  condition: "waiting",
                  word: "Connecting",
                }
              : {
                  name: "Controller",
                  detail: "Connected and running the climate automatically.",
                  condition: "ok",
                  word: "Working",
                },
        piHealth(
          health?.internet,
          "Connected.",
          "The Raspberry Pi reports trouble with its internet.",
          "Farm internet",
        ),
      ],
    },
    {
      title: "Sensors",
      link: { to: "/environment", label: "Climate" },
      rows: [
        sensorRow("Temperature and humidity sensor", hw?.temperature, "Reporting."),
        sensorRow("Light sensor", hw?.lightRaw, "Reporting."),
      ],
    },
    {
      title: "Feeding",
      link: { to: "/feeding", label: "Feeding" },
      rows: [
        scaleRow("Hopper scale", weight?.hopper, live, "kg"),
        scaleRow("Trough scale", weight?.trough, live, "g"),
        ...gateKeys.map((key) => gateRow(key, feeding?.gates?.[key], live)),
      ],
    },
    {
      title: "Camera",
      link: { to: "/ai-stage", label: "AI Growth Stage" },
      rows: [
        piHealth(
          health?.camera,
          "Live.",
          "Not responding. Check the camera cable at the Raspberry Pi.",
          "Camera",
        ),
        piHealth(
          health?.aiModel,
          "Ready for stage checks.",
          "Not running; stage checks can't run.",
          "Stage AI",
        ),
      ],
    },
  ];

  const fansOn = controller ? (hw?.fansOn ?? 0) : null;
  const heaterOn = controller ? (hw?.heatersOn ?? 0) > 0 : null;
  const ledOn = controller ? !!hw?.led : null;

  const problems = [...alerts].sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
  );
  const top = problems[0];

  // The answer, matching the header and the Dashboard.
  const line: { tone: Tone; icon: typeof Info; headline: string; detail: string | null } =
    system.state === "checking"
      ? { tone: "neutral", icon: Clock, headline: "Checking the system…", detail: null }
      : system.state === "pi-offline"
        ? {
            tone: "danger",
            icon: WifiOff,
            headline: "Can't reach the farm",
            detail:
              "Check the farm's power and internet. If it stays off, restart the Raspberry Pi.",
          }
        : system.state === "not-approved" || system.state === "signed-out"
          ? { tone: "warn", icon: Info, headline: system.label, detail: system.title }
          : top
            ? {
                tone:
                  top.severity === "critical"
                    ? "danger"
                    : top.severity === "warning"
                      ? "warn"
                      : "info",
                icon: top.severity === "info" ? Info : AlertOctagon,
                headline: top.title,
                detail: top.action,
              }
            : reconnecting
              ? {
                  tone: "warn",
                  icon: RefreshCw,
                  headline: "Reconnecting…",
                  detail: "Showing the last values until the next update.",
                }
              : { tone: "ok", icon: CheckCircle2, headline: "Everything is working", detail: null };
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
    neutral: "text-foreground",
  };
  const LineIcon = line.icon;

  return (
    <>
      <PageHeader
        title="System Status"
        subtitle="Whether each part is working, and what to do if not"
      />

      <section
        aria-label="System status"
        className={`mb-5 flex items-start gap-3 rounded-xl border p-5 ${frame[line.tone]}`}
      >
        <LineIcon className={`mt-1 h-6 w-6 shrink-0 ${ink[line.tone]}`} aria-hidden="true" />
        <div className="min-w-0">
          <p
            aria-live="polite"
            className={`font-display text-2xl font-bold leading-tight ${ink[line.tone]}`}
          >
            {line.headline}
          </p>
          {line.detail && <p className="mt-1 text-sm text-foreground">{line.detail}</p>}
          <p className="mt-1 text-xs text-muted-foreground">Updated {clock(updatedAt)}</p>
        </div>
      </section>

      {problems.length > 0 && (
        <Card className="mb-5">
          <CardTitle>Needs attention</CardTitle>
          <ul className="divide-y">
            {problems.map((a) => (
              <li key={a.id} className="py-3 first:pt-0 last:pb-0">
                <p
                  className={`font-semibold ${a.severity === "critical" ? "text-danger-text" : a.severity === "warning" ? "text-warn-text" : "text-info-text"}`}
                >
                  {a.title}
                </p>
                <p className="mt-0.5 text-sm">{a.description}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  <span className="font-semibold text-foreground">What to do: </span>
                  {a.action}
                </p>
                <div className="mt-1 flex flex-wrap gap-x-4">
                  {a.link && (
                    <Link
                      to={a.link.to}
                      className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {a.link.label} <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  )}
                  {owner && /restart the raspberry pi/i.test(a.action) && (
                    <Link
                      to="/settings"
                      className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Restart in Settings <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {groups.map((group) => (
          <Card key={group.title}>
            <CardTitle
              right={
                group.link ? (
                  <Link
                    to={group.link.to}
                    className="-my-2 inline-flex min-h-10 items-center gap-1 rounded-md px-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {group.link.label} <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                ) : undefined
              }
            >
              {group.title}
            </CardTitle>
            <ul>
              {[...group.rows]
                .sort(
                  (a, b) =>
                    (a.condition === "problem" ? -1 : 0) - (b.condition === "problem" ? -1 : 0),
                )
                .map((row) => {
                  const Icon = ICON[row.condition];
                  return (
                    <li
                      key={row.name}
                      className="flex items-start justify-between gap-3 border-b py-3 last:border-b-0"
                    >
                      <div className="flex min-w-0 items-start gap-3">
                        <Icon
                          className={`mt-0.5 h-4 w-4 shrink-0 ${row.condition === "problem" ? "text-danger-text" : row.condition === "ok" ? "text-ok-text" : "text-muted-foreground"}`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <p className="font-semibold">{row.name}</p>
                          <p className="text-sm text-muted-foreground">{row.detail}</p>
                        </div>
                      </div>
                      <Pill tone={TONE[row.condition]}>{row.word}</Pill>
                    </li>
                  );
                })}
            </ul>
            {group.title === "Sensors" && (
              <div className="mt-3 rounded-xl bg-surface p-3 text-sm">
                <p className="font-semibold">Climate devices</p>
                <p className="text-muted-foreground">
                  {fansOn === null
                    ? "Waiting for the controller."
                    : `${fansOn > 0 ? `${fansOn} of ${FAN_COUNT} fans on` : "Fans off"} · heating ${heaterOn ? "on" : "off"} · light ${ledOn ? "on" : "off"}`}
                </p>
              </div>
            )}
          </Card>
        ))}
      </div>

      <details className="card-surface mt-5 p-5">
        <summary className="flex min-h-10 cursor-pointer items-center font-semibold">
          Technical details
        </summary>
        <p className="mt-3 text-sm text-muted-foreground">
          Relay and gate states are the controller's own reports of what it switched, not a
          measurement of power reaching the device.
        </p>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          {(
            [
              [
                "Controller",
                `Arduino Mega 2560 over USB serial · ${hw?.connected ? "connected" : "not connected"}${hw?.operatingStatus ? ` · ${hw.operatingStatus}` : ""}`,
              ],
              [
                "Pi health",
                `${health?.status ?? "—"}${health?.lastChecked ? ` · checked ${clock(health.lastChecked)}` : ""}`,
              ],
              [
                "Temperature / humidity",
                `DHT22 · ${typeof hw?.temperature === "number" ? `${hw.temperature.toFixed(1)} °C` : "—"} · ${typeof hw?.humidity === "number" ? `${hw.humidity.toFixed(1)} %` : "—"}${health?.dht22 ? ` · ${health.dht22}` : ""}`,
              ],
              ["Light", `LDR · raw ADC ${typeof hw?.lightRaw === "number" ? hw.lightRaw : "—"}`],
              ["Fans", `4 relays · ${fansOn ?? "—"} on`],
              [
                "Heating",
                `${HEATING_LABEL} · one relay, D28 / IN7 · ${heaterOn === null ? "—" : heaterOn ? "on" : "off"}`,
              ],
              ["Light relay", `LED tube · ${ledOn === null ? "—" : ledOn ? "on" : "off"}`],
              [
                "Scales",
                `HX711 · hopper ${weight?.hopper?.status ?? "—"} · trough ${weight?.trough?.status ?? "—"}`,
              ],
              [
                "Feeding gates",
                gateKeys.length
                  ? gateKeys.map((k) => `${k}: ${feeding?.gates?.[k]?.status ?? "—"}`).join(" · ")
                  : "—",
              ],
              ["Camera", "Pi Camera V3"],
              ["Stage AI", `YOLOv8s-cls · ${ai?.status ?? "—"}`],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-lg bg-surface p-3">
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
        {health?.issues && health.issues.length > 0 && (
          <div className="mt-4 text-sm">
            <p className="font-semibold">Issues reported by the Raspberry Pi</p>
            <ul className="mt-1 list-inside list-disc text-muted-foreground">
              {health.issues.map((issue, i) => (
                <li key={i}>{issue}</li>
              ))}
            </ul>
          </div>
        )}
      </details>
    </>
  );
}
