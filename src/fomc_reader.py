"""Pembaca FOMC statement: parsing teks resmi dan pemeriksaan jawaban AI.

Semua fungsi di sini MURNI (tanpa jaringan). AI hanya menjelaskan perubahan kalimat antar
pernyataan. Suku bunga, keputusan, dan hasil suara dibaca dengan aturan biasa, dan hasil
bacaan AI tidak pernah masuk ke verdict Rule Engine.
"""
from __future__ import annotations

import html
import re
from datetime import datetime, timezone
from typing import Any, Optional
from zoneinfo import ZoneInfo

TOPICS = ("Rate", "Growth", "Jobs", "Inflation", "Next steps", "Vote")
TONES = ("Firmer", "Softer", "Same")
OVERALL = ("Firmer", "Softer", "Same", "Mixed")
STEP_MS = 900_000
AFTER = {"15m": 0, "1h": 3, "4h": 15}  # candle 15 menit setelah rilis yang close-nya dibaca
SIGNAL_WORDS = re.compile(r"\b(bullish|bearish|buy|sell|beli|jual|long|short)\b", re.I)


class StatementError(ValueError):
    """Teks resmi tidak berbentuk seperti yang diharapkan. Jangan menebak."""


def statement_links(feed: str) -> list[tuple[str, str]]:
    """[(YYYY-MM-DD, url)] untuk FOMC statement di RSS The Fed, terlama dulu."""
    out = set()
    for item in re.findall(r"<item>(.*?)</item>", feed, re.S):
        link = re.search(r"https://www\.federalreserve\.gov/newsevents/pressreleases/monetary(\d{4})(\d\d)(\d\d)a\.htm", item)
        if link and re.search(r"<title>[^<]*issues FOMC statement", item):
            out.add(("-".join(link.groups()), link.group(0)))
    return sorted(out)


def _fraction(text: str) -> float:
    whole, _, part = text.partition("-")
    if not part:
        return float(whole)
    top, bottom = part.split("/")
    return int(whole) + int(top) / int(bottom)


def parse_statement(page: str) -> dict[str, Any]:
    """{vote, rate, action, text}. Melempar StatementError kalau ada bagian yang tidak ketemu."""
    start = page.find('id="article"')
    if start < 0:
        raise StatementError("Isi artikel tidak ditemukan.")
    body = re.sub(r"<(script|style)\b.*?</\1>", " ", page[start:], flags=re.S | re.I)
    paragraphs = []
    for raw in re.findall(r"<p\b[^>]*>(.*?)</p>", body, re.S):
        text = html.unescape(re.sub(r"<[^>]+>", "", raw)).replace("\u2019", "'").replace("\u2011", "-")
        paragraphs.append(re.sub(r"\s+", " ", text).strip())
    first = next((i for i, p in enumerate(paragraphs) if "approved the following statement" in p), None)
    last = next((i for i, p in enumerate(paragraphs) if p.startswith("For media inquiries")), None)
    if first is None or last is None or last <= first + 1:
        raise StatementError("Batas awal atau akhir pernyataan tidak ditemukan.")
    vote = re.search(r"by an? (\d+)\s*[-\u2013\u2014]\s*(\d+) vote", paragraphs[first])
    text = [p for p in paragraphs[first + 1:last] if p]
    number = r"\d+(?:-\d/\d)?"
    rate = re.search(rf"decided to (raise|lower|maintain) the target range for the federal funds rate (?:by .+? percentage points? to|at) ({number}) to ({number}) percent", " ".join(text))
    if not vote or not rate:
        raise StatementError("Hasil suara atau suku bunga tidak terbaca.")
    low, high = _fraction(rate.group(2)), _fraction(rate.group(3))
    if not 0 <= low < high <= 25:
        raise StatementError(f"Suku bunga tidak wajar: {low} sampai {high}.")
    return {"vote": f"{vote.group(1)}-{vote.group(2)}", "rate": f"{low:.2f} to {high:.2f}",
            "action": {"raise": "Raised", "lower": "Lowered", "maintain": "Held"}[rate.group(1)], "text": text}


def problems(reading: dict[str, Any], old: list[str], new: list[str]) -> list[str]:
    """Alasan menolak jawaban AI. Kosong berarti lolos."""
    out: list[str] = []
    before, after = " ".join(old), " ".join(new)
    points = reading.get("points") or []
    if reading.get("overall") not in OVERALL:
        out.append("overall is not an allowed value")
    if not 2 <= len(points) <= len(TOPICS):
        out.append("give between 2 and 6 points")
    if len({p["topic"] for p in points}) != len(points):
        out.append("each topic may appear only once")
    if not 20 <= len(reading.get("summary", "")) <= 240:
        out.append("summary must be 20 to 240 characters")
    for p in points:
        quote, name = p["quote"], p["topic"]
        if name not in TOPICS or p["tone"] not in TONES:
            out.append(f"{name}: topic or tone is not an allowed value")
        if len(quote.split()) < 3 or quote not in after:
            out.append(f"{name}: the quote is not in the new statement word for word")
        elif p["tone"] == "Same" and quote not in before:
            out.append(f"{name}: tone is Same but the quote is not in the previous statement")
        elif p["tone"] != "Same" and quote in before:
            out.append(f"{name}: tone is {p['tone']} but the quote was already in the previous statement")
        if not 10 <= len(p["why"]) <= 180:
            out.append(f"{name}: why must be 10 to 180 characters")
    prose = " ".join([reading.get("summary", ""), *(p["why"] for p in points)])
    if SIGNAL_WORDS.search(prose):
        out.append("do not give trading signals")
    return out


def release_ms(day: str) -> int:
    """14:00 New York pada hari rapat, dalam milidetik UTC."""
    local = datetime.fromisoformat(day).replace(hour=14, tzinfo=ZoneInfo("America/New_York"))
    return int(local.timestamp() * 1000)


def moves(candles: list[list], release: int, now: Optional[int] = None) -> dict[str, Optional[float]]:
    """Gerak persen dari close sebelum rilis. Candle yang belum tutup menghasilkan None."""
    now = now if now is not None else int(datetime.now(timezone.utc).timestamp() * 1000)
    close = {int(c[0]): float(c[4]) for c in candles if int(c[0]) + STEP_MS <= now}
    base = close.get(release - STEP_MS)
    return {h: round((close[release + n * STEP_MS] / base - 1) * 100, 2)
            if base and release + n * STEP_MS in close else None for h, n in AFTER.items()}
