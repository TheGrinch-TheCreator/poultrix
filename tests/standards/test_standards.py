"""Unit tests for raspberry-pi/standards.py and the feeding plan in app.py.

Run: python -m unittest discover -s tests/standards -v
"""
import ast
import copy
import json
import pathlib
import re
import sys
import tempfile
import threading
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

# Manila is UTC+8 with no daylight saving. Windows without tzdata has no
# "Asia/Manila", so the plan tests use a fixed zone (the Pi has tzdata).
MANILA = timezone(timedelta(hours=8), "Asia/Manila")

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "raspberry-pi"))

import stage_schedule  # noqa: E402
import standards  # noqa: E402

APP = ROOT / "raspberry-pi" / "app.py"
FIRMWARE = ROOT / "arduino" / "firmware" / "poultrix_arduino.ino"


def custom_set(**changes):
    """A valid custom set (PCARRD values with some changes)."""
    values = standards.pcarrd()
    for stage, fields in changes.items():
        values[stage].update(fields)
    return values


class PcarrdDefaults(unittest.TestCase):
    def test_values(self):
        p = standards.PCARRD
        self.assertEqual(p["STARTER"]["feedBands"], [{"fromDay": 1, "gramsPerBird": 24.60}])
        self.assertEqual(p["GROWER"]["feedBands"], [{"fromDay": 11, "gramsPerBird": 67.10}])
        self.assertEqual(p["FINISHER"]["feedBands"], [{"fromDay": 25, "gramsPerBird": 115.00},
                                                      {"fromDay": 31, "gramsPerBird": 136.25}])
        self.assertEqual(p["STARTER"]["times"], ["06:00", "09:00", "12:00", "15:00", "18:00", "21:00"])
        self.assertEqual(p["GROWER"]["times"], ["06:00", "10:00", "14:00", "18:00"])
        self.assertEqual(p["FINISHER"]["times"], ["06:00", "10:00", "14:00", "18:00"])
        self.assertEqual([(p[s]["temperatureMin"], p[s]["temperatureMax"]) for s in standards.STAGES],
                         [(32.2, 35.0), (26.7, 29.4), (24.0, 26.0)])
        self.assertEqual(standards.STAGE_DAYS["FINISHER"], {"fromDay": 25, "toDay": 42})
        self.assertEqual(standards.SOURCE_LABEL, "PCARRD (Broiler Production Committee, 2006)")

    def test_pcarrd_values_are_valid_custom_input(self):
        values, errors = standards.validate_custom(standards.pcarrd())
        self.assertEqual(errors, {})
        self.assertEqual(values, standards.pcarrd())

    def test_pcarrd_is_a_copy(self):
        standards.pcarrd()["GROWER"]["times"].append("23:00")
        self.assertEqual(len(standards.PCARRD["GROWER"]["times"]), 4)

    def test_firmware_fallback_matches(self):
        text = FIRMWARE.read_text(encoding="utf-8")
        low = re.search(r"PCARRD_TEMP_MIN\[3\] = \{([^}]*)\}", text).group(1)
        high = re.search(r"PCARRD_TEMP_MAX\[3\] = \{([^}]*)\}", text).group(1)
        parse = lambda s: [float(v.strip().rstrip("f")) for v in s.split(",")]
        self.assertEqual(parse(low), [standards.PCARRD[s]["temperatureMin"] for s in standards.STAGES])
        self.assertEqual(parse(high), [standards.PCARRD[s]["temperatureMax"] for s in standards.STAGES])
        self.assertIn(f"TARGET_LIMIT_MIN_C = {standards.TEMPERATURE_LIMIT_MIN:.1f}f", text)
        self.assertIn(f"TARGET_LIMIT_MAX_C = {standards.TEMPERATURE_LIMIT_MAX:.1f}f", text)

    def test_ai_day_gates_unchanged(self):
        # Standards never move the AI gates: Grower from 11, Finisher from 25.
        self.assertEqual(stage_schedule.GROWER_FROM_DAY, 11)
        self.assertEqual(stage_schedule.FINISHER_FROM_DAY, 25)
        self.assertEqual(standards.STAGE_DAYS["GROWER"]["fromDay"], stage_schedule.GROWER_FROM_DAY)
        self.assertEqual(standards.STAGE_DAYS["FINISHER"]["fromDay"], stage_schedule.FINISHER_FROM_DAY)


class FinisherDay31(unittest.TestCase):
    def setUp(self):
        self.values = standards.pcarrd()

    def test_days_25_to_30(self):
        for day in (25, 28, 30):
            self.assertEqual(standards.feed_per_bird(self.values, "FINISHER", day), 115.00, day)

    def test_from_day_31(self):
        for day in (31, 36, 42, 50):
            self.assertEqual(standards.feed_per_bird(self.values, "FINISHER", day), 136.25, day)

    def test_confirmed_early_or_no_day_uses_first_band(self):
        self.assertEqual(standards.feed_per_bird(self.values, "FINISHER", 24), 115.00)
        self.assertEqual(standards.feed_per_bird(self.values, "FINISHER", None), 115.00)

    def test_other_stages_one_amount(self):
        self.assertEqual(standards.feed_per_bird(self.values, "STARTER", 3), 24.60)
        self.assertEqual(standards.feed_per_bird(self.values, "GROWER", 31), 67.10)  # stage, not day, decides
        self.assertIsNone(standards.feed_per_bird(self.values, "UNKNOWN", 5))


class PerSession(unittest.TestCase):
    def test_formula(self):
        self.assertEqual(standards.session_grams(10, 24.60, 6), 41.0)
        self.assertEqual(standards.session_grams(7, 67.10, 4), 117.4)    # 117.425
        self.assertEqual(standards.session_grams(7, 136.25, 4), 238.4)   # 238.4375
        self.assertIsNone(standards.session_grams(None, 67.10, 4))
        self.assertIsNone(standards.session_grams(7, None, 4))
        self.assertIsNone(standards.session_grams(7, 67.10, 0))

    def test_plan_sessions_from_times(self):
        plan = standards.feed_plan(standards.pcarrd(), "STARTER", 5, 10)
        self.assertEqual(plan["sessionsPerDay"], 6)
        self.assertEqual(plan["targetGrams"], 41.0)
        self.assertEqual(plan["dailyFlockGrams"], 246.0)
        self.assertEqual(plan["feedPerBirdSessionGrams"], 4.1)
        plan = standards.feed_plan(standards.pcarrd(), "FINISHER", 31, 7)
        self.assertEqual((plan["feedPerBirdDailyGrams"], plan["sessionsPerDay"], plan["targetGrams"]), (136.25, 4, 238.4))


class Validation(unittest.TestCase):
    def check(self, values, key):
        clean, errors = standards.validate_custom(values)
        self.assertIsNone(clean)
        self.assertIn(key, errors)
        return errors[key]

    def test_numbers_above_zero(self):
        self.check(custom_set(GROWER={"feedBands": [{"gramsPerBird": 0}]}), "GROWER.feedBands.0")
        self.check(custom_set(GROWER={"feedBands": [{"gramsPerBird": -5}]}), "GROWER.feedBands.0")
        self.check(custom_set(GROWER={"feedBands": [{"gramsPerBird": "70"}]}), "GROWER.feedBands.0")
        self.check(custom_set(STARTER={"temperatureMin": 0}), "STARTER.temperatureMin")
        self.check(custom_set(STARTER={"temperatureMax": float("nan")}), "STARTER.temperatureMax")

    def test_min_below_max(self):
        self.assertIn("higher", self.check(custom_set(GROWER={"temperatureMin": 29.4, "temperatureMax": 29.4}), "GROWER.temperatureMax"))
        self.check(custom_set(GROWER={"temperatureMin": 30, "temperatureMax": 28}), "GROWER.temperatureMax")

    def test_temperature_safety_bounds(self):
        self.check(custom_set(FINISHER={"temperatureMin": 5, "temperatureMax": 26}), "FINISHER.temperatureMin")
        self.check(custom_set(FINISHER={"temperatureMin": 24, "temperatureMax": 50}), "FINISHER.temperatureMin")

    def test_times(self):
        self.check(custom_set(GROWER={"times": []}), "GROWER.times")
        self.check(custom_set(GROWER={"times": ["6:00"]}), "GROWER.times")
        self.check(custom_set(GROWER={"times": ["24:00"]}), "GROWER.times")
        self.check(custom_set(GROWER={"times": ["06:00", "06:00"]}), "GROWER.times")
        self.check(custom_set(GROWER={"times": [f"{h:02d}:00" for h in range(11)]}), "GROWER.times")

    def test_ten_sessions_allowed_and_sorted(self):
        times = [f"{h:02d}:30" for h in range(19, 9, -1)]
        clean, errors = standards.validate_custom(custom_set(GROWER={"times": times}))
        self.assertEqual(errors, {})
        self.assertEqual(clean["GROWER"]["times"], sorted(times))

    def test_finisher_needs_both_amounts(self):
        self.check(custom_set(FINISHER={"feedBands": [{"gramsPerBird": 120}]}), "FINISHER.feedBands")

    def test_band_days_stay_fixed(self):
        values = custom_set(FINISHER={"feedBands": [{"fromDay": 2, "gramsPerBird": 120}, {"fromDay": 3, "gramsPerBird": 140}]})
        clean, errors = standards.validate_custom(values)
        self.assertEqual(errors, {})
        self.assertEqual([b["fromDay"] for b in clean["FINISHER"]["feedBands"]], [25, 31])

    def test_missing_stage_or_bad_shape(self):
        values = custom_set()
        del values["GROWER"]
        self.check(values, "GROWER")
        self.assertIn("standards", standards.validate_custom(None)[1])


class ActiveSet(unittest.TestCase):
    def test_default_is_pcarrd(self):
        self.assertEqual(standards.active_values({"source": None}), ("pcarrd", standards.pcarrd()))
        self.assertEqual(standards.active_values({}), ("pcarrd", standards.pcarrd()))

    def test_custom_when_chosen(self):
        custom = custom_set(GROWER={"feedBands": [{"fromDay": 11, "gramsPerBird": 80.0}]})
        source, values = standards.active_values({"source": "custom", "custom": custom})
        self.assertEqual(source, "custom")
        self.assertEqual(values["GROWER"]["feedBands"][0]["gramsPerBird"], 80.0)

    def test_broken_custom_falls_back_to_pcarrd(self):
        self.assertEqual(standards.active_values({"source": "custom", "custom": {"GROWER": {}}})[0], "pcarrd")


class SaveAndLog(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.path = pathlib.Path(self.dir.name) / "standards.json"
        self.log = pathlib.Path(self.dir.name) / "standards_log.json"

    def tearDown(self):
        self.dir.cleanup()

    def test_first_choice_and_change_are_logged(self):
        self.assertEqual(standards.load(self.path), {"source": None})
        saved, errors = standards.save(self.path, self.log, "pcarrd", None, "owner@example.com", "t1")
        self.assertEqual(errors, {})
        self.assertEqual(standards.load(self.path)["source"], "pcarrd")
        custom = custom_set(STARTER={"temperatureMin": 31.0})
        standards.save(self.path, self.log, "custom", custom, "owner@example.com", "t2")
        log = json.loads(self.log.read_text())
        self.assertEqual([entry["at"] for entry in log], ["t1", "t2"])
        self.assertIsNone(log[0]["old"]["source"])                       # nothing chosen before
        self.assertEqual(log[1]["old"]["source"], "pcarrd")
        self.assertEqual(log[1]["old"]["values"]["STARTER"]["temperatureMin"], 32.2)
        self.assertEqual(log[1]["new"]["source"], "custom")
        self.assertEqual(log[1]["new"]["values"]["STARTER"]["temperatureMin"], 31.0)
        self.assertEqual(log[1]["by"], "owner@example.com")

    def test_back_to_pcarrd_keeps_custom_values(self):
        custom = custom_set(GROWER={"feedBands": [{"fromDay": 11, "gramsPerBird": 75.0}]})
        standards.save(self.path, self.log, "custom", custom, "o", "t1")
        standards.save(self.path, self.log, "pcarrd", None, "o", "t2")
        saved = standards.load(self.path)
        self.assertEqual(standards.active_values(saved)[0], "pcarrd")
        self.assertEqual(saved["custom"]["GROWER"]["feedBands"][0]["gramsPerBird"], 75.0)  # editor reopens with them

    def test_invalid_save_changes_nothing(self):
        standards.save(self.path, self.log, "pcarrd", None, "o", "t1")
        saved, errors = standards.save(self.path, self.log, "custom", custom_set(GROWER={"times": []}), "o", "t2")
        self.assertIsNone(saved)
        self.assertIn("GROWER.times", errors)
        self.assertEqual(standards.load(self.path)["source"], "pcarrd")
        self.assertEqual(len(json.loads(self.log.read_text())), 1)
        self.assertIn("source", standards.save(self.path, self.log, "other", None, "o", "t3")[1])

    def test_arduino_command(self):
        self.assertEqual(standards.targets_command("GROWER", 26.7, 29.4), "TARGETS:GROWER,26.7,29.4")


class SchedulerUsesActiveSet(unittest.TestCase):
    """app.py's _feed_plan (used by feed_schedule_tick and run_feeding_session)
    reads the saved standards at every call."""

    def setUp(self):
        tree = ast.parse(APP.read_text(encoding="utf-8"))
        self.functions = {n.name: n for n in tree.body if isinstance(n, ast.FunctionDef)}
        funcs = [copy.deepcopy(self.functions[name]) for name in ("active_standards", "_feed_plan")]
        self.dir = tempfile.TemporaryDirectory()
        self.path = pathlib.Path(self.dir.name) / "standards.json"
        self.log = pathlib.Path(self.dir.name) / "standards_log.json"
        self.ns = {"standards": standards, "STANDARDS_PATH": self.path, "standards_lock": threading.Lock()}
        exec(compile(ast.Module(funcs, []), "app.py", "exec"), self.ns)
        patcher = mock.patch("zoneinfo.ZoneInfo", lambda key: MANILA)
        patcher.start()
        self.addCleanup(patcher.stop)

    def tearDown(self):
        self.dir.cleanup()

    def config(self, day, birds=7):
        today = datetime.now(MANILA).date()
        return {"birdCount": birds, "batchStartDate": (today - timedelta(days=day - 1)).isoformat(), "times": []}

    def plan(self, stage, day, birds=7):
        return self.ns["_feed_plan"](self.config(day, birds), stage)

    def test_pcarrd_by_default(self):
        plan = self.plan("GROWER", 15)
        self.assertEqual((plan["standardsSource"], plan["batchAgeDays"]), ("pcarrd", 15))
        self.assertEqual((plan["feedPerBirdDailyGrams"], plan["targetGrams"]), (67.10, 117.4))
        self.assertEqual(plan["times"], ["06:00", "10:00", "14:00", "18:00"])

    def test_finisher_switch_in_scheduler(self):
        self.assertEqual(self.plan("FINISHER", 30)["targetGrams"], 201.2)   # 7 x 115 / 4
        self.assertEqual(self.plan("FINISHER", 31)["targetGrams"], 238.4)   # 7 x 136.25 / 4

    def test_custom_set_used_and_change_mid_flock(self):
        custom = custom_set(GROWER={"feedBands": [{"fromDay": 11, "gramsPerBird": 80.0}],
                                    "times": ["07:00", "12:00", "17:00"]})
        standards.save(self.path, self.log, "custom", custom, "o", "t1")
        plan = self.plan("GROWER", 15)
        self.assertEqual(plan["standardsSource"], "custom")
        self.assertEqual(plan["times"], ["07:00", "12:00", "17:00"])
        self.assertEqual((plan["sessionsPerDay"], plan["targetGrams"]), (3, 186.7))   # 7 x 80 / 3
        standards.save(self.path, self.log, "pcarrd", None, "o", "t2")              # switch back mid-flock
        self.assertEqual(self.plan("GROWER", 16)["targetGrams"], 117.4)

    def test_old_global_times_no_longer_override(self):
        config = self.config(15)
        config["times"] = ["05:00"]
        self.assertEqual(self.ns["_feed_plan"](config, "GROWER")["times"], ["06:00", "10:00", "14:00", "18:00"])

    def test_scheduler_and_session_read_the_plan(self):
        for name in ("feed_schedule_tick", "run_feeding_session"):
            calls = {n.func.id for n in ast.walk(self.functions[name])
                     if isinstance(n, ast.Call) and isinstance(n.func, ast.Name)}
            self.assertIn("_feed_plan", calls, name)
        self.assertNotIn("FEED_FIXED_DAILY_GRAMS", APP.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
