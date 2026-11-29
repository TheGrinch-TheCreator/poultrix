import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { piErrorMessage, type PiError } from "@/lib/pi-client";
import { usePiSnapshot } from "@/lib/pi-snapshot";
import { reasonText, type FeedingSessionRecord } from "@/lib/feeding-reasons";

/**
 * One alert, in farm language. `details` holds the technical wording (part
 * names, raw errors) for the Details toggle; `link` points to the page that
 * helps fix it.
 */
export type LiveAlert = {
  id: string;
  severity: "critical" | "warning" | "info";
  title: string;
  description: string;
  action: string;
  details?: string;
  link?: { to: AlertLinkTarget; label: string };
};
export type AlertLinkTarget =
  "/feeding" | "/environment" | "/ai-stage" | "/hardware" | "/flock" | "/login";
export type AlertAck = { at: string | null; by: string | null };

/* eslint-disable @typescript-eslint/no-explicit-any -- the snapshot parts are untyped Pi JSON */
type Snapshot = {
  health: any;
  status: any;
  ai: any;
  weight: any;
  feeding: any;
  errors: Record<string, string>;
  gatewayError?: PiError | null;
};
/* eslint-enable @typescript-eslint/no-explicit-any */

// Live data comes from the shared snapshot poller; acknowledgements are
// synced separately and much less often (Worker request budget).
const ACK_POLL_MS = 60_000;
/** Polls in a row that must fail before "Can't reach the farm" (one miss on mobile data is normal). */
const MISSES_BEFORE_UNREACHABLE = 2;
/** A temperature must stay outside its target this long before it alerts (no flicker at the edge). */
const TEMPERATURE_HOLD_MS = 30_000;
/** An acknowledged alert must be gone this long, with fresh data, before its acknowledgement is cleared. */
const CLEAR_ACK_AFTER_MS = 60_000;

const listeners = new Set<() => void>();
let lastSuccessful = false;
let subscribers = 0;
let timer: ReturnType<typeof setInterval> | undefined;
let acknowledgements: Record<string, AlertAck> = {};
let acksLoaded = false;
let ackError: string | null = null;
const ackBusy = new Set<string>();
let currentUserId: string | null = null;

/** When each alert was first seen in this session (reset when it clears). */
const firstSeen = new Map<string, number>();
/** When a temperature condition started, for the hold. */
const conditionSince = new Map<string, number>();
/** When an acknowledged alert was last seen missing, for clearing its acknowledgement. */
const ackAbsentSince = new Map<string, number>();
let missedPolls = 0;
let lastPollAt: number | null = null;

function storeAcks(rows: unknown) {
  const list = Array.isArray(rows) ? rows : [];
  acknowledgements = Object.fromEntries(
    list
      .filter(
        (a): a is { alert_id: string; acknowledged_at?: string; acknowledged_by?: string } =>
          !!a && typeof (a as { alert_id?: unknown }).alert_id === "string",
      )
      .map((a) => [a.alert_id, { at: a.acknowledged_at ?? null, by: a.acknowledged_by ?? null }]),
  );
  acksLoaded = true;
}

async function syncAcks() {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error("Sign in to see acknowledgements.");
    currentUserId = session.user?.id ?? null;
    const r = await fetch("/api/alerts/acknowledgements", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store",
    });
    const payload = await r.json();
    if (!r.ok) throw new Error(payload.error || "Couldn't load acknowledgements.");
    storeAcks(payload.acknowledgements);
    ackError = null;
  } catch (e) {
    ackError = e instanceof Error ? e.message : "Couldn't load acknowledgements.";
  }
  emit();
}

async function mutateAck(id: string, method: "POST" | "DELETE"): Promise<boolean> {
  if (ackBusy.has(id)) return false;
  ackBusy.add(id);
  emit();
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token) throw new Error("Sign in again to acknowledge alerts.");
    currentUserId = session.user?.id ?? null;
    const r = await fetch("/api/alerts/acknowledgements", {
      method,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id }),
      cache: "no-store",
    });
    const payload = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(payload.error || "Couldn't reach the farm.");
    storeAcks(payload.acknowledgements);
    ackError = null;
    return true;
  } catch (e) {
    ackError = e instanceof Error ? e.message : "Couldn't save the acknowledgement.";
    return false;
  } finally {
    ackBusy.delete(id);
    emit();
  }
}

function emit() {
  listeners.forEach((fn) => fn());
}
function add(out: LiveAlert[], alert: LiveAlert) {
  if (!out.some((a) => a.id === alert.id)) out.push(alert);
}
const titleCase = (stage: string) => stage.charAt(0) + stage.slice(1).toLowerCase();
const shortDate = (date: string) => {
  const d = new Date(`${date}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? date
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};
/** True once `key` has held for `ms` (and resets the clock when it stops). */
function held(key: string, active: boolean, now: number, ms: number): boolean {
  if (!active) {
    conditionSince.delete(key);
    return false;
  }
  const since = conditionSince.get(key) ?? now;
  conditionSince.set(key, since);
  return now - since >= ms;
}

function deriveAlerts(s: Snapshot | null, now: number): LiveAlert[] {
  if (!s) return [];
  const out: LiveAlert[] = [];
  if (!s.status && !s.health) {
    const code = s.gatewayError?.code;
    if (code === "NOT_APPROVED")
      add(out, {
        id: "account-not-approved",
        severity: "warning",
        title: "Account not approved",
        description: "This account can't see the farm's live data yet.",
        action: "Ask the farm owner to add your email to the approved list.",
      });
    else if (code === "AUTH_REQUIRED" || code === "SESSION_INVALID")
      add(out, {
        id: "session-expired",
        severity: "warning",
        title: "Signed out",
        description: "Live data needs you to be signed in.",
        action: "Sign in again.",
        link: { to: "/login", label: "Sign in" },
      });
    else if (typeof navigator !== "undefined" && navigator.onLine === false)
      add(out, {
        id: "phone-offline",
        severity: "info",
        title: "Your phone is offline",
        description: "This phone has no internet, so the farm can't be checked right now.",
        action: "Reconnect to Wi-Fi or mobile data.",
      });
    else if (missedPolls >= MISSES_BEFORE_UNREACHABLE)
      add(out, {
        id: "api-unreachable",
        severity: "critical",
        title: "Can't reach the farm",
        description:
          "Poultrix hasn't heard from the farm for a while, so readings can't be checked.",
        action: "Check the farm's power and internet. If it stays off, restart the Raspberry Pi.",
        details: `Gateway: ${piErrorMessage(s.gatewayError)}. Pi services: poultrix and cloudflared.`,
        link: { to: "/hardware", label: "System Status" },
      });
    return out;
  }
  if (s.health) {
    const h = s.health;
    if (h.arduino === false)
      add(out, {
        id: "arduino-disconnected",
        severity: "critical",
        title: "Controller not connected",
        description:
          "The Raspberry Pi can't talk to the climate and feeding controller, so live readings stop.",
        action: "Check the controller's USB cable to the Raspberry Pi.",
        details: "Arduino serial connection missing.",
        link: { to: "/hardware", label: "System Status" },
      });
    if (h.camera === false)
      add(out, {
        id: "camera-offline",
        severity: "warning",
        title: "Camera not available",
        description:
          "The stage camera isn't responding. Live view and stage checks pause until it's back.",
        action: "Check the camera cable at the Raspberry Pi.",
        details: "Raspberry Pi camera health check failed.",
        link: { to: "/ai-stage", label: "AI Growth Stage" },
      });
    if (h.aiModel === false)
      add(out, {
        id: "ai-model-unavailable",
        severity: "warning",
        title: "Stage camera AI isn't running",
        description: "Stage checks can't run until it's back.",
        action: "Restart the Raspberry Pi from Settings. If it continues, ask your technician.",
        details: "Classifier model (best.pt) not loaded.",
        link: { to: "/hardware", label: "System Status" },
      });
    if (h.internet === false)
      add(out, {
        id: "internet-unavailable",
        severity: "warning",
        title: "Farm internet problem",
        description:
          "The Raspberry Pi reports trouble with its internet connection; remote updates may stop.",
        action: "Check the farm's Wi-Fi or router.",
      });
    if (Array.isArray(h.issues))
      h.issues.forEach((issue: unknown) => {
        if (typeof issue !== "string" || !issue.trim()) return;
        const normalized = issue
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 90);
        // Do not duplicate the component-specific alerts above.
        if (
          (h.arduino === false && /arduino|serial/.test(issue)) ||
          (h.camera === false && /camera/.test(issue)) ||
          (h.aiModel === false && /ai|model/.test(issue)) ||
          (h.internet === false && /internet|network/.test(issue))
        )
          return;
        add(out, {
          id: `health-${normalized}`,
          severity: "warning",
          title: "System health issue",
          description: "The Raspberry Pi reported a problem.",
          action: "See System Status for details.",
          details: issue,
          link: { to: "/hardware", label: "System Status" },
        });
      });
  } else if (s.errors["health"]) {
    add(out, {
      id: "health-check-unavailable",
      severity: "warning",
      title: "System check unavailable",
      description: "The Raspberry Pi couldn't report its health.",
      action: "See System Status.",
      details: `Health check: ${s.errors["health"]}.`,
      link: { to: "/hardware", label: "System Status" },
    });
  }
  const hw = s.status;
  if (hw?.connected === false && s.health?.arduino !== false)
    add(out, {
      id: "arduino-disconnected",
      severity: "critical",
      title: "Controller not connected",
      description:
        "The Raspberry Pi can't talk to the climate and feeding controller, so live readings stop.",
      action: "Check the controller's USB cable to the Raspberry Pi.",
      details: "Hardware status reports the Arduino disconnected.",
      link: { to: "/hardware", label: "System Status" },
    });
  const live = !!hw?.connected && String(hw.mode || "").toLowerCase() === "live";
  let tooHot = false;
  let tooCold = false;
  if (live) {
    if (hw.temperature == null || hw.humidity == null)
      add(out, {
        id: "dht22-no-reading",
        severity: "warning",
        title: "Temperature sensor not reporting",
        description:
          "Temperature or humidity is missing. The controller switches the heater and fans off until it reads again.",
        action: "Check the temperature sensor's wiring at the controller.",
        details: "DHT22 reading missing.",
        link: { to: "/environment", label: "Climate" },
      });
    else if (Number.isFinite(Number(hw.temperature))) {
      const low = Number(hw.temperatureTarget?.min),
        high = Number(hw.temperatureTarget?.max),
        value = Number(hw.temperature);
      tooHot = Number.isFinite(high) && value > high;
      tooCold = Number.isFinite(low) && value < low;
      if (held("temperature-high", tooHot, now, TEMPERATURE_HOLD_MS))
        add(out, {
          id: "temperature-high",
          severity: "critical",
          title: "Temperature above target",
          description: `${value.toFixed(1)} °C, above the ${high.toFixed(1)} °C maximum for this stage.`,
          action: "Check that the fans are running and the house is ventilated.",
          link: { to: "/environment", label: "Climate" },
        });
      if (held("temperature-low", tooCold, now, TEMPERATURE_HOLD_MS))
        add(out, {
          id: "temperature-low",
          severity: "warning",
          title: "Temperature below target",
          description: `${value.toFixed(1)} °C, below the ${low.toFixed(1)} °C minimum for this stage.`,
          action: "Check that the heating bulbs are on.",
          link: { to: "/environment", label: "Climate" },
        });
    }
    if (hw.lightRaw == null)
      add(out, {
        id: "ldr-no-reading",
        severity: "warning",
        title: "Light sensor not reporting",
        description:
          "The controller isn't sending a light reading, so the light may not switch on and off by itself.",
        action: "Check the light sensor's wiring at the controller.",
        details: "LDR reading missing.",
        link: { to: "/environment", label: "Climate" },
      });
  }
  if (!tooHot) conditionSince.delete("temperature-high");
  if (!tooCold) conditionSince.delete("temperature-low");
  if (s.ai?.error || s.ai?.status === "error")
    add(out, {
      id: "ai-error",
      severity: "warning",
      title: "Camera check failed",
      description: "The last stage check reported an error.",
      action: "Check that the camera shows Live; the next check tries again.",
      details: String(s.ai.error || "The classifier reported an error."),
      link: { to: "/ai-stage", label: "AI Growth Stage" },
    });
  const schedule = s.ai?.schedule;
  if (schedule && schedule.overdueDays > 0 && typeof schedule.overdueStage === "string") {
    // One id per day: acknowledging hides it until the next failed daily check.
    const stage = titleCase(schedule.overdueStage);
    const last = schedule.lastAttempt;
    const seen =
      last?.detectedStage && last.detectedStage === s.status?.stage?.toUpperCase()
        ? ` The last check (${shortDate(last.date)}) saw ${titleCase(last.detectedStage)}${typeof last.confidence === "number" ? ` at ${last.confidence.toFixed(1)}%` : ""}.`
        : "";
    add(out, {
      id: `stage-overdue-${schedule.overdueStage}-${last?.date ?? schedule.batchDay}`,
      severity: "warning",
      title: `${stage} not confirmed yet`,
      description: `Day ${schedule.batchDay}: ${stage} hasn't been confirmed for ${schedule.overdueDays} day${schedule.overdueDays === 1 ? "" : "s"}.${seen}`,
      action:
        "Check the camera view and the lighting. The camera tries again at the next daily check.",
      link: { to: "/ai-stage", label: "AI Growth Stage" },
    });
  }
  // Observe-only pre-check (SPEC-stage-schedule §10): the Pi reports that the flock
  // looks ready for the next stage. No confidence or detection is shown here.
  const ready = schedule?.readyAlert;
  if (ready && typeof ready.stage === "string") {
    const stage = titleCase(ready.stage);
    add(out, {
      id: `stage-ready-${ready.stage}-${ready.date}`,
      severity: "info",
      title: `Flock looks ready for ${stage}`,
      description: `The look-ahead check thinks so; ${stage} can be confirmed from day ${ready.fromDay}.`,
      action: `No action needed: the camera confirms ${stage} at its daily check from day ${ready.fromDay}.`,
      link: { to: "/ai-stage", label: "AI Growth Stage" },
    });
  }
  // Automatic feeding (SPEC-auto-feeding): last session outcome and the switch.
  const auto = s.feeding?.automatic as
    | { enabled?: boolean; disabledReason?: string | null; last?: FeedingSessionRecord | null }
    | undefined;
  if (auto?.disabledReason === "3_consecutive_faults" && !auto.enabled)
    add(out, {
      id: "auto-feeding-disabled",
      severity: "critical",
      title: "Automatic feeding turned off",
      description:
        "Three feeding sessions in a row failed, so automatic feeding switched itself off.",
      action:
        "Check the gates, hopper and controller, then turn automatic feeding back on in Feeding.",
      link: { to: "/feeding", label: "Feeding" },
    });
  const last = auto?.last;
  if (last && last.date === new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" })) {
    const id = last.manual ? `manual-feed-${last.at}` : `auto-feed-${last.date}-${last.time}`;
    const feeding = { to: "/feeding" as const, label: "Feeding" };
    if (last.result === "fault")
      add(out, {
        id: `${id}-fault`,
        severity: "warning",
        title: last.manual ? `Feed now at ${last.time} failed` : `Feeding at ${last.time} failed`,
        description: `The ${last.manual ? "Feed now" : `${last.time} session`} didn't finish: ${reasonText(last.reason)}.`,
        action: last.manual
          ? "Check the gate and hopper, then try again."
          : "Check the gate and hopper; the next session runs as scheduled.",
        link: feeding,
      });
    if (last.check === "low_rise")
      add(out, {
        id: `${id}-low-rise`,
        severity: "warning",
        title: `Feed may not have reached the trough (${last.time})`,
        description: `The trough barely rose after dispensing ${Math.round(last.dispensedGrams ?? 0)} g.`,
        action: "Check that the compartment has feed and the gate isn't jammed.",
        link: feeding,
      });
    if (last.result === "partial")
      add(out, {
        id: `${id}-partial`,
        severity: "info",
        title: `Feeding at ${last.time} was partial`,
        description: "The session needed more feed than one gate opening allows.",
        action: "Check the bird count on Flock, or use Feed now.",
        details: "Gate time limit: 10 s.",
        link: feeding,
      });
    if (last.result === "dispensed" && last.reason?.includes("trough_unreadable"))
      add(out, {
        id: `${id}-unreadable`,
        severity: "info",
        title: `Trough scale unreadable at ${last.time}`,
        description: "The full session amount was given because the trough reading wasn't steady.",
        action: "If this keeps happening, ask your technician to re-zero the trough scale.",
        link: feeding,
      });
    if (last.result === "skipped" && !last.manual && last.reason && last.reason !== "trough_full")
      add(out, {
        id: `${id}-skipped`,
        severity: "info",
        title: `Feeding at ${last.time} skipped`,
        description: `Skipped: ${reasonText(last.reason)}.`,
        action: "The next session runs as scheduled.",
        link: feeding,
      });
  }
  if (s.weight && /^(ERROR|FAULT|DISCONNECTED)$/i.test(String(s.weight.status || "")))
    add(out, {
      id: "weight-fault",
      severity: "warning",
      title: "Feed scale problem",
      description: "A feed scale isn't giving a valid reading.",
      action: "Check the scale's wiring at the controller.",
      details: `HX711 load cell: ${s.weight.status}.`,
      link: { to: "/feeding", label: "Feeding" },
    });
  if (s.feeding?.gates && typeof s.feeding.gates === "object")
    Object.entries(s.feeding.gates).forEach(([gate, value]) => {
      const v = value as { status?: string };
      if (/^(ERROR|FAULT)$/i.test(String(v?.status || "")))
        add(out, {
          id: `gate-${gate}-fault`,
          severity: "warning",
          title: `Feeding gate ${gate} problem`,
          description: "The gate reported a fault.",
          action: "Check the gate and its power before the next feeding.",
          details: `Gate ${gate}: ${v.status} (servo driver PCA9685).`,
          link: { to: "/feeding", label: "Feeding" },
        });
    });
  return out;
}

export async function acknowledgeLiveAlert(id: string) {
  return mutateAck(id, "POST");
}
export async function restoreLiveAlert(id: string) {
  return mutateAck(id, "DELETE");
}

/**
 * Acknowledging silences an alert until its problem clears (owner, 2026-11-30):
 * once an acknowledged alert has been gone for a minute with fresh data, its
 * acknowledgement is removed, so the next occurrence rings the bell again.
 * Never while the farm can't be reached.
 */
function clearResolvedAcks(present: Set<string>, fresh: boolean, now: number) {
  if (!fresh || !acksLoaded) return;
  for (const id of Object.keys(acknowledgements)) {
    if (present.has(id)) {
      ackAbsentSince.delete(id);
      continue;
    }
    const since = ackAbsentSince.get(id) ?? now;
    ackAbsentSince.set(id, since);
    if (now - since >= CLEAR_ACK_AFTER_MS && !ackBusy.has(id)) {
      ackAbsentSince.delete(id);
      void mutateAck(id, "DELETE");
    }
  }
}

export function useLiveAlerts() {
  const { snapshot: pi, error, updatedAt } = usePiSnapshot();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const notify = () => setRevision((v) => v + 1);
    listeners.add(notify);
    subscribers++;
    if (subscribers === 1) {
      void syncAcks();
      timer = setInterval(() => void syncAcks(), ACK_POLL_MS);
    }
    return () => {
      listeners.delete(notify);
      subscribers--;
      if (subscribers === 0) {
        clearInterval(timer);
        timer = undefined;
      }
    };
  }, []);
  void revision;
  // Count failed polls once per snapshot update (shared by every subscriber).
  if (updatedAt !== null && updatedAt !== lastPollAt) {
    lastPollAt = updatedAt;
    missedPolls = pi ? 0 : error ? missedPolls + 1 : missedPolls;
  }
  if (pi) lastSuccessful = true;
  const snapshot: Snapshot | null = pi
    ? {
        health: pi.health,
        status: pi.status,
        ai: pi.ai,
        weight: pi.weight,
        feeding: pi.feedingStatus,
        errors: pi.errors ?? {},
      }
    : error
      ? {
          health: null,
          status: null,
          ai: null,
          weight: null,
          feeding: null,
          errors: {},
          gatewayError: error,
        }
      : null;
  const now = updatedAt ?? 0;
  const all = deriveAlerts(snapshot, now);
  const ids = new Set(all.map((a) => a.id));
  for (const id of ids) if (!firstSeen.has(id)) firstSeen.set(id, now || Date.now());
  for (const id of [...firstSeen.keys()]) if (!ids.has(id) && snapshot) firstSeen.delete(id);
  useEffect(() => {
    clearResolvedAcks(ids, !!pi, now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updatedAt]);
  const active = all.filter((a) => !acknowledgements[a.id]);
  return {
    alerts: active,
    acknowledged: all.filter((a) => !!acknowledgements[a.id]),
    count: active.length,
    loading: !snapshot,
    lastSuccessful,
    ackError,
    /** Acknowledgement time and account id (the Pi stores the account id, not a name). */
    ackInfo: (id: string): AlertAck | null => acknowledgements[id] ?? null,
    isBusy: (id: string) => ackBusy.has(id),
    currentUserId,
    since: (id: string) => firstSeen.get(id) ?? null,
    updatedAt,
  };
}
