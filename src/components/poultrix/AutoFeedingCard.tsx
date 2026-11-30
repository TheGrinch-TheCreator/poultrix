// Automatic feeding (SPEC-auto-feeding A4): owner switch, next session and
// today's sessions with reasons. Data from /api/pi/feeding/sessions (30 s).
import { useEffect, useRef, useState } from "react";
import { Card, CardTitle, Pill } from "@/components/poultrix/ui";
import { piErrorMessage, piJson } from "@/lib/pi-client";
import { usePiResource } from "@/lib/live-endpoints";
import { reasonText, type FeedingSessionRecord } from "@/lib/feeding-reasons";

type AutomaticStatus = {
  enabled: boolean;
  commissioned: boolean;
  active: boolean;
  lockedReason: string | null;
  disabledReason: string | null;
  targetGrams: number | null;
  times: string[];
  next: string | null;
  today: FeedingSessionRecord[];
  faultStreak: number;
  fullMarginGrams: number;
  /** top_up: sessions dispense only what the trough lacks for one session. */
  mode?: "rough_check" | "top_up";
  manualRunning?: boolean;
};

type FeedNowResult =
  | { status: "starting"; grams: number; targetGrams: number; troughGrams: number | null }
  | { status: "confirm"; troughGrams: number; targetGrams: number; message: string };

const RESULT_LABEL: Record<FeedingSessionRecord["result"], string> = {
  dispensed: "Fed",
  partial: "Fed (partial)",
  skipped: "Skipped",
  missed: "Missed",
  fault: "Fault",
};

const grams = (value: number | null | undefined) =>
  typeof value === "number" ? `${Math.round(value)} g` : "—";

/** The session amount exactly as the Pi computes it (birds × g/bird/day ÷
 *  sessions, e.g. 117.4 g), not rounded to whole grams; the 2-decimal cap
 *  only hides floating-point noise such as 217.39999. */
const sessionGrams = (value: number | null | undefined) =>
  typeof value === "number"
    ? `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} g`
    : "—";

/** `isOwner`: switching automatic feeding and Feed now are owner actions. */
export function AutoFeedingCard({ isOwner }: { isOwner: boolean | null }) {
  const { data, error, reload } = usePiResource<AutomaticStatus>("/feeding/sessions", 30_000);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // Questions are asked in the card itself, not with window.confirm: a browser can
  // silently block repeated pop-ups, and then Feed now did nothing (owner, 2026-11-28).
  const [question, setQuestion] = useState<{
    text: string;
    yes: string;
    answer: (yes: boolean) => void;
  } | null>(null);
  const ask = (text: string, yes: string) =>
    new Promise<boolean>((resolve) =>
      setQuestion({
        text,
        yes,
        answer: (value) => {
          setQuestion(null);
          resolve(value);
        },
      }),
    );

  // Feed now (owner, 2026-11-26): one session amount while automatic feeding is off.
  async function feedNow() {
    if (!data?.targetGrams) return;
    const topUp = data.mode === "top_up";
    setMessage(null);
    if (
      !(await ask(
        topUp
          ? `Feed now? Poultrix tops the trough up to one session amount (${sessionGrams(data.targetGrams)}) for the confirmed stage.`
          : `Feed now? Poultrix dispenses one session amount (${sessionGrams(data.targetGrams)}) for the confirmed stage, even if the trough still has feed.`,
        "Feed now",
      ))
    )
      return;
    setBusy(true);
    setMessage(null);
    try {
      let result = await piJson<FeedNowResult>("/feeding/feed-now", { body: {} });
      if (result.status === "confirm") {
        // The trough already holds a session: dispense the full amount only if confirmed.
        if (
          !(await ask(
            `${result.message} The trough already has enough for this session. Dispense the full ${sessionGrams(result.targetGrams)} anyway?`,
            `Dispense ${sessionGrams(result.targetGrams)}`,
          ))
        ) {
          setMessage(`Not fed: the trough already has ${grams(result.troughGrams)}.`);
          return;
        }
        result = await piJson<FeedNowResult>("/feeding/feed-now", { body: { full: true } });
      }
      setMessage(
        result.status === "starting" && result.grams < result.targetGrams
          ? `Feeding ${grams(result.grams)} now (the trough already has ${grams(result.troughGrams)})… The result shows under Today when it finishes.`
          : "Feeding now… The result shows under Today when it finishes.",
      );
      reload();
    } catch (cause) {
      setMessage(piErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  // Move keyboard focus to an in-card question as soon as it opens.
  const questionYes = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (question) questionYes.current?.focus();
  }, [question]);

  // While a Feed now runs, check every 3 s until it is recorded (stops by itself).
  const manualRunning = !!data?.manualRunning;
  useEffect(() => {
    if (!manualRunning) return;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [manualRunning, reload]);

  async function setEnabled(enabled: boolean) {
    const prompt = enabled
      ? "Turn automatic feeding on? At each session time Poultrix dispenses the full session amount for the confirmed stage, unless the trough is clearly full."
      : "Turn automatic feeding off?";
    setMessage(null);
    if (!(await ask(prompt, enabled ? "Turn on" : "Turn off"))) return;
    setBusy(true);
    setMessage(null);
    try {
      await piJson("/feeding/automatic", { body: { enabled } });
      reload();
    } catch (cause) {
      setMessage(piErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const state = !data
    ? null
    : data.lockedReason
      ? { tone: "neutral" as const, text: "Locked" }
      : data.active
        ? { tone: "ok" as const, text: "On" }
        : { tone: "warn" as const, text: "Off" };

  return (
    <Card>
      <CardTitle {...(state ? { right: <Pill tone={state.tone}>{state.text}</Pill> } : {})}>
        Automatic feeding
      </CardTitle>
      {error && <p className="text-sm text-danger-text">{error}</p>}
      {data && (
        <>
          <p className="text-sm text-muted-foreground">
            {data.lockedReason
              ? "Locked until the supervised feeding test is passed on the farm."
              : data.active
                ? data.mode === "top_up"
                  ? `Each session tops the trough up to the session amount (${sessionGrams(data.targetGrams)}): it dispenses only what the trough lacks.`
                  : `Each session dispenses the full amount (${sessionGrams(data.targetGrams)}) unless the trough already holds more than ${sessionGrams((data.targetGrams ?? 0) + data.fullMarginGrams)}.`
                : data.disabledReason
                  ? `Off: ${reasonText(data.disabledReason)}.`
                  : "Off."}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-surface p-3">
              <p className="text-xs text-muted-foreground">Session amount</p>
              <p className="mt-1 font-semibold">{sessionGrams(data.targetGrams)}</p>
            </div>
            <div className="rounded-lg bg-surface p-3">
              <p className="text-xs text-muted-foreground">Times</p>
              <p className="mt-1 font-semibold">{data.times.join(" · ") || "—"}</p>
            </div>
            <div className="rounded-lg bg-surface p-3">
              <p className="text-xs text-muted-foreground">Next session</p>
              <p className="mt-1 font-semibold">
                {data.active && data.next
                  ? new Date(data.next).toLocaleString(undefined, {
                      weekday: "short",
                      hour: "numeric",
                      minute: "2-digit",
                    })
                  : "—"}
              </p>
            </div>
          </div>
          {isOwner === false && (
            <p className="mt-4 text-sm text-muted-foreground">
              Only the farm owner can switch automatic feeding or use Feed now.
            </p>
          )}
          {isOwner && (
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              {data.enabled ? (
                <button
                  className="h-12 rounded-lg border px-5 text-sm font-medium disabled:opacity-40 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  disabled={busy || !!question}
                  onClick={() => void setEnabled(false)}
                >
                  Turn off
                </button>
              ) : (
                <button
                  className="h-12 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  disabled={busy || !!question || !!data.lockedReason}
                  onClick={() => void setEnabled(true)}
                >
                  Turn on
                </button>
              )}
              {!data.active && (
                <button
                  className="h-12 rounded-lg border border-primary px-5 text-sm font-semibold text-primary disabled:opacity-40 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  disabled={busy || !!question || manualRunning || !data.targetGrams}
                  onClick={() => void feedNow()}
                >
                  {manualRunning ? "Feeding…" : `Feed now (${sessionGrams(data.targetGrams)})`}
                </button>
              )}
            </div>
          )}
          {question && (
            <div
              role="alertdialog"
              className="mt-3 rounded-xl border border-primary bg-surface p-4"
              onKeyDown={(event) => {
                if (event.key === "Escape") question.answer(false);
              }}
            >
              <p className="text-sm">{question.text}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  ref={questionYes}
                  className="h-12 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => question.answer(true)}
                >
                  {question.yes}
                </button>
                <button
                  className="h-12 rounded-lg border px-5 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => question.answer(false)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
          {message && <p className="mt-2 text-sm">{message}</p>}
          <h3 className="mt-5 text-sm font-semibold">Today</h3>
          {data.today.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">No sessions yet today.</p>
          ) : (
            <ul className="mt-2 divide-y text-sm">
              {data.today.map((session) => (
                <li
                  key={`${session.date}-${session.time}-${session.manual ? session.at : ""}`}
                  className="flex flex-wrap items-baseline justify-between gap-2 py-2"
                >
                  <span className="font-medium tabular-nums">{session.time}</span>
                  <span
                    className={
                      session.result === "fault"
                        ? "text-danger-text"
                        : session.result === "skipped" || session.result === "missed"
                          ? "text-muted-foreground"
                          : ""
                    }
                  >
                    {session.manual ? "Feed now: " : ""}
                    {RESULT_LABEL[session.result]}
                    {session.dispensedGrams ? ` ${grams(session.dispensedGrams)}` : ""}
                  </span>
                  <span className="w-full text-xs text-muted-foreground sm:w-auto">
                    {[
                      reasonText(session.reason),
                      session.check === "low_rise"
                        ? "trough barely rose: check the hopper and gate"
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}
