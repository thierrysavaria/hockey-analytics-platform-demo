# Hockey Analytics Platform, public demo

A coach-facing player evaluation tool for hockey: one designed card per player, and a live ranking
board whose weights and qualification gates the viewer can move. This is a runnable, public demo of
a system I built and operate for an NCAA Division 1 men's program.

**▶ [Open the live demo](https://thierrysavaria.github.io/hockey-analytics-platform-demo/)**

> **Every name and number in this repository is invented.** The production system runs on licensed
> tracking data that is not mine to publish, so the leagues, teams, players and statistics here are
> fabricated by [`tools/generate_demo_data.py`](tools/generate_demo_data.py). The front end is the
> production front end. What this demonstrates is how the information is presented and modeled —
> not the information itself.

![Player card](docs/player-card.png)

---

## Why this exists

The program's analytics previously lived in a stack of spreadsheets, Power Query steps and a BI
workbook. It worked, but adding one statistic meant restructuring a sheet, and no number on a
coach's screen could be traced back to where it came from.

The replacement ingests a whole league of advanced tracking data, models it into a coach-readable
rating, and ships it as a static site that loads on a phone at a rink, no BI license, no server to
keep alive, and every figure traceable to the pull that produced it.

## The four decisions behind the player cards and ranking boards

These four govern the rating model, so they apply to the player cards and the ranking boards. The
other pages here (pre-scout, post-game, rosters) are descriptive and rank nobody, so none of this
applies to them. All four are enforced in SQL rather than left to the application layer.

**A percentile needs a population.** The pipeline ingests an entire league and narrows to one team
only at the final delivery step. Ranking a player against his own teammates measures nothing; the
comparison pool has to be the league. See [`sql/003_weighted_model.sql`](sql/003_weighted_model.sql).

**Missing is not zero.** A forward who never kills penalties has *no* short-handed numbers, not
bad ones. Those cells stay null from the fact table through to the card, and he is left out of that
comparison rather than ranked last in it. A stored zero would quietly bury him.

**Small samples never get ranked, and never distort anyone else.** A player with forty seconds of
power-play time would top a per-20 leaderboard. Qualification gates therefore run *before*
percentiles are computed, so an unqualified player is absent from the pool that scales everybody
else's score, not merely hidden from the final list. See
[`sql/007_ranking_model_refinements.sql`](sql/007_ranking_model_refinements.sql).

**Direction is explicit per metric.** Some statistics are better when they go down. Nothing infers
that from a metric's name: `higher_is_better` is `NOT NULL` with no default, and a metric whose
direction has not been confirmed by a human is refused entry to a weight set entirely. See
[`sql/013_metric_direction_verified.sql`](sql/013_metric_direction_verified.sql).

## What's in here

```
index.html, board_app.html   the two pages
css/, js/                    the production front end, unmodified except where noted below
data/exports/                generated synthetic boards
tools/generate_demo_data.py  the generator that produces all of it
tools/check_render.py        a Playwright smoke test over every view
sql/                         ten migrations from the real warehouse, sanitized
docs/                        screenshots
```

### The other sections

| Page | What it shows | Data file |
|---|---|---|
| `rosters.html` | Rosters and movement: season and league pills, team filter, search, recent adds and trades, full-season history, name-match suggestions across leagues | `data/pages/rosters.js` |
| `dashboards.html` | Index of dashboards | none |
| `dashboards/prescout.html` | Pre-scout: off-the-rush vs in-zone chance sources, shot map, top three signature plays, last-five head-to-head, players to watch | `data/pages/prescout.js` |
| `dashboards/tactical-analysis.html` | Tactical report: league ranking by chance quality with the focus team highlighted, three placeholder play types | `data/pages/tactical.js` |
| `dashboards/transfer-portal.html` | Transfer production analysis: net talent flow, routes, stat-inflating programs, production translator | none (small tables in `js/transfer.js`) |
| `postgame.html` | Twelve post-game reports with summary, box score, game flow, shot maps, goaltending and game scores | `data/pages/postgame.js` |

All the data files come from `tools/generate_demo_pages.py` (run it after `generate_demo_data.py`;
it reads the player boards so the same invented players appear everywhere). Everything is seeded,
so the output is reproducible.

### The front end

Vanilla ES modules, no framework and no build step. The ranking board recomputes every percentile
**client-side** from raw values as you move the weight sliders, using the same value-proportional
formula the database uses, so the board and the database agree exactly rather than approximately.
That is also why the export ships raw values rather than precomputed percentiles: changing the
qualified pool changes every percentile, not just who appears in the list.

### The data generator

Players are built from a latent skill vector rather than independently per metric, so a good player
looks good across related metrics and the board behaves like a real one instead of like noise. It
also reproduces the structural rules above, power-play columns are genuinely absent for players who
never see the power play, and a minority of metrics are lower-is-better so the direction handling is
actually exercised.

```bash
python tools/generate_demo_data.py --out data/exports     # deterministic; --seed to vary
```

### The SQL

Ten migrations from the production warehouse, with the program, data vendor and staff names
replaced. They are the architecturally interesting ones rather than a complete history, and the
schema is trimmed to what carries a decision worth reading. See [`sql/README.md`](sql/README.md)
for what was left out and why.

Worth reading even out of context:

- [`002_metrics_and_facts.sql`](sql/002_metrics_and_facts.sql), why facts are stored long rather
  than wide, when the source download is 190 columns wide *per manpower state*.
- [`008_lower_is_better_percentile_fix.sql`](sql/008_lower_is_better_percentile_fix.sql), a real
  bug: for lower-is-better metrics the original formula collapsed every player to zero the moment
  one player posted a perfect zero. Includes the reasoning and the replacement.
- [`019_materialize_card_percentiles.sql`](sql/019_materialize_card_percentiles.sql), a card query
  that took 196 seconds, why Postgres could not prune it, and what the refresh model costs.

## Running it locally

Any static file server works; there is nothing to build. Easiest: double-click `start_demo.cmd`
(Windows) or run `./start_demo.sh`. Or by hand:

```bash
python -m http.server 8000
# then open http://localhost:8000/
```

The player cards and board load their data with `fetch` and ES modules, which browsers block when a
page is opened straight from disk, so that one page needs the server (it shows a message saying so).
Home, Rosters & Movement, Dashboards and Post-game reports are plain scripts and open from disk.

To re-run the smoke test:

```bash
pip install playwright && playwright install chromium
python tools/check_render.py
```

## What is deliberately not here

- **Video.** The production cards link each metric to the clips behind it and assemble playlists in
  the provider's video tool. That is provider-licensed footage behind authenticated endpoints, so
  [`js/video.js`](js/video.js) keeps the module contract but swaps the behavior: the ▶ button is
  drawn exactly where production draws it, and hovering (or tapping) it shows a note saying it
  pulls up video on the real website. Nothing opens and no provider endpoint is called. Keeping the
  same exports is why the rest of the front end needs no demo-specific fork.
- **The backend.** Saved coach presets live in a small key-value API in production so a coach's
  settings follow them between devices. Here the same interface is backed by `localStorage`.
- **The ingest layer, the scrapers, and the rest of the warehouse.** Not publishable, and not
  necessary to show how the model works.

## License

MIT for the code. The synthetic data is fabricated and belongs to nobody.

---

Design assisted by Claude AI.
