import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/poultrix/ui";
import { piFetch, PiError } from "@/lib/pi-client";
import { refreshSnapshot } from "@/lib/pi-snapshot";

export type BatchPlan = {
  birdCount?: number | null;
  batchStartDate?: string | null;
};

type NewBatch = {
  status?: string;
  batchDay?: number;
  analysis?: string;
};

/** The Pi accepts 1–100,000 birds. */
const MAX_BIRDS = 100_000;
/** A new batch can start up to this many days back (a late entry), never in the future. */
const NEW_BATCH_MAX_DAYS_BACK = 40;

/** A date on the farm's clock (Asia/Manila) as YYYY-MM-DD, `daysBack` days before today. */
function farmDate(daysBack = 0): string {
  const now = new Date(Date.now() - daysBack * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function formatDay(date: string): string {
  const parsed = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
}

function birdsProblem(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return "Enter the number of birds as a whole number.";
  const n = Number(trimmed);
  if (n < 1 || n > MAX_BIRDS) return `Enter a number from 1 to ${MAX_BIRDS.toLocaleString()}.`;
  return null;
}

function failureText(error: unknown, fallback: string): string {
  if (error instanceof PiError) {
    if (error.code === "NOT_APPROVED") return "This account isn't approved for Poultrix.";
    if (error.status === 403) return "Only the farm owner can change the batch.";
    if (error.status === 0) return "No internet connection. Try again when you're back online.";
    if (error.status >= 500) return "The farm didn't answer. Try again in a moment.";
  }
  return error instanceof Error && error.message ? error.message : fallback;
}

const inputClass =
  "mt-1 h-12 w-full rounded-lg border bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-danger";

/**
 * Batch setup: the owner corrects the bird count / day 1, or starts a new batch
 * (date + birds) after an in-card confirmation. Helpers see the facts read-only.
 * `owner` is the last known answer (null = not known yet), so one failed poll
 * never hides the owner's form mid-edit.
 */
export function BatchSetup({
  plan,
  owner,
  ownerCheckFailed,
  offline,
}: {
  plan: BatchPlan | null;
  owner: boolean | null;
  ownerCheckFailed: boolean;
  offline: boolean;
}) {
  const savedBirds = plan?.birdCount ?? null;
  const savedDate = plan?.batchStartDate ?? "";
  const [birds, setBirds] = useState<string | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "start" | null>(null);
  const [saveMessage, setSaveMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(
    null,
  );

  const [confirming, setConfirming] = useState(false);
  const [newDate, setNewDate] = useState("");
  const [newBirds, setNewBirds] = useState("");
  const [batchMessage, setBatchMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(
    null,
  );
  const triggerRef = useRef<HTMLButtonElement>(null);
  const newDateRef = useRef<HTMLInputElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (confirming) newDateRef.current?.focus();
    else if (returnFocus.current) {
      returnFocus.current = false;
      triggerRef.current?.focus();
    }
  }, [confirming]);

  const title = <CardTitle>Batch setup</CardTitle>;

  if (owner === null) {
    return (
      <Card>
        {title}
        <p className="text-sm text-muted-foreground">
          {ownerCheckFailed
            ? "Couldn't check your account. Batch changes are unavailable until the farm answers."
            : "Checking your account…"}
        </p>
      </Card>
    );
  }

  if (!owner) {
    return (
      <Card>
        {title}
        <dl className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-surface p-3">
            <dt className="text-xs text-muted-foreground">Birds</dt>
            <dd className="mt-1 text-lg font-bold tabular-nums">{savedBirds ?? "—"}</dd>
          </div>
          <div className="rounded-xl bg-surface p-3">
            <dt className="text-xs text-muted-foreground">Batch started</dt>
            <dd className="mt-1 text-lg font-bold">
              {savedDate ? formatDay(savedDate) : offline ? "—" : "Not set yet"}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">
          {offline
            ? "Can't reach the farm; these are the last known values."
            : "Only the farm owner can change the bird count or start a new batch."}
        </p>
      </Card>
    );
  }

  const birdsValue = birds ?? (savedBirds !== null ? String(savedBirds) : "");
  const dateValue = date ?? savedDate;
  const birdsError = birdsValue === "" ? null : birdsProblem(birdsValue);
  const changed = birdsValue !== String(savedBirds ?? "") || dateValue !== savedDate;
  const saveBlocked = offline
    ? "Can't reach the farm right now."
    : birdsValue === ""
      ? "Enter the number of birds."
      : birdsError
        ? null // shown under the field
        : !dateValue
          ? "Choose the batch start date."
          : !changed
            ? "No changes to save."
            : null;
  const canSave = busy === null && !saveBlocked && !birdsError;

  const minNewDate = farmDate(NEW_BATCH_MAX_DAYS_BACK);
  const maxNewDate = farmDate(0);
  const newDateError = !newDate
    ? "Choose the start date."
    : newDate > maxNewDate
      ? "The start date can't be in the future."
      : newDate < minNewDate
        ? `Choose a date within the last ${NEW_BATCH_MAX_DAYS_BACK} days.`
        : null;
  const newBirdsError = newBirds === "" ? "Enter the number of birds." : birdsProblem(newBirds);
  const canStart = busy === null && !offline && !newDateError && !newBirdsError;

  function afterChange() {
    // One event refreshes the page's feeding plan (and Dashboard/Feeding if open).
    window.dispatchEvent(new Event("poultrix:feeding-updated"));
    void refreshSnapshot();
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    setBusy("save");
    setSaveMessage(null);
    try {
      const response = await piFetch(`/feeding/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          birdCount: Number(birdsValue),
          batchStartDate: dateValue,
          times: [],
        }),
      });
      const data = (await response.json()) as { newBatch?: { adjusted?: boolean } };
      setBirds(null);
      setDate(null);
      setSaveMessage({
        tone: "ok",
        text: data.newBatch?.adjusted
          ? "Saved. Day 1 is corrected; the stage and AI checks are unchanged."
          : "Saved.",
      });
      afterChange();
    } catch (cause) {
      setSaveMessage({ tone: "error", text: failureText(cause, "Couldn't save the changes.") });
    } finally {
      setBusy(null);
    }
  }

  function openConfirm() {
    setNewDate(maxNewDate);
    setNewBirds(savedBirds !== null ? String(savedBirds) : "");
    setBatchMessage(null);
    setConfirming(true);
  }
  function cancelConfirm() {
    returnFocus.current = true;
    setConfirming(false);
  }
  function onPanelKey(event: KeyboardEvent) {
    if (event.key === "Escape" && busy === null) {
      event.preventDefault();
      cancelConfirm();
    }
  }

  async function startBatch(event: FormEvent) {
    event.preventDefault();
    if (!canStart) return;
    setBusy("start");
    setBatchMessage(null);
    try {
      const response = await piFetch(`/feeding/batch/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batchStartDate: newDate, confirm: "NEW_BATCH" }),
      });
      const data = (await response.json()) as { newBatch?: NewBatch };
      const nb = data.newBatch;
      const started = !!nb && (nb.status === "applied" || nb.status === "already_starter");
      let birdsNote = "";
      if (Number(newBirds) !== savedBirds) {
        try {
          await piFetch(`/feeding/config`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              birdCount: Number(newBirds),
              batchStartDate: newDate,
              times: [],
            }),
          });
          birdsNote = ` Birds: ${Number(newBirds).toLocaleString()}.`;
        } catch (cause) {
          birdsNote = ` The bird count wasn't saved (${failureText(cause, "error")}); set it with Save changes.`;
        }
      }
      setBatchMessage({
        tone: started ? "ok" : "error",
        text: started
          ? `New batch started on ${formatDay(newDate)}. The house is on Starter and ${nb?.analysis === "daily_check_started" ? "the AI stage check" : "a camera check"} is running now.${birdsNote}`
          : `The new batch date is saved, but the house couldn't be set to Starter yet. Check the controller on System Status.${birdsNote}`,
      });
      setDate(null);
      setBirds(null);
      returnFocus.current = true;
      setConfirming(false);
      afterChange();
    } catch (cause) {
      setBatchMessage({ tone: "error", text: failureText(cause, "Couldn't start the new batch.") });
    } finally {
      setBusy(null);
    }
  }

  const message = (m: { tone: "ok" | "error"; text: string } | null) =>
    m && (
      <p
        role={m.tone === "error" ? "alert" : "status"}
        className={`mt-3 text-sm ${m.tone === "error" ? "font-medium text-danger-text" : "text-foreground"}`}
      >
        {m.text}
      </p>
    );

  return (
    <Card>
      {title}
      {offline && (
        <p className="mb-4 rounded-lg bg-surface p-3 text-sm text-muted-foreground">
          Can't reach the farm; showing the last known values. Changes can be saved once it answers.
        </p>
      )}
      <form onSubmit={(event) => void save(event)} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Number of birds
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              value={birdsValue}
              onChange={(event) => setBirds(event.target.value)}
              aria-invalid={!!birdsError}
              aria-describedby={birdsError ? "birds-error" : undefined}
              className={inputClass}
            />
            {birdsError && (
              <span id="birds-error" className="mt-1 block text-xs text-danger-text">
                {birdsError}
              </span>
            )}
          </label>
          <label className="text-sm font-medium">
            Batch start date (day 1)
            <input
              type="date"
              value={dateValue}
              onChange={(event) => setDate(event.target.value)}
              aria-describedby="day1-hint"
              className={inputClass}
            />
          </label>
        </div>
        <p id="day1-hint" className="mt-2 text-xs text-muted-foreground">
          Changing the date only corrects day 1; the stage and AI checks stay as they are.
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <Button type="submit" size="lg" className="h-12 w-full sm:w-auto" disabled={!canSave}>
            {busy === "save" ? "Saving…" : "Save changes"}
          </Button>
          {saveBlocked && busy === null && (
            <span className="text-sm text-muted-foreground">{saveBlocked}</span>
          )}
        </div>
        {message(saveMessage)}
      </form>

      <div className="mt-6 border-t pt-5">
        <h3 className="text-sm font-semibold">New batch</h3>
        {!confirming ? (
          <>
            <p className="mt-1 text-sm text-muted-foreground">
              For a new flock: the house goes back to Starter and the stage checks start over.
            </p>
            <Button
              ref={triggerRef}
              variant="outline"
              size="lg"
              className="mt-3 h-12 w-full sm:w-auto"
              disabled={busy !== null || offline}
              onClick={openConfirm}
            >
              Start a new batch…
            </Button>
          </>
        ) : (
          <form
            onSubmit={(event) => void startBatch(event)}
            onKeyDown={onPanelKey}
            noValidate
            aria-label="Start a new batch"
            className="mt-3 rounded-xl border border-warn/40 bg-warn-soft p-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium">
                New batch start date
                <input
                  ref={newDateRef}
                  type="date"
                  min={minNewDate}
                  max={maxNewDate}
                  value={newDate}
                  onChange={(event) => setNewDate(event.target.value)}
                  aria-invalid={!!newDateError}
                  aria-describedby={newDateError ? "new-date-error" : undefined}
                  className={inputClass}
                />
                {newDateError && (
                  <span id="new-date-error" className="mt-1 block text-xs text-danger-text">
                    {newDateError}
                  </span>
                )}
              </label>
              <label className="text-sm font-medium">
                Number of birds in the new flock
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={newBirds}
                  onChange={(event) => setNewBirds(event.target.value)}
                  aria-invalid={newBirds !== "" && !!newBirdsError}
                  aria-describedby={
                    newBirds !== "" && newBirdsError ? "new-birds-error" : undefined
                  }
                  className={inputClass}
                />
                {newBirds !== "" && newBirdsError && (
                  <span id="new-birds-error" className="mt-1 block text-xs text-danger-text">
                    {newBirdsError}
                  </span>
                )}
              </label>
            </div>
            <p className="mt-3 text-sm">
              Start a new batch of{" "}
              <strong>{newBirdsError ? "—" : `${Number(newBirds).toLocaleString()} birds`}</strong>{" "}
              on <strong>{newDate ? formatDay(newDate) : "—"}</strong>? The house goes back to
              Starter and a camera check starts now. To fix this batch's day 1, use Save changes
              instead.
            </p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <Button type="submit" size="lg" className="h-12" disabled={!canStart}>
                {busy === "start" ? "Starting…" : "Start new batch"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-12"
                disabled={busy !== null}
                onClick={cancelConfirm}
              >
                Cancel
              </Button>
            </div>
            {message(batchMessage)}
          </form>
        )}
        {!confirming && message(batchMessage)}
      </div>
    </Card>
  );
}
