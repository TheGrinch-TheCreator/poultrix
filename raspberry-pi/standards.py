"""Stage standards: the PCARRD defaults and the farmer's custom set.

Source of truth for feed per bird, feeding times and temperature ranges.
app.py serves these through /api/standards; the web app shows them from the
API and never keeps its own copy. The Arduino keeps PCARRD as its fallback
and receives the active temperature ranges from the Pi (TARGETS: command).

Default source: PCARRD (Broiler Production Committee, 2006).

Pure logic, standard library only, unit-tested on a dev machine
(tests/standards/).

The stage itself is still confirmed by the AI (stage_schedule.py: Grower
from day 11, Finisher from day 25). Standards never change the stage or
the day gates; they only say how much to feed and which temperatures to hold
in the stage the AI confirmed.
"""
import copy
import json
import math
import os
import re
from pathlib import Path

SOURCE_LABEL = "PCARRD (Broiler Production Committee, 2006)"
STAGES = ("STARTER", "GROWER", "FINISHER")

# Stage days, PCARRD (Broiler Production Committee, 2006). Reference only:
# the AI confirms the stage (stage_schedule.py holds the day gates).
STAGE_DAYS = {
    "STARTER": {"fromDay": 1, "toDay": 10},
    "GROWER": {"fromDay": 11, "toDay": 24},
    "FINISHER": {"fromDay": 25, "toDay": 42},
}

PCARRD = {
    "STARTER": {
        # Daily feed per bird, PCARRD (Broiler Production Committee, 2006), Table 4.
        "feedBands": [{"fromDay": 1, "gramsPerBird": 24.60}],
        "times": ["06:00", "09:00", "12:00", "15:00", "18:00", "21:00"],
        # PCARRD (Broiler Production Committee, 2006).
        "temperatureMin": 32.2,
        "temperatureMax": 35.0,
    },
    "GROWER": {
        "feedBands": [{"fromDay": 11, "gramsPerBird": 67.10}],
        "times": ["06:00", "10:00", "14:00", "18:00"],
        # PCARRD (Broiler Production Committee, 2006).
        "temperatureMin": 26.7,
        "temperatureMax": 29.4,
    },
    "FINISHER": {
        # Two amounts inside Finisher, switched by flock day (day 31).
        "feedBands": [{"fromDay": 25, "gramsPerBird": 115.00},
                      {"fromDay": 31, "gramsPerBird": 136.25}],
        "times": ["06:00", "10:00", "14:00", "18:00"],
        # Researcher-set; PCARRD advises heat only when necessary after Day 21.
        "temperatureMin": 24.0,
        "temperatureMax": 26.0,
    },
}

MAX_SESSIONS = 10
# Safety bounds for a custom temperature range (also checked by the firmware).
TEMPERATURE_LIMIT_MIN = 10.0
TEMPERATURE_LIMIT_MAX = 45.0
MAX_GRAMS_PER_BIRD = 1000.0
LOG_KEEP = 200
_TIME = re.compile(r"(?:[01]\d|2[0-3]):[0-5]\d")


def pcarrd():
    return copy.deepcopy(PCARRD)


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def validate_custom(values):
    """Check a custom standards set. Returns (clean_values, errors).

    values: {STAGE: {feedBands: [{gramsPerBird}...], times: [...],
    temperatureMin, temperatureMax}} for every stage. Band days are fixed to
    the PCARRD days (only the grams can change). errors: {"STAGE.field": msg}.
    """
    errors = {}
    clean = {}
    if not isinstance(values, dict):
        return None, {"standards": "Send a value for each stage"}
    for stage in STAGES:
        item = values.get(stage)
        if not isinstance(item, dict):
            errors[stage] = "Missing stage"
            continue
        out = {}
        bands = item.get("feedBands")
        defaults = PCARRD[stage]["feedBands"]
        if not isinstance(bands, list) or len(bands) != len(defaults):
            errors[f"{stage}.feedBands"] = f"Give {len(defaults)} feed amount(s)"
        else:
            out["feedBands"] = []
            for i, (band, default) in enumerate(zip(bands, defaults)):
                grams = band.get("gramsPerBird") if isinstance(band, dict) else None
                if not _number(grams) or grams <= 0:
                    errors[f"{stage}.feedBands.{i}"] = "Enter a number above 0"
                elif grams > MAX_GRAMS_PER_BIRD:
                    errors[f"{stage}.feedBands.{i}"] = f"At most {MAX_GRAMS_PER_BIRD:g} g"
                else:
                    out["feedBands"].append({"fromDay": default["fromDay"], "gramsPerBird": round(float(grams), 2)})
        times = item.get("times")
        if not isinstance(times, list) or not times:
            errors[f"{stage}.times"] = "Add at least one feeding time"
        elif len(times) > MAX_SESSIONS:
            errors[f"{stage}.times"] = f"At most {MAX_SESSIONS} sessions"
        elif any(not isinstance(t, str) or not _TIME.fullmatch(t) for t in times):
            errors[f"{stage}.times"] = "Use HH:MM (24-hour)"
        elif len(set(times)) != len(times):
            errors[f"{stage}.times"] = "Each time can be used once"
        else:
            out["times"] = sorted(times)
        low, high = item.get("temperatureMin"), item.get("temperatureMax")
        if not _number(low) or low <= 0:
            errors[f"{stage}.temperatureMin"] = "Enter a number above 0"
        if not _number(high) or high <= 0:
            errors[f"{stage}.temperatureMax"] = "Enter a number above 0"
        if _number(low) and _number(high) and low > 0 and high > 0:
            if low >= high:
                errors[f"{stage}.temperatureMax"] = "Max must be higher than min"
            elif low < TEMPERATURE_LIMIT_MIN or high > TEMPERATURE_LIMIT_MAX:
                errors[f"{stage}.temperatureMin"] = (
                    f"Keep between {TEMPERATURE_LIMIT_MIN:g} and {TEMPERATURE_LIMIT_MAX:g} °C")
            else:
                out["temperatureMin"] = round(float(low), 1)
                out["temperatureMax"] = round(float(high), 1)
        clean[stage] = out
    return (None, errors) if errors else (clean, {})


def active_values(saved):
    """The set in use: custom values when chosen and valid, otherwise PCARRD."""
    if isinstance(saved, dict) and saved.get("source") == "custom":
        values, errors = validate_custom(saved.get("custom"))
        if not errors:
            return "custom", values
    return "pcarrd", pcarrd()


def feed_per_bird(values, stage, day):
    """Daily grams per bird for the confirmed stage on this flock day.

    Inside a stage the last band whose fromDay <= day applies (Finisher:
    115.00 g on days 25-30, 136.25 g from day 31). Without a day, or before
    the first band (the AI confirmed early), the first band applies."""
    item = (values or {}).get(stage)
    if not item:
        return None
    bands = sorted(item.get("feedBands") or [], key=lambda b: b["fromDay"])
    if not bands:
        return None
    chosen = bands[0]
    if isinstance(day, int):
        for band in bands:
            if band["fromDay"] <= day:
                chosen = band
    return chosen["gramsPerBird"]


def session_grams(birds, grams_per_bird, sessions):
    """Feed per session = birds x g/bird/day / sessions per day."""
    if not birds or not grams_per_bird or not sessions:
        return None
    return round(birds * grams_per_bird / sessions, 1)


def feed_plan(values, stage, day, birds):
    """Feeding plan for one stage and flock day with the given standards."""
    item = (values or {}).get(stage) or {}
    times = list(item.get("times") or [])
    sessions = len(times) or None
    per_bird = feed_per_bird(values, stage, day)
    return {
        "feedPerBirdDailyGrams": per_bird,
        "feedPerBirdSessionGrams": round(per_bird / sessions, 2) if per_bird and sessions else None,
        "dailyFlockGrams": round(birds * per_bird, 1) if birds and per_bird else None,
        "targetGrams": session_grams(birds, per_bird, sessions),
        "sessionsPerDay": sessions,
        "times": times,
    }


def temperature_targets(values):
    return {stage: (values[stage]["temperatureMin"], values[stage]["temperatureMax"]) for stage in STAGES}


def targets_command(stage, low, high):
    """Serial command for the Arduino (firmware TARGETS:)."""
    return f"TARGETS:{stage},{low:.1f},{high:.1f}"


def load(path):
    """Saved choice: {source: pcarrd|custom|None, custom, chosenAt, chosenBy}."""
    try:
        data = json.loads(Path(path).read_text())
        if isinstance(data, dict):
            return data
    except (OSError, ValueError, TypeError):
        pass
    return {"source": None}


def _write(path, data):
    path = Path(path)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(json.dumps(data, indent=2))
    os.replace(temp, path)


def save(path, log_path, source, custom, user, when):
    """Save the choice and log the change (time, old values, new values).

    source: "pcarrd" or "custom". Returns (saved, errors)."""
    if source not in ("pcarrd", "custom"):
        return None, {"source": "Choose pcarrd or custom"}
    clean = None
    if source == "custom":
        clean, errors = validate_custom(custom)
        if errors:
            return None, errors
    old = load(path)
    old_source, old_values = active_values(old)
    saved = {"source": source, "custom": clean if source == "custom" else old.get("custom"),
             "chosenAt": when, "chosenBy": user}
    new_source, new_values = active_values(saved)
    _write(path, saved)
    try:
        log = json.loads(Path(log_path).read_text())
        if not isinstance(log, list):
            log = []
    except (OSError, ValueError, TypeError):
        log = []
    log.append({"at": when, "by": user,
                "old": {"source": old_source if old.get("source") else None, "values": old_values},
                "new": {"source": new_source, "values": new_values}})
    _write(log_path, log[-LOG_KEEP:])
    return saved, {}


def describe(saved):
    """API view: the choice, the active set and the PCARRD defaults."""
    source, values = active_values(saved)
    return {"source": source, "chosen": bool(saved.get("source")), "sourceLabel": SOURCE_LABEL,
            "active": values, "pcarrd": pcarrd(), "custom": saved.get("custom"),
            "stageDays": copy.deepcopy(STAGE_DAYS), "chosenAt": saved.get("chosenAt"),
            "limits": {"maxSessions": MAX_SESSIONS, "temperatureMin": TEMPERATURE_LIMIT_MIN,
                       "temperatureMax": TEMPERATURE_LIMIT_MAX, "maxGramsPerBird": MAX_GRAMS_PER_BIRD}}
