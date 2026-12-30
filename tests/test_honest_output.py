"""Hal yang dibaca orang harus benar: pembanding di alert, hitung mundur, dan chat id."""
from __future__ import annotations

import re
import sys
import unittest
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from src import calendar  # noqa: E402
from src.rule_engine import (  # noqa: E402
    BASELINE_PREVIOUS,
    INDICATOR_TABLE,
    get_verdict,
)

DELTAS = (-500.0, -100.0, -0.3, -0.15, 0.0, 0.15, 0.61, 100.0, 500.0)


class TestBaselineWording(unittest.TestCase):
    def test_baseline_rilis_sebelumnya_tidak_menyebut_consensus(self):
        for key in INDICATOR_TABLE:
            for delta in DELTAS:
                text = get_verdict(key, delta, baseline=BASELINE_PREVIOUS).rationale.lower()
                with self.subTest(indicator=key, delta=delta):
                    self.assertIn("rilis sebelumnya", text)
                    for word in ("consensus", "surprise", "perkiraan", "ekspektasi pasar"):
                        self.assertNotIn(word, text)

    def test_baseline_tidak_mengubah_verdict(self):
        for key in INDICATOR_TABLE:
            for delta in DELTAS:
                a, b = get_verdict(key, delta), get_verdict(key, delta, baseline=BASELINE_PREVIOUS)
                self.assertEqual((a.verdict, a.status), (b.verdict, b.status))

    def test_default_tetap_consensus(self):
        self.assertIn("di atas consensus (+0.61%)", get_verdict("PPI", 0.61).rationale)

    def test_tick_selalu_menyebut_baseline(self):
        src = (ROOT / "scripts" / "tick.py").read_text(encoding="utf-8")
        calls = re.findall(r"= get_verdict\(([^)]*)\)", src)
        self.assertEqual(len(calls), 3)
        self.assertTrue(all("baseline=BASELINE_PREVIOUS" in c for c in calls), calls)


class TestCountdown(unittest.TestCase):
    NOW = datetime(2026, 12, 1, 12, 30, tzinfo=timezone.utc)

    def _rel(self, indicator, day):
        return calendar.ScheduledRelease(
            indicator=indicator,
            release_date=day,
            release_utc=calendar._to_utc(day, indicator),
            confirmed=True,
        )

    def test_memilih_rilis_terdekat_yang_belum_lewat(self):
        rels = [
            self._rel("CPI", date(2026, 12, 10)),
            self._rel("NFP", date(2026, 12, 4)),
            self._rel("GDP", date(2026, 11, 25)),
        ]
        text, event = calendar.countdown_text(rels, self.NOW)
        self.assertEqual(text, "3d 01h 00m")
        self.assertEqual(event, calendar.EVENT_LABEL["NFP"])

    def test_jadwal_kosong_tidak_mengarang_tanggal(self):
        text, event = calendar.countdown_text([], self.NOW)
        self.assertEqual(text, "—")
        self.assertIn("fetch_schedule.py", event)

    def test_dashboard_tidak_memakai_kalender_contoh_untuk_jadwal(self):
        src = (ROOT / "dashboard.py").read_text(encoding="utf-8")
        self.assertIn("countdown_text(upcoming_releases", src)
        self.assertNotIn("calendar.iterrows()", src)


class TestTidakAdaChatId(unittest.TestCase):
    def test_chat_id_tidak_ditulis_di_kode(self):
        for path in [*ROOT.glob("*.py"), *ROOT.glob("src/**/*.py"), *ROOT.glob("scripts/*.py")]:
            with self.subTest(path=path.name):
                self.assertIsNone(
                    re.search(r"CHAT_ID\s*=\s*[\"']-?\d+", path.read_text(encoding="utf-8"))
                )


if __name__ == "__main__":
    unittest.main()
