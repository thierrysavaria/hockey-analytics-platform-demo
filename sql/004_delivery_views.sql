-- ============================================================================
-- 004_delivery_views.sql
-- Delivery layer. These replace the Excel PowerQuery step entirely: Tableau
-- connects straight to Postgres and the filters become dimensions, not
-- hand-built pivoted column blocks.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- The player card feed.
--
-- One row per player x manpower x cohort x metric, already long. In Tableau
-- the AS/ES/PP/SH buttons bind to manpower_code and the 'All Ages' vs birth
-- year buttons bind to cohort_type/cohort_key -- the exact toggles from the
-- old workbook, but as real dimensions instead of duplicated column ranges.
-- ---------------------------------------------------------------------------
CREATE VIEW mart.v_player_card_feed AS
SELECT
    p.player_key,
    p.full_name,
    p.birthdate,
    p.birth_year,
    p.shoots,
    p.position_group,
    p.nhl_draft,
    t.canonical_name        AS team,
    s.label                 AS season,
    pct.manpower_code,
    pct.cohort_type,
    pct.cohort_key,
    m.metric_code,
    m.display_name          AS metric,
    m.unit,
    m.higher_is_better,
    pct.value               AS raw_value,
    pct.pctile              AS cohort_percentile,
    pct.cohort_n            AS cohort_size,
    pct.toi_minutes,
    pct.games_played
FROM mart.v_player_metric_percentile pct
JOIN core.player p ON p.player_key = pct.player_key
JOIN core.metric m ON m.metric_id  = pct.metric_id
JOIN core.season s ON s.season_id  = pct.season_id
LEFT JOIN core.team t ON t.team_key = pct.team_key;


-- ---------------------------------------------------------------------------
-- Ranking board -- the direct successor to the four 'CHL By Age Ranking'
-- workbooks, except it is one object and the manpower/cohort choice is a WHERE
-- clause instead of a separate file.
-- ---------------------------------------------------------------------------
CREATE VIEW mart.v_ranking_board AS
SELECT
    r.season_id,
    s.label                 AS season,
    r.manpower_code,
    ws.name                 AS weight_set,
    ws.position_group,
    ws.archetype,
    r.cohort_type,
    r.cohort_key,
    r.cohort_rank,
    r.cohort_n,
    r.rating,
    r.coverage_pct,
    r.qualified,
    p.full_name,
    p.birth_year,
    p.shoots,
    p.nhl_draft,
    t.canonical_name        AS team,
    r.toi_minutes,
    r.games_played
FROM mart.player_rating r
JOIN core.player     p  ON p.player_key    = r.player_key
JOIN core.weight_set ws ON ws.weight_set_id = r.weight_set_id
JOIN core.season     s  ON s.season_id     = r.season_id
LEFT JOIN core.team  t  ON t.team_key      = r.team_key;


-- ---------------------------------------------------------------------------
-- Roster movement timeline -- for the player-tracking side of the pilot.
-- Shows arrivals/departures so staff can see who moved and when.
-- ---------------------------------------------------------------------------
CREATE VIEW mart.v_roster_movement AS
SELECT
    p.full_name,
    p.birth_year,
    p.position_group,
    t.canonical_name        AS team,
    s.label                 AS season,
    rs.jersey_number,
    rs.movement_type,
    rs.start_date,
    rs.end_date,
    CASE WHEN rs.end_date IS NULL THEN 'active' ELSE 'ended' END AS status,
    rs.note,
    rs.source
FROM core.roster_stint rs
JOIN core.player p ON p.player_key = rs.player_key
JOIN core.team   t ON t.team_key   = rs.team_key
JOIN core.season s ON s.season_id  = rs.season_id
ORDER BY rs.start_date DESC NULLS LAST;


-- ---------------------------------------------------------------------------
-- Data-quality gate. Run this before showing anything to a coach.
-- A ranking built on unresolved identities or thin coverage is worse than no
-- ranking, because it looks authoritative.
-- ---------------------------------------------------------------------------
CREATE VIEW mart.v_data_quality AS
SELECT 'players_missing_birthdate' AS check_name,
       COUNT(*)::TEXT              AS value,
       'age cohorts unavailable for these'  AS impact
FROM core.player WHERE birthdate IS NULL
UNION ALL
SELECT 'players_unverified_identity', COUNT(*)::TEXT,
       'matched by fuzzy fallback, not a stable source id'
FROM core.player WHERE identity_confidence = 'unverified'
UNION ALL
SELECT 'players_missing_position', COUNT(*)::TEXT,
       'excluded from all percentile cohorts'
FROM core.player WHERE position_group IS NULL
UNION ALL
SELECT 'ratings_below_50pct_coverage', COUNT(*)::TEXT,
       'rating computed on under half the intended weight'
FROM mart.player_rating WHERE coverage_pct < 50
UNION ALL
SELECT 'ratings_below_toi_gate', COUNT(*)::TEXT,
       'shown only if you ignore qualified = false'
FROM mart.player_rating WHERE NOT qualified;
