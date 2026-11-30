import {
  STAGE_LABEL,
  STANDARD_STAGES,
  type StandardStage,
  type StandardsValues,
} from "@/lib/standards";

const fmtG = (g: number) => `${Number(g.toFixed(2))} g`;
const feedText = (bands: StandardsValues[StandardStage]["feedBands"]) =>
  bands
    .map((x) => `${fmtG(x.gramsPerBird)}${bands.length > 1 ? ` from day ${x.fromDay}` : ""}`)
    .join(", ");

/** Plain list of what changes between two sets of standards, stage by stage. */
export function standardsChanges(from: StandardsValues, to: StandardsValues): string[] {
  const out: string[] = [];
  for (const stage of STANDARD_STAGES) {
    const a = from[stage];
    const b = to[stage];
    const name = STAGE_LABEL[stage];
    if (a.temperatureMin !== b.temperatureMin || a.temperatureMax !== b.temperatureMax)
      out.push(
        `${name} temperature: ${a.temperatureMin}–${a.temperatureMax} °C → ${b.temperatureMin}–${b.temperatureMax} °C`,
      );
    if (feedText(a.feedBands) !== feedText(b.feedBands))
      out.push(
        `${name} feed per bird per day: ${feedText(a.feedBands)} → ${feedText(b.feedBands)}`,
      );
    if (a.times.join(",") !== b.times.join(","))
      out.push(
        `${name} feeding times: ${a.times.join(", ") || "none"} → ${b.times.join(", ") || "none"}`,
      );
  }
  return out;
}
