# Deckwright

**[mtgdeckwright.com](https://mtgdeckwright.com)**: keep your Magic: The Gathering collection in one
place, down to the printing, and know what it is worth today.

Free to use. Card search and deck checking need no account.

## What works today

- **Collections.** Every copy by printing, finish, condition and language, with what you paid,
  today's value and the gain. Import a CSV from ManaBox, Moxfield, Deckbox or Archidekt (a preview
  shows what would change before anything is saved), and export it all again.
- **Card search** by name or set code (`MUL`, or `MUL 33` for one printing), with filters for rules
  text, type, format, set, colors, rarity, mana value, price and whether you own the card. Every search box finishes card names as
  you type (Tab takes one), and accents are optional: `nazgul` finds Nazgûl. About 35,000 cards and 101,000 printings, refreshed every day.
- **Dashboard.** What your collection is worth against what you paid, recorded every day, with price
  changes, breakdowns and your best and worst buys.
- **Friends.** Ask by exact username, and see each other's cards and today's prices,
  unless you keep your collection private. Email addresses and what a player paid are never shown to
  anyone else.
- **Trades.** Offer a friend cards from both collections and compare the two sides at today's prices;
  accept, change or decline. Agreed cards are set aside, and once you have met
  and both confirm, both collections update together.
- **Phones.** A bar of places at the bottom, cards in slim rows, and every filter in view in a few short lines.
- **Set releases.** The home page shows the newest and the announced sets on a timeline drawn to
  scale, each with its date, a countdown and its cards.
- **Deck checking.** Paste a decklist to see it checked against its format's rules, priced, and laid
  out by type with its mana curve.

## Coming soon

| Version | What it adds |
|---|---|
| 2.0 | AI deck upgrades that start from the cards you own (the advice itself is built, currently switched off on the site) |

The full plan and its reasoning are in [docs/architecture.md](docs/architecture.md).

## Architecture

```mermaid
flowchart LR
    SF[(Scryfall bulk data)] -->|daily sync, GitHub Actions| DB[(Postgres 17 on Supabase)]
    WEB[Website: Next.js on Vercel] --> API[FastAPI on Cloud Run]
    WEB -->|sign-in| AUTH[Supabase Auth]
    API -->|checks sign-in with public keys| AUTH
    API --> DB
```

## Worth a look in the code

- **Private by construction.** The user ID comes only from the verified sign-in token, never from a
  request. The API logs in to the database as a restricted role that cannot read accounts, and
  deleting an account goes through one narrow database function.
- **A sync that distrusts its input.** It streams about 100 MB of compressed data, writes only rows
  that changed, and refuses to delete when a download looks cut short or would remove too much.
  Cards somebody owns are never deleted. Checks against the real data follow every run.
- **Honest prices.** Scryfall's price for a card is that of one well-known printing (Dark Ritual:
  $11.47). We scan every printing for the cheapest real paper copy ($0.44).
- **Rules in plain Python.** Legality, singleton rules, color identity, commander pairs and name
  collisions are checked by a deterministic validator.
- **Search that reads only what it shows.** Slim materialized views and trigram indexes keep the
  free database quick.
- **No stored cloud keys.** Google Cloud is defined in Terraform and deployed from GitHub Actions
  with short-lived tokens.
- **Over 900 tests**: Python unit and database tests, website unit tests, and browser tests that
  drive the finished site with its security policy on. All must pass before a merge.

## Tech stack

| Layer | Choice |
|---|---|
| API | Python 3.13, FastAPI, psycopg 3 |
| Database | PostgreSQL 17 (full-text search with a Magic-aware text config), hosted on Supabase |
| Sign-in | Supabase Auth (tokens verified on our server; we store no passwords) |
| Deck advice (switched off for now) | Anthropic Claude on the player's own key (tool calling, structured JSON output) |
| Website | Next.js (static export), TypeScript, Tailwind, hosted on Vercel |
| API hosting | Google Cloud Run, defined in Terraform; deployed from GitHub Actions with no stored keys (Workload Identity Federation) |
| Tooling | uv, ruff, pytest, Vitest, Playwright, Docker Compose, GitHub Actions |

## Run it locally

Requires Docker, [uv](https://docs.astral.sh/uv/) and Node.js.

```bash
cp .env.example .env                 # no API keys needed
docker compose up -d                 # Postgres 17 on localhost:5433
uv sync --project backend

# Load cards: about a minute the first time (cards, cheapest prices, every printing)
uv run --project backend python scripts/ingest_scryfall.py

# Start the API on http://localhost:8010 (starts the database too if it is down)
scripts/dev_server.sh

# In another terminal: the website on http://localhost:3000
cp frontend/.env.example frontend/.env.local
npm --prefix frontend ci
npm --prefix frontend run dev

# Tests
(cd backend && uv run pytest)
npm --prefix frontend test
npm --prefix frontend run test:browser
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

## Project layout

```
db/schema.sql                  Postgres schema: cards, printings, collections, roles, row security
scripts/ingest_scryfall.py     Daily sync: download, upsert, prices and printings, prune
scripts/dev_server.sh          Start the local API (database first)
scripts/supabase_psql.sh       psql on the hosted database (password asked each run)
.github/workflows/             Tests on every pull request; deploy on merge; daily sync
Dockerfile                     The API image for Cloud Run
infra/                         Terraform: Cloud Run, registry, secret, keyless deploys, budget, keep-awake timer
backend/app/ingest/            Scryfall field mapping (pure) and SQL
backend/app/core/              Decklist parser and deck validator (pure, no DB)
backend/app/services/          search_cards, deck validation, collections, Claude (DB-backed)
backend/app/auth.py            Sign-in token checks
backend/app/api/               FastAPI routes
backend/tests/                 pytest suite
frontend/src/                  The website: pages, components, and lib (no server code)
frontend/browser_tests/        The main journeys in Chrome, against stand-ins
docs/architecture.md           Architecture, schema, and conventions
```

## License and data

Code is MIT licensed; see [LICENSE](LICENSE).

Card data and images are provided by [Scryfall](https://scryfall.com/) under their
[API guidelines](https://scryfall.com/docs/api). This project is unofficial Fan Content permitted
under the [Wizards of the Coast Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy).
Not approved or endorsed by Wizards. Portions of the materials used are property of Wizards of the
Coast. ©Wizards of the Coast LLC.
