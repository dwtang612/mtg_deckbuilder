# MTG Deckbuilder

A deckbuilding assistant for Magic: The Gathering that **never invents cards**. Every card comes
from a database built from Scryfall's bulk data, and every suggested change passes a deterministic
rules validator before you see it.

> Status: **Phases 1 to 4 and 6 complete, Phase 5 under way**: data pipeline, search, decklist
> parsing, validation, deck audits and upgrade suggestions (verified against the live service),
> sign-in and collection tracking, and a daily sync into the hosted
> database. The API is live; the web UI is being built. See [Roadmap](#roadmap).

## Why

Good deck advice needs cards that exist, rules applied correctly, and prices from today. This
project starts from real data and puts hard rules in front of every result:

- **Search built for Magic.** Postgres full-text search tuned for Magic wording, with format,
  color identity, mana value, and budget as hard filters.
- **Deterministic validation.** Legality, singleton rules, color identity, and card existence are
  checked in plain Python.
- **Free to use.** Search, validation, browsing and collection tracking need no API key.

## Architecture

```mermaid
flowchart LR
    SF[(Scryfall bulk data)] -->|daily delta sync| ING[ingest_scryfall.py]
    ING --> DB[(Postgres 17, full-text search)]
    UI[Web UI] --> API[FastAPI]
    API -->|/deck/analyze| AUD[Deck audit]
    API -->|/deck/suggest| AG[Upgrade suggestions]
    AG -->|search_cards| DB
    AG --> VAL[Deterministic validator]
    VAL --> API
```

## What works today

- **Delta ingestion** of ~35,000 Oracle cards in about 12 seconds, with no API keys. A content
  hash over the rules text flags errata, and unchanged rows are never rewritten.
- **Real budget prices.** Scryfall's per-card price comes from one "most recognizable" printing
  (Dark Ritual: $11.47). The pipeline scans every printing and stores the cheapest real paper copy
  ($0.44), so "under $5 per card" means what it says.
- **Safe syncing.** Streaming parse of gzipped JSONL, per-batch commits, a run log, and pruning of
  removed cards that refuses to run if a download looks truncated or would remove more than
  100 cards at once. Whether a card is real is decided from all of its printings, not the one
  Scryfall picks to represent it (that pick once made 243 real cards, Tundra among them,
  look like memorabilia).
- **Daily sync** (GitHub Actions) into the hosted Postgres, followed by 26 checks against the
  real data; a failed run emails the owner. It logs in as a restricted database role that can
  touch only the app's tables. `GET /health` reports whether the database answers.
- **Dev card browser** at `localhost:8010` with filters for format, color identity, type, mana
  value, and price, plus sorting.
- **Card search** (`search_cards`): search-box syntax (`"destroy all creatures"`, `OR`, `-word`),
  a custom text config that keeps words like *all*, *target*, *each* and *you* (Postgres's
  default drops them, which turns "destroy all creatures" into "destroy target creature"),
  and hard filters.
- **Decklist parser and validator**: Moxfield, Archidekt and MTGA exports; legality, singleton,
  color identity, commander pairing, meld results, and name collisions in Scryfall's real data.
- **Deck audits and upgrade suggestions** (`POST /deck/analyze`, `POST /deck/suggest`):
  suggestions are drawn from the card database. Format, color identity, budget and
  "not already in the deck" are enforced by the server, and every suggested card is
  re-checked by the validator; bad suggestions are dropped and reported, never shown as
  valid. These two need a key of your own: see [Optional API key](#optional-api-key).
- **Free deck checking** (`POST /deck/validate`) and per-IP rate limits on every public route.
- **Every printing** (~101,000 of them) with its own prices, so a collection is tracked per
  set and collector number (`GET /api/printings?set=C21&number=263`).
- **Accounts and collections** (free, no key): Supabase sign-in, verified on the server
  against the project's public keys; add and remove copies by printing, finish, condition and
  language; totals and value per finish. Every query is scoped to the user ID from the
  verified token, and copies you own survive Scryfall removing or reissuing a printing.
  Deleting your account removes your collection and your sign-in through one narrow database
  function.
- **384 tests** (pytest, 99% coverage), plus 26 opt-in checks against the real card database (`--live`).
  Outside services are faked at the HTTP layer, so the suite needs no key and costs nothing.

## Roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 | Schema, Scryfall delta ingestion, cheapest-printing prices | Done |
| 2 | `search_cards` (full-text search + SQL filters), decklist parser, deck validator | Done |
| 3 | `POST /deck/analyze` and `POST /deck/suggest` | Done |
| 4 | Accounts and inventory tracking (free, no key): hosted sign-in, per-printing counts, CSV/Excel import | Built except CSV/Excel import |
| 5 | Web UI: decklist import, deck view, mana curve, accept/reject diff panel, collection dashboard | Planned |
| 6 | GitHub Actions daily sync into the hosted database | Done |
| Deploy | The API on Google Cloud Run: Docker, Terraform, keyless GitHub Actions deploys | Live |
| 7 | Hosted MCP server: use our card search and validator from other apps with one URL (no download, no API key) | Planned |

## Tech stack

| Layer | Choice |
|---|---|
| API | Python 3.13, FastAPI, psycopg 3 |
| Database | PostgreSQL 17 (full-text search with a Magic-aware text config), hosted on Supabase |
| Sign-in | Supabase Auth (tokens verified on our server; we store no passwords) |
| Frontend | Next.js + TypeScript + Tailwind (Phase 5) |
| Hosting | Google Cloud Run, defined in Terraform; deployed from GitHub Actions with no stored keys (Workload Identity Federation) |
| Tooling | uv, ruff, pytest, Docker Compose, GitHub Actions |

## Run it locally

Requires Docker and [uv](https://docs.astral.sh/uv/).

```bash
cp .env.example .env                 # no API keys needed
docker compose up -d                 # Postgres 17 on localhost:5433
uv sync --project backend

# Load cards: about a minute the first time (cards, cheapest prices, every printing)
uv run --project backend python scripts/ingest_scryfall.py

# Start the API (starts the database too if it is down), then browse http://localhost:8010
scripts/dev_server.sh

# Tests
cd backend && uv run pytest
```

**Keeping local cards current.** The hosted database is refreshed by a daily GitHub Actions
job, but your local copy is not: it stays as of your last sync. To update it (after a new set
releases, say), run the same command again:

```bash
uv run --project backend python scripts/ingest_scryfall.py
```

If Scryfall has published nothing new it notices in seconds and changes nothing. The daily job
only writes card data to the hosted database; it never changes the code, so there is nothing to
`git pull` because of it.

### Optional API key

`POST /deck/analyze` and `POST /deck/suggest` call Anthropic's API, so they need an Anthropic API
key of your own. It is sent with each request, used once, and never stored or logged. Everything
else works without one.

## Project layout

```
db/schema.sql                  Postgres schema: cards, printings, collections, roles, row security
scripts/ingest_scryfall.py     Daily sync: download, upsert, prices and printings, prune
scripts/dev_server.sh          Start the local API (database first)
scripts/supabase_psql.sh       psql on the hosted database (password asked each run)
.github/workflows/             Tests on every pull request; deploy on merge; daily sync
Dockerfile                     The API image for Cloud Run
infra/                         Terraform: Cloud Run, registry, secret, keyless deploys, budget
backend/app/ingest/            Scryfall field mapping (pure) and SQL
backend/app/core/              Decklist parser and deck validator (pure, no DB)
backend/app/services/          search_cards, deck validation, collections, deck audits (DB-backed)
backend/app/auth.py            Sign-in token checks
backend/app/api/               FastAPI routes
backend/tests/                 pytest suite
docs/architecture.md           Architecture, schema, and conventions
```

## License and data

Code is MIT licensed; see [LICENSE](LICENSE).

Card data and images are provided by [Scryfall](https://scryfall.com/) under their
[API guidelines](https://scryfall.com/docs/api). This project is unofficial Fan Content permitted
under the [Wizards of the Coast Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy).
Not approved or endorsed by Wizards. Portions of the materials used are property of Wizards of the
Coast. ©Wizards of the Coast LLC.
