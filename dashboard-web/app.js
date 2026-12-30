// Semua angka datang dari data.js (dibuat build_data.py). File ini hanya menggambar.
{
  const D = window.MACROAI_DATA;
  const $ = (id) => document.getElementById(id);
  const NAME = { CPI: "CPI, inflasi konsumen", PPI: "PPI, inflasi produsen", NFP: "NFP, lapangan kerja baru",
    UNEMPLOYMENT: "Tingkat pengangguran", GDP: "GDP, pertumbuhan ekonomi", FOMC: "FOMC, suku bunga The Fed" };
  const SHORT = { UNEMPLOYMENT: "Pengangguran" };
  const COIN = { BTC: "Bitcoin", ETH: "Ethereum" };
  const HORIZONS = ["15m", "1h", "4h"];
  const num = (v, d = 1) => v.toLocaleString("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d });
  const signed = (v, d) => (v > 0 ? "+" : v < 0 ? "−" : "") + num(Math.abs(v), d);
  const day = (iso) => new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" });
  const short = (k) => SHORT[k] || k;
  const combos = D.calibration.combos;

  $("built").textContent = day(D.builtAt);
  $("calgen").textContent = day(D.calibration.generatedAt);

  // ---------- Akurasi arah ----------
  const LO = 20, HI = 75, at = (v) => ((v - LO) / (HI - LO)) * 100;
  const half = 1.96;
  const edges = combos.filter((c) => c.edge).length;
  if (edges) $("finding").textContent = `${edges} dari ${combos.length} kombinasi menebak arah lebih baik atau lebih buruk dari lempar koin.`;
  $("zmax").textContent = `Skor z terjauh dari nol adalah ${num(Math.max(...combos.map((c) => Math.abs(c.z))), 2)}, sedangkan batas untuk dianggap nyata adalah 1,96.`;

  const panel = (asset, keys, rowHtml, axis) => `<div class="panel"><h3>${COIN[asset]}</h3>${keys.map((k) =>
    `<p class="group">${k.label}</p>` + HORIZONS.map((h) => {
      const c = combos.find((x) => x.asset === asset && x.indicator === k.id && x.horizon === h);
      return c ? rowHtml(c, k) : "";
    }).join("")).join("")}${axis}</div>`;
  const row = (tip, label, track, value) =>
    `<div class="row" tabindex="0" data-tip="${tip}"><span>${label}</span><div class="track">${track}</div><span>${value}</span></div>`;

  const accKeys = [...new Set(combos.map((c) => c.indicator))].map((id) => ({ id, label: NAME[id] }));
  const accAxis = `<div class="axis"><div>${[25, 50, 75].map((v) => `<span style="left:${v === 75 ? 96 : at(v)}%">${v}%</span>`).join("")}</div></div>`;
  $("accuracy").innerHTML = ["BTC", "ETH"].map((a) => panel(a, accKeys, (c) => {
    const lo = c.rate - half * c.se, hi = c.rate + half * c.se;
    return row(`${short(c.indicator)}, ${COIN[a]}, ${c.horizon}\nCocok ${num(c.rate)}% dari ${c.n} rilis berarah\nRentang 95%: ${num(lo)}% sampai ${num(hi)}%`,
      c.horizon, `<i class="half"></i><i class="ci" style="left:${at(lo)}%;width:${at(hi) - at(lo)}%"></i><i class="dot" style="left:${at(c.rate)}%"></i>`, `${num(c.rate)}%`);
  }, accAxis)).join("").replaceAll('class="half"', `class="half" style="left:${at(50)}%"`);

  $("table").innerHTML = `<thead><tr><th>Data</th><th>Aset</th><th>Jarak</th><th>Cocok</th><th>Jumlah</th><th>Skor z</th><th>Rata-rata gerak</th></tr></thead><tbody>${combos.map((c) =>
    `<tr><td>${short(c.indicator)}</td><td>${c.asset}</td><td>${c.horizon}</td><td>${num(c.rate)}%</td><td>${c.n}</td><td>${num(c.z, 2)}</td><td>${num(c.move, 2)}%</td></tr>`).join("")}</tbody>`;

  // ---------- Besar gerak ----------
  const top = Math.ceil(Math.max(...combos.map((c) => c.move)) * 2) / 2;
  const moveKeys = [{ id: "CPI", label: NAME.CPI }, { id: "PPI", label: NAME.PPI }, { id: "NFP", label: "NFP dan pengangguran, satu laporan" }];
  const moveAxis = `<div class="axis"><div><span style="left:0;transform:none">0%</span><span style="left:${100 / top}%">1%</span><span style="left:${200 / top}%">2%</span></div></div>`;
  $("moves").innerHTML = ["BTC", "ETH"].map((a) => panel(a, moveKeys, (c) =>
    row(`${short(c.indicator)}, ${COIN[a]}, ${c.horizon} setelah rilis\nRata-rata bergerak ${num(c.move, 2)}%`, c.horizon,
      `<i class="bar" style="width:${(c.move / top) * 100}%"></i>`, `${num(c.move, 2)}%`), moveAxis)).join("");

  // ---------- Simulator: port dari get_verdict() di src/rule_engine.py ----------
  const verdictFor = (rule, delta) => {
    if (delta === null) return null;
    if (Math.abs(delta) <= rule.buffer) return "NEUTRAL";
    if (rule.shape === "MONOTONIC_INVERSE") return delta < 0 ? "BULLISH" : "BEARISH";
    return delta > rule.band[1] || delta < rule.band[0] ? "BEARISH" : "BULLISH";
  };
  window.macroaiVerdict = (key, actual, previous) => // dipakai tes
    verdictFor(D.rules[key], actual === null || previous === null ? null : Math.round((actual - previous) * 1e6) / 1e6);

  const LOOK = { BULLISH: ["up", "▲ Bias naik"], BEARISH: ["down", "▼ Bias turun"], NEUTRAL: ["", "■ Netral"] };
  const unitText = (u) => (u === "K" ? "(ribu orang)" : "(%)");
  const amount = (v, u) => (u === "K" ? `${signed(v, Number.isInteger(v) ? 0 : 1)} ribu` : `${signed(v, 2)} poin`);
  const reason = (rule, delta, v) => {
    const d = amount(delta, rule.unit);
    if (v === "NEUTRAL") return `Selisihnya ${d}, masih di dalam zona netral. Perubahan sekecil ini tidak diberi arah.`;
    if (rule.shape === "MONOTONIC_INVERSE") return v === "BULLISH"
      ? `Selisihnya ${d}. Angka yang turun memberi ruang bunga lebih rendah, dan itu biasanya baik untuk aset berisiko.`
      : `Selisihnya ${d}. Angka yang naik membuat bunga cenderung bertahan tinggi, dan itu biasanya menekan aset berisiko.`;
    if (v === "BULLISH") return `Selisihnya ${d}. Cukup berubah untuk memberi arah, tapi tidak ekstrem, jadi dibaca baik untuk aset berisiko.`;
    return `Selisihnya ${d}, di luar batas wajar. Untuk data ini, terlalu kuat dan terlalu lemah sama-sama dibaca buruk.`;
  };
  const drawZones = (rule, delta) => {
    const edge = rule.band ? rule.band[1] * 2.6 : (rule.buffer || 0.1) * 6;
    const x = (v) => ((Math.max(-edge, Math.min(edge, v)) + edge) / (2 * edge)) * 100;
    const b = rule.buffer;
    const cuts = rule.band ? [-edge, rule.band[0], -b, b, rule.band[1], edge] : [-edge, -b, b, edge];
    const kinds = rule.band ? ["down", "up", "flat", "up", "down"] : ["up", "flat", "down"];
    const parts = kinds.map((k, i) => (cuts[i + 1] > cuts[i] ? `<div class="zone ${k}" style="left:${x(cuts[i])}%;width:${x(cuts[i + 1]) - x(cuts[i])}%"></div>` : ""));
    const outer = [...new Set(rule.band ? [rule.band[0], 0, rule.band[1]] : [-b, b])];
    const ticks = outer.map((v) => `<span class="tick" style="left:${x(v)}%">${v === 0 ? "0" : signed(v, rule.unit === "K" ? 0 : 2)}</span>`);
    let pin = "";
    if (delta !== null) {
      const p = x(delta), side = p < 16 ? " left" : p > 84 ? " right" : "";
      pin = `<span class="pin${side}" style="left:${p}%">${signed(delta, rule.unit === "K" ? 0 : 2)}</span>`;
    }
    $("zones").innerHTML = parts.join("") + ticks.join("") + pin;
  };
  const read = (id) => { const s = $(id).value.trim(); const v = Number(s); return s === "" || !Number.isFinite(v) ? null : v; };
  const update = () => {
    const key = $("indicator").value, rule = D.rules[key], a = read("actual"), p = read("previous");
    const delta = a === null || p === null ? null : Math.round((a - p) * 1e6) / 1e6;
    const v = verdictFor(rule, delta), look = LOOK[v] || ["", "Tidak ada bias"];
    document.querySelectorAll(".unit").forEach((e) => { e.textContent = unitText(rule.unit); });
    $("verdict").className = `verdict ${look[0]}`;
    $("verdict").textContent = look[1];
    $("why").textContent = v ? reason(rule, delta, v) : "Salah satu angka kosong. Programnya memilih diam daripada menebak.";
    drawZones(rule, delta);
    const c = combos.find((x) => x.indicator === key && x.asset === "BTC" && x.horizon === "1h");
    $("proof").textContent = c
      ? `Bukti yang ikut ditampilkan: satu jam setelah rilis ${key === "UNEMPLOYMENT" ? "pengangguran" : key}, bias seperti ini cocok dengan arah Bitcoin ${num(c.rate)}% dari ${c.n} kali.`
      : key === "FOMC" ? "Belum ada bukti terukur, dan hasil FOMC belum diproses otomatis oleh programnya." : "Belum ada bukti terukur untuk data ini.";
  };
  const fill = (key, a, p) => { $("indicator").value = key; $("actual").value = a; $("previous").value = p; update(); };
  $("indicator").innerHTML = Object.keys(D.rules).map((k) => `<option value="${k}">${NAME[k]}</option>`).join("");
  $("presets").innerHTML = D.events.map((e, i) => `<button type="button" data-i="${i}">${short(e.indicator)}, ${new Date(e.release_utc).toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" })}</button>`).join("");
  $("presets").onclick = (ev) => { const b = ev.target.closest("button"); if (b) { const e = D.events[b.dataset.i]; fill(e.indicator, e.actual, e.previous); } };
  $("indicator").onchange = () => { $("actual").value = ""; $("previous").value = ""; update(); };
  $("form").oninput = (ev) => { if (ev.target.id !== "indicator") update(); };
  $("form").onsubmit = (ev) => ev.preventDefault();
  const first = D.events[0];
  if (first) fill(first.indicator, first.actual, first.previous); else update();

  // ---------- Rilis tercatat ----------
  const maxMove = Math.max(...D.events.flatMap((e) => Object.values(e.moves || {}).flatMap((m) => Object.values(m).map((v) => Math.abs(v || 0)))), 1);
  $("events").innerHTML = D.events.map((e) => {
    const u = D.rules[e.indicator].unit, f = (v) => (u === "K" ? `${num(v, 0)} ribu` : `${num(v, 2)}%`);
    const late = Math.round((new Date(e.ts_utc) - new Date(e.release_utc)) / 60000);
    const bars = Object.entries(e.moves || {}).flatMap(([asset, m]) => HORIZONS.map((h) => {
      const v = m[h];
      return `<div class="drop"><span>${asset.split("/")[0]} ${h}</span><div class="track">${v == null ? "" : `<i class="bar ${v > 0 ? "up" : ""}" style="width:${(Math.abs(v) / maxMove) * 100}%"></i>`}</div><span>${v == null ? "kosong" : signed(v, 2) + "%"}</span></div>`;
    })).join("");
    return `<div class="event"><h3>${NAME[e.indicator]}, ${day(e.release_utc)}</h3><p>Angka baru ${f(e.actual)}, sebelumnya ${f(e.previous)}. Aturan memberi <b class="${LOOK[e.verdict][0]}">${LOOK[e.verdict][1].slice(2).toLowerCase()}</b>. Tercatat ${late < 180 ? `${late} menit` : `${Math.round(late / 1440)} hari`} setelah rilis.</p>${bars}</div>`;
  }).join("");

  // ---------- Kalender ----------
  const dates = Object.entries(D.schedule.dates).filter(([k]) => k !== "UNEMPLOYMENT");
  const all = dates.flatMap(([, v]) => v).sort(), last = all[all.length - 1], year = +last.slice(0, 4);
  const today = D.builtAt.slice(0, 10), ahead = all.filter((d) => d >= today).length;
  const pos = (d) => ((Date.parse(d) - Date.UTC(year, 0, 1)) / (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1))) * 100;
  $("calhead").textContent = `Jadwal rilis ${year}`;
  $("calnote").textContent = ahead
    ? `Masih ada ${ahead} tanggal ke depan per ${day(D.builtAt)}. Tanggal terakhir di repo adalah ${day(last)}.`
    : `Tidak ada tanggal ke depan per ${day(D.builtAt)}. Tanggal terakhir di repo adalah ${day(last)}, dan jadwal ${year + 1} perlu diisi sebelum pemantauan berlanjut.`;
  $("calendar").innerHTML = `<div class="cal months"><span></span><div class="track">${["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"].map((m, i) => `<span style="left:${(i / 12) * 100}%">${m}</span>`).join("")}</div></div>` +
    dates.map(([k, v]) => `<div class="cal"><span>${k}</span><div class="track">${v.filter((d) => d.startsWith(String(year))).map((d) => `<i style="left:${pos(d)}%" data-tip="${k}, ${day(d + "T12:00Z")}"></i>`).join("")}</div></div>`).join("");

  // ---------- Keterangan saat ditunjuk ----------
  const tip = $("tip");
  const show = (el) => {
    tip.textContent = el.dataset.tip; tip.hidden = false;
    const r = el.getBoundingClientRect(), t = tip.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2))}px`;
    tip.style.top = `${r.top - t.height - 8 > 8 ? r.top - t.height - 8 : r.bottom + 8}px`;
  };
  for (const type of ["pointerover", "focusin"]) document.addEventListener(type, (e) => { const el = e.target.closest?.("[data-tip]"); el ? show(el) : (tip.hidden = true); });
  addEventListener("scroll", () => { tip.hidden = true; }, { passive: true });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") tip.hidden = true; });
}
