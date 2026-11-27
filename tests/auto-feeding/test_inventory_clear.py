"""Maintenance "Clear compartment" (POST /api/bypass/inventory-clear in
raspberry-pi/app.py), extracted with ast and run with fakes for Flask and the
inventory file.

Run: python -m unittest discover -s tests/auto-feeding -v
"""
import ast
import copy
import pathlib
import threading
import unittest

APP = pathlib.Path(__file__).resolve().parents[2] / "raspberry-pi" / "app.py"
NAMES = ("_compartments_status", "bypass_inventory_clear")

INVENTORY = {
    "feeds": [{"id": "booster", "name": "Booster", "stages": ["STARTER"]},
              {"id": "integra2", "name": "Integra 2", "stages": ["GROWER", "FINISHER"]}],
    "compartments": [{"id": 1, "feedId": "booster", "estimatedGrams": 4200.0, "lowThresholdGrams": 1000},
                     {"id": 2, "feedId": "integra2", "estimatedGrams": None, "lowThresholdGrams": 1000}],
    "refills": [],
}


class Response(dict):
    pass


class InventoryClear(unittest.TestCase):
    def setUp(self):
        tree = ast.parse(APP.read_text(encoding="utf-8"))
        funcs = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in NAMES]
        for f in funcs:
            f.decorator_list = []
        self.saved = copy.deepcopy(INVENTORY)
        self.body = None
        self.authorized = True
        test = self
        self.ns = {
            "inventory_lock": threading.RLock(),
            "_inventory_read": lambda: copy.deepcopy(test.saved),
            "_inventory_write": lambda data: setattr(test, "saved", copy.deepcopy(data)),
            "bypass_authorized": lambda: test.authorized,
            "request": type("R", (), {"get_json": staticmethod(lambda silent=True: test.body)}),
            "jsonify": lambda **kw: Response(kw),
            "utc_timestamp": lambda: "2026-11-27T10:00:00+00:00",
            "request_user": lambda: "ip:test",
        }
        exec(compile(ast.Module(funcs, []), "app.py", "exec"), self.ns)

    def post(self, body):
        self.body = body
        result = self.ns["bypass_inventory_clear"]()
        return result if isinstance(result, tuple) else (result, 200)

    def test_clear_one(self):
        result, code = self.post({"compartments": [1]})
        self.assertEqual(code, 200)
        self.assertEqual(self.saved["compartments"][0]["estimatedGrams"], 0.0)
        self.assertIsNone(self.saved["compartments"][1]["estimatedGrams"])     # untouched
        self.assertEqual(self.saved["compartments"][0]["feedId"], "booster")   # feed type kept
        self.assertEqual(result["compartments"][0], {"id": 1, "feed": "Booster", "estimatedGrams": 0.0})
        self.assertEqual(self.saved["refills"][-1]["event"], "cleared")

    def test_clear_both_sets_unset_one_to_zero(self):
        self.post({"compartments": [2, 1]})
        self.assertEqual([c["estimatedGrams"] for c in self.saved["compartments"]], [0.0, 0.0])
        self.assertEqual([r["compartment"] for r in self.saved["refills"]], [1, 2])

    def test_bad_requests(self):
        for body in (None, {}, {"compartments": []}, {"compartments": [3]}, {"compartments": [1, 1]},
                     {"compartments": ["1"]}, {"compartments": [True]}, {"compartments": 1}):
            _, code = self.post(body)
            self.assertEqual(code, 400, body)
        self.assertEqual(self.saved, INVENTORY)

    def test_needs_maintenance_token(self):
        self.authorized = False
        _, code = self.post({"compartments": [1]})
        self.assertEqual(code, 403)
        self.assertEqual(self.saved, INVENTORY)


if __name__ == "__main__":
    unittest.main()
