"""Maintenance trough simulation (owner, 2026-11-27/28).

The gate model is accurate but the trough load cell drifts, so the owner can
switch on a simulated trough reading on the maintenance site. While it is on,
the trough weight the main app shows (and, owner 2026-11-28, the amount
feeding dispenses) is built from what is known to be in the trough:

* every hole adds its share of the gate model (`gate_grams(t) / 5`), rising
  while that hole is open, one hole after another like the real feed;
* a PRESET (e.g. 300 g) waits until the real scale sees feed put in by hand
  (a sudden rise), then that amount is added to what is shown;
* the birds eat it at the flock's planned rate (stage g/bird/day × birds,
  spread over 24 h; `set_eat_rate`), oldest feed first;
* the shown value wobbles a little (a few grams), like a real scale;
* the owner catches each hole in its own container (owner, 2026-11-27). When
  the real scale sees containers taken out (a sudden drop), the simulated
  trough loses that many holes: take out one container and it goes down by
  one hole. Taking them all out returns it to exactly 0 g (also when the scale
  is back at about its empty level from before the feed).

The simulated trough is kept as portions (one per hole poured, one per
preset), so a removal always takes away whole holes, whatever the scale's
exact reading. The scale read one 45 g container as ~70 g, so the count
rounds down a little: a drop counts as one more hole only from ROUND_UP_AT of
a hole (not half). The real scale is only used for the SIZE of a sudden
change (median of 8 readings now vs the 8 before), never for slow drift.
Lifting a container out takes a few readings, so a change is confirmed one
window later and measured from the level before it to the settled level
after it (one change counts once, whole).

Pure logic: time and randomness are passed in.
"""

import random
import statistics

HOLES_PER_GATE = 5
HOLE_GAP_SECONDS = 1.0          # must match feeding_schedule / firmware HOLE_GAP_MS
SETTLE_SECONDS = 4.0            # after the last pour, before watching the real scale
REAL_WINDOW = 8                 # median of this many real readings (2 s apart; farm noise ~±30 g)
STEP_MIN_GRAMS = 30.0           # a sudden change smaller than this is noise
STEP_MIN_PORTION = 0.6          # ...and a drop must be at least 60 % of the smallest portion
ROUND_UP_AT = 0.65              # 1.6 holes' worth of drop = 1 hole, 1.7 = 2
PRESET_MIN_FRACTION = 0.4       # a rise of 40 % of the preset (the scale is ~30 % off) applies it
RISE_RECENT = 3                 # a preset's rise: median of the last 3 readings (6 s)...
RISE_BASE = 8                   # ...against the median of up to 8 readings before them (at least 3)
RISE_CONFIRM = 2                # ...still up 2 readings later: add the preset (~6-8 s after the feed goes in)
DROP_CONFIRM = 4                # a drop is confirmed 4 readings after it is seen...
DROP_SETTLED = 5                # ...measured on the median of the last 5 readings (a hand press that lifted cancels)
PRESET_FAST_SECONDS = 300       # changing() is True this long after a preset is set (the app polls faster)
PRESET_MAX_GRAMS = 5000.0
MAX_OFFLINE_EAT_SECONDS = 7 * 86400
NOISE_GRAMS = 1.5               # wobble: ±(NOISE_GRAMS + NOISE_FRACTION × value)
NOISE_FRACTION = 0.008


def hole_grams(hole_seconds, rate, offset=0.0):
    """Estimated grams from ONE hole: the gate model is the total of 5 holes."""
    if not rate or hole_seconds <= 0:
        return 0.0
    return max(0.0, (offset + rate * hole_seconds) / HOLES_PER_GATE)


def eat_rate_per_second(daily_flock_grams):
    """The flock's planned daily feed spread over 24 h, in g/s (0 if unknown)."""
    if isinstance(daily_flock_grams, bool) or not isinstance(daily_flock_grams, (int, float)) or daily_flock_grams <= 0:
        return 0.0
    return daily_flock_grams / 86400.0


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
        self.portions = []      # [dispense id, grams] in the trough (one per hole / preset)
        self.pours = []         # [start, end, grams, dispense id] still running or in the future
        self.batch = 0          # dispense id
        self.real = []          # recent real readings [(time, grams)], any zero
        self.watch_from = None  # monotonic time watching the real scale starts (None = now)
        self.last_reset = None  # what last took feed out: feed_removed / emptied / manual / enabled
        self.last_removed = None
        self.pending = None     # a sudden change waiting to settle: {kind, level, readings}
        self.empty_real = []    # real readings while the simulated trough is empty
        self.empty_level = None # median of those: the scale's empty-trough level
        self.preset = None      # grams to add when feed is put in by hand
        self.preset_at = None   # monotonic time the preset was set
        self.last_added = None  # grams of the last preset applied
        self.eat_rate = 0.0     # g/s the birds eat
        self.eat_at = None      # monotonic time eating was last applied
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
        self.preset = None

    def reset(self, now, reason):
        # The real readings are kept: a preset right after "Set to 0 g" can
        # compare against them at once.
        self.portions, self.pours = [], []
        self.watch_from = None
        self.pending = None
        self.last_reset = reason
        self.revision += 1

    def set_preset(self, grams, now=None):
        """Grams to add once the real scale sees feed put in (None cancels)."""
        if grams is not None and (isinstance(grams, bool) or not isinstance(grams, (int, float))
                                  or not 0 < grams <= PRESET_MAX_GRAMS):
            raise ValueError(f"Preset must be 1-{PRESET_MAX_GRAMS:.0f} g")
        self.preset = None if grams is None else round(float(grams), 1)
        self.preset_at = now
        self.pending = None
        self.revision += 1

    def changing(self, now):
        """True while the trough may change any moment: a preset waiting (for
        PRESET_FAST_SECONDS after it was set) or a change being confirmed."""
        if not self.enabled:
            return False
        if self.pending is not None:
            return True
        return self.preset is not None and self.preset_at is not None and now - self.preset_at < PRESET_FAST_SECONDS

    def set_eat_rate(self, now, rate):
        """Birds eat `rate` g/s from now on (eating so far uses the old rate)."""
        self._eat(now)
        self.eat_rate = max(0.0, float(rate or 0.0))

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

    def _eat(self, now):
        """Take what the birds ate since the last call, oldest feed first."""
        if self.eat_at is None or now < self.eat_at:
            self.eat_at = now
            return
        eaten = self.eat_rate * (now - self.eat_at)
        self.eat_at = now
        while eaten > 0 and self.portions:
            if self.portions[0][1] > eaten:
                self.portions[0][1] -= eaten
                return
            eaten -= self.portions.pop(0)[1]
            self.revision += 1  # a portion is gone: worth saving

    def _settle(self, now):
        """Move finished pours into the trough, eating in step: the birds eat
        each hole's feed only from the moment it landed."""
        done = sorted((p for p in self.pours if p[1] <= now), key=lambda p: p[1])
        for end, grams, batch in ((p[1], p[2], p[3]) for p in done):
            self._eat(end)
            self.portions.append([batch, grams])
        if done:
            self.revision += 1
            self.pours = [p for p in self.pours if p[1] > now]
        self._eat(now)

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
        the simulation when a removal is seen, else 0 (a preset applied on a
        rise returns 0; see last_added)."""
        if grams is None:
            return 0.0
        self._settle(now)
        if self.enabled and not self.portions and not self.pours and self.preset is None and self.pending is None:
            # Learn the empty level only while nothing is due to go in: with a
            # preset waiting, the rise IS the feed (it must not become "empty").
            self.empty_real = (self.empty_real + [grams])[-REAL_WINDOW:]
            self.empty_level = statistics.median(self.empty_real)
        if not self.enabled or self.pours or (self.watch_from is not None and now < self.watch_from):
            self.real, self.pending = [], None
            return 0.0
        self.real = (self.real + [(now, grams)])[-3 * REAL_WINDOW:]
        if self.preset and (self.pending is None or self.pending["kind"] == "rise"):
            return self._watch_rise()
        if len(self.real) < 2 * REAL_WINDOW or not self.portions:
            return 0.0
        after = statistics.median(g for _, g in self.real[-REAL_WINDOW:])
        earlier = self.real[:-REAL_WINDOW]
        levels = [statistics.median(g for _, g in earlier[i:i + REAL_WINDOW])
                  for i in range(0, len(earlier) - REAL_WINDOW + 1, REAL_WINDOW)]
        if self.pending is None:
            # Measure from the lower (drop) / higher (rise) of the two windows
            # before, so the end of a short spike is not taken for a change.
            if min(levels) - after >= self._drop_threshold():
                self.pending = {"kind": "drop", "level": min(levels), "readings": 0}
            return 0.0
        # Wait until the whole 8-reading window is past the drop.
        self.pending["readings"] += 1
        if self.pending["readings"] < DROP_CONFIRM:
            return 0.0
        level = self.pending["level"]
        self.pending = None
        after = statistics.median(g for _, g in self.real[-DROP_SETTLED:])
        self.real = self.real[-REAL_WINDOW:]
        drop = level - after
        if not self.portions or drop < self._drop_threshold():
            return 0.0  # it came back: a hand on the trough, not a removal
        grams_list = [g for _, g in self.portions]
        total = sum(grams_list)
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

    def _watch_rise(self):
        """A preset waits for feed put in by hand: a quick rise (median of the
        last RISE_RECENT readings vs the readings before them), still up
        RISE_CONFIRM readings later. Returns 0 (nothing is removed)."""
        if len(self.real) < RISE_RECENT + 3:
            return 0.0
        recent = statistics.median(g for _, g in self.real[-RISE_RECENT:])
        if self.pending is None:
            base = statistics.median(g for _, g in self.real[-RISE_RECENT - RISE_BASE:-RISE_RECENT])
            if recent - base >= self._rise_threshold():
                self.pending = {"kind": "rise", "level": base, "readings": 0}
            return 0.0
        self.pending["readings"] += 1
        if self.pending["readings"] < RISE_CONFIRM:
            return 0.0
        level = self.pending["level"]
        self.pending = None
        if recent - level >= self._rise_threshold():
            self.batch += 1
            self.portions.append([self.batch, self.preset])
            self.last_added, self.preset = self.preset, None
            self.empty_real = []  # keep empty_level from before the hand fill
            self.real = self.real[-RISE_RECENT:]  # judge later drops from the new level
            self.revision += 1
        return 0.0

    def _drop_threshold(self):
        return max(STEP_MIN_GRAMS, STEP_MIN_PORTION * min(g for _, g in self.portions)) if self.portions else STEP_MIN_GRAMS

    def _rise_threshold(self):
        return max(STEP_MIN_GRAMS, PRESET_MIN_FRACTION * (self.preset or 0))

    def _match(self, drop):
        """Holes (portion indexes) to take out for a real drop of `drop` grams:
        the holes whose total is closest to the drop, rounding down a little."""
        grams = [g for _, g in self.portions]
        hole = statistics.median(grams)
        return closest_subset(grams, drop - (ROUND_UP_AT - 0.5) * hole)

    # ---- saving across Pi restarts ----------------------------------
    def to_dict(self, now, wall):
        """What survives a restart: the switch, what is in the trough (only
        finished pours: a restart stops a running feed), the preset, the empty
        level and the eating rate. `wall` is time.time(), so the eating while
        the Pi was down can be applied on load."""
        self._settle(now)
        return {"enabled": self.enabled, "portions": [list(p) for p in self.portions],
                "batch": self.batch, "emptyLevel": self.empty_level, "preset": self.preset,
                "eatRate": self.eat_rate, "savedAt": wall,
                "lastReset": self.last_reset, "lastRemovedGrams": self.last_removed,
                "lastAddedGrams": self.last_added}

    def load_dict(self, data, now, wall=None):
        """Restore to_dict() output; watching resumes from `now`, and the birds
        have eaten at the saved rate since it was saved (up to 7 days)."""
        if not isinstance(data, dict) or type(data.get("enabled")) is not bool:
            return False
        portions = [[int(b), float(g)] for b, g in data.get("portions") or []
                    if isinstance(g, (int, float)) and g > 0]
        level, preset, rate = data.get("emptyLevel"), data.get("preset"), data.get("eatRate")
        self.enabled = data["enabled"]
        self.portions = portions if self.enabled else []
        self.pours, self.real, self.pending, self.empty_real = [], [], None, []
        self.batch = int(data.get("batch") or 0)
        self.empty_level = float(level) if isinstance(level, (int, float)) else None
        self.preset = float(preset) if self.enabled and isinstance(preset, (int, float)) and preset > 0 else None
        self.eat_rate = float(rate) if isinstance(rate, (int, float)) and rate > 0 else 0.0
        self.last_reset = data.get("lastReset")
        self.last_removed = data.get("lastRemovedGrams")
        self.last_added = data.get("lastAddedGrams")
        self.watch_from = None
        saved = data.get("savedAt")
        offline = (wall - saved) if isinstance(wall, (int, float)) and isinstance(saved, (int, float)) else 0
        self.eat_at = now - min(max(0.0, offline), MAX_OFFLINE_EAT_SECONDS)
        self._eat(now)
        return True

    def snapshot(self, now):
        return {"enabled": self.enabled, "grams": round(self.value(now), 1) if self.enabled else None,
                "pouring": self.enabled and self.pouring(now), "lastReset": self.last_reset,
                "lastRemovedGrams": self.last_removed, "preset": self.preset,
                "lastAddedGrams": self.last_added,
                "eatGramsPerHour": round(self.eat_rate * 3600, 1)}
