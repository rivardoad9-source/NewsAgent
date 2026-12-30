"""Builds dashboard-web/data.js from data in this repo. No network and no API key.

    python dashboard-web/build_data.py

Stops with an error when an AI quote is not found word for word in the Fed statement.
"""
from __future__ import annotations

import difflib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))

from src import calendar  # noqa: E402
from src.rule_engine import INDICATOR_TABLE  # noqa: E402

EVENT_FIELDS = ("ts_utc", "indicator", "release_utc", "actual", "previous", "verdict", "moves")


def load(name: str) -> dict:
    return json.loads((HERE / "input" / name).read_text(encoding="utf-8"))


def diff(old: list[str], new: list[str]) -> list[list[str]]:
    """Word diff as [kind, text] pairs, kind is same, del or add."""
    a, b = " \n ".join(old).split(" "), " \n ".join(new).split(" ")
    out: list[list[str]] = []
    for op, i, j, k, m in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if op == "equal":
            out.append(["same", " ".join(b[k:m])])
            continue
        if j > i:
            out.append(["del", " ".join(a[i:j])])
        if m > k:
            out.append(["add", " ".join(b[k:m])])
    return out


def fed() -> dict:
    data = load("fomc.json")
    text = {m["date"]: m["text"] for m in data["meetings"]}
    for r in data["readings"]:
        whole = " ".join(text[r["date"]])
        for p in r["points"]:
            if p["quote"] not in whole:
                raise SystemExit(f"Quote not in the {r['date']} statement: {p['quote']}")
        r["diff"] = diff(text[r["vs"]], text[r["date"]])
    for m in data["meetings"]:
        del m["text"]
    data["readings"] = data["readings"][-3:]
    return data


def main() -> None:
    now = datetime.now(timezone.utc)
    cal = json.loads((ROOT / "data" / "calibration.json").read_text(encoding="utf-8"))
    lines = (ROOT / "data" / "live_events.jsonl").read_text(encoding="utf-8").splitlines()
    schedule, next_year = calendar.effective_schedule(now), load("schedule_2027.json")
    dates = {**schedule["BLS"], "FOMC": schedule["FOMC"]}
    data = {
        "builtAt": now.isoformat(timespec="minutes"),
        "calibration": {"period": cal["period"], "combos": [
            {"indicator": key.split("|")[0], "asset": key.split("|")[1].split("/")[0], "horizon": h,
             "rate": s["alignment_rate"], "n": s["n_directional"], "se": s["std_error_pp"],
             "move": s["avg_abs_move_pct"]}
            for key, pair in cal["pairs"].items() for h, s in pair["horizons"].items()]},
        "normalDay": load("normal_day.json")["values"],
        "events": [{k: json.loads(x).get(k) for k in EVENT_FIELDS} for x in lines if x.strip()],
        "rules": {k: {"unit": s.unit, "shape": s.shape.value, "buffer": s.neutral_buffer,
                      "band": list(s.band) if s.band else None} for k, s in INDICATOR_TABLE.items()},
        "dates": {k: sorted(set(dates.get(k, [])) | set(v)) for k, v in next_year["dates"].items()},
        "saved": load("bls_saved.json"),
        "fed": fed(),
    }
    (HERE / "data.js").write_text("// Built by build_data.py. Do not edit by hand.\nwindow.MACROAI_DATA = "
                                  + json.dumps(data, ensure_ascii=False, indent=1) + ";\n", encoding="utf-8", newline="\n")
    print("data.js built, all Fed quotes found in the statements")


if __name__ == "__main__":
    main()
