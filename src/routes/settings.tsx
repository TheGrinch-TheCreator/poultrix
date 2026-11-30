import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ThemeToggle } from "@/components/poultrix/ThemeToggle";
import { Card, CardTitle, PageHeader } from "@/components/poultrix/ui";
import { SystemPowerCard } from "@/components/poultrix/SystemPowerCard";
import { StandardsCard } from "@/components/poultrix/StandardsCard";
import { useOwner } from "@/components/poultrix/use-owner";
import { getMyFarm, saveMyFarm, type PoultrixFarm } from "@/lib/farm-store";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — POULTRIX" },
      {
        name: "description",
        content: "Stage standards, farm details, appearance and system power.",
      },
      { property: "og:title", content: "Settings — POULTRIX" },
      {
        property: "og:description",
        content: "Stage standards, farm details, appearance and system power.",
      },
    ],
  }),
  component: SettingsPage,
});

const inputCls =
  "mt-2 h-12 w-full rounded-lg border bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-70";

/** Farm name and location, from the farm record in the owner's account
 *  (the same record the header shows). Only the owner can change it. */
function FarmCard() {
  const { owner } = useOwner();
  const [farm, setFarm] = useState<PoultrixFarm | null | undefined>(undefined);
  const [loadError, setLoadError] = useState(false);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    let active = true;
    getMyFarm()
      .then((row) => {
        if (!active) return;
        setFarm(row);
        setName(row?.name ?? "");
        setLocation(row?.location ?? "");
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!farm) return;
    const nextName = name.trim();
    const nextLocation = location.trim();
    if (!nextName || !nextLocation) {
      setSaved(false);
      setSaveError("Enter both the farm name and location.");
      return;
    }
    setBusy(true);
    setSaveError("");
    try {
      // The bird count is kept as it is; it is managed on the Flock page.
      const row = await saveMyFarm({
        name: nextName,
        location: nextLocation,
        bird_count: farm.bird_count,
      });
      setFarm(row);
      setName(row.name);
      setLocation(row.location);
      setSaved(true);
    } catch {
      setSaved(false);
      setSaveError("Couldn't save the farm details. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const changed = !!farm && (name.trim() !== farm.name || location.trim() !== farm.location);

  return (
    <Card>
      <CardTitle>Farm</CardTitle>
      {loadError ? (
        <p role="alert" className="text-sm text-danger-text">
          Couldn't load the farm details. Reload the page to try again.
        </p>
      ) : farm === undefined ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : farm === null ? (
        <p className="text-sm text-muted-foreground">
          {owner === false
            ? "The farm details are set by the farm owner."
            : "No farm is registered to this account yet."}
        </p>
      ) : owner !== true ? (
        <dl className="space-y-3 text-sm">
          <div>
            <dt className="text-xs text-muted-foreground">Farm name</dt>
            <dd className="font-semibold">{farm.name}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Location</dt>
            <dd className="font-semibold">{farm.location}</dd>
          </div>
          {owner === false && (
            <p className="text-muted-foreground">Only the farm owner can change these.</p>
          )}
        </dl>
      ) : (
        <form onSubmit={(e) => void save(e)} className="space-y-4">
          <label className="block text-sm font-medium">
            Farm name
            <input
              type="text"
              value={name}
              maxLength={100}
              required
              autoComplete="organization"
              onChange={(event) => {
                setName(event.target.value);
                setSaved(false);
              }}
              className={inputCls}
            />
          </label>
          <label className="block text-sm font-medium">
            Location
            <input
              type="text"
              value={location}
              maxLength={160}
              required
              autoComplete="address-level2"
              onChange={(event) => {
                setLocation(event.target.value);
                setSaved(false);
              }}
              className={inputCls}
            />
          </label>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="submit"
              disabled={busy || !changed}
              className="inline-flex h-12 items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save farm details"}
            </button>
            {saved && !changed && (
              <span role="status" className="text-sm font-medium text-ok-text">
                Saved
              </span>
            )}
          </div>
          {saveError && (
            <p role="alert" className="text-sm font-medium text-danger-text">
              {saveError}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            The number of birds is set on the Flock page.
          </p>
        </form>
      )}
    </Card>
  );
}

function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <div className="space-y-5">
        <StandardsCard />
        <div className="grid gap-5 lg:grid-cols-2">
          <FarmCard />
          <Card>
            <CardTitle>Appearance</CardTitle>
            <ThemeToggle />
          </Card>
        </div>
        <section aria-labelledby="power-title">
          <h2 id="power-title" className="mb-3 text-xl font-bold">
            Restart and power
          </h2>
          <SystemPowerCard />
        </section>
      </div>
    </>
  );
}
