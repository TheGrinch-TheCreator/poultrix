// Stage standards (PCARRD default or the farmer's custom set). The Pi owns the
// values (raspberry-pi/standards.py, /api/standards); this file only types
// them and checks a form before it is sent. The Pi validates again.
import { usePiResource } from "@/lib/live-endpoints";
import { piJson } from "@/lib/pi-client";
import { refreshSnapshot, usePiSnapshot } from "@/lib/pi-snapshot";

export const STANDARD_STAGES = ["STARTER", "GROWER", "FINISHER"] as const;
export type StandardStage = (typeof STANDARD_STAGES)[number];
export type StandardsSource = "pcarrd" | "custom";

export type FeedBand = { fromDay: number; gramsPerBird: number };
export type StageStandard = {
  feedBands: FeedBand[];
  times: string[];
  temperatureMin: number;
  temperatureMax: number;
};
export type StandardsValues = Record<StandardStage, StageStandard>;

export type StandardsInfo = {
  source: StandardsSource;
  chosen: boolean;
  sourceLabel: string;
  active: StandardsValues;
  pcarrd: StandardsValues;
  custom: StandardsValues | null;
  stageDays: Record<StandardStage, { fromDay: number; toDay: number }>;
  chosenAt: string | null;
  isOwner: boolean;
  limits: {
    maxSessions: number;
    temperatureMin: number;
    temperatureMax: number;
    maxGramsPerBird: number;
  };
};

export const STAGE_LABEL: Record<StandardStage, string> = {
  STARTER: "Starter",
  GROWER: "Grower",
  FINISHER: "Finisher",
};

/** Form values: text, so a half-typed number isn't lost. */
export type StageForm = {
  grams: string[];
  times: string[];
  temperatureMin: string;
  temperatureMax: string;
};
export type StandardsForm = Record<StandardStage, StageForm>;
export type FormErrors = Record<string, string>;

const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function toForm(values: StandardsValues): StandardsForm {
  const out = {} as StandardsForm;
  for (const stage of STANDARD_STAGES) {
    const item = values[stage];
    out[stage] = {
      grams: item.feedBands.map((band) => String(band.gramsPerBird)),
      times: [...item.times],
      temperatureMin: String(item.temperatureMin),
      temperatureMax: String(item.temperatureMax),
    };
  }
  return out;
}

function positive(text: string): number | null {
  if (text.trim() === "") return null;
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Check the form against the same rules as the Pi. Returns the values to
 *  send, or the errors keyed like the Pi's ("GROWER.times"). */
export function validateStandards(
  form: StandardsForm,
  pcarrd: StandardsValues,
  limits: StandardsInfo["limits"],
): { values: StandardsValues | null; errors: FormErrors } {
  const errors: FormErrors = {};
  const values = {} as StandardsValues;
  for (const stage of STANDARD_STAGES) {
    const item = form[stage];
    const bands: FeedBand[] = [];
    pcarrd[stage].feedBands.forEach((band, index) => {
      const grams = positive(item.grams[index] ?? "");
      if (grams === null) errors[`${stage}.feedBands.${index}`] = "Enter a number above 0";
      else if (grams > limits.maxGramsPerBird)
        errors[`${stage}.feedBands.${index}`] = `At most ${limits.maxGramsPerBird} g`;
      else bands.push({ fromDay: band.fromDay, gramsPerBird: Math.round(grams * 100) / 100 });
    });
    const times = item.times.map((time) => time.trim());
    if (times.length === 0) errors[`${stage}.times`] = "Add at least one feeding time";
    else if (times.length > limits.maxSessions)
      errors[`${stage}.times`] = `At most ${limits.maxSessions} sessions`;
    else if (times.some((time) => !TIME.test(time)))
      errors[`${stage}.times`] = "Use HH:MM (24-hour)";
    else if (new Set(times).size !== times.length)
      errors[`${stage}.times`] = "Each time can be used once";
    const low = positive(item.temperatureMin);
    const high = positive(item.temperatureMax);
    if (low === null) errors[`${stage}.temperatureMin`] = "Enter a number above 0";
    if (high === null) errors[`${stage}.temperatureMax`] = "Enter a number above 0";
    if (low !== null && high !== null) {
      if (low >= high) errors[`${stage}.temperatureMax`] = "Max must be higher than min";
      else if (low < limits.temperatureMin || high > limits.temperatureMax)
        errors[`${stage}.temperatureMin`] =
          `Keep between ${limits.temperatureMin} and ${limits.temperatureMax} °C`;
    }
    values[stage] = {
      feedBands: bands,
      times: [...times].sort(),
      temperatureMin: low ?? 0,
      temperatureMax: high ?? 0,
    };
  }
  return Object.keys(errors).length ? { values: null, errors } : { values, errors };
}

/** The full standards (editor, Settings). Slow poll: they change rarely. */
export function useStandards(enabled = true) {
  return usePiResource<StandardsInfo>(enabled ? "/standards" : null, 60_000);
}

/** Active source for badges, from the shared snapshot (no extra request). */
export function useStandardsSource(): { source: StandardsSource | null; chosen: boolean | null } {
  const { snapshot } = usePiSnapshot();
  const value = snapshot?.standards;
  return {
    source: value?.source ?? null,
    chosen: typeof value?.chosen === "boolean" ? value.chosen : null,
  };
}

/** Days a feed band covers, for labels ("Days 25–30", "Day 31 onward"). */
export function bandLabel(
  stage: StandardStage,
  index: number,
  values: StandardsValues,
  toDay: number,
): string {
  const bands = values[stage].feedBands;
  const from = bands[index]?.fromDay ?? 0;
  const next = bands[index + 1]?.fromDay;
  const end = next ? next - 1 : toDay;
  return `Days ${from}–${end}`;
}

/** Save the choice on the Pi (owner only; the gateway and the Pi both check). */
export async function saveStandards(
  source: StandardsSource,
  custom?: StandardsValues,
): Promise<StandardsInfo> {
  const result = await piJson<StandardsInfo>("/standards/save", {
    method: "POST",
    body: source === "custom" ? { source, custom } : { source },
  });
  void refreshSnapshot();
  return result;
}
