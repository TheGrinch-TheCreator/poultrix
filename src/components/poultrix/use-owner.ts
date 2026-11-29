// "Is this account the farm owner?" for UI gating. The answer comes with the
// standards info (a 60 s resource Settings and Flock already use). The last
// known answer is kept, so one failed poll never turns the owner into a helper.
// The gateway and the Pi still enforce owner-only routes; this only decides
// which controls to show.
import { useEffect, useState } from "react";
import { useStandards } from "@/lib/standards";

export type OwnerState = { owner: boolean | null; checkFailed: boolean };

export function useOwner(): OwnerState {
  const { data, error } = useStandards();
  const now = data ? data.isOwner === true : null;
  const [last, setLast] = useState<boolean | null>(now);
  useEffect(() => {
    if (now !== null) setLast(now);
  }, [now]);
  return { owner: now ?? last, checkFailed: !!error && (now ?? last) === null };
}
