# MacroAI web dashboard

A white page in black and grey that shows the next US release, the latest numbers with their rule-based bias, a what-if tool, the size of past market moves against a normal weekday, and an AI comparison of Fed statements.

Open `index.html`. No build step or key is needed. `dashboard.py` (Streamlit) is a separate tool.

## Data

| Part | Source |
|---|---|
| Latest numbers | BLS public API, read in the browser and kept for six hours. `input/bls_saved.json` is the fallback, and the page says when it is used |
| Prices | Binance public API, every minute |
| 2027 dates | `input/schedule_2027.json`, from the OMB release schedule and the Fed calendar |
| Move sizes and accuracy | `data/calibration.json` |
| Normal weekday | `input/normal_day.json`, made by `python scripts/build_normal_day.py` |
| Fed statements and AI reading | `input/fomc.json` |

After changing an input, run `python dashboard-web/build_data.py`. It stops when an AI quote is not in the Fed statement.

## Keep in mind

1. `verdict()` in `app.js` copies `get_verdict()` in `src/rule_engine.py`. Change both.
2. New Fed statements are added by hand for now.
3. BLS allows about 25 requests a day per network without a key, and a first visit uses four. After that the page shows the saved numbers and says so.
4. The 2027 dates are used by this page only. `src/calendar.py` still ends in December 2026.
5. This repo is public. Keep keys and chat IDs out of `input/`.
6. The Summary section is written by `summary()` from the numbers on the page, without AI.
7. Headings and labels are in English, explanations are in Indonesian. Fed quotes stay in the original English.
