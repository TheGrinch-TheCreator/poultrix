"""Maintenance trough simulation (owner, 2026-11-27).

The gate model is accurate but the trough load cell drifts, so the owner can
switch on a simulated trough reading on the maintenance site. While it is on,
the trough weight the main app shows is built from the dispensed estimate:

* every hole adds its share of the gate model (`gate_grams(t) / 5`), rising
  while that hole is open, one hole after another like the real feed;
* the shown value wobbles a little (a few grams), like a real scale;
* when the REAL load cell sees feed taken out (a sudden drop), the simulated
  trough loses the poured portions whose total best matches that drop: take
  out one container and it goes down by that container. A drop close to the
  whole amount returns it to exactly 0 g.

The simulated trough is kept as portions (one per hole poured, tagged with the
dispense it came from), so a removal always takes away whole portions,
whatever the scale's exact reading (it can be ~30 % off). Whole dispenses
(one container per feed) are matched first, when their total is within
BATCH_TOLERANCE of the drop; otherwise single holes (a container per hole). The real
scale is only used for the SIZE of a sudden drop (median of 8 readings now vs
the 8 before), never for slow drift. Lifting a container out takes a few
readings, so a drop is confirmed one window later and measured from the level
before it to the settled level after it (one removal counts once, whole).

Feeding decisions (full-trough skip, low-rise check) and session records keep
using the real load cell. Pure logic: time and randomness are passed in.
"""

import random
import statistics

HOLES_PER_GATE = 5
HOLE_GAP_SECONDS = 1.0          # must match feeding_schedule / firmware HOLE_GAP_MS
SETTLE_SECONDS = 4.0            # after the last pour, before watching for removal
REAL_WINDOW = 8                 # median of this many real readings (2 s apart; farm noise ~±30 g)
STEP_MIN_GRAMS = 30.0           # a sudden drop smaller than this is noise
STEP_MIN_PORTION = 0.6          # ...and it must be at least 60 % of the smallest portion
BATCH_TOLERANCE = 0.35          # a whole dispense matches a drop within ±35 %
EMPTY_FRACTION = 0.8            # a drop of 80 % of the total or more empties the trough
NOISE_GRAMS = 1.5               # wobble: ±(NOISE_GRAMS + NOISE_FRACTION × value)
NOISE_FRACTION = 0.008


def hole_grams(hole_seconds, rate, offset=0.0):
    """Estimated grams from ONE hole: the gate model is the total of 5 holes."""
    if not rate or hole_seconds <= 0:
        return 0.0
    return max(0.0, (offset + rate * hole_seconds) / HOLES_PER_GATE)


def closest_subset(portions, target):
    """Indexes of the portions whose sum is closest to `target` (whole grams).
    Ties keep the smaller removal."""
    reachable = {0: ()}
    for index, grams in enumerate(portions):
        weight = max(1, int(round(grams)))
        for total, chosen in list(reachable.items()):
            reachable.setdefault(total + weight, chosen + (index,))
    best = min(reachable, key=lambda total: (abs(total - target), total))
    return set(reachable[best])


class TroughSim:
    def __init__(self, rng=None):
        self.enabled = False
        self.portions = []      # [dispense id, grams] of finished pours (one per hole)
        self.pours = []         # [start, end, grams, dispense id] still running or in the future
        self.batch = 0          # dispense id
        self.real = []          # recent real readings [(time, grams)], any zero
        self.watch_from = None  # monotonic time removal watching starts
        self.last_reset = None  # what last took feed out: feed_removed / emptied / manual / enabled
        self.last_removed = None
        self.pending = None     # level before a drop that is waiting to settle
        self.rng = rng or random.Random()

    # ---- switching -------------------------------------------------
    def enable(self, now):
        self.enabled = True
        self.reset(now, "enabled")

    def disable(self):
        self.enabled = False
        self.portions, self.pours = [], []
        self.watch_from = None

    def reset(self, now, reason):
        self.portions, self.pours = [], []
        self.watch_from = None
        self.real = []
        self.pending = None
        self.last_reset = reason

    # ---- dispensing ------------------------------------------------
    def add_holes(self, now, hole_seconds, grams_per_hole, holes=HOLES_PER_GATE):
        """Holes open one after another from `now`, each for `hole_seconds`."""
        if not self.enabled or hole_seconds <= 0 or grams_per_hole <= 0:
            return
        self._settle(now)
        self.batch += 1
        for k in range(holes):
            start = now + k * (hole_seconds + HOLE_GAP_SECONDS)
            self.pours.append([start, start + hole_seconds, grams_per_hole, self.batch])
        self.watch_from = self.pours[-1][1] + SETTLE_SECONDS
        self.real = []
        self.pending = None

    def finish(self, now):
        """The Arduino reported the feed COMPLETED: count every hole in full,
        even if the Pi's timing runs slightly behind the Arduino's."""
        for pour in self.pours:
            pour[0], pour[1] = min(pour[0], now), min(pour[1], now)
        self.watch_from = now + SETTLE_SECONDS
        self._settle(now)

    def stop(self, now):
        """Gates stopped: keep what already fell, drop holes not yet poured."""
        if not self.pours:
            return
        for pour in self.pours:
            start, end, grams, _batch = pour
            if start >= now:
                pour[2] = 0.0
            elif end > now:
                pour[2] = grams * (now - start) / (end - start)
                pour[1] = now
        self.pours = [p for p in self.pours if p[2] > 0]
        self.watch_from = now + SETTLE_SECONDS
        self.real = []
        self.pending = None
        self._settle(now)

    def _settle(self, now):
        self.portions += [[p[3], p[2]] for p in self.pours if p[1] <= now]
        self.pours = [p for p in self.pours if p[1] > now]

    def pouring(self, now):
        return bool(self.pours) and any(p[1] > now for p in self.pours)

    def value(self, now):
        """Simulated grams without the wobble."""
        self._settle(now)
        running = sum(p[2] * (now - p[0]) / (p[1] - p[0]) for p in self.pours if p[0] < now)
        return sum(g for _, g in self.portions) + running

    def display(self, now):
        """Grams to show: the value plus a small scale-like wobble; exactly 0 when empty."""
        value = self.value(now)
        if value <= 0:
            return 0.0
        spread = NOISE_GRAMS + NOISE_FRACTION * value
        return round(max(0.0, value + self.rng.uniform(-spread, spread)), 1)

    # ---- real load cell -------------------------------------------
    def observe_real(self, now, grams):
        """Feed every real reading (any zero). Returns the grams taken out of
        the simulation when a removal is seen, else 0."""
        if grams is None:
            return 0.0
        self._settle(now)
        if not self.enabled or self.pours or self.watch_from is None or now < self.watch_from:
            self.real, self.pending = [], None
            return 0.0
        self.real = (self.real + [(now, grams)])[-3 * REAL_WINDOW:]
        if len(self.real) < 2 * REAL_WINDOW or not self.portions:
            return 0.0
        grams_list = [g for _, g in self.portions]
        threshold = max(STEP_MIN_GRAMS, STEP_MIN_PORTION * min(grams_list))
        after = statistics.median(g for _, g in self.real[-REAL_WINDOW:])
        if self.pending is None:
            # The level before: the lower of the two windows before (when there
            # are two), so the end of a short upward spike is not a "drop".
            earlier = self.real[:-REAL_WINDOW]
            before = min(statistics.median(g for _, g in earlier[i:i + REAL_WINDOW])
                         for i in range(0, len(earlier) - REAL_WINDOW + 1, REAL_WINDOW))
            if before - after >= threshold:
                # Wait one more window so the whole removal has happened.
                self.pending = {"level": before, "readings": 0}
            return 0.0
        self.pending["readings"] += 1
        if self.pending["readings"] < REAL_WINDOW:
            return 0.0
        drop = self.pending["level"] - after
        self.pending = None
        self.real = self.real[-REAL_WINDOW:]
        total = sum(grams_list)
        if drop < threshold:
            return 0.0  # it came back: a hand on the trough, not a removal
        if drop >= EMPTY_FRACTION * total:
            self.reset(now, "emptied")
            self.last_removed = round(total, 1)
            return total
        chosen = self._match(drop)
        if not chosen:
            return 0.0
        removed = sum(self.portions[i][1] for i in chosen)
        self.portions = [p for i, p in enumerate(self.portions) if i not in chosen]
        self.last_reset = "feed_removed"
        self.last_removed = round(removed, 1)
        return removed

    def _match(self, drop):
        """Portion indexes to take out for a real drop of `drop` grams."""
        batches = {}
        for index, (batch, grams) in enumerate(self.portions):
            batches.setdefault(batch, []).append(index)
        ids = list(batches)
        sums = [sum(self.portions[i][1] for i in batches[b]) for b in ids]
        picked = closest_subset(sums, drop)
        if picked:
            matched = sum(sums[i] for i in picked)
            if abs(matched - drop) <= BATCH_TOLERANCE * matched:
                return {i for k in picked for i in batches[ids[k]]}
        return closest_subset([g for _, g in self.portions], drop)

    def snapshot(self, now):
        return {"enabled": self.enabled, "grams": round(self.value(now), 1) if self.enabled else None,
                "pouring": self.enabled and self.pouring(now), "lastReset": self.last_reset,
                "lastRemovedGrams": self.last_removed}
