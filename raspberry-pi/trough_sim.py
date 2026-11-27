"""Maintenance trough simulation (owner, 2026-11-27).

The gate model is accurate but the trough load cell drifts, so the owner can
switch on a simulated trough reading on the maintenance site. While it is on,
the trough weight the main app shows is built from the dispensed estimate:

* every hole adds its share of the gate model (`gate_grams(t) / 5`), rising
  while that hole is open, one hole after another like the real feed;
* the shown value wobbles a little (a few grams), like a real scale;
* the owner catches each hole in its own container (owner, 2026-11-27). When
  the REAL load cell sees containers taken out (a sudden drop), the simulated
  trough loses that many holes: take out one container and it goes down by
  one hole. Taking them all out returns it to exactly 0 g (also when the scale
  is back at about its empty level from before the feed).

The simulated trough is kept as portions (one per hole poured), so a removal
always takes away whole holes, whatever the scale's exact reading. The scale
read one 45 g container as ~70 g, so the count rounds down a little: a drop
counts as one more hole only from ROUND_UP_AT of a hole (not half). The real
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
ROUND_UP_AT = 0.65              # 1.6 holes' worth of drop = 1 hole, 1.7 = 2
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
        self.empty_real = []    # real readings while the simulated trough is empty
        self.empty_level = None # median of those: the scale's empty-trough level
        self.rng = rng or random.Random()
        self.revision = 0       # bumped on every change worth saving (to_dict)

    # ---- switching -------------------------------------------------
    def enable(self, now):
        self.enabled = True
        self.revision += 1
        self.reset(now, "enabled")

    def disable(self):
        self.enabled = False
        self.revision += 1
        self.portions, self.pours = [], []
        self.watch_from = None

    def reset(self, now, reason):
        self.portions, self.pours = [], []
        self.watch_from = None
        self.real = []
        self.pending = None
        self.last_reset = reason
        self.revision += 1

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
        self.empty_real = []    # keep empty_level from before this feed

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
        done = [[p[3], p[2]] for p in self.pours if p[1] <= now]
        if done:
            self.portions += done
            self.revision += 1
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
        if self.enabled and not self.portions and not self.pours:
            self.empty_real = (self.empty_real + [grams])[-REAL_WINDOW:]
            self.empty_level = statistics.median(self.empty_real)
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
        hole = statistics.median(grams_list)
        back_to_empty = self.empty_level is not None and after <= self.empty_level + max(STEP_MIN_GRAMS, hole / 2)
        chosen = set(range(len(self.portions))) if back_to_empty else self._match(drop)
        if not chosen:
            return 0.0
        if len(chosen) == len(self.portions):
            self.reset(now, "emptied")
            self.last_removed = round(total, 1)
            return total
        removed = sum(self.portions[i][1] for i in chosen)
        self.portions = [p for i, p in enumerate(self.portions) if i not in chosen]
        self.last_reset = "feed_removed"
        self.revision += 1
        self.last_removed = round(removed, 1)
        return removed

    def _match(self, drop):
        """Holes (portion indexes) to take out for a real drop of `drop` grams:
        the holes whose total is closest to the drop, rounding down a little."""
        grams = [g for _, g in self.portions]
        hole = statistics.median(grams)
        return closest_subset(grams, drop - (ROUND_UP_AT - 0.5) * hole)

    # ---- saving across Pi restarts ----------------------------------
    def to_dict(self):
        """What survives a restart: the switch, the holes in the trough (only
        finished pours: a restart stops a running feed), the empty level."""
        return {"enabled": self.enabled, "portions": [list(p) for p in self.portions],
                "batch": self.batch, "emptyLevel": self.empty_level,
                "lastReset": self.last_reset, "lastRemovedGrams": self.last_removed}

    def load_dict(self, data, now):
        """Restore to_dict() output; removal watching resumes from `now`."""
        if not isinstance(data, dict) or type(data.get("enabled")) is not bool:
            return False
        portions = [[int(b), float(g)] for b, g in data.get("portions") or []
                    if isinstance(g, (int, float)) and g > 0]
        level = data.get("emptyLevel")
        self.enabled = data["enabled"]
        self.portions = portions if self.enabled else []
        self.pours, self.real, self.pending, self.empty_real = [], [], None, []
        self.batch = int(data.get("batch") or 0)
        self.empty_level = float(level) if isinstance(level, (int, float)) else None
        self.last_reset = data.get("lastReset")
        self.last_removed = data.get("lastRemovedGrams")
        self.watch_from = now if self.portions else None
        return True

    def snapshot(self, now):
        return {"enabled": self.enabled, "grams": round(self.value(now), 1) if self.enabled else None,
                "pouring": self.enabled and self.pouring(now), "lastReset": self.last_reset,
                "lastRemovedGrams": self.last_removed}
