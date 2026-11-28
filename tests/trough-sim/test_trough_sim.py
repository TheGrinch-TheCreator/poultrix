"""The maintenance trough simulation (raspberry-pi/trough_sim.py) and its serial
hook `trough_sim_on_message` in raspberry-pi/app.py (extracted with ast, since
app.py needs the Pi hardware).

Run: python -m unittest discover -s tests/trough-sim -v
"""
import ast
import json
import pathlib
import random
import sys
import threading
import unittest

PI = pathlib.Path(__file__).resolve().parents[2] / "raspberry-pi"
sys.path.insert(0, str(PI))
import feeding_schedule  # noqa: E402
import trough_sim  # noqa: E402

RATE, OFFSET = 177.0, -10.1


def sim():
    s = trough_sim.TroughSim(rng=random.Random(1))
    s.enable(0.0)
    return s


def feed_real(s, start, grams, count=30, step=2.0):
    """Real readings every 2 s; returns the time after the last one and the grams removed."""
    t, removed = start, 0.0
    for _ in range(count):
        removed += s.observe_real(t, grams)
        t += step
    return t, removed


class HoleByHole(unittest.TestCase):
    def test_holes_add_one_after_another(self):
        s = sim()
        per_hole = trough_sim.hole_grams(1.0, RATE, OFFSET)
        self.assertAlmostEqual(per_hole, (OFFSET + RATE) / 5)
        s.add_holes(0.0, 1.0, per_hole)
        self.assertAlmostEqual(s.value(0.5), per_hole / 2)          # hole 1 pouring
        self.assertAlmostEqual(s.value(1.5), per_hole)              # gap after hole 1
        self.assertAlmostEqual(s.value(2.5), per_hole * 1.5)        # hole 2 pouring
        end = feeding_schedule.sequence_seconds(1.0)
        self.assertAlmostEqual(s.value(end), feeding_schedule.gate_grams(1.0, RATE, OFFSET))

    def test_single_hole_adds_one_share(self):
        s = sim()
        s.add_holes(0.0, 0.5, 20.0, holes=1)
        self.assertAlmostEqual(s.value(10), 20.0)

    def test_feeds_add_up(self):
        s = sim()
        s.add_holes(0.0, 1.0, 30.0)
        s.add_holes(20.0, 1.0, 30.0)
        self.assertAlmostEqual(s.value(40), 300.0)

    def test_stop_keeps_what_fell(self):
        s = sim()
        s.add_holes(0.0, 1.0, 30.0)
        s.stop(2.5)                      # hole 1 done, hole 2 half poured
        self.assertAlmostEqual(s.value(100), 45.0)

    def test_off_ignores_dispensing(self):
        s = trough_sim.TroughSim()
        s.add_holes(0.0, 1.0, 30.0)
        self.assertEqual(s.value(10), 0.0)
        self.assertFalse(s.snapshot(10)["enabled"])

    def test_tiny_opening_adds_nothing(self):
        self.assertEqual(trough_sim.hole_grams(0.05, RATE, OFFSET), 0.0)


class Display(unittest.TestCase):
    def test_wobbles_a_little(self):
        s = sim()
        s.add_holes(0.0, 1.0, 33.4)
        values = {s.display(100) for _ in range(50)}
        self.assertGreater(len(values), 5)
        for v in values:
            self.assertLess(abs(v - 167.0), 1.5 + 0.008 * 167 + 0.1)

    def test_empty_is_exactly_zero(self):
        self.assertEqual(sim().display(5), 0.0)


class Removal(unittest.TestCase):
    def poured(self, feeds=1):
        """`feeds` feeds of 5 × 31.4 g (157 g each), the last done at 9 s + 20 s per extra feed."""
        s = sim()
        for k in range(feeds):
            s.add_holes(20.0 * k, 1.0, 31.4)
        return s, 20.0 * (feeds - 1) + 14.0

    def test_scale_back_at_empty_level_is_zero(self):
        s = sim()
        t, _ = feed_real(s, -100.0, 10.0, count=10)   # empty trough reads 10 g
        s.add_holes(0.0, 1.0, 31.4)
        t, _ = feed_real(s, 14.0, 160.0)
        t, removed = feed_real(s, t, 20.0)            # only 140 g drop, but back at empty
        self.assertAlmostEqual(removed, 157.0)
        self.assertEqual(s.display(t), 0.0)

    def test_removing_everything_returns_to_zero(self):
        s, t = self.poured()
        t, removed = feed_real(s, t, 150.0)
        self.assertEqual(removed, 0.0)
        t, removed = feed_real(s, t, -5.0)            # 155 g drop: all 5 holes
        self.assertAlmostEqual(removed, 157.0)
        self.assertEqual(s.display(t), 0.0)
        self.assertEqual(s.last_reset, "emptied")

    def test_four_of_five_containers_leaves_one_hole(self):
        s, t = self.poured()
        t, _ = feed_real(s, t, 160.0)
        t, removed = feed_real(s, t, 30.0)          # 130 g drop: 4 containers (scale reads low)
        self.assertAlmostEqual(removed, 125.6)
        self.assertAlmostEqual(s.value(t), 31.4)
        self.assertEqual(s.last_reset, "feed_removed")

    def test_one_container_reading_high_is_one_hole(self):
        s, t = self.poured()                        # 45 g holes as in the farm test
        s.reset(t, "manual"); s.add_holes(t, 1.359, 45.0); t += 14
        t, _ = feed_real(s, t, 215.0)
        t, removed = feed_real(s, t, 145.0)         # scale says 70 g
        self.assertAlmostEqual(removed, 45.0)
        t, removed = feed_real(s, t, 70.0)          # two more out (scale says 75 g)
        self.assertAlmostEqual(removed, 90.0)
        self.assertAlmostEqual(s.value(t), 90.0)

    def test_removing_one_hole_container(self):
        s, t = self.poured()                        # one container under each hole
        t, _ = feed_real(s, t, 160.0)
        t, removed = feed_real(s, t, 128.0)         # one 31.4 g container out
        self.assertAlmostEqual(removed, 31.4)
        self.assertAlmostEqual(s.value(t), 125.6)
        t, removed = feed_real(s, t, 66.0)          # two more out
        self.assertAlmostEqual(removed, 62.8)
        self.assertAlmostEqual(s.value(t), 62.8)

    def test_one_drop_counts_once(self):
        s, t = self.poured(feeds=2)
        t, _ = feed_real(s, t, 300.0)
        t, removed = feed_real(s, t, 150.0, count=40)   # 150 g: 5 holes (4.8 -> 5)
        self.assertAlmostEqual(removed, 157.0)
        self.assertAlmostEqual(s.value(t), 157.0)

    def test_scale_jitter_does_not_remove(self):
        s, t = self.poured()
        rng = random.Random(3)
        for _ in range(200):
            self.assertEqual(s.observe_real(t, 150 + rng.uniform(-14, 14)), 0.0)
            t += 2
        self.assertAlmostEqual(s.value(t), 157.0)

    def test_slow_drift_does_not_remove(self):
        s, t = self.poured()
        for k in range(1800):                       # 100 g down over an hour
            self.assertEqual(s.observe_real(t, 150 - k * 100 / 1800), 0.0)
            t += 2
        self.assertAlmostEqual(s.value(t), 157.0)

    def test_no_removal_while_pouring(self):
        s = sim()
        s.add_holes(0.0, 1.0, 31.4)
        t, _ = feed_real(s, 0.0, 200.0, count=3)
        _, removed = feed_real(s, t, 0.0, count=3)  # still within pours + settle
        self.assertEqual(removed, 0.0)

    def test_gradual_lift_counts_once(self):
        s, t = self.poured(feeds=2)                 # 314 g, 10 holes
        t, _ = feed_real(s, t, 300.0)
        removed = 0.0
        for grams in (280, 260, 240):               # two containers lifted over 3 readings
            removed += s.observe_real(t, grams); t += 2
        t, more = feed_real(s, t, 240.0)
        self.assertAlmostEqual(removed + more, 62.8)
        self.assertAlmostEqual(s.value(t), 251.2)

    def test_hand_press_is_not_a_removal(self):
        s, t = self.poured()
        t, _ = feed_real(s, t, 150.0)
        t, removed = feed_real(s, t, 60.0, count=4)  # brief dip...
        t, more = feed_real(s, t, 150.0)             # ...then back
        self.assertEqual(removed + more, 0.0)
        self.assertAlmostEqual(s.value(t), 157.0)

    def test_manual_reset(self):
        s, _ = self.poured()
        s.reset(20.0, "manual")
        self.assertEqual(s.value(20.0), 0.0)

    def test_closest_subset(self):
        self.assertEqual(trough_sim.closest_subset([31.4] * 5, 70), {0, 1})
 


class Restart(unittest.TestCase):
    """The simulation is saved (to_dict) and restored after a Pi restart."""

    def restarted(self, s, now=20.0, wall=1_000_000.0, down=0.0):
        data = json.loads(json.dumps(s.to_dict(now, wall)))   # through the JSON file
        new = trough_sim.TroughSim(rng=random.Random(2))
        self.assertTrue(new.load_dict(data, 5000.0, wall + down))  # new process: new monotonic clock
        return new

    def test_stays_on_with_the_feed_in_the_trough(self):
        s = sim()
        feed_real(s, -100.0, 10.0, count=10)
        s.add_holes(0.0, 1.0, 31.4)
        s.value(20.0)
        new = self.restarted(s)
        self.assertTrue(new.enabled)
        self.assertAlmostEqual(new.value(5000.0), 157.0)
        self.assertEqual(new.empty_level, 10.0)
        t, removed = feed_real(new, 5000.0, 160.0)    # removal still works after restart
        t, removed = feed_real(new, t, 128.0)
        self.assertAlmostEqual(removed, 31.4)
        new.add_holes(t, 1.0, 31.4)                   # a new feed adds on top
        self.assertAlmostEqual(new.value(t + 20), 125.6 + 157.0)

    def test_running_feed_keeps_only_finished_holes(self):
        s = sim()
        s.add_holes(0.0, 1.0, 31.4)
        self.assertAlmostEqual(self.restarted(s, now=4.5).value(5000.0), 62.8)  # holes 1-2 done, 3 pouring

    def test_stays_off(self):
        s = sim()
        s.disable()
        new = self.restarted(s)
        self.assertFalse(new.enabled)
        new.add_holes(0.0, 1.0, 31.4)
        self.assertEqual(new.value(100.0), 0.0)

    def test_revision_moves_only_on_changes(self):
        s = sim()
        first = s.revision
        feed_real(s, -100.0, 10.0, count=10)          # empty readings: no save
        self.assertEqual(s.revision, first)
        s.add_holes(0.0, 1.0, 31.4)
        s.value(20.0)
        self.assertGreater(s.revision, first)

    def test_bad_file_is_ignored(self):
        self.assertFalse(trough_sim.TroughSim().load_dict({"enabled": "yes"}, 0.0))
        self.assertFalse(trough_sim.TroughSim().load_dict(None, 0.0))


class Preset(unittest.TestCase):
    """A preset is added once the real scale sees feed put in by hand."""

    def test_preset_waits_for_the_feed_then_adds(self):
        s = sim()
        s.set_preset(300)
        t, _ = feed_real(s, 0.0, 10.0)                # empty trough: still 0 g
        self.assertEqual(s.display(t), 0.0)
        t, _ = feed_real(s, t, 250.0)                 # 300 g put in (scale says 240 g)
        self.assertAlmostEqual(s.value(t), 300.0)
        self.assertIsNone(s.preset)
        self.assertEqual(s.last_added, 300.0)
        self.assertNotEqual(s.display(t), 300.0)      # wobbles like a scale

    def test_preset_is_added_within_four_readings(self):
        s = sim()
        t, _ = feed_real(s, 0.0, 10.0, count=6)
        s.set_preset(300, t)
        added_after = None
        for k in range(1, 10):
            s.observe_real(t, 250.0); t += 2
            if s.last_added and added_after is None:
                added_after = k
        self.assertLessEqual(added_after, 4)          # about 6-8 s after the feed goes in
        self.assertAlmostEqual(s.value(t), 300.0)

    def test_set_to_zero_keeps_the_scale_history(self):
        s = sim()
        t, _ = feed_real(s, 0.0, 10.0, count=6)
        s.reset(t, "manual")
        s.set_preset(300, t)
        t, _ = feed_real(s, t, 250.0, count=4)        # no 32 s wait after "Set to 0 g"
        self.assertAlmostEqual(s.value(t), 300.0)

    def test_brief_bump_is_not_the_preset(self):
        s = sim()
        t, _ = feed_real(s, 0.0, 10.0, count=6)
        s.set_preset(300, t)
        t, _ = feed_real(s, t, 250.0, count=2)        # a knock for 4 s...
        t, _ = feed_real(s, t, 10.0, count=10)        # ...then back
        self.assertEqual(s.value(t), 0.0)
        self.assertEqual(s.preset, 300.0)

    def test_changing_flag_for_fast_polling(self):
        s = sim()
        self.assertFalse(s.changing(0.0))
        s.set_preset(300, 0.0)
        self.assertTrue(s.changing(10.0))
        self.assertFalse(s.changing(400.0))           # waiting longer than 5 min: normal polling
        s.set_preset(None, 400.0)
        self.assertFalse(s.changing(401.0))

    def test_preset_does_not_move_the_empty_level(self):
        s = sim()
        t, _ = feed_real(s, 0.0, 10.0)                # empty trough reads 10 g
        s.set_preset(300)
        t, _ = feed_real(s, t, 300.0)
        self.assertAlmostEqual(s.value(t), 300.0)
        self.assertEqual(s.empty_level, 10.0)         # not the level with the 300 g in

    def test_preset_adds_to_what_is_shown(self):
        s = sim()
        feed_real(s, -100.0, 10.0, count=10)
        s.add_holes(0.0, 1.0, 10.0)                   # 50 g dispensed
        t, _ = feed_real(s, 14.0, 60.0)
        s.set_preset(300)
        t, _ = feed_real(s, t, 330.0)
        self.assertAlmostEqual(s.value(t), 350.0)

    def test_small_rise_or_noise_does_not_apply(self):
        s = sim()
        s.set_preset(300)
        rng = random.Random(4)
        t = 0.0
        for _ in range(100):
            s.observe_real(t, 10 + rng.uniform(-30, 30)); t += 2
        t, _ = feed_real(s, t, 80.0)                  # +70 g: not the 300 g preset
        self.assertEqual(s.value(t), 0.0)
        self.assertEqual(s.preset, 300.0)

    def test_preset_container_can_be_removed(self):
        s = sim()
        t, _ = feed_real(s, 0.0, 10.0)
        s.set_preset(300)
        t, _ = feed_real(s, t, 300.0)
        t, removed = feed_real(s, t, 10.0)
        self.assertAlmostEqual(removed, 300.0)
        self.assertEqual(s.display(t), 0.0)

    def test_bad_preset(self):
        for bad in (0, -5, 6000, True, "300"):
            with self.assertRaises(ValueError):
                sim().set_preset(bad)

    def test_preset_survives_restart(self):
        s = sim()
        s.set_preset(300)
        new = trough_sim.TroughSim()
        new.load_dict(s.to_dict(0.0, 0.0), 0.0, 0.0)
        self.assertEqual(new.preset, 300.0)


class Eating(unittest.TestCase):
    def test_birds_eat_at_the_planned_rate(self):
        s = sim()
        s.set_eat_rate(0.0, trough_sim.eat_rate_per_second(630.0))   # 7 Grower birds: 630 g/day
        s.add_holes(0.0, 1.0, 31.4)                                    # 157 g
        # Eating starts when hole 1 lands (1 s) and the trough is never empty.
        self.assertAlmostEqual(s.value(9.0 + 4 * 3600), 157.0 - 630.0 / 86400 * (4 * 3600 + 8), places=1)
        self.assertEqual(s.value(9.0 + 24 * 3600), 0.0)                 # all eaten

    def test_oldest_feed_goes_first(self):
        s = sim()
        s.add_holes(0.0, 1.0, 10.0, holes=1)
        s.add_holes(5.0, 1.0, 20.0, holes=1)
        s.value(10.0)
        s.set_eat_rate(10.0, 1.0)                                      # 1 g/s
        s.value(25.0)
        self.assertEqual([round(g, 1) for _, g in s.portions], [15.0])

    def test_eating_while_the_pi_was_off(self):
        s = sim()
        s.set_eat_rate(0.0, 0.01)                                      # 36 g/h
        s.add_holes(0.0, 1.0, 20.0)                                    # 100 g
        data = s.to_dict(10.0, 1000.0)
        new = trough_sim.TroughSim()
        new.load_dict(data, 50.0, 1000.0 + 3600)                       # back after an hour
        self.assertAlmostEqual(new.value(50.0), 100.0 - 36.0 - 0.01 * 9, places=1)  # eating from 1 s to the save at 10 s

    def test_rate_from_daily_grams(self):
        self.assertAlmostEqual(trough_sim.eat_rate_per_second(86400), 1.0)
        for bad in (None, 0, -1, True):
            self.assertEqual(trough_sim.eat_rate_per_second(bad), 0.0)


class SerialHook(unittest.TestCase):
    """trough_sim_on_message from app.py with the real gate model."""

    @classmethod
    def setUpClass(cls):
        source = (PI / "app.py").read_text(encoding="utf-8")
        tree = ast.parse(source)
        fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "trough_sim_on_message")
        cls.clock = [0.0]
        cls.saves = []
        cls.ns = {"time": type("T", (), {"monotonic": staticmethod(lambda: cls.clock[0])}),
                  "trough_sim": trough_sim, "trough_sim_lock": threading.Lock(), "gates_moving_until": 0.0,
                  "trough_sim_save_locked": lambda: cls.saves.append(1),
                  "feeding_rates": {1: 174.5, 2: 177.0}, "feeding_offsets": {1: -12.1, 2: -10.1}}
        exec(compile(ast.Module([fn], []), "app.py", "exec"), cls.ns)

    def setUp(self):
        self.clock[0] = 0.0
        self.ns["trough_simulation"] = sim()

    def send(self, message):
        self.ns["trough_sim_on_message"](message)

    def test_feed_start_pours_five_holes(self):
        self.send("FEED_GATE:2,STARTED,1000")
        self.assertAlmostEqual(self.ns["trough_simulation"].value(100), feeding_schedule.gate_grams(1.0, 177.0, -10.1))

    def test_completed_counts_every_hole_even_if_late(self):
        self.send("FEED_GATE:2,STARTED,1000")
        self.clock[0] = 8.0                          # Arduino finished before the Pi's timing
        self.send("FEED_GATE:2,COMPLETED,1000")
        self.send("FEED_GATE:2,STOPPED,1000")
        self.assertAlmostEqual(self.ns["trough_simulation"].value(8.0), 166.9)

    def test_completed_does_not_add_again(self):
        self.send("FEED_GATE:2,STARTED,1000")
        self.send("FEED_GATE:2,COMPLETED,1000")
        self.assertAlmostEqual(self.ns["trough_simulation"].value(100), 166.9)

    def test_maintenance_group_and_hole(self):
        self.send("BYPASS_ACK:GROUP:1,1000")
        self.send("BYPASS_ACK:HOLE:1,3,1000")
        self.assertAlmostEqual(self.ns["trough_simulation"].value(100), (174.5 - 12.1) * 6 / 5)

    def test_stop(self):
        self.send("BYPASS_ACK:GROUP:2,1000")
        self.clock[0] = 0.5
        self.send("BYPASS_ACK:GROUP:STOP")
        self.assertAlmostEqual(self.ns["trough_simulation"].value(100), 166.9 / 5 / 2)

    def test_gates_moving_time(self):
        self.ns["gates_moving_until"] = 0.0
        self.send("FEED_GATE:2,STARTED,1000")
        self.assertAlmostEqual(self.ns["gates_moving_until"], feeding_schedule.sequence_seconds(1.0))
        self.ns["trough_simulation"].disable()
        self.send("BYPASS_ACK:HOLE:1,2,2000")       # tracked even with the simulation off
        self.assertAlmostEqual(self.ns["gates_moving_until"], 9.0)
        self.clock[0] = 3.0
        self.send("FEED_GATE:2,STOPPED,1000")
        self.assertEqual(self.ns["gates_moving_until"], 3.0)

    def test_feed_end_and_stop_are_saved(self):
        self.saves.clear()
        self.send("FEED_GATE:2,STARTED,1000")
        self.send("FEED_GATE:2,COMPLETED,1000")
        self.send("BYPASS_ACK:GROUP:STOP")
        self.assertEqual(len(self.saves), 2)

    def test_other_messages_ignored(self):
        self.send("BYPASS_ACK:RELAY:1,1")
        self.send("FEED_GATE:x,STARTED,1000")
        self.assertEqual(self.ns["trough_simulation"].value(100), 0.0)


if __name__ == "__main__":
    unittest.main()
