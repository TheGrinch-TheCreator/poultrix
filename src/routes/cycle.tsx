import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { Card, CardTitle, PageHeader, StageBadge, stageBar } from "@/components/poultrix/ui";
import { StandardsBadge } from "@/components/poultrix/StandardsBadge";
import { BatchDaySummary } from "@/components/poultrix/StageSchedule";
import { RunningBird } from "@/components/poultrix/RunningBird";
import { systemLink, useMissedPolls } from "@/components/poultrix/system-status";
import { useAI, useHardware, stageName } from "@/lib/live-hardware";
import { usePiResource } from "@/lib/live-endpoints";
import {
  bandLabel,
  STAGE_LABEL,
  STANDARD_STAGES,
  useStandards,
  type StandardStage,
} from "@/lib/standards";
import type { Stage } from "@/lib/demo-data";

export const Route = createFileRoute("/cycle")({
  head: () => ({
    meta: [
      { title: "Growth Cycle — POULTRIX" },
      {
        name: "description",
        content:
          "The stage plan for this batch: days, feed per bird, feeding times and temperature for each stage.",
      },
      { property: "og:title", content: "Growth Cycle — POULTRIX" },
      {
        property: "og:description",
        content:
          "The stage plan for this batch: days, feed per bird, feeding times and temperature for each stage.",
      },
    ],
  }),
  component: CyclePage,
});

/** "14:00" → "2:00 PM" (a farm clock time, shown as written). */
function clockTime(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm);
  if (!match) return hhmm;
  return new Date(2000, 0, 1, Number(match[1]), Number(match[2])).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}
const grams = (value: number) =>
  `${value.toLocaleString(undefined, { maximumFractionDigits: 1 })} g`;
/** Feed per bird per session: 2 decimals (like the Pi's feedPerBirdSessionGrams),
 *  since one bird's share is small (24.6 g ÷ 6 = 4.1 g, 67.1 g ÷ 4 = 16.78 g). */
const perSessionGrams = (value: number) =>
  `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })} g`;

function CyclePage() {
  const { data: hardware, error, errorCode } = useHardware();
  const missedPolls = useMissedPolls();
  const system = systemLink(hardware, error, errorCode, missedPolls);
  const { data: ai } = useAI();
  const { data: standards, error: standardsError } = useStandards();
  // The bird count the Pi feeds for (the same once-a-minute resource Flock and Feeding use).
  const { data: plan } = usePiResource<{ birdCount?: number | null }>("/feeding/config", 60_000);
  const birds =
    typeof plan?.birdCount === "number" && Number.isInteger(plan.birdCount) && plan.birdCount > 0
      ? plan.birdCount
      : null;

  const confirmed = stageName(hardware?.stage) as Stage | null;
  const schedule = ai?.schedule;
  const batchDay = typeof schedule?.batchDay === "number" ? schedule.batchDay : null;

  // Cycle bar from the standards' own stage days; today's marker from the Pi's batch day.
  const lastDay = standards
    ? Math.max(...STANDARD_STAGES.map((s) => standards.stageDays[s].toDay))
    : null;
  const firstDay = standards
    ? Math.min(...STANDARD_STAGES.map((s) => standards.stageDays[s].fromDay))
    : 1;
  const span = lastDay !== null ? lastDay - firstDay + 1 : null;
  const markerPct =
    batchDay !== null && span
      ? Math.min(
          100,
          Math.max(0, ((Math.min(batchDay, lastDay ?? batchDay) - firstDay + 0.5) / span) * 100),
        )
      : null;

  return (
    <>
      <PageHeader
        title="Growth Cycle"
        subtitle="The AI confirms the stage. The batch day decides when it may check."
        right={<StandardsBadge />}
      />

      {/* Where the batch is. */}
      <Card className="mb-5">
        <CardTitle
          right={
            <Link
              to="/flock"
              className="-my-2 inline-flex min-h-10 items-center gap-1 rounded-md px-1 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Flock <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          }
        >
          This batch
        </CardTitle>
        {system.state === "checking" ? (
          <p className="text-muted-foreground">Checking the farm…</p>
        ) : system.state === "pi-offline" ? (
          <p className="text-muted-foreground">Can't reach the farm right now.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
              <span className="num text-4xl font-extrabold">
                {batchDay !== null ? `Day ${batchDay}` : "—"}
              </span>
              {confirmed ? (
                <StageBadge stage={confirmed} size="lg" />
              ) : (
                <span className="pb-1 text-sm text-muted-foreground">Stage not confirmed yet</span>
              )}
            </div>
            <BatchDaySummary schedule={schedule} showDay={false} />
          </>
        )}

        {standards && span && (
          <div className="mt-5">
            {/* The flock's bird (confirmed stage) stands at today's batch day. */}
            {markerPct !== null && confirmed && (
              <div className="relative h-12">
                <RunningBird stage={confirmed} pct={markerPct} />
              </div>
            )}
            <div className="relative">
              <div className="flex h-9 overflow-hidden rounded-full" aria-hidden="true">
                {STANDARD_STAGES.map((s) => {
                  const days = standards.stageDays[s];
                  return (
                    <div
                      key={s}
                      className={`${stageBar[STAGE_LABEL[s] as Stage]} flex min-w-0 items-center justify-center px-1 text-xs font-bold text-primary-foreground`}
                      style={{ flex: days.toDay - days.fromDay + 1 }}
                    >
                      <span className="truncate">{STAGE_LABEL[s]}</span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="mt-2 flex justify-between text-xs tabular-nums text-muted-foreground">
              <span>Day {firstDay}</span>
              {batchDay !== null && (
                <span className="font-semibold text-foreground">Today: day {batchDay}</span>
              )}
              <span>Day {lastDay}</span>
            </div>
            <p className="sr-only">
              {batchDay !== null ? `Today is day ${batchDay} of the batch. ` : ""}
              {STANDARD_STAGES.map(
                (s) =>
                  `${STAGE_LABEL[s]}: days ${standards.stageDays[s].fromDay} to ${standards.stageDays[s].toDay}.`,
              ).join(" ")}
            </p>
          </div>
        )}
      </Card>

      {/* What each stage needs. */}
      <h2 className="mb-3 text-xl font-bold">Stage plan</h2>
      {!standards ? (
        <Card>
          <p className="text-sm text-muted-foreground">
            {standardsError
              ? "Couldn't load the stage standards. They'll retry shortly."
              : "Checking…"}
          </p>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-3">
          {STANDARD_STAGES.map((s: StandardStage) => {
            const name = STAGE_LABEL[s];
            const current = confirmed === name;
            const values = standards.active[s];
            const days = standards.stageDays[s];
            const sessions = values.times.length;
            return (
              <Card key={s} className={current ? "ring-2 ring-primary" : ""}>
                <div aria-current={current ? "step" : undefined}>
                  <div className="flex items-center justify-between gap-2">
                    <StageBadge stage={name as Stage} size="lg" />
                    {current && <span className="text-xs font-bold text-primary">Now</span>}
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground tabular-nums">
                    Days {days.fromDay}–{days.toDay}
                  </p>
                  <dl className="mt-4 space-y-3 text-sm">
                    <div>
                      <dt className="text-xs text-muted-foreground">Feed per bird per day</dt>
                      {values.feedBands.map((band, i) => (
                        <dd key={band.fromDay} className="tabular-nums">
                          <span className="font-semibold">{grams(band.gramsPerBird)}</span>
                          {/* Per bird per session: the day's feed split over the stage's sessions. */}
                          {sessions > 0 && (
                            <span className="text-muted-foreground">
                              {" "}
                              · {perSessionGrams(band.gramsPerBird / sessions)} a session
                            </span>
                          )}
                          {values.feedBands.length > 1 && (
                            <span className="text-muted-foreground">
                              {" "}
                              · {bandLabel(s, i, standards.active, days.toDay)}
                            </span>
                          )}
                          {birds && (
                            <span className="block text-xs text-muted-foreground">
                              {grams(band.gramsPerBird * birds)} a day for {birds} birds
                              {sessions > 0
                                ? ` · ${grams((band.gramsPerBird * birds) / sessions)} a session`
                                : ""}
                            </span>
                          )}
                        </dd>
                      ))}
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">
                        Feeding times ({sessions} a day)
                      </dt>
                      <dd className="tabular-nums">
                        {values.times.map(clockTime).join(" · ") || "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted-foreground">House temperature</dt>
                      <dd className="font-semibold tabular-nums">
                        {values.temperatureMin}–{values.temperatureMax} °C
                      </dd>
                    </div>
                  </dl>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <p className="mt-5 text-sm text-muted-foreground">
        {standards
          ? `These are the ${standards.source === "custom" ? "farm's custom" : "PCARRD"} standards in use. `
          : ""}
        {birds ? "" : "Set the bird count on Flock to see amounts for the whole flock. "}
        Live temperature and devices are on{" "}
        <Link
          to="/environment"
          className="font-semibold text-primary underline-offset-4 hover:underline"
        >
          Climate
        </Link>
        ; feeding is on{" "}
        <Link
          to="/feeding"
          className="font-semibold text-primary underline-offset-4 hover:underline"
        >
          Feeding
        </Link>
        .
      </p>
    </>
  );
}
