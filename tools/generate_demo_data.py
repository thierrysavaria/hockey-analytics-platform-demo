#!/usr/bin/env python3
"""Generate the synthetic dataset this demo runs on.

The production app is fed by a Postgres warehouse of licensed tracking data.
None of that can be published, so this script fabricates a dataset with the
same *shape* — identical JSON contract, same structural rules — using invented
leagues, teams and players. The front end is then byte-for-byte the production
front end, running against data that belongs to nobody.

Two properties are deliberately preserved from the real pipeline, because they
are what the front end is actually built to handle:

1.  **Structural missingness is not zero.** A forward who never kills penalties
    has no short-handed numbers at all. Those cells are emitted as ``null``,
    never 0, so the "no data" and "zero performance" cases stay distinguishable
    all the way to the card. See ``_apply_structural_missingness``.

2.  **Direction is per metric.** Some metrics are better when they go *down*
    (turnovers, shots against). Each metric carries an explicit
    ``higher_is_better`` flag; nothing infers it from the name.

Players are generated from a latent skill vector rather than independently per
metric, so a good player looks good across related metrics and the ranking
board behaves the way a real one does instead of being noise.

Usage::

    python tools/generate_demo_data.py [--out data/exports] [--seed 7]

Output: ``boards.json`` and one ``board_<id>_<season>.json`` per board-season.
"""

from __future__ import annotations

import argparse
import json
import math
import pathlib
import random
from datetime import date, datetime, timezone

# --------------------------------------------------------------------------
# Fictional world
# --------------------------------------------------------------------------

SEASONS = [
    {"season": "2024-25", "season_id": 11, "through": "2025-04-12"},
    {"season": "2025-26", "season_id": 12, "through": "2026-04-11"},
    {"season": "2026-27", "season_id": 13, "through": "2026-12-06"},
]

LEAGUES = [
    {
        "code": "ACH",
        "name": "Atlantic Collegiate Hockey",
        "league_id": 1,
        "collegiate": True,
        "teams": [
            "Northgate Chargers", "Fairhaven Admirals", "Kingsport Ironmen",
            "Westmoor Gryphons", "Cedar Falls Cyclones", "Lakeshore Mariners",
            "Granite Bay Quarrymen", "Silverton Prospectors", "Ashford Knights",
            "Brookfield Bison",
        ],
    },
    {
        "code": "NJL",
        "name": "Northern Junior League",
        "league_id": 2,
        "collegiate": False,
        "teams": [
            "Harrow Valley Hawks", "Maplecrest Lumberjacks", "Port Alder Pilots",
            "Redstone Rangers", "Stonebridge Sentinels", "Thornwood Timberwolves",
            "Vermilion Vipers", "Whitecliff Wanderers", "Eastbrook Otters",
            "Glenmara Grizzlies",
        ],
    },
]

POSITIONS = [
    {"code": "F", "label": "Forwards", "name": "Forward"},
    {"code": "D", "label": "Defensemen", "name": "Defenseman"},
    {"code": "G", "label": "Goalies", "name": "Goalie"},
]

MANPOWER = ["AS", "ES", "PP", "SH"]
MANPOWER_LABEL = {"AS": "All Strengths", "ES": "Even Strength",
                  "PP": "Power Play", "SH": "Short-Handed"}

FIRST_NAMES = [
    "Easton", "Bauer", "Rhett", "Kipp", "Dax", "Sutton", "Beckett", "Ryker",
    "Tanner", "Colton", "Brecken", "Jaxon", "Maddox", "Keaton", "Griffin",
    "Lachlan", "Tate", "Nolan", "Cale", "Quinn", "Rowan", "Deacon", "Zane",
    "Hollis", "Sawyer", "Emmett", "Archer", "Boone", "Crew", "Flynn", "Hayes",
    "Knox", "Lane", "Merritt", "Oakley", "Porter", "Reid", "Shaw", "Thatcher",
    "Vance", "Wilder", "Ames", "Brody", "Cash", "Dane", "Ellis", "Finn", "Gage",
    "Hudson", "Jett", "Kade", "Lincoln", "Monroe", "Nash", "Orion", "Pierce",
    "Quade", "Remy", "Stone", "Trey", "Vaughn", "Wells", "Xander", "Zeke",
    "EJ", "TJ", "CJ", "AJ", "RJ", "Sully", "Brant", "Corwin", "Dash", "Edric",
]

LAST_NAMES = [
    "Byfield", "Simpson", "Harrison", "Thornbury", "Vasquez", "Lindqvist",
    "Olofsson", "Marchetti", "Dufresne", "Kowalczyk", "Beaulieu", "Hargrove",
    "Nakamura", "Petrov", "Sandoval", "Whitfield", "Ashcroft", "Brannigan",
    "Caldwell", "Doherty", "Eklund", "Fontaine", "Garrity", "Halvorsen",
    "Ivarsson", "Jorgensen", "Kristiansen", "Lefebvre", "Mikkelsen", "Novotny",
    "Ostergaard", "Pettersson", "Quigley", "Rasmussen", "Stenberg", "Tremblay",
    "Ulvestad", "Vanderberg", "Westgate", "Yarnell", "Zielinski", "Archambault",
    "Blomqvist", "Castellano", "Donnelly", "Engstrom", "Fitzgerald", "Gallagher",
    "Hollingsworth", "Rennick", "Sorenson", "Lachapelle", "Mortensen", "Vicario",
    "Dubois", "Haverford", "Ingram", "Kallstrom", "Lindgren", "Meriwether",
]

CLASS_YEARS = ["Freshman", "Sophomore", "Junior", "Senior", "Graduate"]

# --------------------------------------------------------------------------
# Metric catalogs
# --------------------------------------------------------------------------
# The first six metrics of each catalog are named in plain hockey language, so
# a reader can see what the card is doing. Everything past that is deliberately
# anonymised to "Metric 07", "Metric 08", ... — the real catalog is the data
# provider's vocabulary and is not ours to publish. The point of this demo is
# how the information is presented, not which statistics sit behind it.

FAMILIES = ["Base/context", "Shooting", "Playmaking", "Transition",
            "Defending", "Possession"]

GOALIE_FAMILIES = ["Base/context", "Shot stopping", "Rebounding",
                   "Recoveries", "Passing", "Possession"]

# Each named metric is (code_template, name, short_name, family, unit,
# higher_is_better, scale). `scale` tells the value generator which range the
# number lives in — the front end reads some of these by code to fill the
# headline tiles on a card, and a share stored on the wrong scale renders as
# "0.4%" instead of "44%".
#   unit_ratio  0..1 fraction shown as a percent by the card
#   pct_100     already on a 0..100 scale
#   per_20      a rate, roughly 0..4
#   signed      can go either side of zero (goals above/below expected)

SKATER_NAMED = [
    ("s_{mp}_xg",              "Expected Goals",          "xG",          "Shooting",     "per_20",     True,  "per_20"),
    ("s_{mp}_xa",            "Expected Assists",        "xA",          "Playmaking",   "per_20",     True,  "per_20"),
    ("s_{mp}_xg_share", "Expected Goals Share",    "xG%",         "Possession",   "percentage", True,  "unit_ratio"),
    ("s_{mp}_controlled_entries",           "Controlled Entries",      "Ctrl Entries", "Transition",  "per_20",     True,  "per_20"),
    ("s_{mp}_entry_denials",                "Entry Denials",           "Denials",     "Defending",    "per_20",     True,  "per_20"),
    ("s_{mp}_shot_assists",                 "Shot Assists",            "Shot Assists", "Playmaking",  "per_20",     True,  "per_20"),
    ("soo_{mp}",                            "Strength of Opposition",  "SOO",         "Base/context", "percentage", True,  "pct_100"),
    ("sot_{mp}",                            "Strength of Teammates",   "SOT",         "Base/context", "percentage", True,  "pct_100"),
]

GOALIE_NAMED = [
    ("g_{mp}_gsax", "Actual to Expected Goals Against", "GSAX", "Shot stopping", "total",      False, "signed"),
    ("g_{mp}_save_percentage",            "Save Percentage",          "Sv%",      "Shot stopping", "percentage", True,  "unit_ratio"),
    ("g_{mp}_rebound_control_rate",       "Rebound Control Rate",     "Reb Ctrl%", "Rebounding",   "percentage", True,  "unit_ratio"),
    ("g_{mp}_puck_recoveries",            "Puck Recoveries",          "Recoveries", "Recoveries",  "per_20",     True,  "per_20"),
    ("g_{mp}_outlet_pass_success_rate",   "Outlet Pass Success Rate", "Outlet%",  "Passing",       "percentage", True,  "unit_ratio"),
    ("g_{mp}_shots_against",              "Shots Against",            "SA",       "Base/context",  "per_20",     False, "per_20"),
    ("soo_{mp}",                          "Strength of Opposition",   "SOO",      "Base/context",  "percentage", True,  "pct_100"),
    ("sot_{mp}",                          "Strength of Teammates",    "SOT",      "Base/context",  "percentage", True,  "pct_100"),
]

N_ANON_METRICS = 16       # numbered metrics after the named ones


def build_metrics(position: str, manpower: str, rng: random.Random) -> list[dict]:
    """Metric catalog for one board. Codes are stable across seasons.

    `_scale` is generator bookkeeping and is stripped before the board is
    written; it never reaches the published JSON.
    """
    named = GOALIE_NAMED if position == "G" else SKATER_NAMED
    families = GOALIE_FAMILIES if position == "G" else FAMILIES
    mp = manpower.lower()
    metrics: list[dict] = []

    for code_t, name, short, family, unit, hib, scale in named:
        # Strength of opposition / teammates describe the CONTEXT a player was
        # used in, not how well he played, so they are shown on the card but
        # carry no weight in the rating.
        is_context = scale == "pct_100"
        metrics.append({
            "code": code_t.format(mp=mp),
            "name": f"{manpower} {name}",
            "short_name": f"{manpower} {short}",
            "family": family,
            "source_manpower": manpower,
            "unit": unit,
            "higher_is_better": hib,
            "direction_verified": True,
            "default_weight": None if is_context else round(rng.uniform(1.5, 3.0), 1),
            "_scale": scale,
            "_core": True,
        })

    start = len(named) + 1
    for i in range(start, start + N_ANON_METRICS):
        # A deliberate minority are lower-is-better, so the direction handling
        # in the card/board is actually exercised by the demo data.
        hib = rng.random() > 0.22
        unit = rng.choice(["per_20", "percentage", "total"])
        metrics.append({
            "code": f"{position.lower()}_{mp}_m{i:02d}",
            "name": f"{manpower} Metric {i:02d}",
            "short_name": f"{manpower} Metric {i:02d}",
            "family": families[i % len(families)],
            "source_manpower": manpower,
            "unit": unit,
            "higher_is_better": hib,
            # A few stay unverified: the production export refuses to put a
            # metric on a board until its direction has been signed off, and
            # the demo keeps that behavior visible.
            "direction_verified": rng.random() > 0.08,
            # Roughly half the anonymised catalog carries weight by default;
            # the rest sits at zero for the viewer to dial in. That mirrors a
            # real weight set, which is a coach's opinion about which of a
            # large catalog actually matters.
            "default_weight": round(rng.uniform(0.5, 2.0), 1) if rng.random() < 0.5 else None,
            "_scale": {"per_20": "per_20", "percentage": "unit_ratio",
                       "total": "count"}[unit],
            "_core": False,
        })
    return metrics


GATES = {   # demo values only; the production thresholds are set per deployment and not published
    "AS": {"min_toi_minutes": 120.0, "min_games": 8},
    "ES": {"min_toi_minutes": 90.0,  "min_games": 8},
    "PP": {"min_toi_minutes": 25.0,  "min_games": 6},
    "SH": {"min_toi_minutes": 15.0,  "min_games": 6},
}

# --------------------------------------------------------------------------
# Players
# --------------------------------------------------------------------------


def make_roster(league: dict, rng: random.Random, next_id: list[int]) -> list[dict]:
    """One league's players, with a latent skill that drives every metric."""
    used_names: set[str] = set()
    players: list[dict] = []

    for team in league["teams"]:
        # 12 forwards, 6 defensemen, 2 goalies — a normal dressed roster.
        for position, count in (("F", 12), ("D", 6), ("G", 2)):
            for slot in range(count):
                while True:
                    name = f"{rng.choice(FIRST_NAMES)} {rng.choice(LAST_NAMES)}"
                    if name not in used_names:
                        used_names.add(name)
                        break
                # Depth-chart slot drives both ice time and skill: a first-line
                # player is better AND plays more, which is what makes a real
                # leaderboard correlate with ice time.
                depth = slot / max(count - 1, 1)
                skill = rng.gauss(0.62 - 0.45 * depth, 0.16)
                players.append({
                    "id": next_id[0],
                    "name": name,
                    "team": team,
                    "num": str(rng.randint(1, 97)),
                    "position": position,
                    "birth_year": rng.choice([2003, 2004, 2005, 2006, 2006, 2007, 2007, 2008]),
                    "class_year": rng.choice(CLASS_YEARS) if league["collegiate"] else None,
                    # In the collegiate league nobody is "committed"; in the
                    # junior league a minority have verbally committed.
                    "committed": (not league["collegiate"]) and rng.random() < 0.14,
                    "depth": depth,
                    "skill": max(0.02, min(0.98, skill)),
                    # Special-teams usage is a roster decision, not a skill one:
                    # plenty of good players never see the PK.
                    "plays_pp": rng.random() < (0.75 - 0.5 * depth),
                    "plays_pk": rng.random() < (0.55 - 0.3 * depth),
                })
                next_id[0] += 1
    return players


def toi_for(player: dict, manpower: str, games: int, rng: random.Random) -> float | None:
    """Minutes in this manpower state, or None if the player never plays it."""
    if player["position"] == "G":
        base = {"AS": 52.0, "ES": 44.0, "PP": 3.5, "SH": 5.5}[manpower]
        return round(base * games * rng.uniform(0.85, 1.15), 2)
    per_game = {
        "AS": 18.5 - 7.0 * player["depth"],
        "ES": 14.5 - 5.5 * player["depth"],
        "PP": 3.4 - 1.2 * player["depth"],
        "SH": 2.6 - 0.8 * player["depth"],
    }[manpower]
    if manpower == "PP" and not player["plays_pp"]:
        return None
    if manpower == "SH" and not player["plays_pk"]:
        return None
    return round(max(0.4, per_game * rng.uniform(0.8, 1.2)) * games, 2)


def raw_values(player: dict, metrics: list[dict], manpower: str,
               season_shift: float, rng: random.Random) -> list[float | None]:
    """Metric values for one player on one board.

    Each value is the player's latent skill, nudged per metric and per season
    and pushed through the metric's own unit, so related metrics move together
    the way they do in real tracking data.
    """
    out: list[float | None] = []
    skill = max(0.02, min(0.98, player["skill"] + season_shift))
    for m in metrics:
        scale = m["_scale"]
        # Strength of opposition/teammates is a usage fact, not a talent one:
        # the better players draw the harder matchups, but only loosely.
        if scale == "pct_100":
            out.append(round(50.0 + 6.0 * (skill - 0.5) + rng.gauss(0, 1.6), 6))
            continue
        # Per-metric noise so the same player keeps distinct relative strengths.
        s = max(0.01, min(0.99, skill + rng.gauss(0, 0.17)))
        # A lower-is-better metric should be LOW for a good player.
        eff = (1.0 - s) if not m["higher_is_better"] else s
        if scale == "signed":
            # Actual-minus-expected: negative is good, so a strong goalie sits
            # below zero. `eff` is already inverted for lower-is-better.
            val = round(-7.5 * (1.0 - eff) + 7.5 * eff * 0.35 + rng.gauss(0, 0.8), 6)
        elif scale == "unit_ratio":
            val = round(max(0.0, min(1.0, 0.36 + 0.52 * eff + rng.gauss(0, 0.02))), 6)
        elif scale == "per_20":
            val = round(max(0.0, 0.15 + 3.4 * eff + rng.gauss(0, 0.25)), 6)
        else:  # raw counts scale with how much the player actually plays
            volume = 1.0 - 0.55 * player["depth"]
            val = float(round(max(0.0, (4 + 55 * eff) * volume + rng.gauss(0, 3))))
        out.append(val)
    return out


def _apply_structural_missingness(raw: list[float | None], metrics: list[dict],
                                  player: dict, manpower: str,
                                  rng: random.Random) -> None:
    """Blank out cells the player structurally cannot have.

    This is the rule the whole pipeline is built around: a player who never
    kills penalties has *no* short-handed numbers, and that is a different fact
    from having bad ones. Emitting 0 here would quietly rank him last instead
    of leaving him out of the comparison.
    """
    if manpower == "PP" and not player["plays_pp"]:
        raw[:] = [None] * len(raw)
        return
    if manpower == "SH" and not player["plays_pk"]:
        raw[:] = [None] * len(raw)
        return
    # Even within a state a player sees, rare events simply may not have
    # happened yet this season.
    for i, m in enumerate(metrics):
        # The headline stats a coach quotes are always measured; it is the long
        # tail of rarer events that genuinely may not have happened yet.
        if m["_core"] or m["unit"] != "percentage":
            continue
        if rng.random() < (0.16 if manpower in ("PP", "SH") else 0.05):
            raw[i] = None


def rating_from(raw: list[float | None], metrics: list[dict]) -> float:
    """A single 0-100 number standing in for the database's weighted rating.

    The real rating is a weighted blend of percentile scores computed over the
    qualified population; the board recomputes the same thing client-side as
    the viewer moves the weight sliders. This is only the stored starting
    point, so an equal-weight blend of each value's position in its own plausible
    range is close enough to look and behave right.
    """
    vals = []
    for v, m in zip(raw, metrics):
        if v is None:
            continue
        scale = m["_scale"]
        if scale == "pct_100":
            continue                       # context, not performance
        elif scale == "unit_ratio":
            pos = v
        elif scale == "per_20":
            pos = min(v / 3.6, 1.0)
        elif scale == "signed":
            pos = min(max((v + 8.0) / 16.0, 0.0), 1.0)
        else:
            pos = min(v / 60.0, 1.0)
        vals.append(1.0 - pos if not m["higher_is_better"] else pos)
    if not vals:
        return 0.0
    return round(100 * sum(vals) / len(vals), 2)


# --------------------------------------------------------------------------
# Assembly
# --------------------------------------------------------------------------


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", default="data/exports", help="output directory")
    ap.add_argument("--seed", type=int, default=7, help="RNG seed (output is deterministic)")
    args = ap.parse_args()

    out = pathlib.Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    rng = random.Random(args.seed)
    stamp = datetime.now(timezone.utc).replace(microsecond=0).isoformat()

    next_id = [3001]
    rosters = {lg["code"]: make_roster(lg, rng, next_id) for lg in LEAGUES}

    board_index: list[dict] = []
    board_id = 101
    files_written = 0

    for league in LEAGUES:
        roster = rosters[league["code"]]
        for position in POSITIONS:
            pool = [p for p in roster if p["position"] == position["code"]]
            for manpower in MANPOWER:
                metrics = build_metrics(position["code"], manpower, rng)
                gates = GATES[manpower]
                # Ratings are carried across seasons so the card's history
                # sparkline and the season-over-season deltas have something
                # real to show.
                history: dict[int, list[dict]] = {p["id"]: [] for p in pool}
                prior_payload: dict[int, dict] = {}

                for s_i, season in enumerate(SEASONS):
                    season_shift = rng.uniform(-0.05, 0.08)
                    players_out = []

                    for p in pool:
                        # The newest season is in progress, so it carries fewer
                        # games than the two completed ones behind it.
                        games = (rng.randint(19, 28) if s_i == len(SEASONS) - 1
                                 else rng.randint(31, 38))
                        toi = toi_for(p, manpower, games, rng)
                        raw = raw_values(p, metrics, manpower, season_shift * (s_i + 1) / 3, rng)
                        _apply_structural_missingness(raw, metrics, p, manpower, rng)

                        rating = rating_from(raw, metrics)
                        qualified = (toi is not None
                                     and toi >= gates["min_toi_minutes"]
                                     and games >= gates["min_games"])
                        history[p["id"]].append({
                            "season_id": season["season_id"],
                            "season": season["season"],
                            "rating": rating,
                            "qualified": qualified,
                            "coverage_pct": round(rng.uniform(78, 99), 1),
                        })

                        monthly = []
                        if s_i == len(SEASONS) - 1 and toi is not None:
                            for mo in ("2026-10", "2026-11", "2026-12"):
                                monthly.append({
                                    "month": mo,
                                    "rating": round(max(0.0, rating + rng.gauss(0, 3.1)), 2),
                                    "qualified": qualified,
                                })

                        rec = {
                            "id": p["id"],
                            "name": p["name"],
                            "team": p["team"],
                            "num": p["num"],
                            "birth_year": p["birth_year"],
                            "position": p["position"],
                            "committed": p["committed"],
                            "class_year": p["class_year"],
                            "toi_minutes": toi,
                            "games_played": games,
                            "pp_toi_minutes": toi_for(p, "PP", games, rng),
                            "sh_toi_minutes": toi_for(p, "SH", games, rng),
                            "raw": raw,
                            "prior_season": prior_payload.get(p["id"]),
                            "rating_history": list(history[p["id"]]),
                            "monthly_history": monthly,
                        }
                        players_out.append(rec)
                        prior_payload[p["id"]] = {
                            "toi_minutes": toi,
                            "games_played": games,
                            "raw": raw,
                        }

                    fname = f"board_{board_id}_{season['season']}.json"
                    payload = {
                        "generated_at": stamp,
                        "season": season["season"],
                        "season_id": season["season_id"],
                        "coverage": {"start": None, "through": season["through"]},
                        "prior_season": ({"label": SEASONS[s_i - 1]["season"],
                                          "through": SEASONS[s_i - 1]["through"]}
                                         if s_i else None),
                        "families": GOALIE_FAMILIES if position["code"] == "G" else FAMILIES,
                        "weight_set": {
                            "id": board_id,
                            "name": f"{league['code']} {position['name']} {manpower} v1",
                            "position": position["code"],
                            "manpower": manpower,
                            "league": league["code"],
                            "league_id": league["league_id"],
                            "gates": {
                                "min_toi_minutes": gates["min_toi_minutes"],
                                "min_games": gates["min_games"],
                                "min_shots_against": 0.0,
                                "min_cohort_size": 20,
                                "min_toi_minutes_floor": 15,
                                "pp_min_toi_minutes": GATES["PP"]["min_toi_minutes"],
                                "pp_min_games": GATES["PP"]["min_games"],
                                "sh_min_toi_minutes": GATES["SH"]["min_toi_minutes"],
                                "sh_min_games": GATES["SH"]["min_games"],
                            },
                        },
                        # `_scale` is generator bookkeeping — strip it so the
                        # published catalog carries only the real contract.
                        "metrics": [{k: v for k, v in m.items()
                                     if not k.startswith("_")} for m in metrics],
                        "players": players_out,
                        "raw_encoding": "array",
                    }
                    (out / fname).write_text(json.dumps(payload, separators=(",", ":")),
                                             encoding="utf-8")
                    files_written += 1

                    board_index.append({
                        "id": board_id,
                        "name": f"{league['code']} {position['name']} {manpower}",
                        "position": position["code"],
                        "position_label": position["label"],
                        "manpower": manpower,
                        "file": fname,
                        "league": league["code"],
                        "season": season["season"],
                        "season_id": season["season_id"],
                    })

                board_id += 1

    board_index.sort(key=lambda b: (b["league"], b["position"], b["manpower"], b["season"]))
    (out / "boards.json").write_text(json.dumps({
        "generated_at": stamp,
        "seasons": [s["season"] for s in reversed(SEASONS)],
        "boards": board_index,
    }, separators=(",", ":")), encoding="utf-8")
    files_written += 1

    total_players = sum(len(r) for r in rosters.values())
    print(f"wrote {files_written} files to {out}/")
    print(f"  {len(board_index)} board-seasons across {len(LEAGUES)} leagues "
          f"x {len(POSITIONS)} positions x {len(MANPOWER)} manpower states")
    print(f"  {total_players} invented players on {sum(len(l['teams']) for l in LEAGUES)} teams")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
