// Safe restart / power-off of the Raspberry Pi (SPEC-system-power.md).
// Owner account only (the gateway answers 403 OWNER_ONLY for others), so the
// controls are shown only to the owner. Each action is confirmed inside the
// card, never with a browser pop-up. Power-off always stays off: timed
// power-off (RTC wake) is disabled after it failed Checkpoint P-A (2026-11-08).
// No extra polling: the shared snapshot shows when the Pi is back.
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/poultrix/ui";
import { useOwner } from "@/components/poultrix/use-owner";
import { piErrorMessage, piJson } from "@/lib/pi-client";
import { usePiSnapshot } from "@/lib/pi-snapshot";

const STORAGE_KEY = "poultrix_power_action";
// The Pi needs well over this long to go down and come back, so a successful
// snapshot after it means the Pi is really back (not the last poll before shutdown).
const BACK_ONLINE_AFTER_MS = 45_000;

type Action = "reboot" | "power-off";
type PendingAction = { action: Action; at: number };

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

const CONSEQUENCE: Record<Action, { title: string; body: string; yes: string }> = {
  reboot: {
    title: "Restart the system?",
    body: "The app goes offline for about 2 minutes. Feeding is stopped first, and the climate control pauses briefly while the controller restarts.",
    yes: "Restart now",
  },
  "power-off": {
    title: "Power off and stay off?",
    body: "Nothing can turn it back on remotely. The controller runs on the Raspberry Pi's power, so the heating bulbs and fans go off until someone at the farm presses the Pi's power button (or unplugs and replugs it). Chicks may get cold or hot.",
    yes: "Power off: stays off",
  },
};

export function SystemPowerCard() {
  const { snapshot, error, updatedAt } = usePiSnapshot();
  const { owner, checkFailed } = useOwner();
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [confirming, setConfirming] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const yesRef = useRef<HTMLButtonElement>(null);

  useEffect(() => setPending(readPending()), []);
  useEffect(() => {
    if (confirming) yesRef.current?.focus();
  }, [confirming]);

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
      setMessage({
        tone: "ok",
        text:
          pending.action === "reboot"
            ? "The system restarted and is back online."
            : "The system is back online.",
      });
    }
  }, [pending, snapshot, error, updatedAt]);

  const gates =
    (snapshot?.feedingStatus as { gates?: Record<string, { status?: string }> } | null)?.gates ??
    {};
  const dispensing = Object.values(gates).some((gate) => gate?.status === "DISPENSING");

  async function run(action: Action) {
    setConfirming(null);
    setBusy(true);
    setMessage(null);
    try {
      await piJson(action === "reboot" ? "/system/reboot" : "/system/power-off", {
        body:
          action === "reboot"
            ? { confirm: "REBOOT" }
            : { confirm: "POWEROFF", minutes: null, stayOff: true },
      });
      const next: PendingAction = { action, at: Date.now() };
      savePending(next);
      setPending(next);
    } catch (cause) {
      setMessage({ tone: "error", text: piErrorMessage(cause) });
    } finally {
      setBusy(false);
    }
  }

  const banner = pending
    ? pending.action === "reboot"
      ? "Restarting… The app comes back by itself in about 2 minutes."
      : "Powered off. Turn it on at the farm: press the Raspberry Pi's power button, or unplug and replug it."
    : null;
  const blocked = busy || dispensing || !!pending;

  return (
    <Card className="border-danger/30">
      <CardTitle>System power</CardTitle>
      <p className="text-sm text-muted-foreground">
        Restart or power off the Raspberry Pi safely. Feeding is stopped first.
      </p>
      {banner && (
        <p
          role="status"
          className="mt-3 rounded-xl border border-warn/40 bg-warn-soft p-3 text-sm text-foreground"
        >
          {banner}
        </p>
      )}

      {owner === false ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Only the farm owner can restart or power off the system.
        </p>
      ) : owner === null ? (
        <p className="mt-4 text-sm text-muted-foreground">
          {checkFailed
            ? "Couldn't check your account. Power controls are unavailable for now."
            : "Checking your account…"}
        </p>
      ) : confirming ? (
        <div
          role="alertdialog"
          aria-labelledby="power-confirm-title"
          className="mt-4 rounded-xl border border-danger/40 bg-danger-soft p-4"
          onKeyDown={(e) => {
            if (e.key === "Escape") setConfirming(null);
          }}
        >
          <p id="power-confirm-title" className="font-semibold">
            {CONSEQUENCE[confirming].title}
          </p>
          <p className="mt-1 text-sm">{CONSEQUENCE[confirming].body}</p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <Button
              ref={yesRef}
              size="lg"
              variant={confirming === "power-off" ? "destructive" : "default"}
              className="h-12"
              onClick={() => void run(confirming)}
            >
              {CONSEQUENCE[confirming].yes}
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="h-12"
              onClick={() => setConfirming(null)}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <Button
            variant="outline"
            size="lg"
            className="h-12"
            disabled={blocked}
            onClick={() => setConfirming("reboot")}
          >
            {busy ? "Working…" : "Restart system…"}
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="h-12 border-danger/50 text-danger-text hover:bg-danger-soft"
            disabled={blocked}
            onClick={() => setConfirming("power-off")}
          >
            Power off (stays off)…
          </Button>
        </div>
      )}
      {dispensing && owner && (
        <p className="mt-2 text-sm text-muted-foreground">
          Unavailable while feed is being dispensed.
        </p>
      )}
      {message && (
        <p
          role={message.tone === "error" ? "alert" : "status"}
          className={`mt-3 text-sm ${message.tone === "error" ? "font-medium text-danger-text" : ""}`}
        >
          {message.text}
        </p>
      )}
    </Card>
  );
}
