# data/

## mlb-players.json (v7.78.1)

Every player who has appeared in a Major League game — about 23,700 of them —
as `[mlbamId, "First Last", firstMlbSeason, lastMlbSeason, bbrefId]`, newest
careers first. The compare picker's search (`/api/mlb?mode=search&all=1`)
reads it so retired players of any era can be found; MLB's own name search
only covers recent players. `bbrefId` is kept for a future WAR lookup.

Built from the Chadwick Baseball Bureau Register
(https://github.com/chadwickbureau/register), licensed under the Open Data
Commons Attribution License (ODC-By 1.0). To refresh, rebuild from the
register's `data/people-*.csv` files, keeping rows with `key_mlbam` and
`mlb_played_first`. Players who debut after the last refresh are still found
through MLB's live search.

## mlb-history.json (v7.80.0)

Every season and every postseason series for the 30 current MLB franchises,
keyed by MLB team id: `seasons` = `[year, W, L, rank, "NL West", team name,
flags]` (flags: D division title, W wild card, P pennant, C World Series) and
`post` = `[year, round, opponent, won 1/0, wins, losses]`, newest first. Used
by the team page's History tab (`/api/mlb?mode=history`), which adds seasons
after the file's `through` year from MLB's own standings and postseason.

Built from the Lahman Baseball Database / Baseball Databank (`Teams.csv`,
`SeriesPost.csv`), licensed under CC BY-SA 3.0 — credited under the History
list. The copy used runs through 2021.

## lockout/ (v7.108.0)

A snapshot of everything Innings shows about MLB players, taken before the
lockout began (11:59 pm ET, Dec 1, 2026), because MLB scrubs player
information from its own sites while a lockout lasts.

- `index.json` — when it was taken, all 30 clubs, each club's 40-man roster,
  and every 40-man player and unsigned free agent as `[name, pos, teamId
  (0 = none), free agent 0/1, jersey, last teamId]`; `fas` lists the free
  agents still unsigned (best first) and `signed` everyone who signed, was
  claimed or was traded since Oct 1, and where he went.
- `team/<teamId>.json` — that club's `/api/mlb?mode=team` answer.
- `hotstove.json` — the `/api/mlb?mode=hotstove` answer.
- `p/<playerId>.json` — one player: bio, plus his `mode=season`,
  `mode=compare` (hitting / pitching), `mode=career` and Savant answers.
- `control.json` — `{ "force": false }`. Set it to `true` to serve the
  snapshot ahead of MLB (if MLB's data is still up but wrong).
- `log.json` — what each snapshot run did.

`api/mlb.js` always asks MLB first and sends the saved answer only when
MLB's comes back empty, so nothing needs switching back when the lockout
ends. `/api/mlb?mode=lockout` reports what the snapshot holds and whether
MLB still answers. Built by `scripts/lockout-snapshot.mjs`, run on GitHub
(`.github/workflows/lockout-snapshot.yml`); it stops writing at the deadline.
Once the lockout is over and MLB's data is back, the folder can be deleted.

## mlb-offseason.json (v7.109.0)

Kept by hand. `agreed` lists deals that are reported but not official with
MLB yet — `{ id, name, teamId, terms, date, source }`. The player stays on
the Board with a gold "Agreed" tag until MLB's transaction log lists the
signing, after which the entry is ignored (delete it then). A player with a reported deal also
shows on the roster tab of the club he's headed to. `checked` is when the
list was last swept against the public free-agent trackers. `lockout`
(`{ from, label, until? }`) puts the "Rosters frozen" line on the Board and
the Hot Stove from that time on; remove it when the lockout ends.

