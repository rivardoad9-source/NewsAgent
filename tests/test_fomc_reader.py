"""Pembaca FOMC: parsing teks resmi, pemeriksa jawaban AI, dan alur tanpa jaringan."""
import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from scripts import read_fomc  # noqa: E402
from src.fomc_reader import StatementError, moves, parse_statement, problems, release_ms, statement_links  # noqa: E402

FIX = ROOT / "tests" / "fixtures"
page = lambda d: (FIX / f"fomc_statement_{d}.html").read_text(encoding="utf-8")  # noqa: E731
STORED = json.loads((ROOT / "dashboard-web" / "input" / "fomc.json").read_text(encoding="utf-8"))
OCT, DEC = STORED["meetings"][1], STORED["meetings"][2]
READING = {k: STORED["readings"][1][k] for k in ("overall", "summary", "points")}


class Parsing(unittest.TestCase):
    def test_official_pages_match_the_stored_data(self):
        for day, stored in (("20261028", OCT), ("20261209", DEC)):
            self.assertEqual(parse_statement(page(day)), {k: stored[k] for k in ("vote", "rate", "action", "text")})

    def test_feed_finds_statements_only(self):
        links = statement_links((FIX / "fomc_feed_2026-12-30.xml").read_text(encoding="utf-8"))
        self.assertEqual(links[-1], ("2026-12-09", "https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm"))
        self.assertNotIn("2026-11-24", [d for d, _ in links])

    def test_changed_layout_is_refused(self):
        for broken in ("<html></html>", page("20261209").replace("vote:", ""), page("20261209").replace("federal funds rate", "policy rate")):
            with self.assertRaises(StatementError):
                parse_statement(broken)

    def test_rate_cut_and_whole_numbers(self):
        cut = page("20261209").replace("decided to raise", "decided to lower").replace("to 4 to 4-1/4 percent", "to 3 to 3-1/4 percent").replace("by 1/4 percentage point", "by 1-1/4 percentage points")
        got = parse_statement(cut)
        self.assertEqual((got["action"], got["rate"]), ("Lowered", "3.00 to 3.25"))


class Checking(unittest.TestCase):
    def test_stored_readings_pass(self):
        text = {m["date"]: m["text"] for m in STORED["meetings"]}
        for r in STORED["readings"]:
            self.assertEqual(problems(r, text[r["vs"]], text[r["date"]]), [])

    def reject(self, needle, **change):
        r = copy.deepcopy(READING)
        r["points"][0].update({k: v for k, v in change.items() if k != "summary"})
        r["summary"] = change.get("summary", r["summary"])
        self.assertTrue(any(needle in p for p in problems(r, OCT["text"], DEC["text"])), problems(r, OCT["text"], DEC["text"]))

    def test_bad_answers_are_refused(self):
        self.reject("word for word", quote="The Committee decided to cut rates sharply")
        self.reject("word for word", quote="The Committee")
        self.reject("tone is Same", tone="Same")
        self.reject("already in the previous", quote="Inflation remains elevated.")
        self.reject("only once", topic="Growth")
        self.reject("trading signals", why="Ini sinyal beli untuk Bitcoin.")
        self.reject("summary", summary="Naik.")


class Moves(unittest.TestCase):
    def test_release_time_follows_new_york_clock(self):
        self.assertEqual(release_ms("2026-12-09"), 1796842800000)  # 19:00 UTC
        self.assertEqual(release_ms("2026-10-28") // 3600000 % 24, 18)  # musim panas

    def test_open_candle_is_not_used(self):
        t = release_ms("2026-12-09")
        candles = [[t - 900000, 0, 0, 0, "100"], [t, 0, 0, 0, "101"]]
        self.assertEqual(moves(candles, t, now=t + 900000), {"15m": 1.0, "1h": None, "4h": None})
        self.assertEqual(moves(candles, t, now=t + 899999)["15m"], None)


class Flow(unittest.TestCase):
    """Desember dianggap belum pernah dibaca; jaringan dan AI diganti tiruan."""

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.file = Path(self.dir.name) / "fomc.json"
        before = {**STORED, "meetings": STORED["meetings"][:2], "readings": STORED["readings"][:1]}
        self.file.write_text(json.dumps(before), encoding="utf-8")

    def run_with(self, answer, fetched=None):
        def fetch(url):
            if fetched is not None:
                fetched.append(url)
            if url == read_fomc.FEED:
                return (FIX / "fomc_feed_2026-12-30.xml").read_text(encoding="utf-8")
            if "20261209a" in url:
                return page("20261209")
            raise OSError("offline")
        with mock.patch.object(read_fomc, "DATA", self.file), mock.patch.object(read_fomc, "fetch", fetch), \
                mock.patch.object(read_fomc, "ask", answer), mock.patch.dict(sys.modules, {"build_data": mock.Mock()}), \
                mock.patch.object(sys, "argv", ["read_fomc.py"]):
            return read_fomc.main()

    def test_new_statement_is_added_once(self):
        ask = mock.Mock(return_value=(READING, "Claude Opus 5.6"))
        self.assertEqual(self.run_with(ask), 0)
        got = json.loads(self.file.read_text(encoding="utf-8"))
        self.assertEqual([m["date"] for m in got["meetings"]][-1], "2026-12-09")
        self.assertEqual((got["readings"][-1]["vs"], got["readings"][-1]["reader"]), ("2026-10-28", "Claude Opus 5.6"))
        self.assertEqual(self.run_with(ask), 0)
        ask.assert_called_once()

    def test_failure_keeps_the_old_file(self):
        old = self.file.read_bytes()
        self.assertEqual(self.run_with(mock.Mock(side_effect=RuntimeError("ditolak"))), 3)
        self.assertEqual(self.run_with(mock.Mock(side_effect=read_fomc.NoCredentials("kosong"))), 2)
        self.assertEqual(self.file.read_bytes(), old)


if __name__ == "__main__":
    unittest.main()
