import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Camera } from "lucide-react";
import { BatchSetup, type BatchPlan } from "@/components/poultrix/BatchSetup";
import { FlockCameraPreview } from "@/components/poultrix/FlockCameraPreview";
import { BatchDaySummary, BatchTimeline } from "@/components/poultrix/StageSchedule";
import { systemLink, useMissedPolls } from "@/components/poultrix/system-status";
import { Card, CardTitle, PageHeader, StageBadge } from "@/components/poultrix/ui";
import { agreeingDetection, useAI, useHardware, stageName } from "@/lib/live-hardware";
import { usePiResource } from "@/lib/live-endpoints";
import { useStandards } from "@/lib/standards";
import type { Stage } from "@/lib/demo-data";
import { getMyFarm } from "@/lib/farm-store";

export const Route = createFileRoute("/flock")({
  head: () => ({ meta: [{ title: "Flock — Poultrix" }] }),
  component: FlockPage,
});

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

/** Keeps the last non-null value, so one failed poll doesn't blank the page. */
function useLastKnown<T>(value: T | null): T | null {
  const [last, setLast] = useState<T | null>(value);
  useEffect(() => {
    if (value !== null) setLast(value);
  }, [value]);
  return value ?? last;
}

function FlockPage() {
  // One slow poll for the batch facts. Saving fires "poultrix:feeding-updated",
  // which reloads it once.
  const {
    data: planNow,
    error: planError,
    reload,
  } = usePiResource<BatchPlan>("/feeding/config", 60_000);
  const plan = useLastKnown(planNow);
  // Owner flag comes with the standards info (same 60 s resource Settings uses).
  // Keep the last answer: a failed poll must not turn the owner into a helper.
  const { data: standards, error: standardsError } = useStandards();
  const owner = useLastKnown(standards ? standards.isOwner === true : null);
  const { data: hardware, error: hardwareError, errorCode } = useHardware();
  const { data: ai } = useAI();
  const missedPolls = useMissedPolls();
  const system = systemLink(hardware, hardwareError, errorCode, missedPolls);
  const checking = system.state === "checking";
  const offline = !!planError || system.state === "pi-offline";

  useEffect(() => {
    window.addEventListener("poultrix:feeding-updated", reload);
    return () => window.removeEventListener("poultrix:feeding-updated", reload);
  }, [reload]);

  // If the Pi can't be reached, fall back to the bird count saved with the farm.
  const [savedBirds, setSavedBirds] = useState<number | null>(null);
  useEffect(() => {
    if (plan) return;
    let active = true;
    getMyFarm()
      .then((farm) => {
        if (active && farm && Number.isInteger(farm.bird_count)) setSavedBirds(farm.bird_count);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [plan]);

  const cameraReady = hardware?.camera?.connected === true;
  const stage = stageName(hardware?.stage) as Stage | null;
  const agreeing = agreeingDetection(ai, hardware?.stage);
  const schedule = ai?.schedule;
  const batchDay = typeof schedule?.batchDay === "number" ? schedule.batchDay : null;

  return (
    <>
      <PageHeader title="Flock" subtitle="Your batch: its day, its stage and the birds" />

      {offline && !checking && (
        <p
          role="status"
          className="mb-5 rounded-xl border border-warn/40 bg-warn-soft p-3 text-sm text-foreground"
        >
          Can't reach the farm right now; showing the last known values.
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        {/* 1. The batch's headline: day, stage, next AI check. */}
        <Card className="lg:col-span-2">
          <CardTitle>This batch</CardTitle>
          {checking ? (
            <p className="text-lg font-semibold text-muted-foreground">Checking the farm…</p>
          ) : (
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                  <span className="num text-5xl font-extrabold">
                    {batchDay !== null ? `Day ${batchDay}` : "—"}
                  </span>
                  {stage ? (
                    <StageBadge stage={stage} size="lg" />
                  ) : (
                    <span className="pb-1 text-sm text-muted-foreground">
                      Stage not confirmed yet
                    </span>
                  )}
                </div>
                <BatchDaySummary schedule={schedule} showDay={false} />
              </div>
              {typeof agreeing?.confidence === "number" && (
                <dl className="shrink-0 rounded-xl bg-surface p-3 sm:min-w-44">
                  <dt className="text-xs text-muted-foreground">AI confidence in the stage</dt>
                  <dd className="mt-1 text-lg font-bold tabular-nums">
                    {agreeing.confidence.toFixed(1)}%
                  </dd>
                  {ai?.lastInference && (
                    <dd className="text-xs text-muted-foreground">
                      from the check at {formatTime(ai.lastInference)}
                    </dd>
                  )}
                </dl>
              )}
            </div>
          )}
        </Card>

        {/* 2. A quick look at the birds. */}
        <Card className="flex flex-col overflow-hidden p-0">
          <div className="relative aspect-video bg-black">
            <FlockCameraPreview cameraReady={cameraReady} />
            <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-card/90 px-3 py-1 text-xs font-semibold">
              <span
                className={`h-2 w-2 rounded-full ${cameraReady ? "bg-ok" : checking ? "bg-muted-foreground" : "bg-warn"}`}
                aria-hidden="true"
              />
              <Camera className="h-4 w-4" aria-hidden="true" />
              {cameraReady ? "Live" : checking ? "Connecting…" : "Camera offline"}
            </div>
          </div>
          <div className="mt-auto flex items-center justify-between gap-3 p-4">
            <p className="text-sm text-muted-foreground">A quick look at the birds.</p>
            <Link
              to="/ai-stage"
              className="-my-2 -mr-2 inline-flex min-h-11 shrink-0 items-center rounded-md px-2 text-sm font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              AI Stage →
            </Link>
          </div>
        </Card>
      </div>

      {/* 3. Starter → Grower → Finisher. */}
      <Card className="mt-5">
        <CardTitle>Stage path</CardTitle>
        <BatchTimeline schedule={schedule} current={stage} />
      </Card>

      {/* 4. Birds and day 1: owner setup, or read-only details for helpers. */}
      <div id="batch-setup" className="mt-5 scroll-mt-24">
        <BatchSetup
          plan={plan ?? (savedBirds !== null ? { birdCount: savedBirds } : null)}
          owner={owner}
          ownerCheckFailed={!!standardsError}
          offline={offline}
        />
      </div>
    </>
  );
}
