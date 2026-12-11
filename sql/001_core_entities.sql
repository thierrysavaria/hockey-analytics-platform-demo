-- ============================================================================
-- 001_core_entities.sql
-- Schemas + canonical entities: leagues, seasons, teams, players, identity
-- crosswalks, and roster stints (which is how player movement is modeled).
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS raw;    -- landing zone, as-pulled, never edited
CREATE SCHEMA IF NOT EXISTS core;   -- canonical, deduplicated, constrained
CREATE SCHEMA IF NOT EXISTS mart;   -- read-optimized outputs for Tableau/cards

COMMENT ON SCHEMA raw  IS 'As-pulled source data with provenance. Append-only.';
COMMENT ON SCHEMA core IS 'Canonical entities and tidy facts. Single source of truth.';
COMMENT ON SCHEMA mart IS 'Derived views/tables shaped for delivery.';


-- ---------------------------------------------------------------------------
-- Reference
-- ---------------------------------------------------------------------------
CREATE TABLE core.league (
    league_id       INT PRIMARY KEY,          -- vendor-assigned league id
    code            TEXT NOT NULL UNIQUE,     -- 'NCAA', 'OHL', 'QMJHL', 'WHL'
    name            TEXT NOT NULL
);

CREATE TABLE core.season (
    season_id       INT PRIMARY KEY,          -- vendor-assigned season id
    label           TEXT NOT NULL UNIQUE,     -- '2025-26'
    start_date      DATE,
    end_date        DATE
);

-- Manpower is a first-class dimension, not a column suffix. This is what lets
-- one player card scroll AS/ES/PP/SH instead of maintaining four workbooks.
--
-- NOTE THE SKATER SPLIT: the vendor's situation filter and skater-state filter
-- are INDEPENDENT. Filtering on the situation alone pools every skater state
-- together (5v4, 5v3 and 4v3 all read as 'power play'), so a strict PP number
-- needs both. The older spreadsheet configs pooled, so historical PP numbers
-- are contaminated. Always send both parameters.
CREATE TABLE core.manpower (
    manpower_code   TEXT PRIMARY KEY,         -- 'AS','ES','PP','SH'
    situation             TEXT,                     -- vendor situation filter (NULL = no filter)
    skater_state     TEXT,                     -- vendor skater-state filter
    description     TEXT NOT NULL
);

INSERT INTO core.manpower (manpower_code, situation, skater_state, description) VALUES
    ('AS', NULL,  NULL,  'All strengths -- no manpower filter'),
    ('ES', 'ES',  '5v5', 'Even strength, strict 5-on-5'),
    ('PP', 'PP',  '5v4', 'Power play, strict 5-on-4 (excludes 5v3/4v3)'),
    ('SH', 'SH',  '4v5', 'Short-handed, strict 4-on-5');

CREATE TABLE core.position_group (
    position_group  TEXT PRIMARY KEY,         -- 'F','D','G'
    description     TEXT NOT NULL
);

INSERT INTO core.position_group VALUES
    ('F', 'Forward'), ('D', 'Defense'), ('G', 'Goaltender');


-- ---------------------------------------------------------------------------
-- Teams + the team-name crosswalk (ports team_mapping.py into the DB so joins
-- happen in SQL rather than in pandas on every run)
-- ---------------------------------------------------------------------------
CREATE TABLE core.team (
    team_key        BIGSERIAL PRIMARY KEY,
    league_id       INT NOT NULL REFERENCES core.league(league_id),
    canonical_name  TEXT NOT NULL,            -- 'Northgate University'
    is_d1           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (league_id, canonical_name)
);

-- One row per (source, spelling). Lets any feed join on a single key.
CREATE TABLE core.team_alias (
    team_alias_id   BIGSERIAL PRIMARY KEY,
    team_key        BIGINT NOT NULL REFERENCES core.team(team_key) ON DELETE CASCADE,
    source          TEXT NOT NULL,            -- 'veridian','chn','hockeytech'
    source_team_id  TEXT,                     -- stable id where the source has one
    alias_name      TEXT NOT NULL,            -- 'Northgate Chargers'
    -- normalized form: lowercased, punctuation stripped. Guarantees
    -- 'UMass' / 'Umass' / 'U-Mass' collapse to one key.
    alias_norm      TEXT GENERATED ALWAYS AS (
                        regexp_replace(lower(alias_name), '[^a-z0-9]', '', 'g')
                    ) STORED,
    UNIQUE (source, alias_norm)
);

CREATE INDEX idx_team_alias_norm ON core.team_alias (alias_norm);


-- ---------------------------------------------------------------------------
-- Players + identity crosswalk
--
-- This is the module that did not exist before. The old workbook carried
-- 'Name - EP', 'Name - Veridian', 'Name - CHL' as three columns and
-- reconciled them by hand. Here: one canonical player, many source ids.
-- Resolution order is (1) stable source id, (2) birthdate + name, (3) manual.
-- ---------------------------------------------------------------------------
CREATE TABLE core.player (
    player_key      BIGSERIAL PRIMARY KEY,
    full_name       TEXT NOT NULL,
    first_name      TEXT,
    last_name       TEXT,
    birthdate       DATE,
    birth_year      INT GENERATED ALWAYS AS (EXTRACT(YEAR FROM birthdate)::INT) STORED,
    shoots          TEXT CHECK (shoots IN ('L','R')),
    height_cm       NUMERIC(5,1),
    weight_kg       NUMERIC(5,1),
    hometown        TEXT,
    position_group  TEXT REFERENCES core.position_group(position_group),
    nhl_draft       TEXT,
    -- Flags a player whose identity was matched by fuzzy fallback rather than
    -- a stable id, so bad merges can be audited instead of silently trusted.
    identity_confidence TEXT NOT NULL DEFAULT 'unverified'
        CHECK (identity_confidence IN ('verified','probable','unverified')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE core.player_source_id (
    player_source_id BIGSERIAL PRIMARY KEY,
    player_key       BIGINT NOT NULL REFERENCES core.player(player_key) ON DELETE CASCADE,
    source           TEXT NOT NULL,           -- 'veridian','hockeytech','chn','manual'
    source_player_id TEXT NOT NULL,
    source_name      TEXT,                    -- spelling as that source writes it
    UNIQUE (source, source_player_id)
);

CREATE INDEX idx_player_source_player_key ON core.player_source_id (player_key);
CREATE INDEX idx_player_birthdate         ON core.player (birthdate);
CREATE INDEX idx_player_lastname_lower    ON core.player (lower(last_name));


-- ---------------------------------------------------------------------------
-- Roster stints -- player movement
--
-- A stint is a player on a team for a date range within a season. Modeling
-- movement as ranges (rather than a single 'current team' column) means a
-- transfer, a mid-season trade, or a call-up is an INSERT + an end_date, and
-- history stays queryable. Replaces the old VLOOKUP-against-the-stats-page
-- trick, which only ever knew the latest state.
-- ---------------------------------------------------------------------------
CREATE TABLE core.roster_stint (
    stint_id        BIGSERIAL PRIMARY KEY,
    player_key      BIGINT NOT NULL REFERENCES core.player(player_key) ON DELETE CASCADE,
    team_key        BIGINT NOT NULL REFERENCES core.team(team_key),
    season_id       INT NOT NULL REFERENCES core.season(season_id),
    jersey_number   INT,
    start_date      DATE,
    end_date        DATE,                     -- NULL = still on roster
    movement_type   TEXT CHECK (movement_type IN
                        ('initial','transfer','commitment','trade','callup','departure')),
    note            TEXT,
    source          TEXT,
    first_seen_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);

CREATE INDEX idx_stint_player ON core.roster_stint (player_key, season_id);
CREATE INDEX idx_stint_team   ON core.roster_stint (team_key, season_id);

-- Convenience: current team per player per season.
CREATE VIEW core.v_current_roster AS
SELECT DISTINCT ON (rs.player_key, rs.season_id)
       rs.player_key, rs.season_id, rs.team_key, rs.jersey_number, rs.start_date
FROM   core.roster_stint rs
WHERE  rs.end_date IS NULL
ORDER  BY rs.player_key, rs.season_id, rs.start_date DESC NULLS LAST;
