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
| Fed statements and AI reading | `input/fomc.json`, updated by `python scripts/read_fomc.py` |

After changing an input, run `python dashboard-web/build_data.py`. It stops when an AI quote is not in the Fed statement.

## Keep in mind

1. `verdict()` in `app.js` copies `get_verdict()` in `src/rule_engine.py`. Change both.
2. `scripts/read_fomc.py` finds new Fed statements in the official feed. Fixed code reads the rate and the vote. Claude explains what changed in the wording, and an answer is rejected when a quote is not in the statement word for word. It never sets the bias. `.github/workflows/read-fomc.yml` runs it twice a day once the repository secret `ANTHROPIC_API_KEY` exists. No new statement means no AI call.
3. BLS allows about 25 requests a day per network without a key, and a first visit uses four. After that the page shows the saved numbers and says so.
4. The 2027 dates are used by this page only. `src/calendar.py` still ends in December 2026.
5. This repo is public. Keep keys and chat IDs out of `input/`.
6. The Summary section is written by `summary()` from the numbers on the page, without AI.
7. The calendar marks a day Careful when a release usually moves Bitcoin at least 1.5 times a normal weekday in 15 minutes, and on Fed decision days. Clear means nothing big is scheduled, not that the market will be calm.
8. Headings and labels are in English, explanations are in Indonesian. Fed quotes stay in the original English.
