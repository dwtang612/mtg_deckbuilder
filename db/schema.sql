-- Deckwright schema
-- Loaded automatically by docker-compose on first boot (docker-entrypoint-initdb.d).
-- Idempotent: safe to re-run against an existing database (Supabase/Neon).
-- Postgres 17 plus pg_trgm, a standard extension (shipped with Postgres, offered by Supabase).

-- ---------------------------------------------------------------
-- cards: one row per Oracle card (Scryfall oracle_cards bulk file).
-- Printings are deliberately out of scope; prices come from the
-- representative printing Scryfall picks for oracle_cards.
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cards (
    oracle_id        UUID PRIMARY KEY,
    name             TEXT        NOT NULL,          -- full name, "A // B" for multi-face
    face_names       TEXT[]      NOT NULL DEFAULT '{}', -- ["A", "B"]; lets "1 Delver of Secrets" resolve
    layout           TEXT        NOT NULL,          -- normal, transform, modal_dfc, split, adventure, ...
    mana_cost        TEXT,                          -- front face cost for DFCs, joined for split cards
    cmc              NUMERIC(9,1) NOT NULL DEFAULT 0, -- numeric: half CMC Un-cards; Gleemax is 1000000
    type_line        TEXT        NOT NULL,
    oracle_text      TEXT,                          -- faces joined with "\n//\n" when top level is null
    card_faces       JSONB,                         -- [{name, mana_cost, type_line, oracle_text, power, toughness, loyalty}]
    colors           TEXT[]      NOT NULL DEFAULT '{}',
    color_identity   TEXT[]      NOT NULL DEFAULT '{}', -- subset of {W,U,B,R,G}; [] = colorless
    keywords         TEXT[]      NOT NULL DEFAULT '{}',
    produced_mana    TEXT[]      NOT NULL DEFAULT '{}', -- for ramp / mana-base analysis
    power            TEXT,                          -- text: "*", "1+*"
    toughness        TEXT,
    loyalty          TEXT,
    legalities       JSONB       NOT NULL DEFAULT '{}', -- {"commander": "legal", "modern": "not_legal", ...}
    game_changer     BOOLEAN     NOT NULL DEFAULT FALSE, -- Commander bracket "Game Changers" list
    edhrec_rank      INTEGER,
    prices_usd       NUMERIC(10,2),                 -- nonfoil USD; falls back to usd_foil/usd_etched
    image_uris       JSONB,                         -- {"small","normal","large","art_crop"} or {"faces":[{...},{...}]}
    scryfall_uri     TEXT,

    -- Rules-text change detection: sha256 of name | mana_cost | type_line |
    -- oracle_text only. Prices and legalities change daily and are excluded, so
    -- a changed hash means errata or a reprinted text (e.g. to invalidate caches).
    content_hash     CHAR(64)    NOT NULL,

    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Exact-name lookup for decklists and imports (deck_validation.LOOKUP_SQL): one index over a
-- card's full name and every face name, in lower case. The query must call this same function,
-- or Postgres reads the whole table (6 s on Supabase when it is not in memory).
CREATE OR REPLACE FUNCTION card_lookup_names(name TEXT, face_names TEXT[]) RETURNS TEXT[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN (SELECT array_agg(lower(n)) FROM unnest(array_append(face_names, name)) AS n);

CREATE INDEX IF NOT EXISTS cards_lookup_names_idx
    ON cards USING GIN (card_lookup_names(name, face_names));

-- Dropped 2026-12-22: no query could use them, and they took about 17 MB on Supabase.
DROP INDEX IF EXISTS cards_name_lower_idx;
DROP INDEX IF EXISTS cards_face_names_idx;
DROP INDEX IF EXISTS cards_legalities_idx;

-- Filters for card search (color identity, mana value, price).
CREATE INDEX IF NOT EXISTS cards_color_identity_idx ON cards USING GIN (color_identity); -- supports <@ (subset)
CREATE INDEX IF NOT EXISTS cards_cmc_idx            ON cards (cmc);
CREATE INDEX IF NOT EXISTS cards_prices_usd_idx     ON cards (prices_usd);

-- Full-text search (search_cards). Postgres's 'english' setup drops stop words such as
-- all, each, you, not, other, which carry the meaning in Magic ("destroy ALL creatures" vs
-- "destroy TARGET creature", "EACH opponent", "you control", "can't"). mtg_english keeps
-- English stemming (creatures ~ creature) and drops no words.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_ts_dict WHERE dictname = 'english_stem_all_words') THEN
        CREATE TEXT SEARCH DICTIONARY english_stem_all_words (TEMPLATE = snowball, LANGUAGE = english);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_ts_config WHERE cfgname = 'mtg_english') THEN
        CREATE TEXT SEARCH CONFIGURATION mtg_english (COPY = english);
        ALTER TEXT SEARCH CONFIGURATION mtg_english
            ALTER MAPPING FOR asciiword, asciihword, hword_asciipart, word, hword, hword_part
            WITH english_stem_all_words;
    END IF;
END
$$;

-- Generated, so Postgres keeps it in step with the text on every insert/update.
-- Weights rank name hits over type line over rules text.
ALTER TABLE cards ADD COLUMN IF NOT EXISTS search_tsv tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('mtg_english', name), 'A')
    || setweight(to_tsvector('mtg_english', type_line), 'B')
    || setweight(to_tsvector('mtg_english', coalesce(oracle_text, '')), 'C')
) STORED;
CREATE INDEX IF NOT EXISTS cards_search_tsv_idx ON cards USING GIN (search_tsv);

-- Removed Dec 2026 with Gemini embeddings (Claude BYOK is the only AI; search is
-- full-text). Dropping the columns also drops their indexes.
ALTER TABLE cards DROP COLUMN IF EXISTS embedding;
ALTER TABLE cards DROP COLUMN IF EXISTS embedding_model;
ALTER TABLE cards DROP COLUMN IF EXISTS embedded_at;
DROP EXTENSION IF EXISTS vector;

-- Keep updated_at honest on every upsert.
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS cards_set_updated_at ON cards;
CREATE TRIGGER cards_set_updated_at
    BEFORE UPDATE ON cards
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------
-- sync_runs: audit trail for each ingestion run (local or GitHub Actions).
-- ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sync_runs (
    id               BIGSERIAL PRIMARY KEY,
    started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at      TIMESTAMPTZ,
    status           TEXT        NOT NULL DEFAULT 'running', -- running | success | failed
    bulk_updated_at  TIMESTAMPTZ,                -- Scryfall's updated_at for the file we pulled
    cards_seen       INTEGER     NOT NULL DEFAULT 0,
    cards_inserted   INTEGER     NOT NULL DEFAULT 0,
    cards_updated    INTEGER     NOT NULL DEFAULT 0,  -- content_hash changed (rules text)
    cards_removed    INTEGER     NOT NULL DEFAULT 0,  -- pruned: gone from the bulk file
    error            TEXT
);

-- Columns added after first release (CREATE TABLE IF NOT EXISTS will not add them).
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS cards_removed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS printings_seen INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS printings_removed INTEGER NOT NULL DEFAULT 0;

-- One row per real paper printing (Phase 4), from default_cards by the price pass, with the
-- same skip rules (no digital, oversized, gold-bordered or non-game printings). `cards` stays
-- one row per Oracle card; decks and search use oracle_id, inventory uses scryfall_id.
CREATE TABLE IF NOT EXISTS printings (
    scryfall_id      UUID PRIMARY KEY,
    -- CASCADE: a pruned card takes its printings along. inventory_items (Phase 4c) will
    -- reference printings with RESTRICT, so pruning can never silently delete a collection.
    oracle_id        UUID        NOT NULL REFERENCES cards (oracle_id) ON DELETE CASCADE,
    set_code         TEXT        NOT NULL,          -- lowercase as Scryfall ("c21"); shown "C21"
    set_name         TEXT        NOT NULL,
    collector_number TEXT        NOT NULL,          -- text: "263", "12a", "★"
    lang             TEXT        NOT NULL,          -- "en"; a few cards exist only in another language
    released_at      DATE,
    rarity           TEXT,
    finishes         TEXT[]      NOT NULL DEFAULT '{}', -- nonfoil, foil, etched
    usd              NUMERIC(10,2),
    usd_foil         NUMERIC(10,2),
    usd_etched       NUMERIC(10,2),
    image_uris       JSONB,                         -- same shape as cards.image_uris
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "C21 263" names exactly one printing (unique across all 101,255 on 2026-12-15). A deferred
-- constraint, checked at commit: when Scryfall reissues a printing under a new id, the sync
-- inserts the new row, moves owned copies to it, then deletes the old one, all in one
-- transaction (4c).
DROP INDEX IF EXISTS printings_set_number_idx;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'printings_set_number_key') THEN
        ALTER TABLE printings ADD CONSTRAINT printings_set_number_key
            UNIQUE (set_code, collector_number) DEFERRABLE INITIALLY DEFERRED;
    END IF;
END
$$;
CREATE INDEX IF NOT EXISTS printings_oracle_id_idx ON printings (oracle_id);
ALTER TABLE sync_runs DROP COLUMN IF EXISTS cards_embedded;

-- Every set Scryfall lists (version 1.4), one short row each: what `printings` cannot say is which
-- sets are releases of their own and which are the promos, tokens and Commander decks beside them.
CREATE TABLE IF NOT EXISTS sets (
    code        TEXT PRIMARY KEY,                  -- lowercase, as printings.set_code
    name        TEXT    NOT NULL,
    set_type    TEXT    NOT NULL,                  -- expansion, core, commander, promo, token...
    parent_code TEXT,                              -- the set it belongs to, if any
    released_at DATE,
    digital     BOOLEAN NOT NULL,
    icon_uri    TEXT                               -- the set's symbol, on Scryfall's server
);

-- A player's collection (Phase 4c): copies of printings. user_id is the Supabase user ID from
-- the verified sign-in token, never from request input. One row per printing, finish,
-- condition and language; adding copies increments quantity, removing the last deletes it.
CREATE TABLE IF NOT EXISTS inventory_items (
    user_id      UUID        NOT NULL,
    -- RESTRICT: nothing may delete a printing someone owns. The sync keeps owned printings
    -- Scryfall dropped, and moves copies when Scryfall reissues one under a new id.
    scryfall_id  UUID        NOT NULL REFERENCES printings (scryfall_id) ON DELETE RESTRICT,
    finish       TEXT        NOT NULL CHECK (finish IN ('nonfoil', 'foil', 'etched')),
    condition    TEXT        NOT NULL DEFAULT 'NM' CHECK (condition IN ('NM', 'LP', 'MP', 'HP', 'DMG')),
    -- Scryfall's language codes, recorded by the player (default_cards is English-only).
    language     TEXT        NOT NULL DEFAULT 'en' CHECK (language IN (
                     'en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'ru', 'zhs', 'zht',
                     'he', 'la', 'grc', 'ar', 'sa', 'ph', 'qya', 'tlh')),
    quantity     INTEGER     NOT NULL CHECK (quantity > 0 AND quantity <= 100000),
    added_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, scryfall_id, finish, condition, language)
);

-- What the player paid (2026-12-22). paid_usd is the total for paid_copies of the entry's
-- copies; the rest have none here, and are counted as cards from a pack when read
-- (services/inventory.py). An ALTER, so a database created before these columns
-- existed gets them too.
ALTER TABLE inventory_items
    ADD COLUMN IF NOT EXISTS paid_copies INTEGER NOT NULL DEFAULT 0
        CHECK (paid_copies >= 0 AND paid_copies <= quantity),
    ADD COLUMN IF NOT EXISTS paid_usd NUMERIC(14, 2) NOT NULL DEFAULT 0
        CHECK (paid_usd >= 0 AND (paid_copies > 0 OR paid_usd = 0));

CREATE INDEX IF NOT EXISTS inventory_items_scryfall_id_idx ON inventory_items (scryfall_id);

-- ---------------------------------------------------------------- legality history
-- cards.legalities holds today's status per format (Scryfall's, refreshed by every sync);
-- this table remembers each change: a ban, an unban, a restriction, a rotation. Written by a
-- trigger on cards, so every writer records changes without having to remember to. Starts
-- empty: Scryfall publishes only current status, so nothing before the trigger existed
-- (2026-12-20) can be backfilled. A format Scryfall adds or drops is not logged as a change
-- for every card: only formats present before and after are compared.
CREATE TABLE IF NOT EXISTS legality_changes (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    oracle_id   UUID        NOT NULL REFERENCES cards (oracle_id) ON DELETE CASCADE,
    format      TEXT        NOT NULL,                    -- Scryfall's key: "modern", "commander"
    old_status  TEXT        NOT NULL,                    -- legal, not_legal, restricted, banned
    new_status  TEXT        NOT NULL,
    changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()       -- when our sync saw it
);
CREATE INDEX IF NOT EXISTS legality_changes_card_idx
    ON legality_changes (oracle_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS legality_changes_recent_idx ON legality_changes (changed_at DESC);

CREATE OR REPLACE FUNCTION log_legality_changes() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    INSERT INTO legality_changes (oracle_id, format, old_status, new_status)
    SELECT NEW.oracle_id, n.key, o.value, n.value
    FROM jsonb_each_text(NEW.legalities) AS n(key, value)
    JOIN jsonb_each_text(OLD.legalities) AS o(key, value) USING (key)
    WHERE o.value IS DISTINCT FROM n.value;
    RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS cards_legality_changes ON cards;
CREATE TRIGGER cards_legality_changes
    AFTER UPDATE OF legalities ON cards
    FOR EACH ROW
    WHEN (OLD.legalities IS DISTINCT FROM NEW.legalities)
    EXECUTE FUNCTION log_legality_changes();

-- ---------------------------------------------------------------- value history (Phase 8a)
-- Written by the daily sync (backend/app/ingest/value_history.py). Starts empty: Scryfall
-- publishes only today's prices, so nothing before the first run can be filled in.

-- What each player's collection was worth, one row a day, kept for good. Goes with the account.
CREATE TABLE IF NOT EXISTS collection_values (
    user_id          UUID           NOT NULL,
    day              DATE           NOT NULL,             -- UTC
    value_usd        NUMERIC(16, 2) NOT NULL,
    paid_usd         NUMERIC(16, 2) NOT NULL,             -- unpriced copies at a pack's price since 2026-12-24
    gain_usd         NUMERIC(16, 2),                      -- NULL: no copy has a price
    gain_copies      BIGINT         NOT NULL,             -- the copies the gain covers
    copies           BIGINT         NOT NULL,
    cards            INTEGER        NOT NULL,             -- distinct cards
    unpriced_entries INTEGER        NOT NULL,
    PRIMARY KEY (user_id, day)
);

-- Prices of printings somebody owns, to find gainers and losers. About the card, not the
-- player: no user here. Weekly for two months, then the first record of each month.
CREATE TABLE IF NOT EXISTS owned_prices (
    scryfall_id UUID           NOT NULL REFERENCES printings (scryfall_id) ON DELETE CASCADE,
    day         DATE           NOT NULL,
    usd         NUMERIC(10, 2),
    usd_foil    NUMERIC(10, 2),
    usd_etched  NUMERIC(10, 2),
    PRIMARY KEY (scryfall_id, day)
);

-- Usernames (Phase 10a): what other players see instead of an email address, which stays with
-- Supabase and is in none of our tables. One each, unique whatever the capitals.
CREATE TABLE IF NOT EXISTS players (
    user_id    UUID        PRIMARY KEY,
    username   TEXT        NOT NULL CHECK (username ~ '^[A-Za-z0-9_]{3,20}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS players_username_idx ON players (lower(username));
-- Changed at most once a year (UTC days). The name before stays its owner's until the next change,
-- so nobody can take it over and pass for them.
ALTER TABLE players
    ADD COLUMN IF NOT EXISTS previous_username TEXT,
    ADD COLUMN IF NOT EXISTS changed_on DATE;             -- NULL: still the first one
-- A private collection is closed to friends too (version 1.2.1).
ALTER TABLE players ADD COLUMN IF NOT EXISTS collection_private BOOLEAN NOT NULL DEFAULT false;

-- Friends (Phase 10b): one row per pair, a request until accepted_at is set. Both tables point at
-- players, so a deleted account takes its friendships and blocks along, on either side.
CREATE TABLE IF NOT EXISTS friendships (
    requester   UUID        NOT NULL REFERENCES players (user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    addressee   UUID        NOT NULL REFERENCES players (user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    accepted_at TIMESTAMPTZ,
    PRIMARY KEY (requester, addressee),
    CHECK (requester <> addressee)
);
CREATE UNIQUE INDEX IF NOT EXISTS friendships_pair_idx
    ON friendships (least(requester, addressee), greatest(requester, addressee));
CREATE INDEX IF NOT EXISTS friendships_addressee_idx ON friendships (addressee);

CREATE TABLE IF NOT EXISTS blocks (
    blocker    UUID        NOT NULL REFERENCES players (user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    blocked    UUID        NOT NULL REFERENCES players (user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (blocker, blocked),
    CHECK (blocker <> blocked)
);
CREATE INDEX IF NOT EXISTS blocks_blocked_idx ON blocks (blocked);

-- Trade offers between two friends (version 1.3). `starter` made the first offer; whose answer is
-- awaited is starter_turn. Changing an offer rewrites it and counts `revision` up, so nobody can
-- accept one that changed under their eyes. An open offer past expires_at counts as expired.
CREATE TABLE IF NOT EXISTS trades (
    id                UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    starter           UUID          NOT NULL REFERENCES players (user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    other             UUID          NOT NULL REFERENCES players (user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    status            TEXT          NOT NULL DEFAULT 'open'
                                    CHECK (status IN ('open', 'accepted', 'declined', 'canceled')),
    starter_turn      BOOLEAN       NOT NULL DEFAULT false,
    revision          INTEGER       NOT NULL DEFAULT 1,
    cash_usd          NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (cash_usd >= 0),  -- noted, never moved
    cash_from_starter BOOLEAN       NOT NULL DEFAULT true,
    updated_at        TIMESTAMPTZ   NOT NULL DEFAULT now(),
    expires_at        TIMESTAMPTZ   NOT NULL,
    CHECK (starter <> other)
);
-- Swapping (version 1.5): once both players say they have met and traded, both collections change in
-- one transaction and the trade is 'done'.
ALTER TABLE trades
    ADD COLUMN IF NOT EXISTS starter_confirmed BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS other_confirmed   BOOLEAN NOT NULL DEFAULT false,
    DROP CONSTRAINT IF EXISTS trades_status_check,
    ADD CONSTRAINT trades_status_check
        CHECK (status IN ('open', 'accepted', 'done', 'declined', 'canceled'));
CREATE INDEX IF NOT EXISTS trades_starter_idx ON trades (starter);
CREATE INDEX IF NOT EXISTS trades_other_idx ON trades (other);

-- The cards of an offer, each side's, with the price of one copy on the day it was made. RESTRICT, as
-- for owned printings: the sync keeps a printing that is part of a trade, and moves reissued ones.
CREATE TABLE IF NOT EXISTS trade_items (
    trade_id     UUID          NOT NULL REFERENCES trades (id) ON DELETE CASCADE,
    from_starter BOOLEAN       NOT NULL,
    scryfall_id  UUID          NOT NULL REFERENCES printings (scryfall_id) ON DELETE RESTRICT,
    finish       TEXT          NOT NULL,
    condition    TEXT          NOT NULL,
    language     TEXT          NOT NULL,
    quantity     INTEGER       NOT NULL CHECK (quantity > 0),
    price_usd    NUMERIC(10,2),                               -- NULL: it had none
    PRIMARY KEY (trade_id, from_starter, scryfall_id, finish, condition, language)
);
CREATE INDEX IF NOT EXISTS trade_items_scryfall_id_idx ON trade_items (scryfall_id);

-- ---------------------------------------------------------------- least privilege (Phase 4c)
-- The deployed backend logs in as mtg_app, never as the database owner. mtg_app can use our
-- own tables and nothing else: on Supabase it cannot read or change Supabase's auth schema
-- (users, emails, sessions). Created without login here; at deployment (Phase 6) it gets a
-- password once, by hand: ALTER ROLE mtg_app LOGIN PASSWORD '...'. Locally the owner role
-- is used as before.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mtg_app') THEN
        CREATE ROLE mtg_app NOLOGIN;
    END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO mtg_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON cards, printings, sets, inventory_items, sync_runs TO mtg_app;
GRANT SELECT, INSERT ON legality_changes TO mtg_app;  -- history: written by the trigger, never edited
GRANT SELECT, INSERT, UPDATE ON collection_values TO mtg_app;  -- deleted only with the account
GRANT SELECT, INSERT, DELETE ON owned_prices TO mtg_app;       -- old records are thinned out
GRANT SELECT, INSERT, UPDATE (username, previous_username, changed_on, collection_private)
    ON players TO mtg_app;
GRANT SELECT, INSERT, DELETE, UPDATE (accepted_at) ON friendships TO mtg_app;
GRANT SELECT, INSERT, DELETE ON blocks TO mtg_app;
GRANT SELECT, INSERT, DELETE, UPDATE (status, starter_turn, revision, cash_usd, cash_from_starter,
    updated_at, expires_at, starter_confirmed, other_confirmed) ON trades TO mtg_app;
GRANT SELECT, INSERT, DELETE, UPDATE (scryfall_id) ON trade_items TO mtg_app;
GRANT USAGE, SELECT ON SEQUENCE sync_runs_id_seq TO mtg_app;

-- Row-level security on, here and on Supabase alike (where this project also turns it on for
-- every new table): the owner bypasses it, mtg_app gets one allow-all policy (the backend
-- filters by user in SQL), and Supabase's API roles (anon, authenticated) get none, so they
-- see nothing even if the Data API is ever switched back on.
DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['cards', 'printings', 'sets', 'inventory_items', 'sync_runs', 'legality_changes',
                             'collection_values', 'owned_prices', 'players',
                             'friendships', 'blocks', 'trades', 'trade_items'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('DROP POLICY IF EXISTS mtg_app_all ON %I', t);
        EXECUTE format(
            'CREATE POLICY mtg_app_all ON %I FOR ALL TO mtg_app USING (true) WITH CHECK (true)', t
        );
    END LOOP;
END
$$;
DO $$
BEGIN
    -- the ingest sync stages rows in temporary tables
    EXECUTE format('GRANT TEMPORARY ON DATABASE %I TO mtg_app', current_database());
END
$$;

-- Deleting an account: the one privileged act the backend needs. A SECURITY DEFINER function
-- runs as its owner (who may delete from auth.users on Supabase), but does exactly one thing
-- for exactly one user ID, which the backend takes from the verified sign-in token. It lives
-- in a schema of its own, never exposed by Supabase's Data API, and only mtg_app (and the
-- owner) may call it. Where there is no auth.users (local Postgres), only our rows go.
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
GRANT USAGE ON SCHEMA app_private TO mtg_app;

CREATE OR REPLACE FUNCTION app_private.delete_account(target UUID)
RETURNS TABLE (deleted_entries INTEGER, account_deleted BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
    entries INTEGER;
    accounts INTEGER := 0;
BEGIN
    IF target IS NULL THEN
        RAISE EXCEPTION 'target user id is required';
    END IF;
    DELETE FROM public.inventory_items WHERE user_id = target;
    GET DIAGNOSTICS entries = ROW_COUNT;
    DELETE FROM public.collection_values WHERE user_id = target;
    DELETE FROM public.players WHERE user_id = target;  -- friendships, blocks and trades go with it
    IF to_regclass('auth.users') IS NOT NULL THEN
        -- Supabase removes the user's sessions and identities with it (foreign keys)
        EXECUTE 'DELETE FROM auth.users WHERE id = $1' USING target;
        GET DIAGNOSTICS accounts = ROW_COUNT;
    END IF;
    RETURN QUERY SELECT entries, accounts > 0;
END
$$;

REVOKE ALL ON FUNCTION app_private.delete_account(UUID) FROM PUBLIC;
DO $$
BEGIN
    -- Supabase grants new functions to these API roles by default; take that back.
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_private.delete_account(UUID) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION app_private.delete_account(UUID) FROM authenticated;
    END IF;
END
$$;
GRANT EXECUTE ON FUNCTION app_private.delete_account(UUID) TO mtg_app;

-- ---------------------------------------------------------------- browsing (card browser)
-- Slim copies of what the card browser filters and sorts on, so a search reads a few MB
-- instead of the full tables (cards ~80 MB, printings ~70 MB: rules text, legalities and
-- image links make rows wide). Supabase's free database has 0.5 GB of memory and a 5 MB/s
-- disk once its daily burst runs out, so full-table reads took 5 to 17 s a page (measured
-- 2026-12-19); these views stay in memory. Details for the 60 rows shown still come from
-- cards and printings by primary key.
--
-- Refreshed by the sync after every run (app_private.refresh_browse), so they lag the base
-- tables only inside a run. To change a definition: DROP MATERIALIZED VIEW ... CASCADE, then
-- re-run this file.
CREATE MATERIALIZED VIEW IF NOT EXISTS browse_cards AS
SELECT c.oracle_id, c.name, c.type_line, c.oracle_text, c.color_identity, c.cmc,
       c.prices_usd, c.edhrec_rank,
       -- formats where the card is playable (restricted counts, as everywhere in the app)
       ARRAY(SELECT f.key FROM jsonb_each_text(c.legalities) AS f(key, value)
             WHERE f.value IN ('legal', 'restricted') ORDER BY f.key) AS playable,
       -- rarities of its printings: a card is "mythic" if any printing is
       ARRAY(SELECT DISTINCT p.rarity FROM printings p
             WHERE p.oracle_id = c.oracle_id AND p.rarity IS NOT NULL) AS rarities
FROM cards c;

CREATE MATERIALIZED VIEW IF NOT EXISTS browse_printings AS
SELECT p.scryfall_id, p.oracle_id, p.rarity, p.released_at, p.set_code, p.collector_number,
       LEAST(p.usd, p.usd_foil, p.usd_etched) AS price   -- cheapest finish; LEAST skips NULLs
FROM printings p;

-- Unique indexes: needed to refresh without blocking readers (CONCURRENTLY).
CREATE UNIQUE INDEX IF NOT EXISTS browse_cards_pk ON browse_cards (oracle_id);
CREATE UNIQUE INDEX IF NOT EXISTS browse_printings_pk ON browse_printings (scryfall_id);
CREATE INDEX IF NOT EXISTS browse_printings_oracle_idx ON browse_printings (oracle_id);
-- The default view (most popular first) and A to Z read only the rows they show.
CREATE INDEX IF NOT EXISTS browse_cards_popular_idx
    ON browse_cards (edhrec_rank, name, oracle_id);  -- ASC NULLS LAST, as the sort
CREATE INDEX IF NOT EXISTS browse_cards_name_idx ON browse_cards (name, oracle_id);

-- "Contains" searches (name, rules text, type) use trigram indexes: ILIKE '%bolt%' finds
-- matches through the index instead of reading every row. Supabase keeps extensions in its
-- "extensions" schema; plain Postgres in public. The operator class is named with its
-- schema, so the indexes work whatever a role's search_path is.
DO $$
DECLARE
    ext_schema TEXT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
        IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
            CREATE EXTENSION pg_trgm WITH SCHEMA extensions;
        ELSE
            CREATE EXTENSION pg_trgm;
        END IF;
    END IF;
    SELECT extnamespace::regnamespace::text INTO ext_schema
    FROM pg_extension WHERE extname = 'pg_trgm';
    EXECUTE format('CREATE INDEX IF NOT EXISTS browse_cards_name_trgm '
                   'ON browse_cards USING GIN (name %s.gin_trgm_ops)', ext_schema);
    EXECUTE format('CREATE INDEX IF NOT EXISTS browse_cards_text_trgm '
                   'ON browse_cards USING GIN (oracle_text %s.gin_trgm_ops)', ext_schema);
    EXECUTE format('CREATE INDEX IF NOT EXISTS browse_cards_type_trgm '
                   'ON browse_cards USING GIN (type_line %s.gin_trgm_ops)', ext_schema);
END
$$;

-- Read by the backend; nobody else. Supabase grants new tables to its API roles by default.
GRANT SELECT ON browse_cards, browse_printings TO mtg_app;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON browse_cards, browse_printings FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON browse_cards, browse_printings FROM authenticated;
    END IF;
END
$$;

-- Refreshing needs ownership, which mtg_app must not have; like delete_account, a definer
-- function does exactly this one thing and only mtg_app may call it.
CREATE OR REPLACE FUNCTION app_private.refresh_browse()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    REFRESH MATERIALIZED VIEW CONCURRENTLY public.browse_printings;
    REFRESH MATERIALIZED VIEW CONCURRENTLY public.browse_cards;
END
$$;

REVOKE ALL ON FUNCTION app_private.refresh_browse() FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_private.refresh_browse() FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION app_private.refresh_browse() FROM authenticated;
    END IF;
END
$$;
GRANT EXECUTE ON FUNCTION app_private.refresh_browse() TO mtg_app;

-- ---------------------------------------------------------------- backups (Phase 9b)
-- The daily backup logs in as mtg_backup, which can read what a backup needs and change nothing.
-- Like mtg_app it is created without a login and gets its password once, by hand.
DO $$
DECLARE
    t TEXT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mtg_backup') THEN
        CREATE ROLE mtg_backup NOLOGIN;
    END IF;
    FOREACH t IN ARRAY ARRAY['cards', 'printings', 'inventory_items', 'legality_changes',
                             'collection_values', 'owned_prices', 'players',
                             'friendships', 'blocks', 'trades', 'trade_items'] LOOP
        EXECUTE format('GRANT SELECT ON %I TO mtg_backup', t);
        EXECUTE format('DROP POLICY IF EXISTS mtg_backup_read ON %I', t);
        EXECUTE format('CREATE POLICY mtg_backup_read ON %I FOR SELECT TO mtg_backup USING (true)', t);
    END LOOP;
END
$$;
GRANT USAGE ON SCHEMA public, app_private TO mtg_backup;

-- Which email address each player ID belongs to: without it a collection could not be given back
-- after losing Supabase's own tables. Nothing else of Supabase's is readable, passwords least of
-- all. A definer function, like delete_account; only mtg_backup may call it, not the website's login.
CREATE OR REPLACE FUNCTION app_private.backup_accounts()
RETURNS TABLE (id UUID, email TEXT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
    IF to_regclass('auth.users') IS NOT NULL THEN
        RETURN QUERY EXECUTE 'SELECT u.id, u.email::text FROM auth.users u WHERE u.email IS NOT NULL';
    END IF;
END
$$;

REVOKE ALL ON FUNCTION app_private.backup_accounts() FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION app_private.backup_accounts() FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION app_private.backup_accounts() FROM authenticated;
    END IF;
END
$$;
GRANT EXECUTE ON FUNCTION app_private.backup_accounts() TO mtg_backup;
