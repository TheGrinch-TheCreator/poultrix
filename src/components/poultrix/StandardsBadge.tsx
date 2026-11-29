import { Pill } from "@/components/poultrix/ui";
import { useStandardsSource } from "@/lib/standards";

/** "Standard: PCARRD" / "Standard: Custom", from the shared snapshot. */
export function StandardsBadge() {
  const { source } = useStandardsSource();
  if (!source) return null;
  return (
    <Pill tone={source === "custom" ? "info" : "neutral"}>
      Standard: {source === "custom" ? "Custom" : "PCARRD"}
    </Pill>
  );
}
