-- ============================================================================
-- 002_metrics_and_facts.sql
-- Metric catalog + tidy (long) fact tables, and the raw landing zone.
--
-- WHY LONG AND NOT WIDE: the comparison export download is 190 columns, and
-- that is ONE manpower state. Wide storage means a new metric is a schema
-- migration and the AS/ES/PP/SH toggle means four parallel tables. Long
-- storage means a new metric is one INSERT into core.metric, and manpower is
-- just a filter. All the pivoting the PowerQuery used to do moves into a view.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Raw landing zone -- as-pulled payloads with provenance.
-- Keep these. When a number looks wrong on a coach's card you want to walk it
-- back to the exact response that produced it.
-- ---------------------------------------------------------------------------
CREATE TABLE raw.pull_log (
    pull_id         BIGSERIAL PRIMARY KEY,
    source          TEXT NOT NULL,        -- 'veridian'
    tap             TEXT NOT NULL,        -- which scraper produced it
    league_id       INT,
    season_id       INT,
    manpower_code   TEXT,
    row_count       INT,
    status          TEXT NOT NULL DEFAULT 'ok',
    error_message   TEXT,
    pulled_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE raw.player_metric_payload (
    payload_id      BIGSERIAL PRIMARY KEY,
    pull_id         BIGINT NOT NULL REFERENCES raw.pull_log(pull_id) ON DELETE CASCADE,
    payload         JSONB NOT NULL
);

CREATE TABLE raw.team_metric_payload (
    payload_id      BIGSERIAL PRIMARY KEY,
    pull_id         BIGINT NOT NULL REFERENCES raw.pull_log(pull_id) ON DELETE CASCADE,
    payload         JSONB NOT NULL
);

-- ---------------------------------------------------------------------------
-- Metric catalog
--
-- higher_is_better is REQUIRED and has no default on purpose. Turnover rate,
-- goals against, and dump-in rate all improve as they fall; if that flag is
-- wrong the weighted model silently rewards bad hockey. Forcing it to be set
-- explicitly per metric makes that a deliberate decision.
-- ---------------------------------------------------------------------------
CREATE TABLE core.metric (
    metric_id       BIGSERIAL PRIMARY KEY,
    metric_code     TEXT NOT NULL UNIQUE,     -- snake_case stable key
    display_name    TEXT NOT NULL,            -- as coaches read it
    source          TEXT NOT NULL,            -- 'veridian'
    tap             TEXT NOT NULL,            -- which scraper produces it
    unit            TEXT,                     -- 'per_20','rate','percentage','count','minutes'
    entity_level    TEXT NOT NULL CHECK (entity_level IN ('player','team')),
    higher_is_better BOOLEAN NOT NULL,
    description     TEXT
);

CREATE INDEX idx_metric_tap ON core.metric (tap);

-- ---------------------------------------------------------------------------
-- Player facts (tidy/long)
--
-- toi_minutes and games_played ride along on every row because rate stats are
-- meaningless without them. A forward with 9 PP minutes will post a gorgeous
-- per-20 number; the qualification threshold in the weight set filters him out.
-- ---------------------------------------------------------------------------
CREATE TABLE core.player_metric_value (
    player_key      BIGINT NOT NULL REFERENCES core.player(player_key) ON DELETE CASCADE,
    season_id       INT    NOT NULL REFERENCES core.season(season_id),
    team_key        BIGINT REFERENCES core.team(team_key),
    manpower_code   TEXT   NOT NULL REFERENCES core.manpower(manpower_code),
    metric_id       BIGINT NOT NULL REFERENCES core.metric(metric_id),
    value           NUMERIC,
    -- Veridian ships its own percentile in the comparison export download.
    -- Stored but NOT used by our model: theirs is computed over their chosen
    -- population, ours is computed over the cohort the coach cares about.
    source_percentile NUMERIC,
    toi_minutes     NUMERIC,
    games_played    INT,
    pull_id         BIGINT REFERENCES raw.pull_log(pull_id),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_key, season_id, manpower_code, metric_id)
);

CREATE INDEX idx_pmv_metric   ON core.player_metric_value (metric_id, season_id, manpower_code);
CREATE INDEX idx_pmv_team     ON core.player_metric_value (team_key, season_id);

-- ---------------------------------------------------------------------------
-- Team facts (the vendor's team-sheet CSVs: oz_entries, faceoffs, dumpin, lpr,
-- possession, playmaking). Same shape, team-level.
-- ---------------------------------------------------------------------------
CREATE TABLE core.team_metric_value (
    team_key        BIGINT NOT NULL REFERENCES core.team(team_key) ON DELETE CASCADE,
    season_id       INT    NOT NULL REFERENCES core.season(season_id),
    manpower_code   TEXT   NOT NULL REFERENCES core.manpower(manpower_code),
    metric_id       BIGINT NOT NULL REFERENCES core.metric(metric_id),
    value           NUMERIC,
    games_played    INT,
    seconds_played  NUMERIC,
    pull_id         BIGINT REFERENCES raw.pull_log(pull_id),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (team_key, season_id, manpower_code, metric_id)
);
