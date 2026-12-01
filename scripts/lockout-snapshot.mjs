// Lockout snapshot (v7.108.0)
// ─────────────────────────────────────────────────────────────────────────
// MLB locks the players out at 11:59 pm ET on Dec 1, 2026 and scrubs player
// information from its own sites until the lockout ends. This saves, before
// that happens, everything Innings shows about MLB players:
//
//   data/lockout/index.json      when it was taken; all 30 clubs; every
//                                40-man player and unsigned free agent as
//                                [name, pos, teamId (0 = none), free agent 0/1, jersey, last teamId];
//                                `fas` (unsigned, best first) and `signed`
//                                (who signed / was claimed / was traded, and where)
//   data/lockout/transactions.json  every MLB-level move since Oct 1 (MLB's own log)
//   data/lockout/team/<id>.json  /api/mlb?mode=team answer for each club
//   data/lockout/hotstove.json   /api/mlb?mode=hotstove answer
//   data/lockout/p/<id>.json     one player: bio + the answers of
//                                mode=season, compare (hitting / pitching),
//                                career, and savant smode=player
//   data/lockout/control.json    { force: false } — set true to serve the
//                                snapshot ahead of MLB (never overwritten here)
//   data/lockout/log.json        what each run did
//
// api/mlb.js serves these whenever MLB's own answer comes back empty.
//
// Run by .github/workflows/lockout-snapshot.yml (GitHub's runners can reach
// MLB; no keys needed):   node scripts/lockout-snapshot.mjs
//   FULL=1        refetch every player file, not just missing / changed ones
//   FORCE=1       run even after the cutoff (only if MLB's data is known good)
//   BUDGET_MIN=n  stop fetching after n minutes (default 50); the next run resumes
//
// Safe to run again and again: a run never replaces a saved answer with an
// empty one, never writes after the cutoff, and refuses to save rosters that
// already look scrubbed.

import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';

const SITE = (process.env.SITE || 'https://innings-zeta.vercel.app').replace(/\/$/, '');
const API = 'https://statsapi.mlb.com/api/v1';
const OUT = process.env.OUT || 'data/lockout';
const CUTOFF = Date.parse(process.env.CUTOFF || '2026-12-02T04:59:00Z'); // 11:59 pm ET, Dec 1
const FULL = process.env.FULL === '1';
const FORCE = process.env.FORCE === '1';
const START = Date.now();
const BUDGET_END = START + (parseFloat(process.env.BUDGET_MIN) || 50) * 60000;
const STOP_AT = FORCE ? BUDGET_END : Math.min(BUDGET_END, CUTOFF);
const POOL = parseInt(process.env.POOL, 10) || 8;
// v2 (v7.109.0): career and by-age lines no longer count a split season twice — files saved before that are refetched once the fixed build is live
const SNAP_V = 2;
const MLB_TEAMS = [108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142, 143, 144, 145, 146, 147, 158];
const UA = { 'User-Agent': 'innings-lockout-snapshot/1.0 (+https://innings-zeta.vercel.app)', 'Accept': 'application/json' };

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const timeLeft = () => STOP_AT - Date.now();

async function getJson(url, opt) {
  const tries = (opt && opt.tries) || 3, timeout = (opt && opt.timeout) || 25000;
  let last = null;
  for (let i = 0; i < tries; i++) {
    if (timeLeft() <= 0) return { ok: false, status: 0, json: null, err: 'out of time' };
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(timeout) });
      let j = null;
      try { j = await r.json(); } catch (e) { j = null; }
      last = { ok: r.ok, status: r.status, json: j, err: null };
      // a 4xx with a JSON body is an answer ("No season line"); only retry trouble
      if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408)) return last;
    } catch (e) {
      last = { ok: false, status: 0, json: null, err: String((e && e.message) || e) };
    }
    await sleep(800 * (i + 1) + Math.random() * 400);
  }
  return last;
}
const mlb = async (p) => { const r = await getJson(API + p); return r.ok ? r.json : null; };
const app = (qs, opt) => getJson(SITE + '/api/mlb?' + qs, opt);

async function readJson(file) { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { return null; } }
async function writeJson(file, obj) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  await writeFile(tmp, JSON.stringify(obj));
  await rename(tmp, file);
}
async function pool(items, n, fn) {
  let i = 0;
  const run = async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
}

// same rules as _hsKind in api/mlb.js
function hsKind(t) {
  const d = String(t.typeDesc || ''), x = String(t.description || '');
  if (/minor league/i.test(x)) return null;
  if (/^trade$/i.test(d)) return 'trade';
  if (/free agency/i.test(d) || /elected free agency|declared free agency|became a free agent/i.test(x)) return 'fa';
  if (/signed as free agent/i.test(d) || /^signed$/i.test(d)) return 'sign';
  if (/claimed/i.test(d)) return 'claim';
  if (/^released$/i.test(d)) return 'release';
  if (/retired/i.test(d)) return 'retire';
  if (/designated for assignment/i.test(d)) return 'dfa';
  return null;
}
const posOf = p => { const v = p && p.primaryPosition && p.primaryPosition.abbreviation; return v && v !== 'X' ? v : null; };
function bioOf(p, jersey) {
  return {
    age: p.currentAge != null ? p.currentAge : null, birthDate: p.birthDate || null,
    birthCity: p.birthCity || null, birthState: p.birthStateProvince || null, birthCountry: p.birthCountry || null,
    height: p.height || null, weight: p.weight || null,
    bats: (p.batSide && p.batSide.code) || null, throws: (p.pitchHand && p.pitchHand.code) || null,
    debut: p.mlbDebutDate || null, draftYear: p.draftYear || null, jersey: jersey || p.primaryNumber || null,
    pos: posOf(p), posName: (p.primaryPosition && p.primaryPosition.name) || null
  };
}

// ── the answers worth keeping ──
const goodSeason = j => !!(j && !j.error && j.name);
const goodCompare = j => !!(j && !j.error && j.name);
const goodCareer = j => !!(j && !j.error && j.name);
const goodSavant = j => !!(j && !j.error && typeof j === 'object' && 'year' in j);
const hasSavant = j => !!(j && (j.batter || j.pitcher));

async function fetchPlayer(id, row, bio, prev) {
  const at = new Date().toISOString();
  const out = prev && typeof prev === 'object' ? prev : { id: +id };
  out.id = +id; out.name = (row && row[0]) || out.name || null;
  if (bio) out.bio = bio;
  out.status = row ? { teamId: row[2] || null, fa: !!row[3], lastTeamId: row[5] || null } : (out.status || null);
  out.compare = out.compare || {};
  out.tries = (out.tries || 0) + 1;
  const pos = (row && row[1]) || (bio && bio.pos) || null;
  const pitcher = pos === 'P' || pos === 'TWP';
  const got = { season: false, hitting: false, pitching: !pitcher, career: false, savant: false };

  let r = await app('mode=season&id=' + id);
  if (goodSeason(r.json)) { out.season = r.json; got.season = true; }
  else if (r.json && r.json.error && r.status < 500) got.season = true; // MLB has no line for him this year: nothing to keep

  for (const g of pitcher ? ['hitting', 'pitching'] : ['hitting']) {
    r = await app('mode=compare&group=' + g + '&id=' + id, { timeout: 30000 });
    let j = goodCompare(r.json) ? r.json : null;
    if (j && j.partial && timeLeft() > 60000) {
      // the by-age lines ran out of time; the caches are warm now, so ask once more (past the 60s CDN copy)
      await sleep(1200);
      const r2 = await app('mode=compare&group=' + g + '&id=' + id + '&_=' + Date.now(), { timeout: 30000, tries: 2 });
      if (goodCompare(r2.json) && !r2.json.partial) j = r2.json;
    }
    if (j) {
      const old = out.compare[g];
      if (!(old && !old.partial && j.partial)) out.compare[g] = j; // a complete answer is never replaced by a partial one
      got[g] = true;
    }
  }

  r = await app('mode=career&id=' + id);
  if (goodCareer(r.json)) { out.career = r.json; got.career = true; }

  r = await app('mode=savant&smode=player&id=' + id, { timeout: 30000 });
  let sv = goodSavant(r.json) ? r.json : null;
  if (sv && sv.partial && timeLeft() > 60000) {
    await sleep(1200);
    const r2 = await app('mode=savant&smode=player&id=' + id + '&_=' + Date.now(), { timeout: 30000, tries: 2 });
    if (goodSavant(r2.json) && (!r2.json.partial || (hasSavant(r2.json) && !hasSavant(sv)))) sv = r2.json;
  }
  if (sv) {
    if (!(hasSavant(out.savant) && !hasSavant(sv))) out.savant = sv; // Savant data is never replaced by an empty answer
    got.savant = true;
  }

  out.at = at; out.v = SNAP_V;
  out.done = got.season && got.hitting && got.pitching && got.career && got.savant;
  return out;
}

async function main() {
  const run = { at: new Date().toISOString(), full: FULL, force: FORCE };
  const logFile = path.join(OUT, 'log.json');
  const saveLog = async (note) => {
    run.note = note || run.note || null; run.ms = Date.now() - START;
    const L = (await readJson(logFile)) || { runs: [] };
    L.runs = [run].concat(L.runs || []).slice(0, 40);
    await writeJson(logFile, L);
    log('run:', JSON.stringify(run));
  };
  await mkdir(OUT, { recursive: true });

  if (!FORCE && Date.now() >= CUTOFF) { await saveLog('past the cutoff — nothing fetched, snapshot left as it is'); return; }

  // 1. clubs and 40-man rosters, straight from MLB
  const tj = await mlb('/teams?sportId=1');
  const teams = {};
  ((tj && tj.teams) || []).forEach(t => { if (MLB_TEAMS.includes(t.id)) teams[t.id] = { name: t.name || null, abbr: t.abbreviation || null, short: t.teamName || t.clubName || null }; });
  const rosters = {}, players = {}, bios = {};
  await pool(MLB_TEAMS, 6, async (tid) => {
    const j = await mlb('/teams/' + tid + '/roster?rosterType=40Man&hydrate=' + encodeURIComponent('person(currentTeam)'));
    const list = [];
    ((j && j.roster) || []).forEach(r => {
      const p = r.person || {};
      if (!p.id || !p.fullName) return;
      const pos = (r.position && r.position.abbreviation) || posOf(p);
      list.push(p.id);
      players[p.id] = [p.fullName, pos && pos !== 'X' ? pos : null, tid, 0, r.jerseyNumber || null, tid];
      bios[p.id] = bioOf(p, r.jerseyNumber);
    });
    rosters[tid] = list;
  });
  const onTeams = Object.keys(players).length;
  const fullClubs = MLB_TEAMS.filter(t => (rosters[t] || []).length >= 25).length;
  run.teams = Object.keys(teams).length; run.rosterPlayers = onTeams; run.fullClubs = fullClubs;
  if (Object.keys(teams).length < 30 || onTeams < 900 || fullClubs < 28) {
    await saveLog('MLB rosters look scrubbed or unreachable — snapshot left as it is');
    process.exitCode = 1;
    return;
  }

  // 2. the Hot Stove answer (moves since Oct 1 + who's still unsigned) and each club's page, from the app
  const today = new Date(Math.min(Date.now(), CUTOFF) - 8 * 3600e3).toISOString().slice(0, 10);
  const hsR = await app('mode=hotstove&date=' + today + '&_=' + Date.now(), { timeout: 30000 });
  const hs = hsR.json && !hsR.json.error && hsR.json.moves && hsR.json.moves.length ? hsR.json : null;
  const prevHs = await readJson(path.join(OUT, 'hotstove.json'));
  if (hs) await writeJson(path.join(OUT, 'hotstove.json'), Object.assign({ at: run.at }, hs));
  const H = hs || prevHs;
  run.hotstove = hs ? { moves: hs.moves.length, fas: (hs.fas || []).length, people: Object.keys(hs.people || {}).length } : 'failed (' + (hsR.status || hsR.err) + ')';

  let teamOk = 0;
  await pool(MLB_TEAMS, 5, async (tid) => {
    const r = await app('mode=team&teamId=' + tid + '&_=' + Date.now(), { timeout: 30000 });
    const j = r.json;
    if (j && !j.error && j.groups && j.groups.some(g => g.players && g.players.length)) {
      await writeJson(path.join(OUT, 'team', tid + '.json'), Object.assign({ at: run.at }, j));
      teamOk++;
    }
  });
  run.teamPages = teamOk;

  // 3. free agents and signings. The app's feed stops at 250 moves and 150
  //    free agents, so the full list comes from MLB's own transaction log
  //    (same rules as _hsKind / _hsFeed in api/mlb.js); the feed is the
  //    fallback and gives the best-first order.
  const fas = [], signed = [];
  const P = (H && H.people) || {};
  const season = (H && H.season) || (new Date(Date.now() - 8 * 3600e3).getUTCMonth() < 2 ? new Date().getUTCFullYear() - 1 : new Date().getUTCFullYear());
  const txj = await mlb('/transactions?sportId=1&startDate=' + season + '-10-01&endDate=' + today);
  const kept = [];
  ((txj && txj.transactions) || []).forEach(t => {
    const kind = hsKind(t);
    if (!kind || !t.person || !t.person.id) return;
    const to = t.toTeam || null, fr = t.fromTeam || null;
    const toMlb = !!(to && MLB_TEAMS.includes(to.id)), frMlb = !!(fr && MLB_TEAMS.includes(fr.id));
    if (kind === 'sign' || kind === 'claim') { if (!toMlb) return; }
    else if (!toMlb && !frMlb) return;
    if (kind === 'trade' && (!to || !fr)) return;
    kept.push({ id: t.id || null, date: String(t.effectiveDate || t.date || '').slice(0, 10), kind: kind, pid: t.person.id, name: t.person.fullName || null, to: to ? to.id : null, from: fr ? fr.id : null, desc: t.description || null });
  });
  run.transactions = txj ? kept.length : 'failed';
  if (kept.length) {
    await writeJson(path.join(OUT, 'transactions.json'), { at: run.at, start: season + '-10-01', end: today, moves: kept });
    const lastBy = {}, lastFaTeam = {}, nameOf = {}, seen = {};
    kept.forEach(m => {
      nameOf[m.pid] = m.name || nameOf[m.pid] || null;
      if (m.kind === 'fa' || m.kind === 'release') lastFaTeam[m.pid] = m.from || m.to || lastFaTeam[m.pid] || null;
      if (!lastBy[m.pid] || lastBy[m.pid].date <= m.date) lastBy[m.pid] = m;
    });
    kept.forEach(m => {
      if (m.kind !== 'sign' && m.kind !== 'claim' && m.kind !== 'trade') return;
      const k = m.pid + ':' + m.kind + ':' + m.date + ':' + m.to;
      if (seen[k]) return;
      seen[k] = 1;
      const p = P[m.pid];
      signed.push({ id: m.pid, name: m.name || (p && p.name) || null, pos: (p && p.pos) || null, kind: m.kind, date: m.date, teamId: m.to, fromId: m.kind === 'sign' ? (lastFaTeam[m.pid] || (p && p.lastTeam) || null) : m.from });
    });
    signed.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const rank = {};
    ((H && H.fas) || []).forEach((id, i) => { rank[id] = i; });
    Object.keys(lastBy).filter(id => lastBy[id].kind === 'fa' && !players[id])
      .sort((a, b) => (rank[a] != null ? rank[a] : 1e6) - (rank[b] != null ? rank[b] : 1e6) || String(nameOf[a]).localeCompare(String(nameOf[b])))
      .forEach(id => {
        const p = P[id];
        players[id] = [(p && p.name) || nameOf[id] || '', (p && p.pos) || null, 0, 1, null, (p && p.lastTeam) || lastFaTeam[id] || null];
        fas.push(+id);
      });
  } else if (H) {
    (H.fas || []).forEach(id => {
      if (players[id]) return; // on a 40-man: he signed, MLB's feed just hasn't said so yet
      const p = P[id];
      if (!p) return;
      players[id] = [p.name, p.pos || null, 0, 1, null, p.lastTeam || null];
      fas.push(+id);
    });
    (H.moves || []).forEach(m => {
      if (m.kind === 'sign' || m.kind === 'claim') {
        const p = P[m.player];
        signed.push({ id: m.player, name: (p && p.name) || null, pos: (p && p.pos) || null, kind: m.kind, date: m.date, teamId: (m.team && m.team.id) || null, fromId: (m.from && m.from.id) || (p && p.lastTeam) || null });
      } else if (m.kind === 'trade') {
        (m.teams || []).forEach(side => (side.gets || []).forEach(pid => {
          const p = P[pid], other = (m.teams || []).filter(x => x !== side)[0];
          signed.push({ id: pid, name: (p && p.name) || null, pos: (p && p.pos) || null, kind: 'trade', date: m.date, teamId: (side.team && side.team.id) || null, fromId: (other && other.team && other.team.id) || null });
        }));
      }
    });
  }
  const want = new Set(Object.keys(players).map(String));
  Object.keys(P).forEach(id => want.add(String(id)));
  signed.forEach(x => want.add(String(x.id)));

  // bios for the players who aren't on a 40-man
  const noBio = Array.from(want).filter(id => !bios[id]);
  const chunks = [];
  for (let i = 0; i < noBio.length; i += 50) chunks.push(noBio.slice(i, i + 50));
  await pool(chunks, 4, async (c) => {
    const j = await mlb('/people?personIds=' + c.join(','));
    ((j && j.people) || []).forEach(p => { bios[p.id] = bioOf(p, null); });
  });

  // positions MLB's transaction log doesn't carry
  Object.keys(players).forEach(id => { if (!players[id][1] && bios[id] && bios[id].pos) players[id][1] = bios[id].pos; });
  signed.forEach(x => { if (!x.pos && bios[x.id] && bios[x.id].pos) x.pos = bios[x.id].pos; if (!x.name && players[x.id]) x.name = players[x.id][0]; });

  // 4. the index — written before the long part, so the rosters are safe even if the run dies
  const prevIdx = await readJson(path.join(OUT, 'index.json'));
  const index = {
    takenAt: run.at, firstTakenAt: (prevIdx && prevIdx.firstTakenAt) || run.at, cutoff: new Date(CUTOFF).toISOString(), season: (H && H.season) || null,
    complete: false, files: (prevIdx && prevIdx.files) || null,
    teams: teams, rosters: rosters, players: players, fas: fas, signed: signed
  };
  await writeJson(path.join(OUT, 'index.json'), index);
  if (!(await readJson(path.join(OUT, 'control.json')))) await writeJson(path.join(OUT, 'control.json'), { force: false });
  run.freeAgents = fas.length; run.signed = signed.length; run.wanted = want.size;

  // 5. every player's answers: missing files first, then anyone whose team / free-agent status changed
  const prevP = (prevIdx && prevIdx.players) || {};
  const todo = [], have = {};
  // is the build that answers v2 live yet? (mode=cards shipped with it)
  let v2Live = null;
  const isV2Live = async () => {
    if (v2Live != null) return v2Live;
    const probe = Object.keys(players)[0];
    for (let i = 0; i < 9 && timeLeft() > 150000; i++) {
      const r = await app('mode=cards&ids=' + probe + '&_=' + Date.now(), { tries: 1 });
      if (r.json && r.json.cards) return (v2Live = true);
      await sleep(20000);
    }
    return (v2Live = false);
  };
  await pool(Array.from(want), 32, async (id) => {
    const f = await readJson(path.join(OUT, 'p', id + '.json'));
    have[id] = f;
    const now = players[id], was = prevP[id];
    const moved = !!(f && now && ((f.status || {}).teamId || 0) !== (now[2] || 0)) || !!(f && now && !!(f.status || {}).fa !== !!now[3]) || !!(now && was && (was[2] !== now[2] || was[3] !== now[3]));
    if (!f) todo.push({ id, why: 0 });
    else if (FULL || moved) todo.push({ id, why: 1 });
    else if ((f.v || 1) < SNAP_V) todo.push({ id, why: 3 });
    else if (!f.done && (f.tries || 0) < 4) todo.push({ id, why: 2 });
  });
  if (todo.some(t => t.why === 3) && !(await isV2Live())) {
    for (let i = todo.length - 1; i >= 0; i--) if (todo[i].why === 3) todo.splice(i, 1);
    run.v2 = 'fixed build not live yet — older files kept for now';
  }
  todo.sort((a, b) => a.why - b.why);
  run.todo = todo.length;
  log('players wanted', want.size, '· to fetch', todo.length, '· minutes left', Math.round(timeLeft() / 60000));

  let fetched = 0, notDone = 0, skipped = 0;
  const failed = [];
  await pool(todo, POOL, async (t) => {
    if (timeLeft() < 45000) { skipped++; return; }
    try {
      const d = await fetchPlayer(t.id, players[t.id] || null, bios[t.id] || null, have[t.id]);
      if (d.season || d.career || (d.compare && (d.compare.hitting || d.compare.pitching)) || hasSavant(d.savant)) {
        await writeJson(path.join(OUT, 'p', t.id + '.json'), d);
        have[t.id] = d;
        fetched++;
        if (!d.done) { notDone++; if (failed.length < 60) failed.push(+t.id); }
      } else { notDone++; if (failed.length < 60) failed.push(+t.id); }
    } catch (e) { notDone++; if (failed.length < 60) failed.push(+t.id); }
    if ((fetched + notDone) % 100 === 0) log('…', fetched + notDone, 'of', todo.length);
  });
  run.fetched = fetched; run.notDone = notDone; run.skipped = skipped; run.failed = failed;

  // 6. close out the index
  const ids = Array.from(want);
  const filed = ids.filter(id => have[id]).length, done = ids.filter(id => have[id] && have[id].done).length;
  index.files = { players: filed, playersDone: done, wanted: ids.length, teams: teamOk };
  index.complete = filed === ids.length && teamOk === 30 && !!H;
  await writeJson(path.join(OUT, 'index.json'), index);
  run.files = index.files; run.complete = index.complete;
  await saveLog(skipped ? 'ran out of time — the next run picks up the rest' : 'ok');
}

main().catch(async (e) => {
  console.error('[lockout-snapshot] failed:', e);
  try {
    const f = path.join(OUT, 'log.json');
    const L = (await readJson(f)) || { runs: [] };
    L.runs = [{ at: new Date().toISOString(), error: String((e && e.stack) || e).slice(0, 1500) }].concat(L.runs || []).slice(0, 40);
    await writeJson(f, L);
  } catch (e2) {}
  process.exitCode = 1;
});
