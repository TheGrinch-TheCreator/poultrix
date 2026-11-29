// Day-gated stage schedule display (SPEC-stage-schedule.md). Every value
// comes from the Pi's `schedule` object (snapshot → useAI); the day gates
// are never recomputed here.
import { StageBadge } from "@/components/poultrix/ui";
import { stageName, type StageSchedule } from "@/lib/live-hardware";
import type { Stage } from "@/lib/demo-data";

const PHASE_TEXT: Record<StageSchedule["phase"], string> = {
  no_batch_date: "No batch start date",
  stage_unknown: "Waiting for the controller to report the stage",
  starter: "Starter period",
  grower_pre_check: "Grower look-ahead (won't change the stage)",
  grower_check: "Daily Grower check",
  grower: "Grower period",
  finisher_pre_check: "Finisher look-ahead (won't change the stage)",
  finisher_check: "Daily Finisher check",
  complete: "Finisher confirmed",
};

const RESULT_TEXT: Record<string, string> = {
  running: "in progress",
  confirmed: "confirmed",
  not_confirmed: "not confirmed",
};

// Pre-check results (SPEC-stage-schedule §10). A pre-check never names its
// reading: the main app shows only detections that agree with the confirmed stage.
const PRE_CHECK_TEXT: Record<string, string> = {
  running: "pre-check in progress",
  looks_ready: "pre-check: flock looks ready for the next stage",
  not_ready: "pre-check done, stage unchanged",
};

function formatCheckTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const when = new Date(iso);
  return Number.isNaN(when.getTime())
    ? "—"
    : when.toLocaleString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

/** "2026-11-28" → "Nov 28". */
function shortDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function lastAttemptText(schedule: StageSchedule): string | null {
  const attempt = schedule.lastAttempt;
  if (!attempt) return null;
  if (attempt.kind === "pre_check")
    return `${shortDate(attempt.date)}: ${PRE_CHECK_TEXT[attempt.result] ?? attempt.result} (${attempt.cycles} of ${schedule.maxCyclesPerDay} checks)`;
  // Option 2: name the detection only when it agrees with the confirmed stage.
  const detected =
    attempt.detectedStage && attempt.detectedStage === schedule.currentStage
      ? stageName(attempt.detectedStage)
      : null;
  const seen = detected
    ? `${detected}${typeof attempt.confidence === "number" ? ` ${attempt.confidence.toFixed(1)}%` : ""}`
    : "no clear result";
  return `${shortDate(attempt.date)}: ${RESULT_TEXT[attempt.result] ?? attempt.result} (${attempt.cycles} of ${schedule.maxCyclesPerDay} checks; last seen: ${seen})`;
}

/** Day N, phase, next check and overdue notice for the Batch overview card. */
export function BatchDaySummary({
  schedule,
  showDay = true,
}: {
  schedule: StageSchedule | null | undefined;
  /** False when the page already shows "Day N" as its headline. */
  showDay?: boolean;
}) {
  if (!schedule)
    return <p className="mt-4 text-xs text-muted-foreground">Batch schedule unavailable.</p>;
  if (schedule.phase === "no_batch_date")
    return (
      <p className="mt-4 text-sm text-muted-foreground">
        Day 1 hasn't been set yet. It's set in{" "}
        <a
          href="#batch-setup"
          className="font-semibold text-primary underline-offset-4 hover:underline"
        >
          Batch setup
        </a>
        ; the AI checks the stage from day {schedule.fromDay.GROWER}.
      </p>
    );
  const overdue = schedule.overdueDays > 0 ? stageName(schedule.overdueStage) : null;
  const last = lastAttemptText(schedule);
  return (
    <div className="mt-4 space-y-2 text-sm">
      <p>
        {showDay && <span className="mr-2 text-2xl font-bold">Day {schedule.batchDay}</span>}
        <span className="text-muted-foreground">
          {showDay ? "· " : ""}
          {PHASE_TEXT[schedule.phase]}
          {schedule.windowOpen ? " · checking now" : ""}
        </span>
      </p>
      {schedule.phase !== "complete" && schedule.phase !== "stage_unknown" && (
        <p className="text-muted-foreground">
          Next stage check: {formatCheckTime(schedule.nextCheckAt)}
        </p>
      )}
      {overdue && (
        <p role="status" className="rounded-lg border border-warn/40 bg-warn/10 p-2 text-warn-text">
          {overdue} check overdue: not confirmed for {schedule.overdueDays} day
          {schedule.overdueDays === 1 ? "" : "s"}.{last ? ` Last check ${last}.` : ""}
        </p>
      )}
      {!overdue && last && <p className="text-xs text-muted-foreground">Last check {last}.</p>}
    </div>
  );
}

/** Starter → Grower → Finisher with their start days and the current stage. */
export function BatchTimeline({
  schedule,
  current,
}: {
  schedule: StageSchedule | null | undefined;
  current: Stage | null;
}) {
  if (!schedule)
    return <p className="text-sm text-muted-foreground">Batch schedule unavailable.</p>;
  const order: Stage[] = ["Starter", "Grower", "Finisher"];
  const currentIndex = current ? order.indexOf(current) : -1;
  return (
    <>
      <ol className="grid gap-3 sm:grid-cols-3">
        {order.map((stage, index) => {
          const fromDay = schedule.fromDay[stage.toUpperCase() as keyof StageSchedule["fromDay"]];
          const state =
            currentIndex < 0
              ? "—"
              : index < currentIndex
                ? "Done"
                : index === currentIndex
                  ? "Current"
                  : schedule.overdueStage && stageName(schedule.overdueStage) === stage
                    ? "Overdue"
                    : "Upcoming";
          return (
            <li
              key={stage}
              aria-current={index === currentIndex ? "step" : undefined}
              className={`rounded-xl border p-4 ${index === currentIndex ? "border-primary bg-accent/40 ring-1 ring-primary" : "border-border"}`}
            >
              <StageBadge stage={stage} />
              <p className="mt-2 text-sm">From day {fromDay ?? "—"}</p>
              <p
                className={`text-xs ${state === "Overdue" ? "font-semibold text-warn-text" : state === "Current" ? "font-semibold text-foreground" : "text-muted-foreground"}`}
              >
                {state}
              </p>
            </li>
          );
        })}
      </ol>
      <details className="mt-3 text-xs text-muted-foreground">
        <summary className="inline-flex min-h-10 cursor-pointer items-center text-sm font-semibold text-primary">
          How stage checks work
        </summary>
        <p className="mt-1">
          {schedule.preCheckDays?.GROWER && schedule.preCheckDays?.FINISHER
            ? `On day ${schedule.preCheckDays.GROWER} and day ${schedule.preCheckDays.FINISHER} the camera takes a look ahead and tells you if the flock looks ready; it never changes the stage. `
            : ""}
          From day {schedule.fromDay.GROWER} (Grower) and day {schedule.fromDay.FINISHER}{" "}
          (Finisher), the AI checks once a day at {schedule.checkTime} (up to{" "}
          {schedule.maxCyclesPerDay} checks) until the stage is confirmed. The stage only changes
          after {schedule.confirmationsRequired ?? 3} confident checks in a row, and only forward.
          The day alone never changes the stage.
        </p>
      </details>
    </>
  );
}
