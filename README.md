# MacroAI: US macro release monitor

MacroAI watches US macro releases, turns each new number into a **rules-based position bias**, and sends it to Telegram only when something actually changed. It never uses an LLM to decide a verdict.

It was built to remove two failure modes of trading macro headlines: reacting late, and reacting to the headline instead of measuring the change.

> Decision-support tooling, not investment advice. The project's own backtest found no directional edge. See [What the backtest says](#what-the-backtest-says).

## Coverage

| Release | Schedule | Result and bias alert | Source of the number |
|---|---|---|---|
| CPI, PPI, NFP, unemployment rate | yes | yes | BLS API first, FRED as the second path |
| GDP | yes, from constants | yes, revisions are flagged as revisions | FRED |
| FOMC | yes | **not yet**, schedule only | none |

## Example alert

Rendered by the current code from the 10 September 2026 PPI release logged in `data/live_events.jsonl` (alerts are written in Indonesian, explanation text trimmed):

```
📰 [MACRO NEWS] US PPI YoY — RILIS BARU
🗓 Rilis 2026-09-10 · 19:30 WIB
Actual: 5.41% | Sebelumnya: 4.80%
Δ vs sebelumnya: +0.61% (baseline naive; consensus pasar tidak tersedia)

🧭 Verdict: BEARISH
Actual di atas rilis sebelumnya (+0.61%) menandakan inflasi lebih persisten. ...

📈 Reaksi pasar sejak rilis
BTC/USD: 15m -0.86% | 1h -1.11% | 4h n/a
```

## Quick start

Python 3.11 or newer.

```bash
git clone https://github.com/rivardoad9-source/NewsAgent.git
cd NewsAgent
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                # Windows: copy .env.example .env
```

| Key in `.env` | Needed for |
|---|---|
| `FRED_API_KEY` | release history, GDP, second path for the BLS releases |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | sending alerts. `python scripts/find_chat_id.py` finds the chat id |
| `FMP_API_KEY` | optional, live prices and treasury yields in the dashboard |
| `TRADINGECONOMICS_API_KEY` | not used by any code yet |

`load_dotenv()` runs once at import, so restart the process after changing `.env`.

## Commands

```bash
python scripts/fetch_schedule.py             # official BLS and FOMC dates -> data/schedule.json, exit 2 or 3 = coverage alarm
python scripts/tick.py --seed                # first run: record the current values, send nothing
python scripts/tick.py --force PPI --dry-run # print an alert, send nothing
python scripts/tick.py                       # the monitor: check for new releases, alert, log. Run it from cron
python scripts/tick.py --check               # last releases and saved state
streamlit run dashboard.py                   # dashboard on port 8501
python scripts/build_calibration.py          # rebuild data/calibration.json from the backtest
python scripts/build_calibration.py --live-only  # live hit rate next to the backtest
python scripts/backfill_moves.py --dry-run   # fill missing 1h and 4h moves in the event log
python -m unittest discover -s tests         # offline tests, no network and no keys
```

## How it works

1. **Calendar.** Official BLS (ICS) and FOMC dates are fetched, validated, and used only if they pass. Otherwise the constants in `src/calendar.py` are used. An alarm fires when a high-impact release has no date left within 60 days.
2. **Detection.** `scripts/tick.py` asks the BLS API first and FRED second. A release seen by both paths is sent once. GDP is tracked by value, so a second or third estimate is recorded as a revision.
3. **Change.** Live alerts compare the new number with the **previous release**, because no free source publishes consensus. The dashboard simulator accepts a consensus that you type in.
4. **Verdict.** `src/rule_engine.py` maps the change to BULLISH, BEARISH or NEUTRAL. Each indicator has its own rule: a falling CPI is bullish for risk assets, while NFP is bearish when it is far too hot or far too cold.
5. **Measurement.** The BTC and ETH move after 15 minutes, 1 hour and 4 hours is logged to `data/live_events.jsonl`.

## What the backtest says

Releases from 2019 to September 2026 against 15-minute Binance candles, 24 combinations of indicator, asset and horizon (`data/calibration.json`):

* **Direction: no measurable edge.** The bias matched the market's direction 40.6% to 53.9% of the time, and all 24 combinations are marked `NO_EDGE_DETECTED`.
* **Size: measurable.** The average move after a release is recorded per indicator, and that is the useful output for sizing risk around an event.
* **Not tested:** the same rules against real market consensus. The baseline here is the previous release.

Every BUY or SELL in the action plan therefore carries its measured alignment and its edge status.

## Limitations

* **FOMC results are not processed.** Only the meeting dates are tracked.
* **No free consensus.** The FMP economic calendar returns HTTP 402 outside its paid tier and FRED publishes no forecasts.
* **The fallback dates end on 23 December 2026.** Without a fresh `data/schedule.json` the calendar is empty, and the dashboard says so instead of showing a date.
* **GDP dates are typed in by hand** from the BEA schedule.
* **No scheduler in this repo.** `tick.py` has to be run by cron or something similar.
* **Verdict thresholds are conservative placeholders**, not values fitted by the backtest.
* `www.bls.gov` rejects fake browser user agents (403) but serves one that identifies itself. Do not change `USER_AGENT` in `scripts/fetch_schedule.py` to a browser string.

## Module map

```
scripts/tick.py               the monitor: detect, judge, send, log
scripts/fetch_schedule.py     official release dates
src/bls_fast_release.py       BLS API path for CPI, PPI, NFP, unemployment
src/calendar.py               dates, time zones, countdown
src/schedule.py               schedule parsing, validation, coverage alarm
src/revision.py               GDP revision handling
src/rule_engine.py            verdict rules, single source of truth for direction
src/thesis.py                 short horizon = surprise, long horizon = FRED trend
src/action.py                 BUY / SELL / HOLD / PENDING per 15m, 1h, 4h
src/backtest.py               backtest on FRED release dates and Binance candles
src/live_calibration_view.py  live hit rate next to the backtest
src/telegram_bot.py           messages, returns a result instead of raising
src/providers/                fmp, fred, binance clients
dashboard.py                  Streamlit view, holds no verdict logic
docs/                         method review, incident briefs, work orders
```

## Stack

Python, Streamlit, Plotly, pandas, FRED API, BLS API and ICS calendar, Binance market data, Telegram Bot API, unittest. Built with AI coding agents under my direction.
