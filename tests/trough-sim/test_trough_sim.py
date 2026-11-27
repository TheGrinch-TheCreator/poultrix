"""The maintenance trough simulation (raspberry-pi/trough_sim.py) and its serial
hook `trough_sim_on_message` in raspberry-pi/app.py (extracted with ast, since
app.py needs the Pi hardware).

Run: python -m unittest discover -s tests/trough-sim -v
"""
import ast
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


def feed_real(s, start, grams, count=6, step=2.0):
    """Real readings every 2 s; returns the time after the last one and whether it reset."""
    t, removed = start, False
    for _ in range(count):
        removed = s.observe_real(t, grams) or removed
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
    def poured(self):
        s = sim()
        s.add_holes(0.0, 1.0, 31.4)      # 157 g, done at 9 s
        return s

    def test_removing_the_feed_returns_to_zero(self):
        s = self.poured()
        t, removed = feed_real(s, 14.0, 150.0)
        self.assertFalse(removed)
        t, removed = feed_real(s, t, 10.0)
        self.assertTrue(removed)
        self.assertEqual(s.display(t), 0.0)
        self.assertEqual(s.last_reset, "feed_removed")

    def test_scale_jitter_does_not_reset(self):
        s = self.poured()
        rng = random.Random(3)
        t = 14.0
        for _ in range(60):
            self.assertFalse(s.observe_real(t, 150 + rng.uniform(-14, 14)))
            t += 2
        self.assertAlmostEqual(s.value(t), 157.0)

    def test_no_reset_while_pouring(self):
        s = sim()
        s.add_holes(0.0, 1.0, 31.4)
        t, _ = feed_real(s, 0.0, 200.0, count=3)
        _, removed = feed_real(s, t, 0.0, count=3)   # still within pours + settle
        self.assertFalse(removed)

    def test_manual_reset(self):
        s = self.poured()
        s.reset(20.0, "manual")
        self.assertEqual(s.value(20.0), 0.0)


class SerialHook(unittest.TestCase):
    """trough_sim_on_message from app.py with the real gate model."""

    @classmethod
    def setUpClass(cls):
        source = (PI / "app.py").read_text(encoding="utf-8")
        tree = ast.parse(source)
        fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "trough_sim_on_message")
        cls.clock = [0.0]
        cls.ns = {"time": type("T", (), {"monotonic": staticmethod(lambda: cls.clock[0])}),
                  "trough_sim": trough_sim, "trough_sim_lock": threading.Lock(), "gates_moving_until": 0.0,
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

    def test_other_messages_ignored(self):
        self.send("BYPASS_ACK:RELAY:1,1")
        self.send("FEED_GATE:x,STARTED,1000")
        self.assertEqual(self.ns["trough_simulation"].value(100), 0.0)


if __name__ == "__main__":
    unittest.main()
