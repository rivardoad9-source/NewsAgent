"""
Baca FOMC statement baru dengan Claude, periksa jawabannya, lalu perbarui dashboard web.

Jalankan:
    python scripts/read_fomc.py            # cek pernyataan baru, baca kalau ada
    python scripts/read_fomc.py --check    # baca ulang pernyataan terakhir, tidak menulis apa pun

Kalau tidak ada pernyataan baru, AI tidak dipanggil dan tidak ada biaya.

Exit code:
    0  tidak ada yang baru, atau pembaruan berhasil
    2  ada pernyataan baru tetapi kredensial Claude tidak ada atau ditolak
    3  sumber, AI, atau pemeriksaan gagal; bacaan lama TIDAK diubah
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "dashboard-web"))

from src.fomc_reader import STEP_MS, moves, parse_statement, problems, release_ms, statement_links  # noqa: E402

DATA = ROOT / "dashboard-web" / "input" / "fomc.json"
FEED = "https://www.federalreserve.gov/feeds/press_monetary.xml"
USER_AGENT = "NewsAgent-fomc-reader/1.0 (macro release dashboard)"
MODEL = "claude-opus-5-6"
NAMES = {"claude-opus-5-6": "Claude Opus 5.6"}
SYSTEM = """You compare two consecutive FOMC statements for a public dashboard read by people in Indonesia who are not economists.

Report only what changed or stayed the same in the wording. Judge tone by the direction of interest rates: Firmer leans toward higher rates, Softer leans toward lower rates, Same means the wording did not change. Judge the Rate topic against the previous decision, so a hold after a rise is Softer.

For each point:
- quote: copied word for word from the NEW statement, one continuous passage, as short as the meaning allows and at least three words. For Same, choose a passage that is also in the previous statement. For Firmer or Softer, choose a passage that is not in the previous statement.
- why: one plain sentence in Indonesian, under 150 characters, saying what changed.

Cover Rate, and every other topic whose wording changed. Add Growth and Inflation even when they did not change. Use each topic once.

summary: one or two plain Indonesian sentences, under 200 characters, with the most important changes. overall: Mixed when there are both Firmer and Softer points of similar weight.

Use everyday standard Indonesian. Do not predict markets, mention crypto, or give trading advice."""


class NoCredentials(RuntimeError):
    pass


def fetch(url: str) -> str:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": USER_AGENT}), timeout=30) as r:
        return r.read(5_000_000).decode("utf-8", errors="replace")


def ask(old: dict[str, Any], new: dict[str, Any]) -> tuple[dict[str, Any], str]:
    """(bacaan yang lolos pemeriksaan, nama model). Paling banyak dua kali bertanya."""
    import anthropic
    from pydantic import BaseModel, ValidationError
    from typing import Literal

    class Point(BaseModel):
        topic: Literal["Rate", "Growth", "Jobs", "Inflation", "Next steps", "Vote"]
        tone: Literal["Firmer", "Softer", "Same"]
        why: str
        quote: str

    class Reading(BaseModel):
        overall: Literal["Firmer", "Softer", "Same", "Mixed"]
        summary: str
        points: list[Point]

    def block(name: str, m: dict[str, Any]) -> str:
        return f"<{name} date=\"{m['date']}\" decision=\"{m['action']}\" range=\"{m['rate']}\" vote=\"{m['vote']}\">\n" + "\n\n".join(m["text"]) + f"\n</{name}>"

    question = block("previous_statement", old) + "\n\n" + block("new_statement", new)
    client = anthropic.Anthropic(timeout=180.0)
    found: list[str] = []
    for _ in range(2):
        prompt = question if not found else question + "\n\nAn earlier answer was rejected for these reasons. Avoid them:\n- " + "\n- ".join(found)
        try:
            reply = client.beta.messages.parse(
                model=MODEL, max_tokens=16000, system=SYSTEM, output_config={"effort": "medium"}, output_format=Reading,
                betas=["server-side-fallback-2026-07-01"], fallbacks="default",
                messages=[{"role": "user", "content": prompt}])
        except ValidationError:
            found = ["the answer was not complete JSON"]
            continue
        except (anthropic.AuthenticationError, anthropic.PermissionDeniedError) as e:
            raise NoCredentials(f"Kredensial Claude ditolak ({e.status_code}).") from e
        except anthropic.RateLimitError as e:
            raise RuntimeError("Batas pemakaian Claude tercapai, coba lagi nanti.") from e
        except anthropic.APIStatusError as e:
            raise RuntimeError(f"Claude menjawab dengan error {e.status_code}: {e.message}") from e
        except anthropic.APIConnectionError as e:
            raise RuntimeError("Tidak bisa terhubung ke Claude.") from e
        print(f"Claude: {reply.model}, {reply.usage.input_tokens} token masuk, {reply.usage.output_tokens} token keluar")
        if reply.stop_reason != "end_turn" or reply.parsed_output is None:
            found = [f"no usable answer ({reply.stop_reason})"]
            continue
        reading = reply.parsed_output.model_dump()
        found = problems(reading, old["text"], new["text"])
        if not found:
            return reading, NAMES.get(reply.model, reply.model)
        print("Jawaban ditolak: " + "; ".join(found))
    raise RuntimeError("Jawaban AI tidak lolos pemeriksaan: " + "; ".join(found))


def fill_moves(meetings: list[dict[str, Any]]) -> bool:
    """Lengkapi gerak pasar rapat terakhir yang belum penuh. Gagal ambil harga tidak fatal."""
    changed = False
    for m in meetings[-3:]:
        for coin in ("BTC", "ETH"):
            have = m.setdefault("move", {}).setdefault(coin, {"15m": None, "1h": None, "4h": None})
            if None not in have.values():
                continue
            t = release_ms(m["date"])
            try:
                got = moves(json.loads(fetch(f"https://data-api.binance.vision/api/v3/klines?symbol={coin}USDT&interval=15m&startTime={t - STEP_MS}&limit=17")), t)
            except (OSError, ValueError) as e:
                print(f"Harga {coin} belum bisa diambil: {e}")
                continue
            for h, v in got.items():
                if have[h] is None and v is not None:
                    have[h], changed = v, True
    return changed


def save(data: dict[str, Any]) -> None:
    """Tulis lalu bangun data.js. Kalau pembangunan gagal, kembalikan isi lama."""
    import build_data
    old = DATA.read_bytes()
    try:
        DATA.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
        build_data.main()
    except BaseException:
        DATA.write_bytes(old)
        raise


def run(check: bool = False) -> int:
    data = json.loads(DATA.read_text(encoding="utf-8"))
    meetings = data["meetings"]
    import build_data  # noqa: F401  (kalau gagal dimuat, berhenti sebelum memanggil AI)
    if check:
        reading, name = ask(meetings[-2], meetings[-1])
        stored = {p["topic"]: p["tone"] for p in data["readings"][-1]["points"]}
        print(f"{name} membaca {meetings[-1]['date']}: {reading['overall']} (tersimpan: {data['readings'][-1]['overall']})\n{reading['summary']}")
        for p in reading["points"]:
            print(f"  {p['topic']}: {p['tone']} (tersimpan: {stored.get(p['topic'], 'tidak ada')}). {p['why']}\n    \"{p['quote']}\"")
        return 0
    changed = False
    try:
        for day, url in [x for x in statement_links(fetch(FEED)) if x[0] > meetings[-1]["date"]]:
            print(f"Pernyataan baru: {day}")
            new = {"date": day, **parse_statement(fetch(url)), "move": {}}
            reading, name = ask(meetings[-1], new)
            data["readings"].append({"date": day, "vs": meetings[-1]["date"], "reader": name,
                                     "readOn": datetime.now(timezone.utc).date().isoformat(), **reading})
            meetings.append(new)
            changed = True
    finally:
        # Yang sudah lolos tetap disimpan walaupun pernyataan berikutnya gagal.
        changed = fill_moves(meetings) or changed
        if changed:
            save(data)
    print("Dashboard diperbarui." if changed else "Tidak ada yang baru.")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Baca FOMC statement baru dengan Claude.")
    ap.add_argument("--check", action="store_true", help="baca ulang pernyataan terakhir tanpa menulis")
    args = ap.parse_args()
    try:
        from dotenv import load_dotenv
        load_dotenv(ROOT / ".env")
    except ImportError:
        pass
    if not os.environ.get("ANTHROPIC_API_KEY"):
        os.environ.pop("ANTHROPIC_API_KEY", None)  # nilai kosong menutupi login `ant`
    try:
        return run(args.check)
    except NoCredentials as e:
        print(e, file=sys.stderr)
        return 2
    except TypeError as e:  # SDK melempar TypeError kalau tidak menemukan kredensial sama sekali
        if "auth" not in str(e).lower():
            raise
        print("Kredensial Claude belum ada. Isi ANTHROPIC_API_KEY atau jalankan `ant auth login`.", file=sys.stderr)
        return 2
    except (OSError, ValueError, RuntimeError, SystemExit) as e:
        print(f"Gagal: {e}", file=sys.stderr)
        return 3


if __name__ == "__main__":
    raise SystemExit(main())
