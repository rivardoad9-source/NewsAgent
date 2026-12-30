"""Writes dashboard-web/input/normal_day.json: how far BTC and ETH move at 8:30 a.m. New York on any weekday.

    python scripts/build_normal_day.py        # about one minute, public Binance data, no key

Same price basis as the backtest: close of the 15m candle just before the release time.
Release days are included, so the comparison is slightly conservative.
"""
from __future__ import annotations

import json
import statistics
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

OUT = Path(__file__).resolve().parent.parent / "dashboard-web" / "input" / "normal_day.json"
STEP = 900_000
START, END = datetime(2019, 1, 2), datetime(2026, 9, 4)
AFTER = {"15m": 0, "1h": 3, "4h": 15}  # candles after the release whose close is read


def fetch(job: tuple[str, int]) -> list[tuple[int, float]]:
    symbol, start = job
    url = f"https://data-api.binance.vision/api/v3/klines?symbol={symbol}&interval=15m&startTime={start}&limit=1000"
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=20) as r:
                return [(k[0], float(k[4])) for k in json.load(r)]
        except OSError:
            time.sleep(1 + attempt)
    raise SystemExit(f"Binance did not answer for {symbol} from {start}")


def main() -> None:
    first = int(datetime(2019, 1, 1, tzinfo=timezone.utc).timestamp() * 1000)
    last = int((END + timedelta(days=2)).replace(tzinfo=timezone.utc).timestamp() * 1000)
    values = {}
    for symbol in ("BTCUSDT", "ETHUSDT"):
        with ThreadPoolExecutor(8) as pool:
            jobs = [(symbol, t) for t in range(first, last, 1000 * STEP)]
            close = {t: c for part in pool.map(fetch, jobs) for t, c in part}
        seen: dict[str, list[float]] = {h: [] for h in AFTER}
        day = START
        while day <= END:
            t = int(day.replace(hour=8, minute=30, tzinfo=ZoneInfo("America/New_York")).timestamp() * 1000)
            before = close.get(t - STEP)
            for h, n in AFTER.items():
                if day.weekday() < 5 and before and t + n * STEP in close:
                    seen[h].append(abs(close[t + n * STEP] / before - 1) * 100)
            day += timedelta(days=1)
        values[symbol[:3]] = {h: {"mean": round(statistics.mean(v), 3), "median": round(statistics.median(v), 3),
                                  "n": len(v)} for h, v in seen.items()}
    OUT.write_text(json.dumps({"method": __doc__.split("\n")[0] + " Mean absolute move, 2019-01-02 to 2026-09-04, release days included.",
                               "values": values}, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(values)


if __name__ == "__main__":
    main()
