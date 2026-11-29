// One source for "is the system online?", shared by the header pill and the
// Dashboard's status line so they can never tell different stories.
import { useEffect, useSyncExternalStore } from "react";
import type { Hardware } from "@/lib/live-hardware";
import { usePiSnapshot } from "@/lib/pi-snapshot";

export type SystemLink = {
  /** "online" is the only state in which the Dashboard may say the flock is fine. */
  state:
    | "online"
    | "checking"
    | "reconnecting"
    | "pi-offline"
    | "arduino-offline"
    | "connecting"
    | "not-approved"
    | "signed-out";
  label: string;
  title: string;
  dot: string;
};

/** Failed polls in a row before the farm counts as unreachable (one miss on mobile data is normal). */
export const MISSES_BEFORE_OFFLINE = 2;

/** Pi reachable + Arduino connected + Arduino sees the Pi heartbeat = Online. */
export function systemLink(
  hardware: Hardware | null,
  error: string | null,
  code: string | null,
  missedPolls = MISSES_BEFORE_OFFLINE,
): SystemLink {
  if (!hardware) {
    if (code === "NOT_APPROVED")
      return {
        state: "not-approved",
        label: "Not approved",
        title: "This account isn't approved for Poultrix",
        dot: "bg-warn",
      };
    if (code === "AUTH_REQUIRED" || code === "SESSION_INVALID")
      return {
        state: "signed-out",
        label: "Signed out",
        title: "Sign in again to see live data",
        dot: "bg-warn",
      };
    if (!error)
      return {
        state: "checking",
        label: "Checking…",
        title: "Contacting the Raspberry Pi",
        dot: "bg-muted-foreground",
      };
    return missedPolls < MISSES_BEFORE_OFFLINE
      ? {
          state: "reconnecting",
          label: "Reconnecting…",
          title: `The last update didn't arrive (${error}); trying again`,
          dot: "bg-warn",
        }
      : {
          state: "pi-offline",
          label: "Pi offline",
          title: `Raspberry Pi unreachable (${error})`,
          dot: "bg-danger",
        };
  }
  if (hardware.connected !== true || hardware.arduinoOnline === false) {
    return {
      state: "arduino-offline",
      label: "Arduino offline",
      title: "Pi reachable; Arduino not connected",
      dot: "bg-danger",
    };
  }
  if (hardware.piSeenByArduino === false) {
    return {
      state: "connecting",
      label: "Connecting…",
      title: "Arduino connected; waiting for it to see the Pi heartbeat",
      dot: "bg-warn",
    };
  }
  return {
    state: "online",
    label: "Online",
    title: "Pi and Arduino connected; automatic control",
    dot: "bg-ok",
  };
}

// Consecutive failed polls, counted once per snapshot update for the whole app.
// Module-level so a page that remounts during an outage keeps the count.
let missed = 0;
let seenAt: number | null = null;
const listeners = new Set<() => void>();

function record(updatedAt: number, ok: boolean) {
  if (updatedAt === seenAt) return;
  seenAt = updatedAt;
  const next = ok ? 0 : missed + 1;
  if (next === missed) return;
  missed = next;
  listeners.forEach((listener) => listener());
}

/** Number of failed snapshot polls in a row (0 while updates arrive). */
export function useMissedPolls(): number {
  const { snapshot, error, updatedAt } = usePiSnapshot();
  useEffect(() => {
    if (updatedAt !== null && (snapshot || error)) record(updatedAt, !!snapshot);
  }, [updatedAt, snapshot, error]);
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => missed,
    () => 0,
  );
}
