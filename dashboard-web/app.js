(() => {
  "use strict";
  const D = window.MACROAI_DATA, $ = (i) => document.getElementById(i), HOUR = 36e5;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const IND = {
    CPI: { name: "Consumer prices", short: "CPI", series: "CUSR0000SA0", kind: "index", span: 0.5, step: 0.01, note: "Perubahan dari tahun lalu, sudah disesuaikan musim" },
    PPI: { name: "Producer prices", short: "PPI", series: "WPSFD4", kind: "index", span: 1, step: 0.01, note: "Perubahan dari tahun lalu, sudah disesuaikan musim" },
    NFP: { name: "New jobs", short: "Jobs report", series: "CES0000000001", kind: "change", span: 200, step: 1, note: "Perubahan jumlah pekerja dari bulan lalu, dalam ribuan" },
    UNEMPLOYMENT: { name: "Unemployment", short: "Jobs report", series: "LNS14000000", kind: "rate", span: 0.5, step: 0.1, note: "Bagian angkatan kerja yang menganggur" },
  };
  const EVENT = { CPI: "Consumer prices (CPI)", PPI: "Producer prices (PPI)", NFP: "Jobs report", GDP: "GDP", FOMC: "Fed rate decision" };
  const fmt = (k, v) => k === "NFP" ? `${v < 0 ? "−" : ""}${Math.abs(Math.round(v))}K` : `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(k === "UNEMPLOYMENT" ? 1 : 2)}%`;
  const month = (p, long) => new Date(p + "-15T12:00Z").toLocaleDateString("en-US", { month: long ? "long" : "short", year: "numeric" });
  const bulan = (p, long) => new Date(p + "-15T12:00Z").toLocaleDateString("id-ID", { month: long ? "long" : "short", year: "numeric" });
  const tanggal = (d) => new Date(d).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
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
    const h = history(k, S[k]), last = h.at(-1)[0], prev = shift(last, -1), m = new Map(h);
    return { period: last, prevPeriod: prev, now: m.get(last), before: m.get(prev) };
  };
  window.macroai = { verdict, history };

  const note = { bls: "loading", px: "" };
  let S = D.saved.series, pick = "NFP", fedPick = D.fed.readings.length - 1;

  // ---------- Calendar ----------
  const nyToUtc = (d, h, m) => {
    const guess = Date.parse(`${d}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`);
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(guess).map((x) => [x.type, x.value]));
    return guess + (guess - Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`));
  };
  const all = Object.entries(D.dates).flatMap(([k, v]) => v.map((d) => ({ k, t: k === "FOMC" ? nyToUtc(d, 14, 0) : nyToUtc(d, 8, 30) }))).sort((a, b) => a.t - b.t);
  const when = (t) => `${new Date(t).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long" })} pukul ${new Date(t).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`;
  const BRIEF = { CPI: "Consumer prices", PPI: "Producer prices", NFP: "Jobs report", GDP: "GDP", FOMC: "Fed decision" };
  let sel = null, drawn = "";
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const reaction = (k) => {
    if (k === "FOMC") { const last = D.fed.meetings.findLast((x) => Number.isFinite(x.move?.BTC?.["15m"])); if (!last) return ["<i>No market history</i>", "<i>recorded yet.</i>", ""]; const m = last.move.BTC["15m"]; return [`<i>Bitcoin</i> ${m < 0 ? "fell" : "rose"} ${Math.abs(m).toFixed(2)}%`, "<i>after the last one.</i>", `Angka gerak diambil dari 15 menit pertama setelah pernyataan ${tanggal(last.date + "T12:00Z")}.`]; }
    const m = D.calibration.combos.find((x) => x.indicator === k && x.asset === "BTC" && x.horizon === "15m");
    if (!m) return ["<i>No market history</i>", "<i>recorded yet.</i>", ""];
    return ["<i>Bitcoin usually</i>", `<i>moves</i> ${m.move.toFixed(2)}%<i>,</i>`, "Angka gerak adalah rata-rata 15 menit pertama sejak 2019, naik maupun turun.", `${(m.move / D.normalDay.BTC["15m"].mean).toFixed(1)} times <i>normal.</i>`];
  };
  const clock = () => {
    const left = all.filter((e) => e.t > Date.now());
    if (!left.length) { $("line").textContent = "No dates left on the calendar."; $("nextWhen").textContent = "Jadwal tahun berikutnya perlu ditambahkan."; return; }
    if (!sel || sel.t <= Date.now()) sel = left[0];
    const s = Math.floor((sel.t - Date.now()) / 1000), d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    const c = d ? `${plural(d, "day")}, ${plural(h, "hour")}` : h ? `${plural(h, "hour")}, ${plural(m, "minute")}` : `${m}m ${s % 60}s`, r = reaction(sel.k);
    const html = `<span>${BRIEF[sel.k]} <i>in</i></span><span>${c}<i>.</i></span><span>${r[0]}</span><span>${r[1]}</span>${r[3] ? `<span>${r[3]}</span>` : ""}`;
    if ($("line").dataset.now !== html) { $("line").dataset.now = html; $("line").innerHTML = html; }
    $("nextWhen").textContent = `${when(sel.t)}, waktu perangkat Anda (${sel.k === "FOMC" ? "14.00" : "08.30"} di New York). ${r[2]}`;
    const key = `${new Date().toDateString()}${left.length}`; if (drawn !== key) { drawn = key; summary(); calendar(); }
  };
  const choose = (e) => {
    sel = e; clock(); if (IND[e.k]) { pick = e.k; tiles(); detail(); }
  };

  // ---------- Tiles ----------
  const tiles = () => {
    $("tiles").innerHTML = Object.keys(IND).map((k) => {
      const h = headline(k), v = verdict(k, h.now, h.before);
      return `<button type="button" data-k="${k}" aria-pressed="${pick === k}"><span>${IND[k].name}</span><b>${h.now === undefined ? "n/a" : fmt(k, h.now)}</b><small>${{ BULLISH: "▲ Bullish", BEARISH: "▼ Bearish", NEUTRAL: "Neutral" }[v] || "No bias"}</small></button>`;
    }).join("");
    $("numSeg").innerHTML = Object.keys(IND).map((k) => `<button type="button" data-k="${k}" aria-pressed="${pick === k}">${IND[k].name}</button>`).join("");
  };
  // ---------- Calendar: which days need care ----------
  const size = (k, w = "15m") => { const c = D.calibration.combos.find((x) => x.indicator === k && x.asset === "BTC" && x.horizon === w); return c && { move: c.move, times: c.move / D.normalDay.BTC[w].mean }; };
  const TAG = { CPI: "CPI", PPI: "PPI", NFP: "Jobs", GDP: "GDP", FOMC: "Fed" };
  const ABOUT = { CPI: "Angka inflasi konsumen AS.", PPI: "Angka inflasi di tingkat produsen AS.", NFP: "Jumlah lapangan kerja baru dan tingkat pengangguran AS.", GDP: "Angka pertumbuhan ekonomi AS.", FOMC: "The Fed mengumumkan suku bunga. Konferensi pers biasanya menyusul 30 menit kemudian." };
  const careful = (k) => k === "FOMC" || (size(k)?.times ?? 0) >= 1.5;
  const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const byDay = {}; all.forEach((e) => (byDay[dayKey(e.t)] ||= []).push(e));
  const level = (d) => !byDay[d] ? "Clear" : byDay[d].some((e) => careful(e.k)) ? "Careful" : "Watch";
  const jam = (t) => new Date(t).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  const daftar = (a) => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")}${a.length > 2 ? "," : ""} dan ${a.at(-1)}`;
  const thisMonth = () => dayKey(Date.now()).slice(0, 7), lastMonth = dayKey(all.at(-1).t).slice(0, 7);
  const firstCareful = () => { const e = all.find((x) => x.t > Date.now() && careful(x.k)); return e ? dayKey(e.t) : dayKey(Date.now()); };
  let calDay = firstCareful(), calMonth = calDay.slice(0, 7);
  const effect = (k) => {
    if (k === "FOMC") { const m = D.fed.meetings.map((x) => x.move?.BTC?.["15m"]).filter(Number.isFinite).slice(-3).map((x) => `${Math.abs(x).toFixed(2)}%`); return m.length ? `Gerak Bitcoin dalam 15 menit pada ${m.length} rapat terakhir: ${daftar(m)}. Datanya belum cukup untuk dirata-rata, jadi anggap bisa bergerak besar.` : "Belum ada catatan gerak pasar untuk rapat ini."; }
    const a = size(k); return a ? `Bitcoin rata-rata bergerak ${a.move.toFixed(2)}% dalam 15 menit (${a.times.toFixed(1)} kali hari biasa), ${size(k, "1h").move.toFixed(2)}% dalam 1 jam, dan ${size(k, "4h").move.toFixed(2)}% dalam 4 jam.` : "Belum ada catatan gerak pasar untuk rilis ini.";
  };
  const calendar = () => {
    const [y, m] = calMonth.split("-").map(Number), days = new Date(y, m, 0).getDate(), pad = (new Date(y, m - 1, 1).getDay() + 6) % 7, today = dayKey(Date.now());
    const keys = Array.from({ length: days }, (_, i) => `${calMonth}-${String(i + 1).padStart(2, "0")}`), n = keys.filter((d) => d >= today && level(d) === "Careful").length, name = new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
    $("calHead").textContent = `${name}: ${n ? `${plural(n, "careful day")}.` : calMonth === thisMonth() ? "no careful days left." : "no careful days."}`;
    $("calPrev").disabled = calMonth <= thisMonth(); $("calNext").disabled = calMonth >= lastMonth;
    $("calGrid").innerHTML = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<b lang="en">${d}</b>`).join("") + "<span></span>".repeat(pad) + keys.map((d, i) => {
      const l = level(d), ev = byDay[d] || [];
      return `<button type="button" data-d="${d}" class="${l.toLowerCase()}${d < today ? " past" : ""}${d === today ? " today" : ""}" aria-pressed="${d === calDay}" aria-label="${[i + 1, ...ev.map((e) => TAG[e.k])].join(" ")}, ${name}, ${l}${ev.length ? `: ${ev.map((e) => EVENT[e.k]).join(", ")}` : ""}${d === today ? ", today" : ""}"><span>${i + 1}</span>${ev.map((e) => ` <small>${TAG[e.k]}</small>`).join("")}</button>`;
    }).join("");
    const ev = byDay[calDay] || [], l = level(calDay), next = all.find((e) => dayKey(e.t) > calDay), hot = ev.filter((e) => careful(e.k));
    const say = hot.length ? `Hati-hati mulai pukul ${daftar(hot.map((e) => jam(e.t)))}. Yang paling rawan adalah 15 menit pertama.` : ev.some((e) => !size(e.k)) ? "Ada rilis, dan efeknya ke Bitcoin belum tercatat. Tetap perhatikan jamnya." : ev.length ? "Ada rilis, tetapi gerak Bitcoin biasanya hampir sama dengan hari biasa." : "Tidak ada rilis ekonomi besar yang terjadwal.";
    $("calDay").innerHTML = `<p class="dim">${new Date(`${calDay}T12:00`).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}${calDay === today ? ", hari ini" : ""}</p><h3 class="lvl" lang="en">${l}</h3><p class="calSay">${say}</p>${ev.map((e) => `<div class="calEv"><h3 lang="en">${EVENT[e.k]}<span>${jam(e.t)}</span></h3><p>${ABOUT[e.k]}</p><p class="dim">${effect(e.k)}</p></div>`).join("")}${!ev.length && next ? `<div class="calEv"><p class="dim">Rilis berikutnya: ${EVENT[next.k]}, ${new Date(next.t).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long" })} pukul ${jam(next.t)}.</p></div>` : ""}`;
  };
  $("calGrid").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; calDay = b.dataset.d; calendar(); const ev = (byDay[calDay] || []).filter((x) => x.t > Date.now()), e1 = ev.find((x) => careful(x.k)) || ev[0]; if (e1) choose(e1); $("calGrid").querySelector(`[data-d="${calDay}"]`).focus({ preventScroll: true }); };
  const turn = (n) => { calMonth = shift(calMonth, n); const keys = Object.keys(byDay).filter((d) => d.startsWith(calMonth) && d >= dayKey(Date.now())).sort(); calDay = calMonth === thisMonth() ? dayKey(Date.now()) : keys.find((d) => level(d) === "Careful") || keys[0] || `${calMonth}-01`; calendar(); };
  $("calPrev").onclick = () => turn(-1); $("calNext").onclick = () => turn(1);

  // ---------- Summary, written from the numbers on the page ----------
  const summary = () => {
    const h = Object.fromEntries(Object.keys(IND).map((k) => [k, headline(k)])), v = Object.fromEntries(Object.keys(IND).map((k) => [k, verdict(k, h[k].now, h[k].before)]));
    const count = (x) => Object.values(v).filter((y) => y === x).length, up = count("BULLISH"), down = count("BEARISH"), WORD = ["none", "one", "two", "three", "four"];
    $("sumHead").textContent = !up && !down ? "No clear signal right now." : up === down ? `Mixed signals: ${WORD[up]} bullish, ${WORD[down]} bearish.` : up > down ? `Leaning bullish: ${WORD[up]} of four signals.` : `Leaning bearish: ${WORD[down]} of four signals.`;
    const bias = (k) => v[k] === "NEUTRAL" ? "netral" : v[k] ? v[k].toLowerCase() : "tanpa bias";
    const on = (k, first) => first && h[k].period === h[first].period ? "" : ` pada ${bulan(h[k].period, true)}`;
    const change = (k, name, first) => h[k].now === undefined ? `${name} belum tersedia.` : h[k].before === undefined ? `${name} ${fmt(k, h[k].now)}${on(k, first)}, tanpa angka pembanding dari bulan sebelumnya.`
      : `${name} ${h[k].now === h[k].before ? `tetap ${fmt(k, h[k].now)}` : `${h[k].now < h[k].before ? "turun" : "naik"} dari ${fmt(k, h[k].before)} ke ${fmt(k, h[k].now)}`}${on(k, first)} (${bias(k)}).`;
    const jobs = (x) => x === 0 ? "tidak berubah" : `${x < 0 ? "berkurang" : "bertambah"} ${Math.abs(Math.round(x))} ribu`;
    const nfp = h.NFP, m = D.fed.meetings.at(-1);
    const left = all.filter((e) => e.t > Date.now()), n = left[0], day = (t) => new Date(t).toLocaleDateString("id-ID", { day: "numeric", month: "long" });
    const big = left.filter((e) => e.t < Date.now() + 30 * 864e5 && size(e.k)).sort((a, b) => size(b.k).times - size(a.k).times || a.t - b.t)[0];
    const rows = [
      ["Prices", `${change("CPI", "Inflasi konsumen (CPI)")} ${change("PPI", "Inflasi produsen (PPI)", "CPI")}`],
      ["Jobs", `${nfp.now === undefined ? "Angka lapangan kerja belum tersedia." : `Lapangan kerja ${jobs(nfp.now)} pada ${bulan(nfp.period, true)}${nfp.before === undefined ? "" : `, setelah ${jobs(nfp.before)} sebulan sebelumnya`} (${bias("NFP")}).`} ${change("UNEMPLOYMENT", "Pengangguran", "NFP")}`],
      ["The Fed", `${D.fed.readings.at(-1).summary} Sekarang ${m.rate.replace(" to ", " sampai ")}%, sejak rapat ${tanggal(m.date + "T12:00Z")}.`],
      ["Next", !n ? "Jadwal rilis berikutnya belum ada." : `${EVENT[n.k]} terbit ${day(n.t)}.${big ? ` Dalam 30 hari ke depan, yang biasanya paling menggerakkan Bitcoin adalah ${EVENT[big.k]} pada ${day(big.t)}: ${size(big.k).move.toFixed(2)}% dalam 15 menit, ${size(big.k).times.toFixed(1)} kali hari biasa.` : ""}`],
    ];
    $("sumList").innerHTML = rows.map(([a, b]) => `<div><dt lang="en">${a}</dt><dd>${esc(b)}</dd></div>`).join("");
  };
  $("copy").onclick = async () => {
    const text = [`MacroAI, ${tanggal(Date.now())}`, $("sumHead").textContent, ...[...$("sumList").children].map((x) => `${x.children[0].textContent}: ${x.children[1].textContent}`), $("status").textContent, "Bukan saran investasi."].join("\n");
    try { await navigator.clipboard.writeText(text); $("copy").textContent = "Copied"; } catch { $("copy").textContent = "Copy failed"; }
    setTimeout(() => { $("copy").textContent = "Copy summary"; }, 2000);
  };

  ["tiles", "numSeg"].forEach((id) => { $(id).onclick = (e) => { const b = e.target.closest("button"); if (!b) return; pick = b.dataset.k; const ev = pick === "UNEMPLOYMENT" ? "NFP" : pick; sel = all.find((x) => x.k === ev && x.t > Date.now()) || sel; clock(); tiles(); detail(); $(id).querySelector(`[data-k=${pick}]`).focus({ preventScroll: true }); }; });

  // ---------- Detail ----------
  const chart = (k, pts) => {
    const W = 600, H = 210, v = pts.map((p) => p[1]), bars = k === "NFP", lo = Math.min(...v, bars ? 0 : Infinity), hi = Math.max(...v), pad = (hi - lo || 1) * 0.12, a = lo - (bars && lo === 0 ? 0 : pad), b = hi + pad;
    const base = pts[0][0], idx = (p) => { const [y, m] = p.split("-").map(Number), [y0, m0] = base.split("-").map(Number); return (y - y0) * 12 + m - m0; }, n = idx(pts.at(-1)[0]) || 1;
    const X = (p) => 10 + idx(p) / n * (W - 20), Y = (x) => H - 8 - (x - a) / (b - a) * (H - 16);
    let d = "", old = null; pts.forEach(([p, x]) => { d += `${old !== null && idx(p) - old === 1 ? "L" : "M"}${X(p).toFixed(1)} ${Y(x).toFixed(1)}`; old = idx(p); });
    const bw = (W - 20) / (n + 1) * 0.62;
    const body = bars ? pts.map(([p, x]) => `<rect x="${X(p) - bw / 2}" y="${Math.min(Y(x), Y(0))}" width="${bw}" height="${Math.max(Math.abs(Y(x) - Y(0)), 1)}" fill="currentColor"/>`).join("") + `<path d="M0 ${Y(0)}H${W}" stroke="#8a8a8a"/>`
      : `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke"/><path d="M${X(pts.at(-1)[0]).toFixed(1)} ${Y(pts.at(-1)[1]).toFixed(1)}h.01" stroke="currentColor" stroke-width="10" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
    const mid = (lo + hi) / 2, marks = bars && lo < 0 ? [hi, 0, lo] : [hi, mid, lo];
    const grid = marks.map((x) => `<span style="top:${Y(x) / H * 100}%">${fmt(k, x)}</span>`).join("");
    return { svg: `<div class="plot"><div class="grid" aria-hidden="true">${grid}</div><svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${IND[k].name}, ${month(pts[0][0])} to ${month(pts.at(-1)[0])}. Latest ${fmt(k, pts.at(-1)[1])}.">${body}<path class="cur" stroke="currentColor" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"/></svg></div>`, X, W };
  };
  const moves = (k) => {
    const key = k === "UNEMPLOYMENT" ? "NFP" : k, c = D.calibration.combos.filter((x) => x.indicator === key), top = Math.max(...c.map((x) => x.move), ...Object.values(D.normalDay).flatMap((a) => Object.values(a).map((x) => x.mean)));
    const T = { "15m": "15 min", "1h": "1 hour", "4h": "4 hours" }, x0 = c.find((x) => x.asset === "BTC" && x.horizon === "15m"), r = x0.move / D.normalDay.BTC["15m"].mean;
    return `<div><h3>${r >= 1.5 ? `Bitcoin moves ${r.toFixed(1)} times a normal morning in the first 15 minutes` : "The market barely reacts more than on a normal morning"}</h3><p class="dim">Rata-rata besar gerak harga setelah ${key === "NFP" ? "laporan tenaga kerja" : IND[key].short}, naik maupun turun, dibandingkan dengan setiap hari kerja pada jam yang sama sejak 2019.</p><div class="moves">${["BTC", "ETH"].map((a) => `<div><b>${a === "BTC" ? "Bitcoin" : "Ethereum"}</b>${["15m", "1h", "4h"].map((h) => { const m = c.find((x) => x.asset === a && x.horizon === h).move, z = D.normalDay[a][h].mean; return `<div class="mv"><span>${T[h]}</span><span class="bars"><i style="width:${m / top * 100}%"></i><i style="width:${z / top * 100}%"></i></span><b>${m.toFixed(2)}% (${(m / z).toFixed(1)}×)</b></div>`; }).join("")}</div>`).join("")}</div><p class="key"><span><i class="bull"></i>Release day</span><span><i></i>Normal weekday</span></p></div>`;
  };
  const detail = () => {
    const k = pick, h = headline(k), pts = history(k, S[k]).slice(-24), r = D.rules[k], sp = IND[k].span, c = chart(k, pts), base = h.now, unit = k === "NFP" ? "thousand" : "%";
    const why = h.before !== undefined ? "" : `<p class="dim">Bulan ini tidak ada bias. ${IND[k].kind === "index" && h.prevPeriod === "2026-10" ? "Angka Oktober 2025 tidak pernah terbit karena penutupan pemerintahan AS, sehingga Oktober 2026 tidak punya perubahan tahunan untuk dibandingkan." : `Angka ${bulan(h.prevPeriod, true)} tidak tersedia untuk dibandingkan.`}</p>`;
    const cut = r.shape === "BANDED" ? [[-sp, r.band[0], "bear"], [r.band[0], -r.buffer, "bull"], [-r.buffer, r.buffer, "neut"], [r.buffer, r.band[1], "bull"], [r.band[1], sp, "bear"]] : [[-sp, -r.buffer, "bull"], [-r.buffer, r.buffer, "neut"], [r.buffer, sp, "bear"]];
    const next = month(shift(h.period, 1), true).split(" ")[0];
    const at = (d) => fmt(k, r2(base + d)), cuts = r.shape === "BANDED"
      ? `<li><b>Bullish</b> antara ${at(r.band[0])} dan ${at(-r.buffer)}, atau ${at(r.buffer)} dan ${at(r.band[1])}</li><li><b>Bearish</b> di bawah ${at(r.band[0])} atau di atas ${at(r.band[1])}</li>`
      : `<li><b>Bullish</b> di bawah ${at(-r.buffer)}</li><li><b>Bearish</b> di atas ${at(r.buffer)}</li>`;
    const ev = k === "UNEMPLOYMENT" ? "NFP" : k, nx = all.find((e) => e.k === ev && e.t > Date.now()), mv = D.calibration.combos.find((x) => x.indicator === ev && x.asset === "BTC" && x.horizon === "15m").move, isLive = note.bls === "live";
    $("now").innerHTML = `<div class="nowTop"><h3>${IND[k].name}</h3><span class="tag${isLive ? "" : " off"}">${isLive ? "Live" : "Saved"}</span></div><p class="big">${fmt(k, h.now)}</p><p class="dim" id="read"></p>${c.svg}<div class="ends"><span>${month(pts[0][0])}</span><span>${month(pts.at(-1)[0])}</span></div>
      <dl class="facts"><div><dt>Bias</dt><dd>${chip(verdict(k, h.now, h.before))}</dd></div><div><dt>Usual Bitcoin move</dt><dd>${mv.toFixed(2)}%</dd></div><div><dt>Next number</dt><dd>${nx ? new Date(nx.t).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "Not set"}</dd></div></dl>`;
    $("askHead").textContent = `What would change the bias on ${{ CPI: "consumer prices", PPI: "producer prices", NFP: "new jobs", UNEMPLOYMENT: "unemployment" }[k]}?`;
    $("detail").innerHTML = `<div><h3>If ${next} comes in at</h3><div class="what"><input id="guess" type="number" step="${IND[k].step}" aria-label="${IND[k].name}, ${unit}"><span class="dim">${unit}</span><span id="out" aria-live="polite"></span></div>
      <div class="strip" aria-hidden="true">${cut.map(([a, b, x]) => `<i class="${x}" style="width:${(b - a) / (2 * sp) * 100}%"></i>`).join("")}</div><input id="slide" type="range" min="${-sp}" max="${sp}" step="${IND[k].step}" aria-label="Change from the latest number">
      <p class="key"><span><i class="bull"></i>Bullish</span><span><i></i>Neutral</span><span><i class="bear"></i>Bearish</span></p><p id="say"></p><ul class="cuts">${cuts}</ul>${why}</div>${moves(k)}`;
    const idle = `${bulan(h.period)}${h.before === undefined ? "" : `, sebelumnya ${fmt(k, h.before)}`}. ${IND[k].note}.`; $("read").textContent = idle;
    const svg = $("now").querySelector("svg"), cur = svg.querySelector(".cur");
    svg.onpointermove = (e) => { const b = svg.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * c.W, p = pts.reduce((m, q) => Math.abs(c.X(q[0]) - x) < Math.abs(c.X(m[0]) - x) ? q : m); cur.setAttribute("d", `M${c.X(p[0])} 0V210`); $("read").textContent = `${bulan(p[0])}: ${fmt(k, p[1])}`; };
    svg.onpointerleave = () => { cur.removeAttribute("d"); $("read").textContent = idle; };
    const g = $("guess"), s = $("slide");
    const show = (v) => {
      const x = verdict(k, v, base); $("out").innerHTML = x ? chip(x) : ""; if (!x) { $("say").textContent = "Isi angkanya untuk melihat bias."; return; }
      const d = v - base, big = r.shape === "BANDED" && x === "BEARISH";
      $("say").textContent = x === "NEUTRAL" ? `Hampir sama dengan angka terakhir, ${fmt(k, base)}, jadi aturan tidak memberi arah.` : big ? "Perubahan sebesar ini, naik atau turun, dibaca buruk untuk aset berisiko." : r.shape === "BANDED" ? "Perubahan yang jelas tetapi masih wajar dibaca baik untuk aset berisiko." : d < 0 ? "Kenaikan harga yang melambat memberi ruang untuk menurunkan suku bunga. Ini biasanya baik untuk aset berisiko." : "Kenaikan harga yang lebih cepat membuat suku bunga tinggi lebih lama. Ini biasanya menekan aset berisiko.";
    };
    g.oninput = () => { const v = g.value === "" ? NaN : Number(g.value); if (Number.isFinite(v)) s.value = v - base; show(v); };
    s.oninput = () => { const v = r2(base + Number(s.value)); g.value = v; show(v); };
    s.value = 0; g.value = base; show(base);
  };
  const fed = () => {
    const f = D.fed.readings[fedPick], m = D.fed.meetings.find((x) => x.date === f.date), day = (d) => new Date(d + "T12:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric" }), sg = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2)}%`;
    const mv = m.move?.BTC || {}, part = [["15m", "15 menit"], ["4h", "4 jam"]].filter(([w]) => Number.isFinite(mv[w])).map(([w, t]) => `${sg(mv[w])} dalam ${t}`), gerak = part.length ? `Setelah pernyataan ini, Bitcoin bergerak ${part.join(" dan ")}.` : "Gerak pasar setelah pernyataan ini belum tercatat.";
    $("fedHead").textContent = `The Fed ${m.action === "Held" ? "held its rate at" : `${m.action.toLowerCase()} its rate to`} ${m.rate}%. AI reading: ${f.overall.toLowerCase()}.`;
    $("fedSeg").innerHTML = D.fed.readings.map((x, i) => `<button type="button" data-i="${i}" aria-pressed="${i === fedPick}">${day(x.date)}</button>`).join("");
    $("fedBody").innerHTML = `<div><h3>What changed since ${day(f.vs)}</h3><p class="diff" lang="en">${f.diff.map(([t, x]) => t === "same" ? esc(x) : t === "del" ? `<del>${esc(x)}</del>` : `<ins>${esc(x)}</ins>`).join(" ")}</p>
      <p class="key"><span><del>Removed</del></span><span><ins>Added</ins></span></p></div>
      <div><h3>${esc(f.summary)}</h3><ul class="pts">${f.points.map((p) => `<li><b>${esc(p.topic)}: ${esc(p.tone.toLowerCase())}.</b> ${esc(p.why)}<q lang="en">${esc(p.quote)}</q></li>`).join("")}</ul>
      <p class="dim">Hasil suara ${esc(m.vote)}. ${gerak} Dibaca oleh ${esc(f.reader)} pada ${tanggal(f.readOn + "T12:00Z")}. Firmer berarti condong ke suku bunga lebih tinggi, softer sebaliknya.</p></div>`;
  };
  $("fedSeg").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; fedPick = Number(b.dataset.i); fed(); $("fedSeg").querySelector(`[data-i="${fedPick}"]`).focus(); };
  fed();

  // ---------- Proof and alerts ----------
  const cb = D.calibration.combos, rates = cb.map((c) => c.rate);
  $("proofText").textContent = `Pada rilis sejak 2019, bias cocok dengan arah pasar sebanyak ${Math.min(...rates)}% sampai ${Math.max(...rates)}%. Lempar koin memberi 50%, dan rentang 95% dari setiap pengujian masih mencakup angka itu. Yang berguna adalah besar geraknya, bukan arahnya.`;
  const SHORT = { CPI: "CPI", PPI: "PPI", NFP: "New jobs", UNEMPLOYMENT: "Unemployment" }, COIN = { BTC: "Bitcoin", ETH: "Ethereum" }, lo = 35, hi = 65, pos = (x) => (x - lo) / (hi - lo) * 100;
  const T = { "15m": "15 menit", "1h": "1 jam", "4h": "4 jam" };
  $("swarm").innerHTML = ["BTC", "ETH"].map((a) => {
    const put = [], dots = cb.map((c, i) => ({ ...c, i })).filter((c) => c.asset === a).sort((x, y) => Math.abs(x.rate - 50) - Math.abs(y.rate - 50)).map((c) => {
      let l = 0; while (put.some((q) => q.l === l && Math.abs(q.r - c.rate) < 1.7)) l = l > 0 ? -l : 1 - l; put.push({ l, r: c.rate });
      return `<i data-i="${c.i}" style="left:${pos(c.rate)}%;top:calc(50% + ${l * 20}px)"></i>`;
    }).join("");
    return `<div class="lane"><b>${COIN[a]}</b><div class="field">${dots}</div></div>`;
  }).join("") + `<div class="lane axis" aria-hidden="true"><b></b><div class="field">${[40, 50, 60].map((x) => `<span style="left:${pos(x)}%">${x}%${x === 50 ? " coin flip" : ""}</span>`).join("")}</div></div>`;
  const idleDot = "Setiap titik adalah satu pengujian: satu jenis rilis, satu koin, satu rentang waktu. Arahkan kursor ke titik atau ketuk untuk melihat hasilnya."; $("dotRead").textContent = idleDot;
  $("swarm").onpointerover = (e) => { const c = cb[e.target.dataset?.i]; $("swarm").querySelector(".on")?.classList.remove("on"); if (!c) { $("dotRead").textContent = idleDot; return; } e.target.classList.add("on"); $("dotRead").textContent = `${SHORT[c.indicator]}, ${COIN[c.asset]}, ${T[c.horizon]} setelah rilis: tepat ${c.rate.toFixed(1)}% dari ${c.n} kali.`; };
  $("proofTable").innerHTML = `<thead><tr><th>Release</th><th>Coin</th><th>Window</th><th>Right</th><th>95% range</th><th>Tests</th></tr></thead><tbody>${cb.map((c) => `<tr><td>${SHORT[c.indicator]}</td><td>${c.asset}</td><td>${c.horizon}</td><td>${c.rate.toFixed(1)}%</td><td>${(c.rate - 1.96 * c.se).toFixed(0)} to ${(c.rate + 1.96 * c.se).toFixed(0)}%</td><td>${c.n}</td></tr>`).join("")}</tbody>`;
  $("alerts").innerHTML = D.events.map((e) => { const m = e.moves["BTC/USD"], x = Object.entries(m).filter(([, v]) => v !== null).map(([h, v]) => `${v.toFixed(2).replace("-", "−")}% dalam ${T[h]}`).join(", "); return `<div class="al"><p><b>${IND[e.indicator].name}, ${new Date(e.release_utc).toLocaleDateString("en-US", { day: "numeric", month: "long", year: "numeric" })}</b></p><p class="dim">${fmt(e.indicator, e.actual)}, sebelumnya ${fmt(e.indicator, e.previous)}. Bitcoin ${x}.</p><p style="margin-top:10px">${chip(e.verdict)}</p></div>`; }).join("");

  // ---------- Tabs ----------
  const tabs = [...$("tabs").children];
  const open = (id, focus) => tabs.forEach((t) => { const on = t.id === `tab-${id}`; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1; $(t.getAttribute("aria-controls")).hidden = !on; if (on && focus) t.focus(); });
  $("tabs").onclick = (e) => { const t = e.target.closest("[role=tab]"); if (t) { open(t.getAttribute("aria-controls")); link(t); } };
  $("tabs").onkeydown = (e) => { const i = tabs.indexOf(e.target), n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); const t = tabs[(n + tabs.length) % tabs.length]; open(t.getAttribute("aria-controls"), true); link(t); };
  const link = (t) => { try { window.history.replaceState(null, "", `#${t.getAttribute("aria-controls")}`); } catch { /* file preview */ } };
  const fromLink = () => { const id = location.hash.slice(1); if (tabs.some((t) => t.id === `tab-${id}`)) open(id); };
  fromLink(); addEventListener("hashchange", fromLink);

  // ---------- Live data, saved data as the fallback ----------
  const status = () => { $("status").textContent = (note.bls === "live" ? `Angka langsung dari BLS, diambil pukul ${jam(note.at)}` : note.bls === "loading" ? "Memuat angka terbaru" : `Angka tersimpan per ${tanggal(D.saved.saved + "T12:00Z")}, sumber langsung sedang tidak tersedia`) + (note.px ? `. ${note.px}` : ""); };
  const get = async (url) => { const c = new AbortController(), t = setTimeout(() => c.abort(), 9000); try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw Error(r.status); return await r.json(); } finally { clearTimeout(t); } };
  const parse = (j) => { if (j.status !== "REQUEST_SUCCEEDED") throw Error("BLS"); const o = j.Results.series[0].data.filter((x) => /^\d{4}$/.test(x.year) && /^M(0[1-9]|1[0-2])$/.test(x.period) && Number.isFinite(parseFloat(x.value))).map((x) => [`${x.year}-${x.period.slice(1)}`, parseFloat(x.value)]); if (o.length < 26) throw Error("short"); return o; };
  const KEY = "macroai-bls-v1";
  const good = (s) => Object.keys(IND).every((k) => Array.isArray(s?.[k]) && s[k].length >= 26 && s[k].every((x) => Array.isArray(x) && /^\d{4}-(0[1-9]|1[0-2])$/.test(x[0]) && Number.isFinite(x[1])));
  // An answer taken before a release is out of date ten minutes after it.
  const released = (since) => all.some((e) => size(e.k) && since < e.t + 6e5 && Date.now() >= e.t + 6e5);
  const live = async () => {
    // BLS allows few requests a day without a key, so keep an answer for six hours.
    let c = note.bls === "live" ? { t: note.at, s: S } : null;
    try { c ||= JSON.parse(localStorage.getItem(KEY)); } catch { /* storage is optional */ }
    if (c && good(c.s) && c.t <= Date.now() && Date.now() - c.t < 6 * HOUR && !released(c.t)) { S = c.s; note.at = c.t; note.bls = "live"; return; }
    try {
      const got = Object.fromEntries(await Promise.all(Object.entries(IND).map(async ([k, v]) => [k, parse(await get(`https://api.bls.gov/publicAPI/v2/timeseries/data/${v.series}`))])));
      if (!good(got)) throw Error("BLS");
      S = got; note.at = Date.now(); note.bls = "live"; try { localStorage.setItem(KEY, JSON.stringify({ t: note.at, s: got })); } catch { /* same */ }
    } catch { if (note.bls !== "live") note.bls = "saved"; }
  };
  const refresh = async () => {
    const before = note.bls + JSON.stringify(S); await live(); status();
    if (before !== note.bls + JSON.stringify(S)) { tiles(); detail(); summary(); }
  };
  const prices = async () => {
    if (document.hidden && $("prices").childElementCount) return;
    try {
      const j = await get('https://data-api.binance.vision/api/v3/ticker/24hr?symbols=["BTCUSDT","ETHUSDT"]');
      const row = (x) => { const v = Number(x?.lastPrice), p = Number(x?.priceChangePercent); if (!(v > 0) || !Number.isFinite(p)) throw Error("price"); return `<span>${x.symbol === "BTCUSDT" ? "BTC" : "ETH"} <b>$${Math.round(v).toLocaleString("en-US")}</b> <span class="dim">${p > 0 ? "+" : p < 0 ? "−" : ""}${Math.abs(p).toFixed(1)}%</span></span>`; };
      $("prices").innerHTML = `${["BTCUSDT", "ETHUSDT"].map((n) => row(j.find((x) => x.symbol === n))).join("")}<span class="dim">24 jam</span>`; note.px = "";
    } catch { note.px = "Harga tidak tersedia"; if ($("prices").childElementCount) note.px = "Harga tidak diperbarui"; }
    status();
  };
  clock(); setInterval(clock, 1000); if (sel && IND[sel.k]) pick = sel.k; tiles(); detail(); summary(); calendar(); status();
  refresh(); setInterval(() => { if (!document.hidden) refresh(); }, HOUR);
  prices(); setInterval(prices, 60000);
})();
