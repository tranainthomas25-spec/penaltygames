// Championnats absents d'ESPN (Slovénie, Tchéquie) via API-Football.
// La clé est un secret GitHub (APIFOOTBALL_KEY), jamais dans le code.
const AF_LEAGUES = [
  { slug: "svn.1", id: 373, name: "PrvaLiga", flag: "🇸🇮" },
  { slug: "cze.1", id: 345, name: "Chance Liga", flag: "🇨🇿" }
];
const BASE = "https://v3.football.api-sports.io/";
const DAY = 864e5, MAX_PER_DAY = 80, DONE = ["FT", "AET", "PEN"], LIVE = ["1H", "HT", "2H", "ET", "BT", "P", "LIVE", "INT"];

async function apiFootball(cache, now, log) {
  const key = process.env.APIFOOTBALL_KEY;
  const out = { fixtures: [], leagues: AF_LEAGUES.map(l => ({ slug: l.slug, name: l.name, flag: l.flag })) };
  if (!key) { log("API-Football : pas de clé, Slovénie/Tchéquie ignorées"); return out; }
  const st = cache.af = cache.af || { used: {}, season: {}, prevDone: {} };
  const today = new Date(now).toISOString().slice(0, 10);
  st.used = { [today]: (st.used || {})[today] || 0 };
  const get = async path => {
    if (st.used[today] >= MAX_PER_DAY) throw new Error("quota du jour atteint");
    st.used[today]++;
    const r = await fetch(BASE + path, { headers: { "x-apisports-key": key } });
    const j = await r.json();
    if (j.errors && Object.keys(j.errors).length) throw new Error(JSON.stringify(j.errors));
    await new Promise(r => setTimeout(r, 7000)); // max 10 demandes / minute
    return j.response || [];
  };
  const tid = id => "af" + id;
  for (const L of AF_LEAGUES) {
    try {
      if (!st.season[L.id] || now - (st.season[L.id].at || 0) > 7 * DAY) {
        const lg = await get(`leagues?id=${L.id}&current=true`);
        const s = lg[0] && lg[0].seasons && lg[0].seasons.find(x => x.current);
        if (s) st.season[L.id] = { year: s.year, at: now };
        log(`API-Football ${L.name} : saison ${s ? s.year : "?"}`);
      }
      const year = st.season[L.id] && st.season[L.id].year; if (!year) continue;
      const seasons = [year]; if (!st.prevDone[L.id]) seasons.push(year - 1);
      const todo = [];
      for (const y of seasons) {
        const list = await get(`fixtures?league=${L.id}&season=${y}`);
        if (y !== year && list.length) st.prevDone[L.id] = true;
        for (const x of list) {
          const f = x.fixture, id = "af" + f.id, t = f.timestamp * 1000, s = f.status.short;
          const base = { id, l: L.slug, t, h: tid(x.teams.home.id), a: tid(x.teams.away.id), hn: x.teams.home.name, an: x.teams.away.name };
          const ref = f.referee ? f.referee.split(",")[0].trim() : null;
          if (DONE.includes(s)) { if (!cache.matches[id] && t > now - 400 * DAY) todo.push({ ...base, ref }); }
          else if ((LIVE.includes(s) || ["NS", "TBD"].includes(s)) && t < now + 8 * DAY && t > now - 4 * 3600e3) {
            const live = LIVE.includes(s);
            out.fixtures.push({ ...base, ho: x.teams.home.logo, ao: x.teams.away.logo, live, sc: live ? `${x.goals.home}-${x.goals.away}` : null, min: live ? (f.status.elapsed || "") + "'" : null, ref: ref || undefined });
          }
        }
      }
      // détails (penaltys) des matchs terminés, par paquets de 20
      todo.sort((a, b) => b.t - a.t);
      for (let i = 0; i < todo.length; i += 20) {
        const pack = todo.slice(i, i + 20), byId = {};
        pack.forEach(b => byId[b.id] = b);
        let det; try { det = await get(`fixtures?ids=${pack.map(b => b.id.slice(2)).join("-")}`); } catch (e) { log("API-Football arrêt : " + e.message); break; }
        for (const x of det) {
          const b = byId["af" + x.fixture.id]; if (!b) continue;
          const m = { ...b, ph: 0, pa: 0, pens: [] }; if (!m.ref) delete m.ref;
          for (const e of x.events || []) {
            if (e.type !== "Goal" || !/Penalty/.test(e.detail || "") || /shootout/i.test(e.comments || "")) continue;
            const team = tid(e.team.id), ok = e.detail === "Penalty";
            if (team === m.h) m.ph++; else if (team === m.a) m.pa++; else continue;
            m.pens.push([team, (e.player && e.player.name) || "?", ok ? 1 : 0, (e.time.elapsed || "") + "'"]);
          }
          if (!m.pens.length) delete m.pens;
          cache.matches[m.id] = m;
        }
      }
      log(`API-Football ${L.name} : ${todo.length} matchs ajoutés, ${out.fixtures.filter(f => f.l === L.slug).length} à venir`);
    } catch (e) { log(`API-Football ${L.name} : ${e.message}`); }
  }
  log(`API-Football : ${st.used[today]} demandes aujourd'hui`);
  return out;
}
module.exports = { apiFootball };
