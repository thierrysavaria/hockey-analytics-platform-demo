-- ============================================================================
-- 003_weighted_model.sql
-- The coach-preference model, versioned in data rather than hardcoded.
--
-- A weight set answers: "for THIS position, in THIS manpower state, playing
-- THIS role, which metrics matter and how much?" Coaches change their minds
-- and disagree with each other, so a change must be a new row -- never an
-- edit to a formula -- and last season's rankings must stay reproducible.
-- ============================================================================

CREATE TABLE core.weight_set (
    weight_set_id   BIGSERIAL PRIMARY KEY,
    name            TEXT NOT NULL,            -- 'Northgate Forward ES -- Pilot'
    position_group  TEXT NOT NULL REFERENCES core.position_group(position_group),
    manpower_code   TEXT NOT NULL REFERENCES core.manpower(manpower_code),
    archetype       TEXT,                     -- 'offensive','defensive','power', NULL = generic
    version         INT  NOT NULL DEFAULT 1,
    author          TEXT,                     -- which coach/staffer specified it
    effective_from  DATE NOT NULL DEFAULT CURRENT_DATE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,

    -- Qualification gates. Rate stats over tiny samples are noise: a fourth-liner
    -- with 11 PP minutes can top a per-20 leaderboard. Gates are per weight set
    -- because a PP set needs a far lower TOI bar than an ES set.
    min_toi_minutes NUMERIC NOT NULL DEFAULT 0,
    min_games       INT     NOT NULL DEFAULT 0,

    notes           TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (name, version)
);

CREATE TABLE core.weight_set_metric (
    weight_set_id   BIGINT NOT NULL REFERENCES core.weight_set(weight_set_id) ON DELETE CASCADE,
    metric_id       BIGINT NOT NULL REFERENCES core.metric(metric_id),
    weight          NUMERIC NOT NULL,
    PRIMARY KEY (weight_set_id, metric_id)
);


-- ---------------------------------------------------------------------------
-- Cohort percentiles
--
-- Every metric is converted to a 0-100 percentile WITHIN A COHORT before being
-- weighted. That is what makes "per 20" rates and "success %" rates addable at
-- all -- you cannot weight raw values on different scales against each other.
--
-- Two cohort types, which is exactly the coach-facing toggle:
--   'all'  -- vs every qualified player at that position in the league
--   'age'  -- vs players born the same year (the '08s' button, NCAA equivalent)
--
-- NCAA note: age cohorts matter MORE here than in the CHL. A D1 roster can run
-- 18 to 24 years old in the same lineup, so a raw leaderboard quietly rewards
-- physical maturity. Splitting by birth year is what separates "good now" from
-- "good for his age", and only the second one projects.
--
-- higher_is_better is applied here: for metrics where lower is better
-- (turnover rate, dump-in rate) the percentile is inverted so that 100 always
-- means "best" and weights are always read in the same direction.
-- ---------------------------------------------------------------------------
CREATE VIEW mart.v_player_metric_percentile AS
WITH qualified AS (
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
        m.higher_is_better
    FROM core.player_metric_value pmv
    JOIN core.player  p ON p.player_key = pmv.player_key
    JOIN core.metric  m ON m.metric_id  = pmv.metric_id
    WHERE pmv.value IS NOT NULL
      AND p.position_group IS NOT NULL
)
-- Cohort: all ages, same position + manpower + metric
SELECT
    player_key, season_id, team_key, manpower_code, metric_id,
    position_group, birth_year, value, toi_minutes, games_played,
    'all'::TEXT                       AS cohort_type,
    'all'::TEXT                       AS cohort_key,
    -- PERCENT_RANK() returns double precision; Postgres has no
    -- round(double precision, int), so cast to numeric before rounding.
    ROUND((100 * CASE WHEN higher_is_better
        THEN PERCENT_RANK() OVER (PARTITION BY season_id, manpower_code, metric_id, position_group ORDER BY value)
        ELSE PERCENT_RANK() OVER (PARTITION BY season_id, manpower_code, metric_id, position_group ORDER BY value DESC)
    END)::NUMERIC, 1)                 AS pctile,
    COUNT(*) OVER (PARTITION BY season_id, manpower_code, metric_id, position_group) AS cohort_n
FROM qualified

UNION ALL

-- Cohort: same birth year, same position + manpower + metric
SELECT
    player_key, season_id, team_key, manpower_code, metric_id,
    position_group, birth_year, value, toi_minutes, games_played,
    'age'::TEXT                       AS cohort_type,
    birth_year::TEXT                  AS cohort_key,
    ROUND((100 * CASE WHEN higher_is_better
        THEN PERCENT_RANK() OVER (PARTITION BY season_id, manpower_code, metric_id, position_group, birth_year ORDER BY value)
        ELSE PERCENT_RANK() OVER (PARTITION BY season_id, manpower_code, metric_id, position_group, birth_year ORDER BY value DESC)
    END)::NUMERIC, 1)                 AS pctile,
    COUNT(*) OVER (PARTITION BY season_id, manpower_code, metric_id, position_group, birth_year) AS cohort_n
FROM qualified
WHERE birth_year IS NOT NULL;


-- ---------------------------------------------------------------------------
-- Ratings -- the weighted roll-up.
--
-- Materialized because coaches page through cards interactively and this is
-- the query behind every one of them. Refresh after any ingest or weight change:
--     REFRESH MATERIALIZED VIEW mart.player_rating;
--
-- coverage_pct is the honest-reporting column: if a player is missing values
-- for half the metrics in a weight set, his total is computed over what exists
-- and coverage tells you not to trust it. Silent partial coverage is how a
-- ranking quietly lies.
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
        SUM(pct.pctile * wsm.weight)          AS weighted_points,
        SUM(wsm.weight)                       AS weight_covered,
        MAX(pct.toi_minutes)                  AS toi_minutes,
        MAX(pct.games_played)                 AS games_played,
        COUNT(*)                              AS metrics_used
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
    -- 0-100, comparable across weight sets because it is weight-normalized
    ROUND(weighted_points / NULLIF(weight_covered, 0), 2)      AS rating,
    -- Rank is computed WITHIN the qualified pool and is NULL for anyone who
    -- fails the gate. Ranking everyone together and merely flagging the
    -- failures is not enough: an 11-minute player posts monster per-20 rates
    -- and lands at #1, and that is the row the coach asks about.
    CASE WHEN (toi_minutes >= min_toi_minutes AND games_played >= min_games)
         THEN RANK() OVER (
            PARTITION BY season_id, manpower_code, weight_set_id, cohort_type, cohort_key,
                         (toi_minutes >= min_toi_minutes AND games_played >= min_games)
            ORDER BY weighted_points / NULLIF(weight_covered, 0) DESC
         )
    END                                                        AS cohort_rank,
    -- Cohort size counts qualified players only, so "12th of 143" is honest.
    COUNT(*) FILTER (WHERE toi_minutes >= min_toi_minutes AND games_played >= min_games)
        OVER (PARTITION BY season_id, manpower_code, weight_set_id, cohort_type, cohort_key)
                                                               AS cohort_n,
    (toi_minutes >= min_toi_minutes AND games_played >= min_games) AS qualified
FROM gated;

CREATE UNIQUE INDEX idx_player_rating_pk ON mart.player_rating
    (player_key, season_id, manpower_code, weight_set_id, cohort_type, cohort_key);
CREATE INDEX idx_player_rating_team ON mart.player_rating (team_key, season_id);
