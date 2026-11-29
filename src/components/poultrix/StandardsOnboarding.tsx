import { useState } from "react";
import { piErrorMessage } from "@/lib/pi-client";
import {
  STAGE_LABEL,
  STANDARD_STAGES,
  bandLabel,
  saveStandards,
  useStandards,
  useStandardsSource,
  type StandardsInfo,
} from "@/lib/standards";
import { StandardsEditor } from "@/components/poultrix/StandardsEditor";

/** One-time choice for the farm: shown to the owner until the Pi has a saved
 *  choice (after sign-up, or the first login with no setting saved). */
export function StandardsOnboarding() {
  const { chosen } = useStandardsSource();
  const pending = chosen === false;
  const { data: info } = useStandards(pending);
  const [done, setDone] = useState(false);
  if (!pending || done || !info || info.chosen || !info.isOwner) return null;
  return <OnboardingDialog info={info} onDone={() => setDone(true)} />;
}

function OnboardingDialog({ info, onDone }: { info: StandardsInfo; onDone: () => void }) {
  const [custom, setCustom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function choosePcarrd() {
    setBusy(true);
    setError("");
    try {
      await saveStandards("pcarrd");
      onDone();
    } catch (cause) {
      setError(piErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="standards-title"
    >
      <div className="card-surface w-full max-w-4xl p-6">
        <h2 id="standards-title" className="text-xl font-bold">
          Choose your farm standards
        </h2>
        <p className="mt-2 text-base">
          Poultrix uses the Philippine broiler standard (PCARRD, 2006) by default. You can keep it
          or set your own standards.
        </p>
        {!custom ? (
          <>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              {STANDARD_STAGES.map((stage) => {
                const item = info.pcarrd[stage];
                const days = info.stageDays[stage];
                return (
                  <div key={stage} className="rounded-lg border p-4 text-sm">
                    <div className="font-semibold">{STAGE_LABEL[stage]}</div>
                    <div className="text-muted-foreground">
                      Days {days.fromDay}–{days.toDay}
                    </div>
                    <div className="mt-2">
                      Feed per bird per day:{" "}
                      {item.feedBands
                        .map(
                          (band, i) =>
                            `${band.gramsPerBird.toFixed(2)} g${item.feedBands.length > 1 ? ` (${bandLabel(stage, i, info.pcarrd, days.toDay)})` : ""}`,
                        )
                        .join(", ")}
                    </div>
                    <div>
                      Feedings: {item.times.length} a day ({item.times.join(", ")})
                    </div>
                    <div>
                      Temperature: {item.temperatureMin}–{item.temperatureMax} °C
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Source: {info.sourceLabel}. The Finisher temperature range is set by the researchers;
              PCARRD advises heat only when necessary after Day 21.
            </p>
            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                disabled={busy}
                onClick={() => void choosePcarrd()}
                className="rounded-lg bg-[#010736] px-5 py-3 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 dark:bg-blue-700"
              >
                {busy ? "Saving…" : "Use PCARRD standard (recommended)"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setCustom(true)}
                className="rounded-lg border px-5 py-3 text-sm font-semibold hover:bg-muted disabled:opacity-50"
              >
                Set my own standards
              </button>
            </div>
            {error && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {error}
              </p>
            )}
            <p className="mt-4 text-xs text-muted-foreground">
              You can change this later in Settings.
            </p>
          </>
        ) : (
          <div className="mt-5">
            <StandardsEditor info={info} onSaved={onDone} onCancel={() => setCustom(false)} />
          </div>
        )}
      </div>
    </div>
  );
}
