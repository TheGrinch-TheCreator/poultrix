import { useEffect, useState } from "react";
import { Plus, RotateCcw, X } from "lucide-react";
import { piErrorMessage } from "@/lib/pi-client";
import {
  STAGE_LABEL,
  STANDARD_STAGES,
  bandLabel,
  saveStandards,
  toForm,
  validateStandards,
  type FormErrors,
  type StandardStage,
  type StandardsForm,
  type StandardsInfo,
} from "@/lib/standards";

const inputCls = "mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm";
const primaryBtn =
  "rounded-lg bg-[#010736] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 dark:bg-blue-700";
const secondaryBtn =
  "inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-sm font-semibold hover:bg-muted disabled:opacity-50";

/** Custom standards editor: per stage feed per bird, feeding times and the
 *  temperature range. PCARRD values are the defaults and placeholders. */
export function StandardsEditor({
  info,
  onSaved,
  onCancel,
}: {
  info: StandardsInfo;
  onSaved: (info: StandardsInfo) => void;
  onCancel?: () => void;
}) {
  const [form, setForm] = useState<StandardsForm>(() => toForm(info.custom ?? info.pcarrd));
  const [errors, setErrors] = useState<FormErrors>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const readOnly = !info.isOwner;

  useEffect(() => {
    setForm(toForm(info.custom ?? info.pcarrd));
  }, [info.custom, info.pcarrd]);

  function update(stage: StandardStage, change: Partial<StandardsForm[StandardStage]>) {
    setForm((current) => ({ ...current, [stage]: { ...current[stage], ...change } }));
    setMessage("");
  }

  async function save() {
    const checked = validateStandards(form, info.pcarrd, info.limits);
    setErrors(checked.errors);
    if (!checked.values) {
      setMessage("Check the highlighted values.");
      return;
    }
    setBusy(true);
    try {
      const saved = await saveStandards("custom", checked.values);
      setMessage("Custom standards saved. Feeding uses them from the next session.");
      onSaved(saved);
    } catch (error) {
      setMessage(piErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        {STANDARD_STAGES.map((stage) => {
          const item = form[stage];
          const defaults = info.pcarrd[stage];
          const days = info.stageDays[stage];
          return (
            <fieldset key={stage} disabled={readOnly || busy} className="rounded-lg border p-4">
              <legend className="px-1 text-sm font-semibold">
                {STAGE_LABEL[stage]} · Days {days.fromDay}–{days.toDay}
              </legend>
              {defaults.feedBands.map((band, index) => (
                <label key={band.fromDay} className="mt-2 block text-sm font-medium">
                  Daily feed per bird (g)
                  {defaults.feedBands.length > 1
                    ? ` · ${bandLabel(stage, index, info.pcarrd, days.toDay)}`
                    : ""}
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={item.grams[index] ?? ""}
                    placeholder={String(band.gramsPerBird)}
                    className={inputCls}
                    onChange={(e) => {
                      const grams = [...item.grams];
                      grams[index] = e.target.value;
                      update(stage, { grams });
                    }}
                  />
                  <FieldError text={errors[`${stage}.feedBands.${index}`]} />
                </label>
              ))}
              <div className="mt-3 text-sm font-medium">Feeding times</div>
              <div className="mt-1 space-y-2">
                {item.times.map((time, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <input
                      type="time"
                      value={time}
                      aria-label={`${STAGE_LABEL[stage]} feeding time ${index + 1}`}
                      placeholder={defaults.times[index] ?? "HH:MM"}
                      className={inputCls + " mt-0"}
                      onChange={(e) => {
                        const times = [...item.times];
                        times[index] = e.target.value;
                        update(stage, { times });
                      }}
                    />
                    <button
                      type="button"
                      aria-label="Remove time"
                      className="rounded-lg border p-2 hover:bg-muted"
                      onClick={() =>
                        update(stage, { times: item.times.filter((_, i) => i !== index) })
                      }
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
              {item.times.length < info.limits.maxSessions && (
                <button
                  type="button"
                  className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary"
                  onClick={() => update(stage, { times: [...item.times, ""] })}
                >
                  <Plus className="h-4 w-4" /> Add time
                </button>
              )}
              <p className="mt-1 text-xs text-muted-foreground">
                {item.times.length} of at most {info.limits.maxSessions} sessions. PCARRD:{" "}
                {defaults.times.join(", ")}
              </p>
              <FieldError text={errors[`${stage}.times`]} />
              <div className="mt-3 grid grid-cols-2 gap-2">
                <label className="block text-sm font-medium">
                  Min °C
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    value={item.temperatureMin}
                    placeholder={String(defaults.temperatureMin)}
                    className={inputCls}
                    onChange={(e) => update(stage, { temperatureMin: e.target.value })}
                  />
                </label>
                <label className="block text-sm font-medium">
                  Max °C
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    value={item.temperatureMax}
                    placeholder={String(defaults.temperatureMax)}
                    className={inputCls}
                    onChange={(e) => update(stage, { temperatureMax: e.target.value })}
                  />
                </label>
              </div>
              <FieldError
                text={errors[`${stage}.temperatureMin`] ?? errors[`${stage}.temperatureMax`]}
              />
            </fieldset>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        The camera AI still confirms the growth stage (Grower from Day 11, Finisher from Day 25).
        These values only set how much to feed, when, and which temperatures to hold in the
        confirmed stage.
      </p>
      {readOnly ? (
        <p className="text-sm text-muted-foreground">
          Only the farm owner can change the standards.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={primaryBtn} disabled={busy} onClick={() => void save()}>
            {busy ? "Saving…" : "Save my standards"}
          </button>
          <button
            type="button"
            className={secondaryBtn}
            disabled={busy}
            onClick={() => {
              setForm(toForm(info.pcarrd));
              setErrors({});
              setMessage(
                "Values reset to PCARRD. Save to apply them as your own, or choose the PCARRD standard.",
              );
            }}
          >
            <RotateCcw className="h-4 w-4" /> Reset to PCARRD
          </button>
          {onCancel && (
            <button type="button" className={secondaryBtn} disabled={busy} onClick={onCancel}>
              Back
            </button>
          )}
        </div>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </div>
  );
}

function FieldError({ text }: { text?: string | undefined }) {
  return text ? (
    <span role="alert" className="mt-1 block text-xs text-destructive">
      {text}
    </span>
  ) : null;
}

/** Current values, read-only (Settings summary). */
export function StandardsSummary({ info }: { info: StandardsInfo }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {STANDARD_STAGES.map((stage) => {
        const item = info.active[stage];
        const days = info.stageDays[stage];
        return (
          <div key={stage} className="rounded-lg border p-3 text-sm">
            <div className="font-semibold">
              {STAGE_LABEL[stage]} · Days {days.fromDay}–{days.toDay}
            </div>
            <div className="mt-1">
              Feed:{" "}
              {item.feedBands
                .map(
                  (band, i) =>
                    `${band.gramsPerBird.toFixed(2)} g${item.feedBands.length > 1 ? ` (${bandLabel(stage, i, info.active, days.toDay)})` : ""}`,
                )
                .join(" · ")}{" "}
              per bird per day
            </div>
            <div>
              Sessions: {item.times.length} ({item.times.join(", ")})
            </div>
            <div>
              Temperature: {item.temperatureMin}–{item.temperatureMax} °C
            </div>
          </div>
        );
      })}
    </div>
  );
}
