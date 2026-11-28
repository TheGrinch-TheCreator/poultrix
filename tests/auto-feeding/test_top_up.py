"""Top-up feeding with the trough simulation on (top_up_decision in
raspberry-pi/app.py, extracted with ast; feeding_schedule.session_need is real).

Run: python -m unittest discover -s tests/auto-feeding -v
"""
import ast
import pathlib
import sys
import unittest

PI = pathlib.Path(__file__).resolve().parents[2] / "raspberry-pi"
sys.path.insert(0, str(PI))
import feeding_schedule  # noqa: E402


class TopUp(unittest.TestCase):
    def setUp(self):
        tree = ast.parse((PI / "app.py").read_text(encoding="utf-8"))
        fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "top_up_decision")
        self.trough = None
        self.ns = {"feeding_schedule": feeding_schedule, "FEED_RATES": {1: 174.5, 2: 177.0},
                   "FEED_OFFSETS": {1: -12.1, 2: -10.1}, "simulated_trough_grams": lambda: self.trough}
        exec(compile(ast.Module([fn], []), "app.py", "exec"), self.ns)

    def decide(self, trough, target=157.5):
        self.trough = trough
        return self.ns["top_up_decision"](target, 2)

    def test_simulation_off_keeps_the_old_rule(self):
        self.assertEqual(self.decide(None), (None, None))

    def test_dispenses_only_what_is_missing(self):
        trough, decision = self.decide(100.0)
        self.assertEqual(trough, 100.0)
        self.assertEqual(decision["action"], "dispense")
        self.assertAlmostEqual(decision["grams"], 57.5)
        self.assertAlmostEqual(decision["seconds"], feeding_schedule.gate_seconds(57.5, 177.0, -10.1), places=3)

    def test_empty_trough_gets_the_full_session(self):
        _, decision = self.decide(0.0)
        self.assertAlmostEqual(decision["grams"], 157.5)

    def test_enough_in_the_trough_is_trough_full(self):
        for trough in (157.5, 300.0, 150.0):           # 150: only 7.5 g missing, below 20 g minimum
            _, decision = self.decide(trough)
            self.assertEqual((decision["action"], decision["reason"]), ("skip", "trough_full"), trough)


if __name__ == "__main__":
    unittest.main()
