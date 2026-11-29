// Safe restart / timed power-off of the Raspberry Pi (SPEC-system-power.md).
// Owner account only (the gateway answers 403 OWNER_ONLY for others).
// No extra polling: the shared snapshot shows when the Pi is back.
import { useEffect, useState } from "react";
import { Card, CardTitle } from "@/components/poultrix/ui";
import { piErrorMessage, piJson } from "@/lib/pi-client";
import { usePiSnapshot } from "@/lib/pi-snapshot";

const STORAGE_KEY = "poultrix_power_action";
// Timed power-off (RTC wake) is disabled: the Pi did not wake in Checkpoint P-A
// (2026-11-08). Power off always stays off until it is fixed and re-tested.
// The Pi needs well over this long to go down and come back, so a successful
// snapshot after it means the Pi is really back (not the last poll before shutdown).
const BACK_ONLINE_AFTER_MS = 45_000;

type PendingAction = {
  action: "reboot" | "power-off";
  at: number;
  wakeAt: string | null;
  stayOff: boolean;
};
type PowerResponse = { success: boolean; wakeAt: string | null; stayOff: boolean };

function readPending(): PendingAction | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PendingAction) : null;
  } catch {
    return null;
  }
}

function savePending(value: PendingAction | null) {
  try {
    if (value) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}

const timeText = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "";

export function SystemPowerCard() {
  const { snapshot, error, updatedAt } = usePiSnapshot();
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => setPending(readPending()), []);

  // Clear the banner once the Pi answers again after going down.
  useEffect(() => {
    if (
      pending &&
      snapshot &&
      !error &&
      updatedAt &&
      updatedAt > pending.at + BACK_ONLINE_AFTER_MS
    ) {
      savePending(null);
      setPending(null);
      setMessage(
        pending.action === "reboot"
          ? "The system restarted and is back online."
          : "The system is back online.",
      );
    }
  }, [pending, snapshot, error, updatedAt]);

  const gates =
    (snapshot?.feedingStatus as { gates?: Record<string, { status?: string }> } | null)?.gates ??
    {};
  const dispensing = Object.values(gates).some((gate) => gate?.status === "DISPENSING");

  async function run(action: PendingAction["action"]) {
    const stayOff = action === "power-off";
    const prompt =
      action === "reboot"
        ? "Restart the system now?\n\nThe site goes offline for about 2 minutes. Feeding is stopped first, and climate control pauses briefly while the Arduino restarts."
        : "Power off and STAY OFF?\n\nNothing can turn it back on remotely. Someone must press the Raspberry Pi's power button or unplug and replug it.\n\nThe Arduino is powered by the Pi: the heating bulbs, fans and LCD go OFF until then. Chicks may get cold or hot.";
    if (!window.confirm(prompt)) return;
    setBusy(true);
    setMessage(null);
    try {
      const body =
        action === "reboot"
          ? { confirm: "REBOOT" }
          : { confirm: "POWEROFF", minutes: null, stayOff };
      const result = await piJson<PowerResponse>(
        action === "reboot" ? "/system/reboot" : "/system/power-off",
        { body },
      );
      const next: PendingAction = {
        action,
        at: Date.now(),
        wakeAt: result.wakeAt ?? null,
        stayOff: Boolean(result.stayOff),
      };
      savePending(next);
      setPending(next);
    } catch (cause) {
      setMessage(piErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const banner = pending
    ? pending.action === "reboot"
      ? "Restarting… The site comes back by itself in about 2 minutes."
      : pending.stayOff
        ? "Powered off. Turn it on at the farm (Pi power button, or unplug and replug)."
        : `Powered off until about ${timeText(pending.wakeAt)}. It turns itself back on.`
    : null;

  return (
    <Card className="lg:col-span-2">
      <CardTitle>System power</CardTitle>
      <p className="text-sm text-muted-foreground">
        Restart or power off the Raspberry Pi safely. Feeding is stopped first. Only the farm
        owner's account can do this.
      </p>
      {banner && (
        <p
          role="status"
          className="mt-3 rounded-lg border border-warn/40 bg-warn/10 p-3 text-sm text-warn-text"
        >
          {banner}
        </p>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          className="rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-40 hover:bg-muted"
          disabled={busy || dispensing || !!pending}
          onClick={() => void run("reboot")}
        >
          Restart system
        </button>
        <button
          className="rounded-lg border border-danger/50 px-4 py-2 text-sm font-medium text-danger-text disabled:opacity-40 hover:bg-danger/10"
          disabled={busy || dispensing || !!pending}
          onClick={() => void run("power-off")}
        >
          Power off (stays off)
        </button>
      </div>
      {dispensing && (
        <p className="mt-2 text-xs text-muted-foreground">
          Unavailable while feed is being dispensed.
        </p>
      )}
      <p className="mt-3 text-xs text-muted-foreground">
        The Arduino is powered by the Raspberry Pi, so the heating bulbs, fans and LCD go off while the Pi
        is off. After a power-off, someone at the farm must turn it back on (Pi power button, or
        unplug and replug).
      </p>
      {message && <p className="mt-2 text-sm">{message}</p>}
    </Card>
  );
}
