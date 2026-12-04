// Robot PenaltyGames : lancé par GitHub Actions, écrit data/data.json
const fs = require("fs");
const { build } = require("./core.js");
const { apiFootball } = require("./apifoot.js");
const CACHE = "cache/matches.json";
async function getJson(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try { const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } }); if (r.ok) return await r.json(); }
    catch (e) {}
    await new Promise(r => setTimeout(r, 3000 * (i + 1)));
  }
  throw new Error("échec " + url);
}
(async () => {
  let cache = {}; try { cache = JSON.parse(fs.readFileSync(CACHE, "utf8")); } catch (e) {}
  cache.matches = cache.matches || {};
  let extra = null; try { extra = await apiFootball(cache, Date.now(), console.log); } catch (e) { console.log("API-Football : " + e.message); }
  const data = await build({ getJson, cache, log: console.log, conc: 2, max: 5000, extra });
  fs.mkdirSync("data", { recursive: true }); fs.mkdirSync("cache", { recursive: true });
  fs.writeFileSync("data/data.json", JSON.stringify(data));
  fs.writeFileSync(CACHE, JSON.stringify(cache));
  console.log(`OK : ${data.fixtures.length} matchs à venir, ${Object.keys(cache.matches).length} matchs en mémoire`);
})();
