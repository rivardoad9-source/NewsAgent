"""Membuat dashboard-web/data.js dari data dan aturan yang ada di repo ini.

    python dashboard-web/build_data.py

Yang dibaca: data/calibration.json, data/live_events.jsonl, INDICATOR_TABLE di
src/rule_engine.py, dan jadwal efektif dari src/calendar.py. Tidak ada jaringan, tidak
ada kunci API, dan tidak ada angka yang ditulis tangan di sini.
"""
from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from src import calendar  # noqa: E402
from src.rule_engine import INDICATOR_TABLE  # noqa: E402

OUT = Path(__file__).resolve().parent / "data.js"
EVENT_FIELDS = ("ts_utc", "indicator", "obs_date", "release_utc", "actual", "previous",
                "naive_delta", "verdict", "moves")


def main() -> None:
    now = datetime.now(timezone.utc)
    cal = json.loads((ROOT / "data" / "calibration.json").read_text(encoding="utf-8"))
    lines = (ROOT / "data" / "live_events.jsonl").read_text(encoding="utf-8").splitlines()
    schedule = calendar.effective_schedule(now)

    combos = [
        {"indicator": key.split("|")[0], "asset": key.split("|")[1].split("/")[0],
         "horizon": horizon, "rate": s["alignment_rate"], "n": s["n_directional"],
         "se": s["std_error_pp"], "z": s["z_score"], "move": s["avg_abs_move_pct"],
         "edge": s["edge_status"] == "EDGE_DETECTED"}
        for key, pair in cal["pairs"].items()
        for horizon, s in pair["horizons"].items()
    ]
    data = {
        "builtAt": now.isoformat(timespec="minutes"),
        "calibration": {"generatedAt": cal["generated_at"], "period": cal["period"],
                        "combos": combos},
        "events": [{k: json.loads(line).get(k) for k in EVENT_FIELDS} for line in lines if line.strip()],
        "rules": {k: {"unit": s.unit, "shape": s.shape.value, "buffer": s.neutral_buffer,
                      "band": list(s.band) if s.band else None, "calibrated": s.calibrated}
                  for k, s in INDICATOR_TABLE.items()},
        "schedule": {"dates": {**schedule["BLS"], "FOMC": schedule["FOMC"]},
                     "sources": schedule["sources"]},
    }
    OUT.write_text("// Dibuat oleh build_data.py. Jangan disunting tangan.\nwindow.MACROAI_DATA = "
                   + json.dumps(data, ensure_ascii=False, indent=1) + ";\n", encoding="utf-8")
    print(f"{OUT.name}: {len(combos)} kombinasi, {len(data['events'])} rilis, data per {now:%Y-%m-%d}")


if __name__ == "__main__":
    main()
