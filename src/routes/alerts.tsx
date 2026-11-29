import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { AlertOctagon, AlertTriangle, Check, ChevronRight, Info, Undo2 } from "lucide-react";
import { PageHeader, type Tone } from "@/components/poultrix/ui";
import { usePiResource } from "@/lib/live-endpoints";
import {
  acknowledgeLiveAlert,
  restoreLiveAlert,
  useLiveAlerts,
  type LiveAlert,
} from "@/lib/live-alerts";

export const Route = createFileRoute("/alerts")({
  head: () => ({
    meta: [
      { title: "Alerts — POULTRIX" },
      { name: "description", content: "What needs attention at the farm right now." },
    ],
  }),
  component: AlertsPage,
});

const FARM_TZ = "Asia/Manila";
const SEVERITY: Record<
  LiveAlert["severity"],
  { tone: Tone; icon: typeof Info; label: string; border: string; ink: string; rank: number }
> = {
  critical: {
    tone: "danger",
    icon: AlertOctagon,
    label: "Urgent",
    border: "border-l-danger",
    ink: "text-danger-text",
    rank: 0,
  },
  warning: {
    tone: "warn",
    icon: AlertTriangle,
    label: "Needs a look",
    border: "border-l-warn",
    ink: "text-warn-text",
    rank: 1,
  },
  info: {
    tone: "info",
    icon: Info,
    label: "For your information",
    border: "border-l-info",
    ink: "text-info-text",
    rank: 2,
  },
};
const bySeverity = (a: LiveAlert, b: LiveAlert) =>
  SEVERITY[a.severity].rank - SEVERITY[b.severity].rank;

type FeedAlert = { type: string; message: string; compartment?: number };
const FEED_ALERT_TITLE: Record<string, string> = {
  LOW_FEED: "Feed running low",
  STAGE_MISMATCH: "Feed doesn't suit the current stage",
};

function clock(ms: number | string | null | undefined): string {
  if (ms == null) return "—";
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return "—";
  const today = date.toDateString() === new Date().toDateString();
  return date.toLocaleString(undefined, {
    timeZone: FARM_TZ,
    ...(today ? {} : { month: "short", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

function AlertsPage() {
  const live = useLiveAlerts();
  const {
    alerts,
    acknowledged,
    loading,
    ackError,
    ackInfo,
    isBusy,
    currentUserId,
    since,
    updatedAt,
  } = live;
  const [view, setView] = useState<"active" | "acknowledged">("active");
  const [lastAction, setLastAction] = useState<{ id: string; title: string } | null>(null);
  const [failed, setFailed] = useState<{ id: string; ack: boolean } | null>(null);
  // Stock warnings change slowly: once a minute (the Feeding page shares this resource path).
  const { data: inventory } = usePiResource<{ alerts?: FeedAlert[] }>("/feeding/inventory", 60_000);
  const feedAlerts = Array.isArray(inventory?.alerts) ? inventory.alerts : [];

  const active = [...alerts].sort(bySeverity);
  const done = [...acknowledged].sort(bySeverity);

  async function toggle(alert: LiveAlert, ack: boolean) {
    setFailed(null);
    const ok = ack ? await acknowledgeLiveAlert(alert.id) : await restoreLiveAlert(alert.id);
    if (!ok) setFailed({ id: alert.id, ack });
    else setLastAction(ack ? { id: alert.id, title: alert.title } : null);
  }

  const list = view === "active" ? active : done;

  return (
    <>
      <PageHeader title="Alerts" subtitle="What needs attention at the farm right now" />

      <p role="status" aria-live="polite" className="sr-only">
        {loading
          ? "Checking the farm"
          : active.length === 0
            ? "No active alerts"
            : `${active.length} active alert${active.length === 1 ? "" : "s"}`}
      </p>

      <div className="mb-5 flex flex-wrap items-center gap-2" role="group" aria-label="Show alerts">
        {(
          [
            ["active", `Active (${active.length})`],
            ["acknowledged", `Acknowledged (${done.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={view === key}
            onClick={() => setView(key)}
            className={`min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${view === key ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-accent"}`}
          >
            {label}
          </button>
        ))}
        <span className="ml-auto text-xs text-muted-foreground">Updated {clock(updatedAt)}</span>
      </div>

      {lastAction && view === "active" && (
        <p
          role="status"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border bg-surface p-3 text-sm"
        >
          <span>
            Acknowledged for everyone: <strong>{lastAction.title}</strong>. It rings again if it
            comes back after clearing.
          </span>
          <button
            type="button"
            className="min-h-10 rounded-lg px-2 font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => {
              const alert = done.find((a) => a.id === lastAction.id);
              if (alert) void toggle(alert, false);
              setLastAction(null);
            }}
          >
            Undo
          </button>
        </p>
      )}

      {loading && (
        <div className="card-surface p-8 text-center text-muted-foreground">Checking the farm…</div>
      )}
      {!loading && list.length === 0 && (
        <div className="card-surface p-8 text-center">
          {view === "active" ? (
            <>
              <p className="font-semibold text-ok-text">All clear</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Nothing needs your attention right now.
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">No acknowledged alerts.</p>
          )}
        </div>
      )}

      <div className="space-y-3">
        {list.map((a) => {
          const style = SEVERITY[a.severity];
          const Icon = style.icon;
          const ack = view === "acknowledged";
          const info = ackInfo(a.id);
          const busy = isBusy(a.id);
          const started = since(a.id);
          return (
            <article
              key={a.id}
              aria-labelledby={`alert-${a.id}`}
              className={`card-surface border-l-4 p-5 ${style.border}`}
            >
              <p className={`flex items-center gap-1.5 text-xs font-semibold ${style.ink}`}>
                <Icon className="h-4 w-4" aria-hidden="true" />
                {style.label}
                {started && !ack && (
                  <span className="font-normal text-muted-foreground">
                    · since {clock(started)}
                  </span>
                )}
              </p>
              <h3 id={`alert-${a.id}`} className="mt-2 font-sans text-lg font-bold tracking-normal">
                {a.title}
              </h3>
              <p className="mt-1 text-sm text-foreground">{a.description}</p>
              {a.action && !/^no action needed/i.test(a.action) ? (
                <p className="mt-3 rounded-lg bg-surface p-3 text-sm">
                  <span className="font-semibold">What to do: </span>
                  {a.action}
                </p>
              ) : a.action ? (
                <p className="mt-2 text-sm text-muted-foreground">{a.action}</p>
              ) : null}
              {a.details && (
                <details className="mt-2 text-xs text-muted-foreground">
                  <summary className="inline-flex min-h-8 cursor-pointer items-center">
                    Details
                  </summary>
                  <p className="mt-1">{a.details}</p>
                </details>
              )}
              {ack && info && (
                <p className="mt-3 text-xs text-muted-foreground">
                  Acknowledged{info.by && info.by === currentUserId ? " by you" : ""}
                  {info.at ? ` at ${clock(info.at)}` : ""}. Still happening; it rings again if it
                  comes back after clearing.
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
                {a.link && (
                  <Link
                    to={a.link.to}
                    className="mr-auto inline-flex min-h-11 items-center gap-1 rounded-lg px-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {a.link.label}
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void toggle(a, !ack)}
                  className="inline-flex h-11 items-center gap-2 rounded-lg border border-primary/40 px-4 text-sm font-semibold text-primary transition-colors hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                >
                  {busy ? (
                    "Saving…"
                  ) : ack ? (
                    <>
                      <Undo2 className="h-4 w-4" aria-hidden="true" /> Make active again
                    </>
                  ) : (
                    <>
                      <Check className="h-4 w-4" aria-hidden="true" /> Acknowledge
                    </>
                  )}
                </button>
              </div>
              {failed?.id === a.id && (
                <p role="alert" className="mt-2 text-right text-sm text-danger-text">
                  Couldn't save{ackError ? `: ${ackError}` : ""}.{" "}
                  <button
                    type="button"
                    className="font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => void toggle(a, failed.ack)}
                  >
                    Retry
                  </button>
                </p>
              )}
            </article>
          );
        })}
      </div>

      {feedAlerts.length > 0 && (
        <section className="mt-6 space-y-2" aria-labelledby="stock-alerts">
          <h2 id="stock-alerts" className="text-lg font-bold">
            Feed stock
          </h2>
          {feedAlerts.map((a, i) => (
            <div
              key={`${a.type}-${a.compartment || 0}-${i}`}
              className="card-surface border-l-4 border-l-warn p-4 text-sm"
            >
              <p className="font-semibold">
                {FEED_ALERT_TITLE[a.type] ?? "Feed stock"}
                {a.compartment ? ` · Compartment ${a.compartment}` : ""}
              </p>
              <p className="mt-1 text-muted-foreground">{a.message}</p>
              <Link
                to="/feeding"
                className="mt-2 inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Feeding <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          ))}
        </section>
      )}

      <p className="mt-6 text-xs text-muted-foreground">
        Acknowledging stops the bell for everyone until the problem clears; it doesn't fix it. If
        the same problem comes back later, it rings again.
      </p>
    </>
  );
}
