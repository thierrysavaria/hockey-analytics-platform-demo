-- ============================================================================
-- 008_lower_is_better_percentile_fix.sql
-- Fixes a real bug found in migration 007's percentile formula, not just an
-- edge case: for lower-is-better metrics, `100 * best_value / value` only
-- behaves when best_value > 0. The moment the cohort's best (lowest) value
-- is exactly 0 (e.g. a player with literally zero turnovers), that formula
-- collapses EVERY OTHER player to a flat 0 -- all proportionality between
-- 2nd place, 3rd place, etc. is destroyed, not just the anchor player's own
-- score. Verified live: adding a zero-turnover player made every qualified
-- player from 0.10 to 0.45 turnover rate score an identical 0.0.
--
-- Requirement (unchanged): the best (lowest) value in a lower-is-better
-- cohort must score exactly 100, with everyone else following
-- PROPORTIONALLY -- not rank-order, and never collapsing when best = 0.
--
-- Fix: switch lower-is-better from a ratio against the best value to a
-- linear scaling across the cohort's own range (best -> 100, worst -> 0):
--     pctile = 100 * (worst - value) / (worst - best)
-- This still guarantees best = 100 always (by construction, regardless of
-- whether best is 0), and is well-defined as long as the cohort isn't every
-- player tied at the same value (handled by the existing tie-guard, which
-- fires before this division is ever evaluated).
--
-- higher-is-better is UNCHANGED (100 * value / max, floored at absolute
-- zero) -- confirmed correct against the user's own worked example
-- (2.0/1.0/0.5 XG-per-20 -> 100/50/25), left exactly as migration 007 wrote it.
-- ============================================================================

DROP VIEW IF EXISTS mart.v_player_metric_percentile CASCADE;

CREATE VIEW mart.v_player_metric_percentile AS
WITH base AS (
    SELECT
        pmv.player_key,
        pmv.season_id,
        pmv.team_key,
        pmv.manpower_code,
        pmv.metric_id,
        pmv.value,
        pmv.toi_minutes,
        pmv.games_played,
        p.position_group,
        p.birth_year,
        m.higher_is_better,
        (COALESCE(pmv.toi_minutes, 0)  >= COALESCE(cq.min_toi_minutes, 0)) AND
        (COALESCE(pmv.games_played, 0) >= COALESCE(cq.min_games, 0))       AS qualified
    FROM core.player_metric_value pmv
    JOIN core.player  p ON p.player_key = pmv.player_key
    JOIN core.metric  m ON m.metric_id  = pmv.metric_id
    LEFT JOIN core.qualification_gate cq
           ON cq.position_group = p.position_group
          AND cq.manpower_code  = pmv.manpower_code
    WHERE pmv.value IS NOT NULL
      AND p.position_group IS NOT NULL
),
anchored_all AS (
    SELECT
        b.*,
        'all'::TEXT AS cohort_type,
        'all'::TEXT AS cohort_key,
        MAX(b.value) FILTER (WHERE b.qualified)
            OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group) AS cohort_max,
        MIN(b.value) FILTER (WHERE b.qualified)
            OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group) AS cohort_min,
        COUNT(*) FILTER (WHERE b.qualified)
            OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group) AS cohort_n
    FROM base b
),
anchored_age AS (
    SELECT
        b.*,
        'age'::TEXT        AS cohort_type,
        b.birth_year::TEXT AS cohort_key,
        MAX(b.value) FILTER (WHERE b.qualified)
            OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group, b.birth_year) AS cohort_max,
        MIN(b.value) FILTER (WHERE b.qualified)
            OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group, b.birth_year) AS cohort_min,
        COUNT(*) FILTER (WHERE b.qualified)
            OVER (PARTITION BY b.season_id, b.manpower_code, b.metric_id, b.position_group, b.birth_year) AS cohort_n
    FROM base b
    WHERE b.birth_year IS NOT NULL
),
unioned AS (
    SELECT * FROM anchored_all
    UNION ALL
    SELECT * FROM anchored_age
)
SELECT
    player_key, season_id, team_key, manpower_code, metric_id,
    position_group, birth_year, value, toi_minutes, games_played,
    qualified, cohort_type, cohort_key,
    CASE
        WHEN NOT qualified THEN NULL
        WHEN higher_is_better AND value = cohort_max THEN 100.0
        WHEN higher_is_better THEN ROUND((100.0 * value / NULLIF(cohort_max, 0))::NUMERIC, 1)
        WHEN value = cohort_min THEN 100.0
        ELSE ROUND((100.0 * (cohort_max - value) / NULLIF(cohort_max - cohort_min, 0))::NUMERIC, 1)
    END AS pctile,
    cohort_n
FROM unioned;


-- ---------------------------------------------------------------------------
-- Everything below is recreated identically to migration 007 -- unchanged
-- logic, just re-created because DROP VIEW ... CASCADE above took all four
-- with it. (Learned from the 007 slip: recreate every dependent this time,
-- including v_data_quality.)
-- ---------------------------------------------------------------------------
CREATE MATERIALIZED VIEW mart.player_rating AS
WITH scored AS (
    SELECT
        pct.player_key,
        pct.season_id,
        pct.team_key,
        pct.manpower_code,
        pct.cohort_type,
        pct.cohort_key,
        ws.weight_set_id,
        SUM(pct.pctile * wsm.weight)                              AS weighted_points,
        SUM(wsm.weight)  FILTER (WHERE pct.pctile IS NOT NULL)     AS weight_covered,
        MAX(pct.toi_minutes)                                       AS toi_minutes,
        MAX(pct.games_played)                                      AS games_played,
        COUNT(*) FILTER (WHERE pct.pctile IS NOT NULL)             AS metrics_used
    FROM mart.v_player_metric_percentile pct
    JOIN core.weight_set        ws  ON ws.manpower_code  = pct.manpower_code
                                   AND ws.position_group = pct.position_group
                                   AND ws.is_active
    JOIN core.weight_set_metric wsm ON wsm.weight_set_id = ws.weight_set_id
                                   AND wsm.metric_id     = pct.metric_id
    GROUP BY 1,2,3,4,5,6,7
),
gated AS (
    SELECT s.*,
           ws.min_toi_minutes,
           ws.min_games,
           (SELECT SUM(weight) FROM core.weight_set_metric w2
             WHERE w2.weight_set_id = s.weight_set_id) AS weight_total
    FROM scored s
    JOIN core.weight_set ws ON ws.weight_set_id = s.weight_set_id
)
SELECT
    player_key,
    season_id,
    team_key,
    manpower_code,
    weight_set_id,
    cohort_type,
    cohort_key,
    toi_minutes,
    games_played,
    metrics_used,
    ROUND(100.0 * weight_covered / NULLIF(weight_total, 0), 1) AS coverage_pct,
    ROUND(weighted_points / NULLIF(weight_covered, 0), 2)      AS rating,
    CASE WHEN (toi_minutes >= min_toi_minutes AND games_played >= min_games)
         THEN RANK() OVER (
            PARTITION BY season_id, manpower_code, weight_set_id, cohort_type, cohort_key,
                         (toi_minutes >= min_toi_minutes AND games_played >= min_games)
            ORDER BY weighted_points / NULLIF(weight_covered, 0) DESC
         )
    END                                                        AS cohort_rank,
    COUNT(*) FILTER (WHERE toi_minutes >= min_toi_minutes AND games_played >= min_games)
        OVER (PARTITION BY season_id, manpower_code, weight_set_id, cohort_type, cohort_key)
                                                               AS cohort_n,
    (toi_minutes >= min_toi_minutes AND games_played >= min_games) AS qualified
FROM gated;

CREATE UNIQUE INDEX idx_player_rating_pk ON mart.player_rating
    (player_key, season_id, manpower_code, weight_set_id, cohort_type, cohort_key);
CREATE INDEX idx_player_rating_team ON mart.player_rating (team_key, season_id);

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
    pct.qualified,
    pct.cohort_n            AS cohort_size,
    pct.toi_minutes,
    pct.games_played
FROM mart.v_player_metric_percentile pct
JOIN core.player p ON p.player_key = pct.player_key
JOIN core.metric m ON m.metric_id  = pct.metric_id
JOIN core.season s ON s.season_id  = pct.season_id
LEFT JOIN core.team t ON t.team_key = pct.team_key;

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
