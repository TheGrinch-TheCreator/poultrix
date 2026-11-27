"""Maintenance trough simulation (owner, 2026-11-27).

The gate model is accurate but the trough load cell drifts, so the owner can
switch on a simulated trough reading on the maintenance site. While it is on,
the trough weight the main app shows is built from the dispensed estimate:

* every hole adds its share of the gate model (`gate_grams(t) / 5`), rising
  while that hole is open, one hole after another like the real feed;
* the shown value wobbles a little (a few grams), like a real scale;
* when the REAL load cell sees the feed taken out (a clear drop after the
  last pour), the simulated trough returns to exactly 0 g.

Feeding decisions (full-trough skip, low-rise check) and session records keep
using the real load cell. Pure logic: time and randomness are passed in.
"""

import random
import statistics

HOLES_PER_GATE = 5
HOLE_GAP_SECONDS = 1.0          # must match feeding_schedule / firmware HOLE_GAP_MS
SETTLE_SECONDS = 4.0            # after the last pour, before watching for removal
REAL_WINDOW = 5                 # median of this many real readings (HX711 jitter ~±14 g)
REMOVE_MIN_DROP_GRAMS = 50.0    # removal = real reading falls at least this much...
REMOVE_FRACTION = 0.5           # ...and at least half the simulated amount
NOISE_GRAMS = 1.5               # wobble: ±(NOISE_GRAMS + NOISE_FRACTION × value)
NOISE_FRACTION = 0.008


def hole_grams(hole_seconds, rate, offset=0.0):
    """Estimated grams from ONE hole: the gate model is the total of 5 holes."""
    if not rate or hole_seconds <= 0:
        return 0.0
    return max(0.0, (offset + rate * hole_seconds) / HOLES_PER_GATE)


class TroughSim:
    def __init__(self, rng=None):
        self.enabled = False
        self.settled = 0.0      # grams from finished pours
        self.pours = []         # [start, end, grams] still running or in the future
        self.real = []          # recent real readings (grams, any zero)
        self.real_peak = None   # highest real median since the pours settled
        self.watch_from = None  # monotonic time removal watching starts
        self.last_reset = None  # reason of the last return to 0
        self.rng = rng or random.Random()

    # ---- switching -------------------------------------------------
    def enable(self, now):
        self.enabled = True
        self.reset(now, "enabled")

    def disable(self):
        self.enabled = False
        self.settled, self.pours = 0.0, []
        self.real_peak = self.watch_from = None

    def reset(self, now, reason):
        self.settled, self.pours = 0.0, []
        self.real_peak, self.watch_from = None, None
        self.last_reset = reason

    # ---- dispensing ------------------------------------------------
    def add_holes(self, now, hole_seconds, grams_per_hole, holes=HOLES_PER_GATE):
        """Holes open one after another from `now`, each for `hole_seconds`."""
        if not self.enabled or hole_seconds <= 0 or grams_per_hole <= 0:
            return
        self._settle(now)
        for k in range(holes):
            start = now + k * (hole_seconds + HOLE_GAP_SECONDS)
            self.pours.append([start, start + hole_seconds, grams_per_hole])
        self.watch_from = self.pours[-1][1] + SETTLE_SECONDS
        self.real_peak = None

    def stop(self, now):
        """Gates stopped: keep what already fell, drop holes not yet poured."""
        if not self.pours:
            return
        for pour in self.pours:
            start, end, grams = pour
            if start >= now:
                pour[2] = 0.0
            elif end > now:
                pour[2] = grams * (now - start) / (end - start)
                pour[1] = now
        self.pours = [p for p in self.pours if p[2] > 0]
        self.watch_from = now + SETTLE_SECONDS
        self.real_peak = None
        self._settle(now)

    def _settle(self, now):
        done = [p for p in self.pours if p[1] <= now]
        self.settled += sum(p[2] for p in done)
        self.pours = [p for p in self.pours if p[1] > now]

    def pouring(self, now):
        return any(p[0] <= now < p[1] for p in self.pours) or any(p[0] > now for p in self.pours)

    def value(self, now):
        """Simulated grams without the wobble."""
        self._settle(now)
        running = sum(p[2] * (now - p[0]) / (p[1] - p[0]) for p in self.pours if p[0] < now)
        return self.settled + running

    def display(self, now):
        """Grams to show: the value plus a small scale-like wobble; exactly 0 when empty."""
        value = self.value(now)
        if value <= 0:
            return 0.0
        spread = NOISE_GRAMS + NOISE_FRACTION * value
        return round(max(0.0, value + self.rng.uniform(-spread, spread)), 1)

    # ---- real load cell -------------------------------------------
    def observe_real(self, now, grams):
        """Feed every real reading (any zero). Returns True when the feed was removed."""
        if grams is None:
            return False
        self.real = (self.real + [grams])[-REAL_WINDOW:]
        self._settle(now)
        if not self.enabled or len(self.real) < REAL_WINDOW or self.pours:
            return False
        if self.watch_from is None or now < self.watch_from:
            return False
        median = statistics.median(self.real)
        if self.real_peak is None or median > self.real_peak:
            self.real_peak = median
            return False
        total = self.value(now)
        if total <= 0:
            return False
        if self.real_peak - median >= max(REMOVE_MIN_DROP_GRAMS, REMOVE_FRACTION * total):
            self.reset(now, "feed_removed")
            return True
        return False

    def snapshot(self, now):
        return {"enabled": self.enabled, "grams": round(self.value(now), 1) if self.enabled else None,
                "pouring": self.enabled and self.pouring(now), "lastReset": self.last_reset}
