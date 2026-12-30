(() => {
  "use strict";
  const D = window.MACROAI_DATA, $ = (i) => document.getElementById(i), HOUR = 36e5;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const IND = {
    CPI: { name: "Consumer prices", short: "CPI", series: "CUSR0000SA0", kind: "index", span: 0.5, step: 0.01, note: "yearly change, seasonally adjusted" },
    PPI: { name: "Producer prices", short: "PPI", series: "WPSFD4", kind: "index", span: 1, step: 0.01, note: "yearly change, seasonally adjusted" },
    NFP: { name: "New jobs", short: "Jobs report", series: "CES0000000001", kind: "change", span: 200, step: 1, note: "monthly change in payrolls" },
    UNEMPLOYMENT: { name: "Unemployment", short: "Jobs report", series: "LNS14000000", kind: "rate", span: 0.5, step: 0.1, note: "share of the workforce" },
  };
  const EVENT = { CPI: "Consumer prices (CPI)", PPI: "Producer prices (PPI)", NFP: "Jobs report", GDP: "GDP", FOMC: "Fed rate decision" };
  const fmt = (k, v) => k === "NFP" ? `${v < 0 ? "−" : ""}${Math.abs(Math.round(v))}K` : `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(k === "UNEMPLOYMENT" ? 1 : 2)}%`;
  const month = (p, long) => new Date(p + "-15T12:00Z").toLocaleDateString("en-US", { month: long ? "long" : "short", year: "numeric" });
  const shift = (p, n) => { const [y, m] = p.split("-").map(Number), t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, "0")}`; };
  const r2 = (x) => Math.round(x * 100) / 100;

  // Same rule as get_verdict() in src/rule_engine.py.
  const verdict = (k, now, before) => {
    if (!Number.isFinite(now) || !Number.isFinite(before)) return null;
    const r = D.rules[k], d = Math.round((now - before) * 1e6) / 1e6;
    if (Math.abs(d) <= r.buffer) return "NEUTRAL";
    if (r.shape === "MONOTONIC_INVERSE") return d < 0 ? "BULLISH" : "BEARISH";
    return d > r.band[1] || d < r.band[0] ? "BEARISH" : "BULLISH";
  };
  const chip = (v) => `<span class="bias ${{ BULLISH: "bull", BEARISH: "bear", NEUTRAL: "neut" }[v] || "none"}"><span>${{ BULLISH: "▲ Bullish", BEARISH: "▼ Bearish", NEUTRAL: "Neutral" }[v] || esc(v || "No bias")}</span></span>`;

  // History per month. A missing month stays missing.
  const history = (k, obs) => {
    const m = new Map(obs), out = [];
    [...m.keys()].sort().forEach((p) => {
      const a = m.get(p), b = IND[k].kind === "index" ? m.get(shift(p, -12)) : IND[k].kind === "change" ? m.get(shift(p, -1)) : 0;
      if (b === undefined) return;
      out.push([p, IND[k].kind === "index" ? r2((a / b - 1) * 100) : IND[k].kind === "change" ? a - b : a]);
    });
    return out;
  };
  const headline = (k) => {
    const months = S[k].map((x) => x[0]).sort(), last = months.at(-1), prev = months.at(-2), h = new Map(history(k, S[k]));
    return { period: last, prevPeriod: prev, now: h.get(last), before: h.get(prev) };
  };
  window.macroai = { verdict, history };

  let S = D.saved.series, pick = "NFP", fedPick = D.fed.readings.length - 1;

  // ---------- Calendar ----------
  const nyToUtc = (d, h, m) => {
    const guess = Date.parse(`${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`);
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(guess).map((x) => [x.type, x.value]));
    return guess + (guess - Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`));
  };
  const all = Object.entries(D.dates).flatMap(([k, v]) => v.map((d) => ({ k, t: k === "FOMC" ? nyToUtc(d, 14, 0) : nyToUtc(d, 8, 30) }))).sort((a, b) => a.t - b.t);
  const when = (t) => new Date(t).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  let shown = null;
  const clock = () => {
    const left = all.filter((e) => e.t > Date.now()), n = left[0];
    if (!n) { $("nextName").textContent = "No dates left on the calendar"; $("count").textContent = ""; $("nextWhen").textContent = "Next year's dates need to be added."; $("upcoming").replaceChildren(); return; }
    const s = Math.floor((n.t - Date.now()) / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    const c = d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m ${s % 60}s`; if ($("count").textContent !== c) $("count").textContent = c;
    if (shown === n) return; shown = n;
    $("nextName").textContent = `Next: ${EVENT[n.k]}`;
    $("nextWhen").textContent = `${when(n.t)}, your time. ${n.k === "FOMC" ? "2:00 p.m." : "8:30 a.m."} in New York.`;
    $("upcoming").innerHTML = left.slice(1, 6).map((e) => `<li>${EVENT[e.k]}<span>${when(e.t)}</span></li>`).join("");
  };

  // ---------- Tiles ----------
  const tiles = () => {
    const last = D.fed.meetings.at(-1), read = D.fed.readings.at(-1);
    $("tiles").innerHTML = Object.keys(IND).map((k) => {
      const h = headline(k);
      return `<button type="button" data-k="${k}" aria-pressed="${pick === k}"><b>${IND[k].name}</b><span class="v">${h.now === undefined ? "n/a" : fmt(k, h.now)}</span><span class="s">${month(h.period)}${h.before === undefined ? "" : `, was ${fmt(k, h.before)}`}</span>${chip(verdict(k, h.now, h.before))}</button>`;
    }).join("") + `<button type="button" data-k="FED" aria-pressed="${pick === "FED"}"><b>Fed rate</b><span class="v">${last.rate.split(" to ")[1]}%</span><span class="s">upper limit, ${last.action.toLowerCase()} ${new Date(last.date + "T12:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>${chip(`AI: ${read.overall}`)}</button>`;
  };
  $("tiles").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; pick = b.dataset.k; tiles(); detail(); $("tiles").querySelector(`[data-k=${pick}]`).focus({ preventScroll: true }); };

  // ---------- Detail ----------
  const chart = (k, pts) => {
    const W = 600, H = 210, v = pts.map((p) => p[1]), bars = k === "NFP", lo = Math.min(...v, bars ? 0 : Infinity), hi = Math.max(...v), pad = (hi - lo || 1) * 0.12, a = lo - (bars && lo === 0 ? 0 : pad), b = hi + pad;
    const base = pts[0][0], idx = (p) => { const [y, m] = p.split("-").map(Number), [y0, m0] = base.split("-").map(Number); return (y - y0) * 12 + m - m0; }, n = idx(pts.at(-1)[0]) || 1;
    const X = (p) => 10 + idx(p) / n * (W - 20), Y = (x) => H - 8 - (x - a) / (b - a) * (H - 16);
    let d = "", old = null; pts.forEach(([p, x]) => { d += `${old !== null && idx(p) - old === 1 ? "L" : "M"}${X(p).toFixed(1)} ${Y(x).toFixed(1)}`; old = idx(p); });
    const bw = (W - 20) / (n + 1) * 0.62;
    const body = bars ? pts.map(([p, x]) => `<rect x="${X(p) - bw / 2}" y="${Math.min(Y(x), Y(0))}" width="${bw}" height="${Math.max(Math.abs(Y(x) - Y(0)), 1)}" fill="#fff"/>`).join("") + `<path d="M0 ${Y(0)}H${W}" stroke="#777"/>`
      : `<path d="${d}" fill="none" stroke="#fff" stroke-width="2.5" vector-effect="non-scaling-stroke"/><path d="M${X(pts.at(-1)[0]).toFixed(1)} ${Y(pts.at(-1)[1]).toFixed(1)}h.01" stroke="#fff" stroke-width="10" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
    return { svg: `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${IND[k].name}, ${month(pts[0][0])} to ${month(pts.at(-1)[0])}. Latest ${fmt(k, pts.at(-1)[1])}.">${body}<path class="cur" stroke="#fff" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/></svg>`, X, W };
  };
  const moves = (k) => {
    const key = k === "UNEMPLOYMENT" ? "NFP" : k, c = D.calibration.combos.filter((x) => x.indicator === key), top = Math.max(...c.map((x) => x.move), ...Object.values(D.normalDay).flatMap((a) => Object.values(a).map((x) => x.mean)));
    const T = { "15m": "15 min", "1h": "1 hour", "4h": "4 hours" }, x0 = c.find((x) => x.asset === "BTC" && x.horizon === "15m"), r = x0.move / D.normalDay.BTC["15m"].mean;
    return `<div class="full"><h3>${r >= 1.5 ? `Bitcoin moves ${r.toFixed(1)} times a normal morning in the first 15 minutes` : "The market barely reacts more than on a normal morning"}</h3><p class="dim">Average size of the move after ${key === "NFP" ? "the jobs report" : IND[key].short}, up or down, against every weekday at the same time since 2019.</p><div class="moves">${["BTC", "ETH"].map((a) => `<div><b>${a === "BTC" ? "Bitcoin" : "Ethereum"}</b>${["15m", "1h", "4h"].map((h) => { const m = c.find((x) => x.asset === a && x.horizon === h).move, z = D.normalDay[a][h].mean; return `<div class="mv"><span>${T[h]}</span><span class="bars"><i style="width:${m / top * 100}%"></i><i style="width:${z / top * 100}%"></i></span><b>${m.toFixed(2)}% (${(m / z).toFixed(1)}×)</b></div>`; }).join("")}</div>`).join("")}</div><p class="key"><span><i class="bull"></i>Release day</span><span><i></i>Normal weekday</span></p></div>`;
  };
  const detail = () => {
    if (pick === "FED") return fedDetail();
    const k = pick, h = headline(k), pts = history(k, S[k]).slice(-24), r = D.rules[k], sp = IND[k].span, c = chart(k, pts), base = h.now, unit = k === "NFP" ? "thousand" : "%";
    const why = h.before === undefined ? `<p class="dim">No bias this month. The number for ${month(shift(h.prevPeriod, -12), true)} was never published because of the US government shutdown, so ${month(h.prevPeriod, true)} has no yearly change to compare with.</p>` : "";
    const cut = r.shape === "BANDED" ? [[-sp, r.band[0], "bear"], [r.band[0], -r.buffer, "bull"], [-r.buffer, r.buffer, "neut"], [r.buffer, r.band[1], "bull"], [r.band[1], sp, "bear"]] : [[-sp, -r.buffer, "bull"], [-r.buffer, r.buffer, "neut"], [r.buffer, sp, "bear"]];
    const next = month(shift(h.period, 1), true).split(" ")[0];
    $("detail").innerHTML = `<div><h3>${IND[k].name}, last two years</h3><p class="read dim" id="read"></p>${c.svg}<div class="ends"><span>${month(pts[0][0])}</span><span>${month(pts.at(-1)[0])}</span></div>${why}</div>
      <div><h3>What if ${next} comes in at</h3><div class="what"><input id="guess" type="number" step="${IND[k].step}" aria-label="${IND[k].name}, ${unit}"><span class="dim">${unit}</span><span id="out" aria-live="polite"></span></div>
      <div class="strip" aria-hidden="true">${cut.map(([a, b, x]) => `<i class="${x}" style="width:${(b - a) / (2 * sp) * 100}%"></i>`).join("")}</div><input id="slide" type="range" min="${-sp}" max="${sp}" step="${IND[k].step}" aria-label="Change from the latest number">
      <p class="key"><span><i class="bull"></i>Bullish</span><span><i></i>Neutral</span><span><i class="bear"></i>Bearish</span></p><p class="dim" id="say" style="margin-top:12px"></p></div>${moves(k)}`;
    const idle = `${month(h.period)}: ${fmt(k, h.now)}, ${IND[k].note}`; $("read").textContent = idle;
    const svg = $("detail").querySelector("svg"), cur = svg.querySelector(".cur");
    svg.onpointermove = (e) => { const b = svg.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * c.W, p = pts.reduce((m, q) => Math.abs(c.X(q[0]) - x) < Math.abs(c.X(m[0]) - x) ? q : m); cur.setAttribute("d", `M${c.X(p[0])} 0V210`); $("read").textContent = `${month(p[0])}: ${fmt(k, p[1])}`; };
    svg.onpointerleave = () => { cur.removeAttribute("d"); $("read").textContent = idle; };
    const g = $("guess"), s = $("slide");
    const show = (v) => {
      const x = verdict(k, v, base); $("out").innerHTML = x ? chip(x) : ""; if (!x) { $("say").textContent = "Enter a number to see the bias."; return; }
      const d = v - base, big = r.shape === "BANDED" && x === "BEARISH";
      $("say").textContent = x === "NEUTRAL" ? `Close to the latest ${fmt(k, base)}, so the rules give no direction.` : big ? "A jump this large in either direction is read as bad for risk assets." : r.shape === "BANDED" ? "A clear but moderate change is read as good for risk assets." : d < 0 ? "Cooling prices leave room for lower rates, which usually helps risk assets." : "Hotter prices keep rates high for longer, which usually hurts risk assets.";
    };
    g.oninput = () => { const v = g.value === "" ? NaN : Number(g.value); if (Number.isFinite(v)) s.value = v - base; show(v); };
    s.oninput = () => { const v = r2(base + Number(s.value)); g.value = v; show(v); };
    s.value = 0; g.value = base; show(base);
  };
  const fedDetail = () => {
    const f = D.fed.readings[fedPick], m = D.fed.meetings.find((x) => x.date === f.date), day = (d) => new Date(d + "T12:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric" }), sg = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2)}%`;
    $("detail").innerHTML = `<div class="full" style="border:0"><div class="seg" role="group" aria-label="Fed meeting">${D.fed.readings.map((x, i) => `<button type="button" data-i="${i}" aria-pressed="${i === fedPick}">${day(x.date)}</button>`).join("")}</div></div>
      <div><h3>What changed since ${day(f.vs)}</h3><p class="dim">${m.action === "Held" ? "Held at" : `${esc(m.action)} to`} ${m.rate}%. Vote ${m.vote}.</p><p class="diff">${f.diff.map(([t, x]) => t === "same" ? esc(x) : t === "del" ? `<del>${esc(x)}</del>` : `<ins>${esc(x)}</ins>`).join(" ")}</p></div>
      <div><h3>AI reading: ${f.overall}</h3><p>${esc(f.summary)}</p><ul class="pts">${f.points.map((p) => `<li><b>${p.topic}: ${p.tone.toLowerCase()}.</b> ${esc(p.why)}<q>${esc(p.quote)}</q></li>`).join("")}</ul><p class="dim">Read by ${D.fed.reader} on 30 December 2026. Firmer means leaning toward higher rates. This does not feed the rule-based bias.</p></div>
      <div class="full"><h3>Market after the statement</h3><p class="dim">Bitcoin ${sg(m.move.BTC["15m"])} in 15 minutes, ${sg(m.move.BTC["1h"])} in 1 hour, ${sg(m.move.BTC["4h"])} in 4 hours. Ethereum ${sg(m.move.ETH["15m"])}, ${sg(m.move.ETH["1h"])}, ${sg(m.move.ETH["4h"])}. One meeting shows what happened, not why.</p></div>`;
    $("detail").querySelector(".seg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; fedPick = Number(b.dataset.i); fedDetail(); $("detail").querySelector(`[data-i="${fedPick}"]`).focus(); };
  };

  // ---------- Proof and alerts ----------
  const cb = D.calibration.combos, rates = cb.map((c) => c.rate);
  $("proofText").textContent = `Tested on releases since 2019, the bias matched the market's direction ${Math.min(...rates)}% to ${Math.max(...rates)}% of the time. A coin flip gives 50%, and every range below includes it. The size of the move is the useful part.`;
  $("proof").innerHTML = ["BTC", "ETH"].map((a) => `<div><h3>${a === "BTC" ? "Bitcoin" : "Ethereum"}</h3>${cb.filter((c) => c.asset === a).map((c) => { const at = (x) => Math.max(0, Math.min(100, (x - 20) / 60 * 100)), l = at(c.rate - 1.96 * c.se), r = at(c.rate + 1.96 * c.se); return `<div class="pr"><span>${{ CPI: "CPI", PPI: "PPI", NFP: "New jobs", UNEMPLOYMENT: "Unemp." }[c.indicator]}, ${c.horizon}</span><span class="ax"><i class="ci" style="left:${l}%;width:${r - l}%"></i><i class="pt" style="left:${at(c.rate)}%"></i></span><span>${c.rate.toFixed(1)}%</span></div>`; }).join("")}</div>`).join("");
  $("alerts").innerHTML = D.events.map((e) => { const m = e.moves["BTC/USD"], x = Object.entries(m).filter(([, v]) => v !== null).map(([h, v]) => `${v.toFixed(2).replace("-", "−")}% in ${h}`).join(", "); return `<div class="al"><p><b>${IND[e.indicator].name}, ${new Date(e.release_utc).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" })}</b></p><p class="dim">${fmt(e.indicator, e.actual)}, was ${fmt(e.indicator, e.previous)}. Bitcoin ${x}.</p><p style="margin-top:10px">${chip(e.verdict)}</p></div>`; }).join("");

  // ---------- Live data, saved data as the fallback ----------
  const note = { bls: "loading", px: "" };
  const status = () => { $("status").textContent = (note.bls === "live" ? "Numbers live from BLS" : note.bls === "loading" ? "Loading live numbers" : `Saved numbers from ${new Date(D.saved.saved + "T12:00Z").toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" })}, live source unavailable`) + (note.px ? `. ${note.px}` : ""); };
  const get = async (url) => { const c = new AbortController(), t = setTimeout(() => c.abort(), 9000); try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw Error(r.status); return await r.json(); } finally { clearTimeout(t); } };
  const parse = (j) => { if (j.status !== "REQUEST_SUCCEEDED") throw Error("BLS"); const o = j.Results.series[0].data.filter((x) => /^M(0[1-9]|1[0-2])$/.test(x.period) && Number.isFinite(parseFloat(x.value))).map((x) => [`${x.year}-${x.period.slice(1)}`, parseFloat(x.value)]); if (o.length < 26) throw Error("short"); return o; };
  const KEY = "macroai-bls-v1";
  const live = async () => {
    try { // BLS allows few requests a day without a key, so keep the answer for six hours.
      const c = JSON.parse(localStorage.getItem(KEY)); if (c && Date.now() - c.t < 6 * HOUR) { S = c.s; note.bls = "live"; return; }
    } catch { /* storage is optional */ }
    try {
      const got = Object.fromEntries(await Promise.all(Object.entries(IND).map(async ([k, v]) => [k, parse(await get(`https://api.bls.gov/publicAPI/v2/timeseries/data/${v.series}`))])));
      S = got; note.bls = "live"; try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), s: got })); } catch { /* same */ }
    } catch { note.bls = "saved"; }
  };
  const prices = async () => {
    if (document.hidden && $("prices").childElementCount) return;
    try {
      const j = await get('https://data-api.binance.vision/api/v3/ticker/24hr?symbols=["BTCUSDT","ETHUSDT"]');
      $("prices").innerHTML = j.map((x) => { const p = Number(x.priceChangePercent); return `<span>${x.symbol.slice(0, 3)} <b>$${Math.round(x.lastPrice).toLocaleString("en-US")}</b> <span class="dim">${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p).toFixed(1)}%</span></span>`; }).join(""); note.px = "";
    } catch { note.px = "Prices unavailable"; if ($("prices").childElementCount) note.px = "Prices are not updating"; }
    status();
  };
  clock(); setInterval(clock, 1000); if (shown) pick = { FOMC: "FED", GDP: "NFP" }[shown.k] || shown.k; tiles(); detail(); status();
  live().then(() => { status(); if (note.bls === "live") { tiles(); detail(); } });
  prices(); setInterval(prices, 60000);
})();
