// Manual (supervised) dispense, shown under Feeding → Advanced. Owner only in
// the UI. Requests: the feeding plan once a minute (compartments come from the
// page's own inventory poll); the dispense job only while one is running.
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { usePiResource } from "@/lib/live-endpoints";
import { piErrorMessage, piFetch } from "@/lib/pi-client";

type AssignedCompartment = {
  id: number;
  feedId: string;
  feed: { name: string; stages: string[] } | null;
};
export type InventoryAssignments = { compartments: AssignedCompartment[] };
type Plan = { targetGrams: number | null };
type Job = {
  status: string;
  targetGrams: number | null;
  measuredGrams: number | null;
  error: string | null;
  compartment: number | null;
  automationCommissioned: boolean;
};

/** Upper limit for one supervised dispense (a session is ~100–300 g for this flock). */
const MAX_MANUAL_GRAMS = 1000;
const JOB_POLL_MS = 3000;

const fmt = (n: number | null | undefined) =>
  n == null ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const running = (job: Job | null) => job?.status === "running" || job?.status === "starting";

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await piFetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await response.json()) as T;
}

export function FeedingPlanner({
  isOwner,
  assignments,
}: {
  manual?: boolean;
  isOwner: boolean | null;
  assignments: InventoryAssignments | null;
}) {
  const { data: plan } = usePiResource<Plan>("/feeding/config", 60_000);
  const [comp, setComp] = useState("1");
  const [grams, setGrams] = useState("");
  const [preview, setPreview] = useState("");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);

  // One look at the job on open; then every 3 s only while a dispense runs.
  const [watching, setWatching] = useState(true);
  useEffect(() => {
    if (!watching) return;
    let active = true;
    const poll = async () => {
      try {
        const response = await piFetch(`/feeding/job`, { cache: "no-store" });
        const next = (await response.json()) as Job;
        if (!active) return;
        setJob(next);
        if (!running(next)) setWatching(false);
      } catch {
        if (active) setWatching(false);
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), JOB_POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [watching]);

  useEffect(() => {
    if (confirming) confirmRef.current?.focus();
  }, [confirming]);

  const target = Number(grams);
  const gramsProblem =
    grams === ""
      ? null
      : !Number.isFinite(target) || target < 1
        ? "Enter at least 1 g."
        : target > MAX_MANUAL_GRAMS
          ? `Enter ${MAX_MANUAL_GRAMS.toLocaleString()} g or less for one dispense.`
          : null;
  const gramsOk = grams !== "" && !gramsProblem;
  const assigned = assignments?.compartments?.find((c) => String(c.id) === comp);
  const isRunning = running(job);

  async function getPreview() {
    setPreview("");
    try {
      const d = await postJson<{
        targetGrams: number;
        compartment: number;
        estimatedSeconds: number;
        stageCompatible: boolean;
      }>(`/feeding/manual/preview`, { compartment: Number(comp), targetGrams: target });
      setPreview(
        `${fmt(d.targetGrams)} g from compartment ${d.compartment} takes about ${fmt(d.estimatedSeconds)} s (estimate). ${d.stageCompatible ? "The feed suits the current stage." : "Warning: this compartment's feed isn't marked for the current stage."}`,
      );
    } catch (cause) {
      setPreview(piErrorMessage(cause));
    }
  }

  async function startDispense() {
    setConfirming(false);
    setBusy(true);
    setMessage(null);
    try {
      await postJson(`/feeding/manual/start`, { compartment: Number(comp), targetGrams: target });
      setMessage({ tone: "ok", text: "Dispensing started. Watch the progress below." });
      setWatching(true);
    } catch (cause) {
      setMessage({ tone: "error", text: piErrorMessage(cause) });
    } finally {
      setBusy(false);
    }
  }

  async function stopDispense() {
    try {
      await piFetch(`/feeding/job/stop`, { method: "POST" });
      setMessage({ tone: "ok", text: "Stop sent. Check that the gates are closed." });
      setWatching(true);
    } catch (cause) {
      setMessage({
        tone: "error",
        text: `${piErrorMessage(cause)} If the gates are still open, use Stop again or switch off the feeder.`,
      });
    }
  }

  if (isOwner === false) {
    return (
      <p className="text-sm text-muted-foreground">
        Only the farm owner can dispense feed by hand.
      </p>
    );
  }
  if (isOwner === null) {
    return <p className="text-sm text-muted-foreground">Checking your account…</p>;
  }

  const inputClass =
    "mt-1 h-12 w-full rounded-lg border bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div>
      <p className="text-sm text-muted-foreground">
        Dispense a set amount from one compartment while someone watches the feeder.
        {typeof plan?.targetGrams === "number" ? ` One session is ${fmt(plan.targetGrams)} g.` : ""}
      </p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium">
          Compartment
          <select value={comp} onChange={(e) => setComp(e.target.value)} className={inputClass}>
            {[1, 2].map((id) => {
              const a = assignments?.compartments?.find((c) => c.id === id);
              return (
                <option key={id} value={String(id)}>
                  Compartment {id} — {a?.feed?.name || "no feed assigned"}
                </option>
              );
            })}
          </select>
          <span className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            <span
              className={`inline-block h-3 w-3 rounded-full ${comp === "1" ? "bg-compartment-1" : "bg-compartment-2"}`}
              aria-hidden="true"
            />
            {assigned?.feed?.name || "Feed not assigned"}
          </span>
        </label>
        <label className="text-sm font-medium">
          Amount (g)
          <input
            type="text"
            inputMode="numeric"
            value={grams}
            onChange={(e) => {
              setGrams(e.target.value.trim());
              setPreview("");
              setConfirming(false);
            }}
            aria-invalid={!!gramsProblem}
            aria-describedby={gramsProblem ? "manual-grams-error" : undefined}
            className={inputClass}
          />
          {gramsProblem && (
            <span id="manual-grams-error" className="mt-1 block text-xs text-danger-text">
              {gramsProblem}
            </span>
          )}
        </label>
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <Button
          variant="outline"
          size="lg"
          className="h-12"
          disabled={!gramsOk}
          onClick={() => void getPreview()}
        >
          How long will it take?
        </Button>
        <Button
          size="lg"
          className="h-12"
          disabled={busy || !gramsOk || isRunning || confirming}
          onClick={() => setConfirming(true)}
        >
          Dispense…
        </Button>
      </div>
      {preview && <p className="mt-2 text-sm">{preview}</p>}

      {confirming && (
        <div
          role="alertdialog"
          aria-label="Confirm dispense"
          className="mt-3 rounded-xl border border-warn/40 bg-warn-soft p-4"
          onKeyDown={(e) => {
            if (e.key === "Escape") setConfirming(false);
          }}
        >
          <p className="text-sm">
            Dispense <strong>{fmt(target)} g</strong> from compartment {comp} now? Make sure the
            gates are clear and someone is watching the feeder.
          </p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <Button
              ref={confirmRef}
              size="lg"
              className="h-12"
              onClick={() => void startDispense()}
            >
              Dispense {fmt(target)} g
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="h-12"
              onClick={() => setConfirming(false)}
            >
              Cancel
            </Button>
          </div>
        </div>
      )}

      <div role="status" className="mt-4 rounded-xl border bg-surface p-4 text-sm">
        <p>
          {isRunning
            ? `Dispensing from compartment ${job?.compartment ?? "—"}…`
            : job?.status
              ? `Feeder: ${job.status === "idle" ? "ready" : job.status}`
              : "Feeder: —"}
        </p>
        {isRunning || job?.measuredGrams != null ? (
          <p className="text-muted-foreground">
            Measured so far: {fmt(job?.measuredGrams)} g of {fmt(job?.targetGrams)} g
          </p>
        ) : null}
        {job?.error && (
          <p role="alert" className="mt-1 text-danger-text">
            {job.error}
          </p>
        )}
      </div>
      {message && (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`mt-2 text-sm ${message.tone === "error" ? "font-medium text-danger-text" : ""}`}
        >
          {message.text}
        </p>
      )}

      {/* Stop sits apart from Dispense so it can't be hit by mistake, and is never disabled. */}
      <div className="mt-6 border-t pt-4">
        <Button
          variant="destructive"
          size="lg"
          className="h-12 w-full sm:w-auto"
          onClick={() => void stopDispense()}
        >
          Stop the gates
        </Button>
        <p className="mt-2 text-xs text-muted-foreground">
          Asks the feeder to close the gates and stop the dispense right away.
        </p>
      </div>
    </div>
  );
}
