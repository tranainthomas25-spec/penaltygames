// PenaltyGames - moteur commun (robot GitHub Node + tests navigateur)
const LEAGUES = [
  ["fra.1","Ligue 1","🇫🇷"],["fra.2","Ligue 2","🇫🇷"],
  ["eng.1","Premier League","🏴"],["eng.2","Championship","🏴"],["eng.3","League One","🏴"],
  ["esp.1","LaLiga","🇪🇸"],["esp.2","LaLiga 2","🇪🇸"],
  ["ita.1","Serie A","🇮🇹"],["ita.2","Serie B","🇮🇹"],
  ["ger.1","Bundesliga","🇩🇪"],["ger.2","2. Bundesliga","🇩🇪"],
  ["uefa.champions","Ligue des champions","🇪🇺"],["uefa.europa","Ligue Europa","🇪🇺"],["uefa.europa.conf","Conference League","🇪🇺"],
  ["por.1","Liga Portugal","🇵🇹"],["ned.1","Eredivisie","🇳🇱"],["bel.1","Pro League","🇧🇪"],["sco.1","Premiership","🏴"],
  ["tur.1","Süper Lig","🇹🇷"],["gre.1","Super League","🇬🇷"],["aut.1","Bundesliga AUT","🇦🇹"],["den.1","Superliga","🇩🇰"],
  ["nor.1","Eliteserien","🇳🇴"],["swe.1","Allsvenskan","🇸🇪"],
  ["usa.1","MLS","🇺🇸"],["mex.1","Liga MX","🇲🇽"],["bra.1","Brasileirão","🇧🇷"],["arg.1","Liga Profesional","🇦🇷"],
  ["col.1","Primera A","🇨🇴"],["chi.1","Primera División","🇨🇱"],["ksa.1","Saudi Pro League","🇸🇦"],
  ["jpn.1","J1 League","🇯🇵"],["chn.1","Super League CHN","🇨🇳"],["aus.1","A-League","🇦🇺"]
];
const BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer/";
const DAY = 864e5, WINDOW = 365 * DAY, AHEAD = 8 * DAY;
const K_TEAM = 8, K_REF = 10;

async function pool(items, n, fn) {
  let i = 0; const run = async () => { while (i < items.length) { const it = items[i++]; try { await fn(it); } catch (e) {} } };
  await Promise.all(Array.from({ length: n }, run));
}

function parseSummary(s, base) {
  const m = { ...base, ph: 0, pa: 0, pens: [] };
  const off = (s.gameInfo && s.gameInfo.officials) || [];
  const ref = off.find(o => (o.order === 1) || /referee/i.test((o.position && o.position.displayName) || "")) || off[0];
  if (ref) m.ref = ref.displayName;
  for (const k of s.keyEvents || []) {
    const t = (k.type && k.type.text) || "";
    if (!/^Penalty - /.test(t) || k.shootout) continue;
    const tid = k.team && k.team.id; if (!tid) continue;
    const ok = /Scored/.test(t);
    const who = (k.participants && k.participants[0] && k.participants[0].athlete && k.participants[0].athlete.displayName) || "?";
    if (tid === m.h) m.ph++; else if (tid === m.a) m.pa++; else continue;
    m.pens.push([tid, who, ok ? 1 : 0, (k.clock && k.clock.displayValue) || ""]);
  }
  if (!m.pens.length) delete m.pens;
  return m;
}

function computeStats(matches, now, from) {
  const L = {}, T = {}, R = {}; const lo = from != null ? from : now - WINDOW;
  const list = Object.values(matches).filter(m => m.t >= lo && m.t < now).sort((a, b) => a.t - b.t);
  for (const m of list) {
    const l = L[m.l] || (L[m.l] = { m: 0, ph: 0, pa: 0 }); l.m++; l.ph += m.ph; l.pa += m.pa;
    for (const [id, nm, w, c] of [[m.h, m.hn, m.ph, m.pa], [m.a, m.an, m.pa, m.ph]]) {
      const t = T[id] || (T[id] = { n: nm, m: 0, w: 0, c: 0, tk: {} }); t.m++; t.w += w; t.c += c; t.n = nm;
    }
    for (const p of m.pens || []) {
      const t = T[p[0]]; const k = t.tk[p[1]] || (t.tk[p[1]] = { s: 0, n: 0, last: 0 }); k.n++; k.s += p[2]; k.last = m.t;
    }
  }
  for (const m of list) if (m.ref) {
    const l = L[m.l]; const r = R[m.ref] || (R[m.ref] = { m: 0, p: 0, e: 0, lc: {} });
    r.m++; r.p += m.ph + m.pa; r.e += (l.ph + l.pa) / l.m; r.lc[m.l] = (r.lc[m.l] || 0) + 1; (r.g || (r.g = [])).push(m);
  }
  let gm = 0, gp = 0; for (const l of Object.values(L)) { gm += l.m; gp += l.ph + l.pa; }
  return { L, T, R, g: gm ? gp / gm : 0.25 };
}

function predict(st, f) {
  const l = st.L[f.l]; const lm = l && l.m >= 20 ? l : null;
  const rh = lm ? lm.ph / lm.m : st.g * 0.55, ra = lm ? lm.pa / lm.m : st.g * 0.45, r = (rh + ra) / 2 || 0.12;
  const tm = id => st.T[id] || { m: 0, w: 0, c: 0, tk: {} };
  const H = tm(f.h), A = tm(f.a);
  const att = t => (t.w + K_TEAM * r) / (t.m + K_TEAM) / r, def = t => (t.c + K_TEAM * r) / (t.m + K_TEAM) / r;
  let lh = rh * att(H) * def(A), la = ra * att(A) * def(H), F = 1;
  const R = f.ref && st.R[f.ref]; if (R) F = (R.p + K_REF * (R.e / R.m)) / (R.e + K_REF * (R.e / R.m));
  lh *= F; la *= F;
  const p = 1 - Math.exp(-(lh + la));
  // tireur = dernier joueur à avoir tiré un péno pour l'équipe : [nom, réussis, tirés]
  const taker = t => { let b = null; for (const [nm, k] of Object.entries(t.tk || {})) if (!b || k.last > b.k.last) b = { nm, k }; return b ? [b.nm, b.k.s, b.k.n] : null; };
  return { p: +p.toFixed(3), lh: +lh.toFixed(3), la: +la.toFixed(3), F: +F.toFixed(2),
    H: [H.m, H.w, H.c], A: [A.m, A.w, A.c], th: taker(H), ta: taker(A), lr: +(rh + ra).toFixed(3) };
}

function bucketize(rows) {
  const B = [[0, .2], [.2, .3], [.3, .4], [.4, .5], [.5, .6], [.6, 1.01]].map(([a, b]) => ({ a, b, n: 0, y: 0, sp: 0 }));
  let brier = 0;
  for (const [p, y] of rows) { const b = B.find(b => p >= b.a && p < b.b); b.n++; b.y += y; b.sp += p; brier += (p - y) ** 2; }
  return { n: rows.length, brier: rows.length ? +(brier / rows.length).toFixed(4) : null,
    base: rows.length ? +(rows.reduce((a, r) => a + r[1], 0) / rows.length).toFixed(3) : null,
    buckets: B.map(b => ({ a: b.a, b: Math.min(b.b, 1), n: b.n, reel: b.n ? +(b.y / b.n).toFixed(3) : null, prevu: b.n ? +(b.sp / b.n).toFixed(3) : null })) };
}

async function build({ getJson, cache, now = Date.now(), log = () => {}, conc = 2, max = 2000, pause = 400, extra = null }) {
  cache.matches = cache.matches || {}; cache.preds = cache.preds || {};
  const fixtures = [], leaguesOut = [];
  const Y = new Date(now).getUTCFullYear(), years = [Y - 1, Y]; if (new Date(now).getUTCMonth() === 11) years.push(Y + 1);
  const todo = [];
  await pool(LEAGUES, 6, async ([slug, name, flag]) => {
    let n = 0;
    for (const y of years) {
      let d; try { d = await getJson(`${BASE}${slug}/scoreboard?dates=${y}&limit=1000`); } catch (e) { log("ERR " + slug + " " + y); continue; }
      for (const e of d.events || []) {
        const c = e.competitions && e.competitions[0]; if (!c) continue;
        const t = Date.parse(e.date); const home = c.competitors.find(x => x.homeAway === "home"), away = c.competitors.find(x => x.homeAway === "away");
        if (!home || !away) continue;
        const base = { id: e.id, l: slug, t, h: home.team.id, a: away.team.id, hn: home.team.displayName, an: away.team.displayName };
        const st = e.status.type;
        if (st.completed) {
          if (t < now - WINDOW - 30 * DAY) continue;
          if (!cache.matches[e.id] || cache.matches[e.id].l !== slug) todo.push(base);
          n++;
        } else if (st.state !== "post" && t < now + AHEAD && t > now - 4 * 3600e3) {
          fixtures.push({ ...base, ho: home.team.logo, ao: away.team.logo, live: st.state === "in", sc: st.state === "in" ? `${home.score}-${away.score}` : null, min: st.state === "in" ? st.shortDetail : null });
        }
      }
    }
    leaguesOut.push({ slug, name, flag, n });
  });
  if (extra) { fixtures.push(...extra.fixtures); for (const l of extra.leagues) leaguesOut.push({ ...l, n: 0 }); }
  // les plus récents d'abord ; plafond par passage (le reste au passage suivant)
  todo.sort((a, b) => b.t - a.t); if (todo.length > max) { log(`reste ${todo.length - max} pour plus tard`); todo.length = max; }
  log(`résumés à télécharger: ${todo.length}`);
  let done = 0, fails = 0;
  await pool(todo, conc, async b => {
    if (fails > 25) return; // source saturée : on reprendra au prochain passage
    let s; try { s = await getJson(`${BASE}${b.l}/summary?event=${b.id}`); fails = 0; } catch (e) { if (++fails === 26) log("trop d'échecs, arrêt pour ce passage"); return; }
    cache.matches[b.id] = parseSummary(s, b); if (++done % 250 === 0) log(`${done}/${todo.length}`);
    if (pause) await new Promise(r => setTimeout(r, pause));
  });
  // arbitres des matchs proches (connus en général peu avant)
  await pool(fixtures.filter(f => f.t < now + 2 * DAY && !String(f.id).startsWith("af")), conc, async f => {
    const s = await getJson(`${BASE}${f.l}/summary?event=${f.id}`);
    const off = (s.gameInfo && s.gameInfo.officials) || []; const r = off.find(o => o.order === 1) || off[0];
    if (r) f.ref = r.displayName;
  });
  for (const id of Object.keys(cache.matches)) if (cache.matches[id].t < now - WINDOW - 60 * DAY) delete cache.matches[id];

  const st = computeStats(cache.matches, now);
  for (const f of fixtures) {
    Object.assign(f, predict(st, f));
    if (f.th === null) delete f.th; if (f.ta === null) delete f.ta;
    if (!f.live && f.t > now && f.t < now + 3 * DAY) cache.preds[f.id] = { p: f.p, l: f.l, t: f.t, hn: f.hn, an: f.an };
  }
  // bilan des pronos enregistrés avant match
  const rows = [], recent = [];
  for (const [id, pr] of Object.entries(cache.preds)) {
    const m = cache.matches[id]; if (!m) { if (pr.t < now - 20 * DAY) delete cache.preds[id]; continue; }
    const y = m.ph + m.pa > 0 ? 1 : 0; rows.push([pr.p, y]);
    recent.push({ t: pr.t, l: pr.l, hn: pr.hn, an: pr.an, p: pr.p, y, pens: (m.pens || []).map(x => [x[0] === m.h ? "h" : "a", x[1], x[2], x[3]]) });
    if (pr.t < now - 120 * DAY) delete cache.preds[id];
  }
  recent.sort((a, b) => b.t - a.t);
  // test sur le passé : stats calculées sans les 60 derniers jours
  const cut = now - 60 * DAY, st2 = computeStats(cache.matches, cut, cut - WINDOW), bt = [];
  for (const m of Object.values(cache.matches)) if (m.t >= cut && m.t < now) bt.push([predict(st2, m).p, m.ph + m.pa > 0 ? 1 : 0]);

  const lg = {}; for (const lo of leaguesOut) { const l = st.L[lo.slug]; lo.rate = l ? +((l.ph + l.pa) / l.m).toFixed(3) : null; lo.m = l ? l.m : 0; lg[lo.slug] = lo; }
  const ord = LEAGUES.map(x => x[0]).concat(extra ? extra.leagues.map(l => l.slug) : []);
  const refs = Object.entries(st.R).filter(([, r]) => r.m >= 1).map(([n, r]) => ({ n, m: r.m, p: r.p, g: r.g.slice(-8).reverse().map(x => [x.t, x.l, x.hn, x.an, (x.pens || []).map(q => [q[0] === x.h ? 0 : 1, q[1], q[2], q[3]])]), pm: +(r.p / r.m).toFixed(2), F: +((r.p + K_REF * (r.e / r.m)) / (r.e + K_REF * (r.e / r.m))).toFixed(2), l: Object.entries(r.lc).sort((a, b) => b[1] - a[1])[0][0] })).sort((a, b) => b.F - a.F);
  const teams = {}; for (const [id, t] of Object.entries(st.T)) if (t.m >= 5) teams[id] = [t.n, t.m, t.w, t.c];
  return {
    updated: now,
    leagues: ord.map(s => lg[s]).filter(Boolean),
    fixtures: fixtures.sort((a, b) => a.t - b.t),
    refs,
    teams,
    bilan: { ...bucketize(rows), recent: recent.slice(0, 60) },
    test: bucketize(bt)
  };
}

if (typeof module !== "undefined") module.exports = { build, LEAGUES, computeStats, predict, parseSummary };
