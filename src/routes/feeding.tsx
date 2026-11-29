import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { AutoFeedingCard } from "@/components/poultrix/AutoFeedingCard";
import { FeedingPlanner } from "@/components/poultrix/FeedingPlanner";
import { Card, CardTitle, PageHeader } from "@/components/poultrix/ui";
import { useOwner } from "@/components/poultrix/use-owner";
import { usePiResource } from "@/lib/live-endpoints";
import { piErrorMessage, piFetch } from "@/lib/pi-client";
import { usePiSnapshot } from "@/lib/pi-snapshot";
import { grams as readingGrams, type WeightPayload, type WeightReading } from "@/lib/live-weights";

export const Route = createFileRoute("/feeding")({
  head: () => ({
    meta: [
      { title: "Feeding — POULTRIX" },
      {
        name: "description",
        content: "Automatic feeding, feed stock in each compartment, refills and the trough.",
      },
      { property: "og:title", content: "Feeding — POULTRIX" },
      {
        property: "og:description",
        content: "Automatic feeding, feed stock in each compartment, refills and the trough.",
      },
    ],
  }),
  component: FeedingPage,
});

type Feed = { id: string; name: string; stages: string[] };
type Compartment = {
  id: number;
  feedId: string;
  feed: Feed | null;
  estimatedGrams: number | null;
  lowFeed: boolean;
  stageCompatible: boolean;
  gateMeasured?: boolean;
};
type Inventory = {
  feeds: Feed[];
  compartments: Compartment[];
  confirmedStage: string;
  eligibleCompartments: number[];
  selectedCompartment: number | null;
  combinedActualGrams: number | null;
  combinedWeightStatus: string | null;
  combinedEstimatedGrams: number | null;
  discrepancyGrams: number | null;
  automaticFeedingEnabled: boolean;
  alerts: { type: string; message: string; compartment?: number }[];
  refills: { compartment: number; kilograms: number; timestamp: string }[];
};

const STAGE_NAME: Record<string, string> = {
  STARTER: "Starter",
  GROWER: "Grower",
  FINISHER: "Finisher",
};
const stageList = (stages: string[]) =>
  stages.map((s) => STAGE_NAME[s.toUpperCase()] ?? s).join(" / ");
const kg = (grams: number | null | undefined, digits = 1) =>
  grams == null ? "—" : `${(grams / 1000).toFixed(digits)} kg`;

const inputClass =
  "mt-1 h-12 w-full rounded-lg border bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-danger";

function compartmentColor(id: number) {
  return id === 1 ? "var(--compartment-1)" : "var(--compartment-2)";
}

/** Inline yes/no step inside a card (never a browser pop-up). Focus moves to it. */
function InlineConfirm({
  children,
  yes,
  busy,
  onYes,
  onCancel,
}: {
  children: ReactNode;
  yes: string;
  busy: boolean;
  onYes: () => void;
  onCancel: () => void;
}) {
  const yesRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    yesRef.current?.focus();
  }, []);
  return (
    <div
      role="alertdialog"
      className="rounded-xl border border-warn/40 bg-warn-soft p-4"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) onCancel();
      }}
    >
      <div className="text-sm">{children}</div>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row">
        <Button ref={yesRef} size="lg" className="h-12" disabled={busy} onClick={onYes}>
          {busy ? "Saving…" : yes}
        </Button>
        <Button variant="outline" size="lg" className="h-12" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function kgProblem(value: string, allowZero: boolean): string | null {
  if (value.trim() === "") return "Enter the kilograms.";
  const n = Number(value);
  if (!Number.isFinite(n)) return "Enter a number of kilograms, like 2.5.";
  if (n < 0 || (!allowZero && n === 0))
    return allowZero ? "Enter 0 or more." : "Enter more than 0.";
  if (n > 100) return "Enter 100 kg or less.";
  return null;
}

function CompartmentCard({
  id,
  data,
  busy,
  post,
}: {
  id: number;
  data: Inventory | null;
  busy: boolean;
  post: (path: string, payload: unknown) => Promise<boolean>;
}) {
  const c = data?.compartments.find((x) => x.id === id);
  const color = compartmentColor(id);
  const [pendingFeed, setPendingFeed] = useState<string | null>(null);
  const [kgNow, setKgNow] = useState("");
  const [refill, setRefill] = useState("");
  const [confirmRefill, setConfirmRefill] = useState(false);
  const pendingName = data?.feeds.find((f) => f.id === pendingFeed)?.name ?? pendingFeed;
  const kgNowProblem = kgProblem(kgNow, true);
  const refillProblem = refill === "" ? null : kgProblem(refill, false);

  return (
    <div
      className="space-y-4 rounded-xl border p-5"
      style={{ borderColor: color, background: `color-mix(in oklab, ${color} 7%, transparent)` }}
    >
      <div className="flex items-center gap-3">
        <span className="h-5 w-5 rounded-md" style={{ background: color }} aria-hidden="true" />
        <h3 className="font-bold">Compartment {id}</h3>
        {data?.selectedCompartment === id && (
          <span className="ml-auto text-xs font-semibold text-muted-foreground">
            Next feeding uses this one
          </span>
        )}
      </div>

      <div>
        <p className="num text-4xl font-extrabold">
          {!data ? "—" : c?.estimatedGrams == null ? "Not set up" : kg(c.estimatedGrams)}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Worked out from refills and feeds, not weighed.
        </p>
        {c?.lowFeed && (
          <p className="mt-1 text-sm font-semibold text-danger-text">Running low: refill soon.</p>
        )}
      </div>

      <label className="block text-sm font-medium">
        Feed type
        <select
          aria-label={`Compartment ${id} feed`}
          className={inputClass}
          disabled={busy || !data || pendingFeed !== null}
          value={c?.feedId || ""}
          onChange={(e) => {
            const feedId = e.target.value;
            if (c && c.feedId !== feedId && c.estimatedGrams) {
              // Owner, 2026-11-08: switching feed type means the compartment was
              // emptied and refilled, so ask for the kilograms now in it first.
              setPendingFeed(feedId);
              setKgNow("");
              return;
            }
            void post("assign", { compartment: id, feedId });
          }}
        >
          {!data && <option value="">Checking…</option>}
          {data?.feeds.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name} — {stageList(f.stages)}
            </option>
          ))}
        </select>
      </label>
      <p
        className={`text-sm font-medium ${!data ? "text-muted-foreground" : c?.stageCompatible ? "text-ok-text" : "text-warn-text"}`}
      >
        {!data
          ? "Checking…"
          : c?.stageCompatible
            ? "Suits the current stage"
            : "Not for the current stage"}
      </p>
      {c && c.gateMeasured === false && (
        <p className="text-xs text-muted-foreground">
          Automatic feeding uses this compartment only when the other one isn't suitable, until its
          gates have been measured.
        </p>
      )}

      {pendingFeed !== null && c && (
        <InlineConfirm
          yes="Save new feed"
          busy={busy}
          onCancel={() => setPendingFeed(null)}
          onYes={() => {
            if (kgNowProblem) return;
            void post("assign", {
              compartment: id,
              feedId: pendingFeed,
              emptied: true,
              kilograms: Number(kgNow),
            }).then((ok) => ok && setPendingFeed(null));
          }}
        >
          <p>
            Compartment {id} still has {kg(c.estimatedGrams, 2)} of {c.feed?.name ?? c.feedId}{" "}
            recorded. If you emptied it and filled it with <strong>{pendingName}</strong>, how many
            kg are in it now?
          </p>
          <label className="mt-3 block text-sm font-medium">
            Kilograms of {pendingName} now
            <input
              type="text"
              inputMode="decimal"
              value={kgNow}
              onChange={(e) => setKgNow(e.target.value)}
              aria-invalid={kgNow !== "" && !!kgNowProblem}
              className={inputClass}
            />
            {kgNow !== "" && kgNowProblem && (
              <span className="mt-1 block text-xs text-danger-text">{kgNowProblem}</span>
            )}
          </label>
        </InlineConfirm>
      )}

      {!confirmRefill ? (
        <div>
          <label className="block text-sm font-medium">
            Add a refill (kg)
            <input
              aria-label={`Refill compartment ${id} kilograms`}
              type="text"
              inputMode="decimal"
              placeholder="e.g. 2.5"
              className={inputClass}
              value={refill}
              onChange={(e) => setRefill(e.target.value)}
              aria-invalid={!!refillProblem}
            />
          </label>
          {refillProblem && <p className="mt-1 text-xs text-danger-text">{refillProblem}</p>}
          <Button
            size="lg"
            className="mt-3 h-12 w-full sm:w-auto"
            disabled={busy || !data || refill === "" || !!refillProblem}
            onClick={() => setConfirmRefill(true)}
          >
            Record refill…
          </Button>
        </div>
      ) : (
        <InlineConfirm
          yes={`Add ${refill} kg`}
          busy={busy}
          onCancel={() => setConfirmRefill(false)}
          onYes={() =>
            void post("refill", { compartment: id, kilograms: Number(refill) }).then((ok) => {
              if (ok) {
                setRefill("");
                setConfirmRefill(false);
              }
            })
          }
        >
          Add <strong>{refill} kg</strong> of {c?.feed?.name ?? "feed"} to compartment {id}?
        </InlineConfirm>
      )}
    </div>
  );
}

function ScaleReading({
  label,
  reading,
}: {
  label: string;
  reading: WeightReading | null | undefined;
}) {
  const value = readingGrams(reading);
  return (
    <div className="rounded-xl bg-surface p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-bold tabular-nums">
        {value === null ? "—" : label === "Trough" ? `${Math.round(value)} g` : kg(value, 2)}
      </p>
      <p className="text-xs text-muted-foreground">
        {reading?.updatedAt
          ? `Updated ${new Date(reading.updatedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`
          : reading?.connected === false
            ? "Scale not connected"
            : "No reading yet"}
      </p>
    </div>
  );
}

function FeedingPage() {
  const { owner } = useOwner();
  // Stock changes slowly: once a minute, and right after a change here.
  const {
    data: inventoryNow,
    error: inventoryError,
    reload,
  } = usePiResource<Inventory>("/feeding/inventory", 60_000);
  const [last, setLast] = useState<Inventory | null>(null);
  useEffect(() => {
    if (inventoryNow) setLast(inventoryNow);
  }, [inventoryNow]);
  const data = inventoryNow ?? last;
  // Trough and hopper come from the shared 5 s snapshot (no extra requests).
  const { snapshot } = usePiSnapshot();
  const weights = (snapshot?.weight ?? null) as WeightPayload | null;

  useEffect(() => {
    window.addEventListener("poultrix:feeding-updated", reload);
    return () => window.removeEventListener("poultrix:feeding-updated", reload);
  }, [reload]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const post = async (path: string, payload: unknown): Promise<boolean> => {
    setBusy(true);
    setError("");
    try {
      await piFetch(`/feeding/inventory/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      reload();
      return true;
    } catch (cause) {
      setError(piErrorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const [starting, setStarting] = useState<Record<number, string>>({ 1: "", 2: "" });
  const [confirmInit, setConfirmInit] = useState(false);
  const [feedName, setFeedName] = useState("");
  const [feedStages, setFeedStages] = useState<string[]>([]);

  const trough = readingGrams(weights?.trough);
  const summary = [
    `Trough ${trough === null ? "—" : `${Math.round(trough)} g`}`,
    ...[1, 2].map((id) => {
      const c = data?.compartments.find((x) => x.id === id);
      return `Compartment ${id}: ${c?.estimatedGrams == null ? "—" : kg(c.estimatedGrams)}`;
    }),
  ].join(" · ");
  const needsSetup = !!data?.compartments.some((c) => c.estimatedGrams === null);

  return (
    <main className="space-y-5">
      <PageHeader title="Feeding" subtitle="Automatic feeding, feed stock and refills" />
      <p className="num -mt-3 text-lg font-semibold tabular-nums text-foreground" aria-live="off">
        {summary}
      </p>

      <AutoFeedingCard isOwner={owner} />

      <section aria-labelledby="compartments-title" className="space-y-4">
        <div>
          <h2 id="compartments-title" className="text-xl font-bold">
            Feed compartments
          </h2>
          <p className="text-sm text-muted-foreground">
            Record each refill so Poultrix knows how much feed is left.
          </p>
        </div>
        {(error || (inventoryError && !data)) && (
          <p
            role="alert"
            className="rounded-xl border border-danger/40 bg-danger-soft p-3 text-sm text-foreground"
          >
            {error || `Couldn't load the feed stock: ${inventoryError}`}
          </p>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2].map((id) => (
            <CompartmentCard key={id} id={id} data={data} busy={busy} post={post} />
          ))}
        </div>
        {needsSetup && (
          <p className="text-sm text-muted-foreground">
            A compartment isn't set up yet. Enter its starting stock under Advanced → Starting
            stock.
          </p>
        )}
      </section>

      <details className="group rounded-xl border bg-card">
        <summary className="flex min-h-12 cursor-pointer items-center justify-between px-5 text-sm font-semibold">
          Advanced: hand dispense, scales and setup
          <span className="text-muted-foreground group-open:hidden">Show</span>
          <span className="hidden text-muted-foreground group-open:inline">Hide</span>
        </summary>
        <div className="space-y-5 border-t p-5">
          <Card>
            <CardTitle>Dispense by hand</CardTitle>
            <FeedingPlanner isOwner={owner} assignments={data} />
          </Card>

          <Card>
            <CardTitle>Scales</CardTitle>
            <div className="grid grid-cols-2 gap-3">
              <ScaleReading label="Trough" reading={weights?.trough} />
              <ScaleReading label="Hopper" reading={weights?.hopper} />
            </div>
            <dl className="mt-4 space-y-1 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Hopper scale</dt>
                <dd className="tabular-nums">
                  {data?.combinedActualGrams == null ? "—" : kg(data.combinedActualGrams, 2)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Stock from refill records</dt>
                <dd className="tabular-nums">{kg(data?.combinedEstimatedGrams, 2)}</dd>
              </div>
              {data?.discrepancyGrams != null && (
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">Difference</dt>
                  <dd className="tabular-nums">{kg(data.discrepancyGrams, 2)}</dd>
                </div>
              )}
            </dl>
            {data?.alerts.map((a, i) => (
              <p key={i} role="status" className="mt-2 text-sm text-warn-text">
                {a.message}
                {a.compartment ? ` (compartment ${a.compartment})` : ""}
              </p>
            ))}
          </Card>

          <Card>
            <CardTitle>Starting stock</CardTitle>
            <p className="text-sm text-muted-foreground">
              Enter the measured feed in both compartments. This replaces the current stock figures,
              so use it only when setting up or after a full recount.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {[1, 2].map((id) => (
                <label key={id} className="text-sm font-medium">
                  Compartment {id} (kg)
                  <input
                    type="text"
                    inputMode="decimal"
                    className={inputClass}
                    value={starting[id]}
                    onChange={(e) => setStarting((p) => ({ ...p, [id]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
            {!confirmInit ? (
              <Button
                variant="outline"
                size="lg"
                className="mt-3 h-12"
                disabled={busy || [1, 2].some((id) => !!kgProblem(starting[id] ?? "", true))}
                onClick={() => setConfirmInit(true)}
              >
                Set starting stock…
              </Button>
            ) : (
              <div className="mt-3">
                <InlineConfirm
                  yes="Replace the stock"
                  busy={busy}
                  onCancel={() => setConfirmInit(false)}
                  onYes={() =>
                    void post("initialize", {
                      kilograms: [Number(starting[1]), Number(starting[2])],
                    }).then((ok) => ok && setConfirmInit(false))
                  }
                >
                  Set compartment 1 to <strong>{starting[1]} kg</strong> and compartment 2 to{" "}
                  <strong>{starting[2]} kg</strong>? This replaces the current stock figures.
                </InlineConfirm>
              </div>
            )}
          </Card>

          <Card>
            <CardTitle>Add a feed type</CardTitle>
            <label className="block text-sm font-medium">
              Feed name
              <input
                className={inputClass}
                value={feedName}
                onChange={(e) => setFeedName(e.target.value)}
              />
            </label>
            <fieldset className="mt-3">
              <legend className="text-sm font-medium">Suitable for</legend>
              <div className="mt-2 flex flex-wrap gap-4">
                {["STARTER", "GROWER", "FINISHER"].map((s) => (
                  <label key={s} className="flex min-h-10 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-5 w-5"
                      checked={feedStages.includes(s)}
                      onChange={(e) =>
                        setFeedStages((p) =>
                          e.target.checked ? [...p, s] : p.filter((v) => v !== s),
                        )
                      }
                    />
                    {STAGE_NAME[s]}
                  </label>
                ))}
              </div>
            </fieldset>
            <Button
              variant="outline"
              size="lg"
              className="mt-3 h-12"
              disabled={busy || !feedName.trim() || !feedStages.length}
              onClick={() =>
                void post("feed", { name: feedName.trim(), stages: feedStages }).then((ok) => {
                  if (ok) {
                    setFeedName("");
                    setFeedStages([]);
                  }
                })
              }
            >
              Save feed type
            </Button>
          </Card>
        </div>
      </details>
    </main>
  );
}
