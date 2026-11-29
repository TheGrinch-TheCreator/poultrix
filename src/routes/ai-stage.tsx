import { useEffect, useRef, useState, type RefObject } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Camera, CheckCircle2, XCircle } from "lucide-react";
import { Card, CardTitle, Dot, PageHeader, StageBadge, stageBar } from "@/components/poultrix/ui";
import { LiveCameraView } from "@/components/poultrix/LiveCameraView";
import { systemLink, useMissedPolls } from "@/components/poultrix/system-status";
import { sameStage, stageName, useAI, useHardware, type StageSchedule } from "@/lib/live-hardware";
import type { Stage } from "@/lib/demo-data";

export const Route = createFileRoute("/ai-stage")({
  head: () => ({ meta: [{ title: "AI Growth Stage — POULTRIX" }] }),
  component: AIPage,
});

const FARM_TZ = "Asia/Manila";
/** The Pi's rules for a result to count (app.py: AI_MIN_CONFIDENCE, AI_MIN_VALID_FRAMES, AI_MIN_WINNING_VOTE_FRACTION). */
const CONFIDENT_PERCENT = 60;
const MIN_VOTES = 10;
const MIN_MAJORITY = 0.6;
const STAGES: Stage[] = ["Starter", "Grower", "Finisher"];

/** Plain wording for where the stage confirmation stands (ai_state.transitionStatus).
 *  Worded for "the last counted check", never "daily", so it stays true whatever ran it. */
const STAGE_STATUS: Record<string, string> = {
  same_stage: "The last counted check agrees with the flock stage.",
  confirmed: "Confirmed: the stage is being updated.",
  applied: "Confirmed: the flock stage was updated.",
  no_chicken: "The last counted check saw no birds in the picture.",
  low_confidence_or_unknown: "The last counted check wasn't sure enough to count.",
  no_valid_frames: "The last counted check couldn't read any pictures.",
  backward_ignored:
    "The last counted check saw a younger stage: ignored, because stages only move forward.",
  not_allowed_yet:
    "The last counted check saw a stage that can't be confirmed yet on this batch day.",
  window_closed_not_confirmed:
    "Today's checks ended without enough in a row. The camera tries again at the next daily check.",
  window_started: "Today's checks have started.",
  new_batch: "New batch: the stage checks start over.",
  no_batch_date: "No batch start date yet, so stage checks can't start.",
  tie: "The last counted check was a tie: two stages had the same votes.",
  cancelled: "The last check was cancelled.",
};

/** Look-ahead (pre-check) results (schedule.lastAttempt, kind "pre_check"). */
const LOOK_AHEAD: Record<string, string> = {
  running: "The look-ahead check is running.",
  looks_ready: "The look-ahead check thinks the flock looks ready. It doesn't change the stage.",
  not_ready: "The look-ahead check finished: the stage stays as it is.",
};

/** Sending a confirmed stage to the controller (ai_state.hardwareTransitionStatus). */
const CONTROLLER: Record<string, { text: string; ok?: boolean; problem?: boolean }> = {
  sending: { text: "Sending the new stage to the controller…" },
  applied: { text: "The controller is on the new stage.", ok: true },
  ack_timeout: { text: "The controller hasn't confirmed the new stage yet.", problem: true },
  send_failed: { text: "Couldn't reach the controller to change the stage.", problem: true },
  blocked: { text: "The stage change is on hold for now.", problem: true },
};

function farmTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, {
    timeZone: FARM_TZ,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** True while `ref` is on screen, so the live video only streams when you can see it. */
function useOnScreen<T extends Element>(): [RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting), {
      threshold: 0.1,
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, visible];
}

/** The current value, or the last one while `hold` is true (a single missed update). */
function useLastKnown<T>(value: T | null, hold: boolean): T | null {
  const [last, setLast] = useState<T | null>(value);
  useEffect(() => {
    if (value !== null) setLast(value);
  }, [value]);
  return value ?? (hold ? last : null);
}

/** Why the latest result doesn't count, from the same rules the Pi applies. */
function notCountingReason(confidence: number | null, counts: number[]): string {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total > 0 && total < MIN_VOTES) return `fewer than ${MIN_VOTES} usable pictures`;
  if (confidence !== null && confidence < CONFIDENT_PERCENT)
    return `below ${CONFIDENT_PERCENT}% sure`;
  if (total > 0 && Math.max(...counts) / total < MIN_MAJORITY) return "no clear majority";
  return "not sure enough";
}

/** Farm wording for the Pi's AI errors (the raw text stays in the Pi's log). */
function plainAiError(error: string | null | undefined): string | null {
  if (!error) return null;
  if (/no valid ai frames|no valid frames/i.test(error))
    return "The camera couldn't read any pictures.";
  if (/camera/i.test(error)) return "The camera didn't answer.";
  return "Try again in a moment.";
}

/** Farm wording for a Check now that didn't finish. */
function plainCheckError(error: string): string {
  if (/already running|busy|in progress/i.test(error))
    return "Another check was already running. Wait for it to finish, then try again.";
  if (/camera/i.test(error))
    return "The camera didn't answer. Check that it shows Live, then try again.";
  return "The check didn't finish. Try again in a moment.";
}

function stageIndex(stage: Stage | null): number {
  return stage ? STAGES.indexOf(stage) : -1;
}

function differsText(detected: Stage, flock: Stage, schedule: StageSchedule | null | undefined) {
  if (stageIndex(detected) < stageIndex(flock))
    return "It looks younger than your flock, so it doesn't count: stages only move forward.";
  const allowed = schedule?.allowedTargets?.map((s) => s.toUpperCase()) ?? [];
  const fromDay = schedule?.fromDay?.[detected.toUpperCase() as keyof StageSchedule["fromDay"]];
  if (schedule && !allowed.includes(detected.toUpperCase()) && fromDay)
    return `${detected} can't be confirmed before day ${fromDay}.`;
  return `A stage change needs ${schedule?.confirmationsRequired ?? 3} confident checks in a row that agree.`;
}

function AIPage() {
  const { data: aiNow, busy, classify, checkError } = useAI();
  const { data: hwNow, error: hwError, errorCode } = useHardware();
  const missedPolls = useMissedPolls();
  const system = systemLink(hwNow, hwError, errorCode, missedPolls);
  // One missed update on mobile data is normal: keep the last values (and the
  // video) until the farm counts as offline, as the header pill does.
  const reconnecting = system.state === "reconnecting";
  const ai = useLastKnown(aiNow, reconnecting);
  const hw = useLastKnown(hwNow, reconnecting);
  const reachable = !!hw;
  const [videoRef, videoVisible] = useOnScreen<HTMLDivElement>();

  const detected = stageName(ai?.detectedStage) as Stage | null;
  const flock = stageName(hw?.stage) as Stage | null;
  const confidence =
    typeof ai?.confidence === "number" && Number.isFinite(ai.confidence) ? ai.confidence : null;
  const confident = ai?.confident === true;
  const camera = !!hw?.camera?.connected;
  const othersRunning = Boolean(ai?.cycleRunning) && !busy;
  const running = busy || Boolean(ai?.cycleRunning);
  const schedule = ai?.schedule;
  const status = String(ai?.status ?? "");

  // Votes for the latest (or running) 30-second check: always shown on this
  // page, even when they differ from the flock stage (owner, 2026-11-24).
  const record = ai as
    | (typeof ai & {
        lastCycle?: { votes?: Record<string, number>; voteCounts?: Record<string, number> };
        voteCounts?: Record<string, number>;
      })
    | null;
  const votes =
    record?.lastCycle?.votes ?? record?.lastCycle?.voteCounts ?? record?.voteCounts ?? ai?.votes;
  const counts = STAGES.map((name) => {
    const raw = votes?.[name] ?? votes?.[name.toUpperCase()] ?? votes?.[name.toLowerCase()];
    return typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? raw : 0;
  });
  const totalVotes = counts.reduce((sum, value) => sum + value, 0);
  const failedFrames = Number(ai?.failedFrames ?? 0);
  const processed = Number(ai?.framesAnalyzed ?? 0) + failedFrames;
  const expected =
    typeof ai?.framesExpected === "number" && ai.framesExpected > 0 ? ai.framesExpected : 30;

  // The answer, in one of a few honest states.
  const answer: { headline: string; detail: string | null; tone: "ok" | "warn" | "neutral" } =
    !reachable
      ? {
          headline: "—",
          detail:
            system.state === "checking" ? "Checking the farm…" : "Can't reach the farm right now.",
          tone: "neutral",
        }
      : running
        ? { headline: "Checking…", detail: "Looking at the birds for 30 seconds.", tone: "neutral" }
        : status === "error"
          ? {
              headline: "The last check failed",
              detail: checkError ? null : plainAiError(ai?.error),
              tone: "warn",
            }
          : status === "tie"
            ? {
                headline: "Tie: no clear stage",
                detail: "Two stages got the same number of votes.",
                tone: "warn",
              }
            : detected
              ? confident
                ? { headline: detected, detail: "Sure enough", tone: "ok" }
                : {
                    headline: detected,
                    detail: `Doesn't count: ${notCountingReason(confidence, counts)}`,
                    tone: "warn",
                  }
              : { headline: "No result yet", detail: null, tone: "neutral" };

  const transition = String(ai?.transitionStatus ?? "idle");
  const required = ai?.transitionRequired ?? schedule?.confirmationsRequired ?? 3;
  const lastAttempt = schedule?.lastAttempt;
  const lookAhead =
    lastAttempt?.kind === "pre_check" ? (LOOK_AHEAD[lastAttempt.result] ?? null) : null;
  const lookAheadDay = !!schedule?.phase && schedule.phase.endsWith("pre_check");
  const dailyText =
    lookAheadDay && transition === "not_allowed_yet"
      ? "Look-ahead day: the camera is checking whether the flock looks ready. This doesn't change the stage."
      : transition === "pending"
        ? `${ai?.transitionConfirmations ?? 0} of ${required} checks in a row agree so far.`
        : lookAhead && (transition === "idle" || transition === "window_closed_not_confirmed")
          ? lookAhead
          : (STAGE_STATUS[transition] ?? null);
  const controller = CONTROLLER[String(ai?.hardwareTransitionStatus ?? "idle")];
  const lastChange = ai?.lastTransitionResult;

  const checkBlocked = !reachable
    ? "Can't reach the farm right now."
    : !camera
      ? "The camera is offline."
      : null;
  const checkLabel = busy
    ? "Checking…"
    : othersRunning
      ? schedule?.windowOpen
        ? "Daily check running…"
        : "Another check is running…"
      : "Check now";

  return (
    <>
      <PageHeader
        title="AI Growth Stage"
        subtitle="What the camera sees, and how the stage is confirmed"
      />
      {/* Only the answer is announced, not every vote as it counts up. */}
      <p className="sr-only" aria-live="polite">
        {answer.headline === "—"
          ? answer.detail
          : [answer.headline.replace(/[.…]$/, ""), answer.detail].filter(Boolean).join(". ")}
      </p>

      <div className="grid gap-5 lg:grid-cols-5">
        {/* 1. The live picture (kept clear), then the latest result and Check now. */}
        <Card className="overflow-hidden p-0 lg:col-span-3">
          <div ref={videoRef} className="relative aspect-video bg-sidebar">
            {camera ? (
              <LiveCameraView
                enabled={camera && videoVisible}
                alt="Live flock camera"
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="flex h-full items-center justify-center p-6 text-center text-sm text-sidebar-foreground">
                {reachable
                  ? "The camera isn't responding. Checks can't run until it's back; if it stays off, check the camera cable at the Raspberry Pi."
                  : null}
              </div>
            )}
            <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-card/90 px-3 py-1 text-xs font-semibold">
              <Dot tone={camera ? "ok" : "warn"} pulse={camera && videoVisible} />
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              {camera ? "Live" : "Camera offline"}
            </div>
          </div>
          <div className="p-5">
            <div className="mb-5 border-b pb-5">
              <p className="text-xs text-muted-foreground">Latest camera result</p>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                {detected && !running && status !== "tie" && status !== "error" && reachable ? (
                  <span className="inline-flex items-center gap-2.5 font-display text-4xl font-extrabold tracking-tight">
                    <span
                      className={`h-4 w-4 shrink-0 rounded-full ${stageBar[detected]}`}
                      aria-hidden="true"
                    />
                    {detected}
                  </span>
                ) : (
                  <span className="font-display text-2xl font-bold">{answer.headline}</span>
                )}
                {answer.detail && (
                  <span
                    className={`text-sm font-semibold ${answer.tone === "ok" ? "text-ok-text" : answer.tone === "warn" ? "text-warn-text" : "text-muted-foreground"}`}
                  >
                    {answer.detail}
                    {confidence !== null && !running && detected && reachable && (
                      <span className="ml-2 font-normal tabular-nums text-muted-foreground">
                        {confidence.toFixed(1)}%
                      </span>
                    )}
                  </span>
                )}
              </div>
              {ai?.lastInference && reachable && !running && status !== "error" && (
                <p className="mt-1 text-xs text-muted-foreground">
                  From the check at {farmTime(ai.lastInference)}
                </p>
              )}
            </div>
            <button
              type="button"
              disabled={running || !!checkBlocked}
              aria-describedby={checkBlocked ? "check-blocked" : undefined}
              onClick={() => void classify()}
              className="inline-flex h-12 w-full items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {checkLabel}
            </button>
            <p className="mt-2 text-xs text-muted-foreground">
              Takes 30 seconds. The result shows above the button.
            </p>
            {checkBlocked && !running && (
              <p id="check-blocked" className="mt-1 text-sm text-muted-foreground">
                {checkBlocked}
              </p>
            )}
            {checkError && !running && (
              <p role="alert" className="mt-2 text-sm text-danger-text">
                {plainCheckError(checkError)}
              </p>
            )}

            {(totalVotes > 0 || running) && (
              <div className="mt-5 space-y-3">
                {STAGES.map((name, index) => {
                  const value = counts[index] ?? 0;
                  return (
                    <div key={name}>
                      <div className="mb-1 flex justify-between text-sm font-medium">
                        <span>{name}</span>
                        <span className="tabular-nums">{value}</span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`${name} votes`}
                        aria-valuemin={0}
                        aria-valuemax={Math.max(totalVotes, 1)}
                        aria-valuenow={value}
                        className="h-2.5 overflow-hidden rounded-full bg-muted"
                      >
                        <div
                          className={`h-full rounded-full transition-[width] duration-300 ${stageBar[name]}`}
                          style={{ width: `${totalVotes > 0 ? (value / totalVotes) * 100 : 0}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                <div className="rounded-lg bg-surface p-3">
                  <div className="flex justify-between text-sm font-medium">
                    <span>{running ? "Looking at the birds…" : "Pictures in this check"}</span>
                    <span className="tabular-nums">
                      {Math.min(processed, expected)} of {expected}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Pictures checked"
                    aria-valuemin={0}
                    aria-valuemax={expected}
                    aria-valuenow={Math.min(processed, expected)}
                    className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
                  >
                    <div
                      className="h-full bg-primary transition-[width] duration-300"
                      style={{ width: `${Math.min(100, (processed / expected) * 100)}%` }}
                    />
                  </div>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {totalVotes} usable{failedFrames ? ` · ${failedFrames} unreadable` : ""}
                  </p>
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* 2. How it compares with the flock, and the daily progress. */}
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardTitle>Your flock</CardTitle>
            <div>
              {flock ? (
                <StageBadge stage={flock} size="lg" />
              ) : (
                <span className="font-semibold">—</span>
              )}
            </div>
            {detected &&
              flock &&
              reachable &&
              !running &&
              status !== "tie" &&
              status !== "error" && (
                <p className="mt-3 text-sm">
                  {!confident
                    ? `The latest result (${detected}) wasn't sure enough to compare.`
                    : sameStage(detected, flock)
                      ? "The camera matches your flock."
                      : `The camera sees ${detected}. ${differsText(detected, flock, schedule)}`}
                </p>
              )}
          </Card>

          <Card>
            <CardTitle>Stage check progress</CardTitle>
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Next daily check</dt>
                <dd className="mt-0.5 font-semibold">
                  {!schedule ? (
                    "—"
                  ) : schedule.phase === "no_batch_date" ? (
                    <>
                      Set day 1 first on the{" "}
                      <Link to="/flock" className="text-primary underline-offset-4 hover:underline">
                        Flock
                      </Link>{" "}
                      page
                    </>
                  ) : schedule.phase === "complete" ? (
                    "None needed: Finisher is confirmed"
                  ) : schedule.windowOpen ? (
                    ai?.cycleRunning ? (
                      "Checking now"
                    ) : (
                      "Today's checks are under way"
                    )
                  ) : (
                    farmTime(schedule.nextCheckAt)
                  )}
                </dd>
                {schedule && schedule.overdueDays > 0 && schedule.overdueStage && (
                  <dd className="mt-0.5 font-medium text-warn-text">
                    {stageName(schedule.overdueStage)} not confirmed yet: {schedule.overdueDays} day
                    {schedule.overdueDays === 1 ? "" : "s"} past its first check day.
                  </dd>
                )}
                {typeof schedule?.batchDay === "number" && (
                  <dd className="text-muted-foreground">
                    Batch day {schedule.batchDay}
                    {schedule.nextStage && schedule.nextStageFromDay
                      ? ` · ${stageName(schedule.nextStage)} from day ${schedule.nextStageFromDay}`
                      : ""}
                  </dd>
                )}
              </div>
              {dailyText && (
                <div>
                  <dt className="text-xs text-muted-foreground">Latest</dt>
                  <dd className="mt-0.5">{dailyText}</dd>
                </div>
              )}
              {schedule?.readyAlert && dailyText !== LOOK_AHEAD["looks_ready"] && (
                <p className="text-info-text">
                  The look-ahead check thinks the flock looks ready for{" "}
                  {stageName(schedule.readyAlert.stage)}.
                </p>
              )}
              {controller && (
                <p
                  className={`flex items-start gap-2 ${controller.problem ? "text-warn-text" : controller.ok ? "text-ok-text" : ""}`}
                >
                  {controller.ok && (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  {controller.problem && (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {controller.text}
                    {controller.problem ? " If this stays, see System Status." : ""}
                  </span>
                </p>
              )}
              {lastChange && (
                <p className="text-muted-foreground">
                  Last stage change: {stageName(lastChange.from) ?? lastChange.from} →{" "}
                  {stageName(lastChange.to) ?? lastChange.to},{" "}
                  {lastChange.status === "applied" ? "completed" : "not completed"}
                  {lastChange.timestamp ? ` (${farmTime(lastChange.timestamp)})` : ""}.
                </p>
              )}
            </dl>
          </Card>
        </div>
      </div>

      <p className="mt-5 text-sm text-muted-foreground">
        The camera checks the stage once a day at {schedule?.checkTime ?? "10:00"}, from day{" "}
        {schedule?.fromDay?.GROWER ?? "—"} for Grower and day {schedule?.fromDay?.FINISHER ?? "—"}{" "}
        for Finisher. The stage changes only when {required} confident checks in a row agree, and
        only forward. Temperatures for each stage are on the{" "}
        <Link
          to="/environment"
          className="font-semibold text-primary underline-offset-4 hover:underline"
        >
          Climate
        </Link>{" "}
        page.
      </p>

      <details className="card-surface mt-5 p-5">
        <summary className="flex min-h-10 cursor-pointer items-center font-semibold">
          Technical details
        </summary>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          {[
            ["Model", "YOLOv8s-cls image classifier"],
            ["Stages", "Starter, Grower, Finisher"],
            ["Method", `Vote over ${expected} pictures per check`],
            [
              "A result counts when",
              `${CONFIDENT_PERCENT}% sure or more, at least ${MIN_VOTES} usable pictures, and at least ${Math.round(MIN_MAJORITY * 100)}% of the votes for one stage`,
            ],
            ["Runs on", "Raspberry Pi 5"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-lg bg-surface p-3">
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="font-medium">{v}</dd>
            </div>
          ))}
        </dl>
      </details>
    </>
  );
}
